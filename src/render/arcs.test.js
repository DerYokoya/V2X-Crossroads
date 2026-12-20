import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import {
  ARC_SEGMENTS,
  DROP_FRACTION,
  LINK_LIFE,
  SIGNAL_MAST_HEIGHT,
  arcLift,
  arcPoint,
  drawnFraction,
  endpointPosition,
  indexVehicles,
  linkAlpha,
} from './arcs.js';
import { createArcLayer } from './arcLayer.js';
import { createSession } from '../session.js';

describe('arc geometry (M6-04)', () => {
  const a = { x: 0, y: 0, z: 2 };
  const b = { x: 40, y: 30, z: 2 };

  it('starts at the sender and ends at the receiver', () => {
    expect(arcPoint(a, b, 0)).toEqual(a);
    const end = arcPoint(a, b, 1);
    expect(end.x).toBeCloseTo(40);
    expect(end.y).toBeCloseTo(30);
    expect(end.z).toBeCloseTo(2);
  });

  it('peaks at the configured lift above the straight line', () => {
    const lift = arcLift(a, b);
    expect(lift).toBeCloseTo(2 + 0.18 * 50);
    expect(arcPoint(a, b, 0.5).z).toBeCloseTo(2 + lift);
    // Longer links arc higher.
    expect(arcLift(a, { x: 200, y: 0, z: 2 })).toBeGreaterThan(arcLift(a, b));
  });

  it('fades from 1 to 0 over the link lifetime, monotonically', () => {
    expect(linkAlpha(0)).toBe(1);
    expect(linkAlpha(LINK_LIFE)).toBe(0);
    let prev = 2;
    for (let t = 0; t <= LINK_LIFE; t += 0.1) {
      const k = linkAlpha(t);
      expect(k).toBeLessThanOrEqual(prev);
      prev = k;
    }
  });

  it('dropped packets stop part-way; delivered ones arrive', () => {
    expect(drawnFraction(false)).toBe(1);
    expect(drawnFraction(true)).toBe(DROP_FRACTION);
    expect(DROP_FRACTION).toBeLessThan(1);
  });
});

describe('arc layer on a real run (M6-04)', () => {
  const s = createSession({ seed: 3, policy: 'v2x', penetrationRate: 1, demand: 300, trace: true });
  for (let i = 0; i < 20 * 90; i++) s.step();

  it('resolves endpoints: signal mast for SPaT, vehicles for BSM, null when gone', () => {
    const idx = indexVehicles(s.world);
    expect(endpointPosition(s.world, idx, 'SPaT', 'infra-0', 'from')).toEqual({ x: 0, y: 0, z: SIGNAL_MAST_HEIGHT });
    const v = s.world.vehicles[0];
    expect(endpointPosition(s.world, idx, 'BSM', v.id, 'from')).toMatchObject({ z: 2.2 });
    expect(endpointPosition(s.world, idx, 'BSM', 999999, 'to')).toBeNull();
    expect(endpointPosition(s.world, idx, 'PSM', 999999, 'from')).toBeNull();
  });

  it('draws arcs from the trace, one draw call, and hides when disabled', () => {
    const scene = new THREE.Scene();
    const layer = createArcLayer({ scene });
    const n = layer.update(s.world, true);
    expect(n).toBeGreaterThan(0);
    expect(layer.object.visible).toBe(true);
    expect(layer.object.geometry.drawRange.count).toBeGreaterThan(0);
    expect(scene.children.length).toBe(1); // a single object for every arc
    expect(layer.update(s.world, false)).toBe(0);
    expect(layer.object.visible).toBe(false);
  });

  it('dropped packets are amber and delivered ones cyan; both kinds appear', () => {
    const scene = new THREE.Scene();
    const layer = createArcLayer({ scene });
    layer.update(s.world, true);
    const col = layer.object.geometry.getAttribute('color');
    let cyan = 0;
    let amber = 0;
    for (let i = 0; i < layer.object.geometry.drawRange.count; i++) {
      const r = col.getX(i);
      const g = col.getY(i);
      const b = col.getZ(i);
      if (r + g + b < 1e-6) continue; // padding / faded to black
      if (r > b * 0.5 && r > 0.1) amber += 1; // amber has a strong red channel
      else if (b > r * 2) cyan += 1;
    }
    expect(cyan).toBeGreaterThan(0);
    expect(amber).toBeGreaterThan(0);
  });

  it('forgets arcs when the world (and its trace) is replaced by a restart', () => {
    const scene = new THREE.Scene();
    const layer = createArcLayer({ scene });
    layer.update(s.world, true);
    const fresh = createSession({ seed: 3, policy: 'v2x', penetrationRate: 1, demand: 300, trace: true });
    expect(layer.update(fresh.world, true)).toBe(0); // brand-new world, nothing recorded yet
  });

  it('arcs expire with sim time', () => {
    const scene = new THREE.Scene();
    const layer = createArcLayer({ scene });
    layer.update(s.world, true);
    for (let i = 0; i < Math.ceil((LINK_LIFE + 0.5) * 20); i++) s.world.time += 0.05; // fast-forward the clock only
    expect(layer.update(s.world, true)).toBe(0);
    expect(ARC_SEGMENTS).toBeGreaterThan(4);
  });
});
