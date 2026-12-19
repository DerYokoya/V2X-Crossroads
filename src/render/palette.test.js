import { describe, it, expect } from 'vitest';
import { PALETTE, GLOW, vehicleStyle, signalLamp, luminance } from './palette.js';
import { fogRange, fogFactorAt } from './fog.js';
import { enableRadialFog } from './radialFog.js';
import * as THREE from 'three';

describe('palette (M6-01)', () => {
  it('environment is dark charcoal, far darker than any accent', () => {
    for (const k of ['background', 'ground', 'road', 'building']) {
      expect(luminance(PALETTE[k])).toBeLessThan(0.025);
    }
    for (const k of ['cyan', 'amber', 'crimson']) {
      expect(luminance(PALETTE[k])).toBeGreaterThan(0.1);
    }
  });

  it('non-V2X cars are dull gray: low saturation, below the accents in brightness', () => {
    const g = PALETTE.carGray;
    const [r, gr, b] = [(g >> 16) & 255, (g >> 8) & 255, g & 255];
    expect(Math.max(r, gr, b) - Math.min(r, gr, b)).toBeLessThan(24);
    expect(luminance(g)).toBeLessThan(luminance(PALETTE.cyan));
  });

  it('plain car: gray body, no accent; V2X car: cyan accent', () => {
    expect(vehicleStyle({ equipped: false }, 0)).toMatchObject({ body: PALETTE.carGray, accent: null, role: 'plain' });
    expect(vehicleStyle({ equipped: true }, 0)).toMatchObject({ accent: PALETTE.cyan, role: 'v2x' });
  });

  it('amber for active collision alerts and emergency vehicles; expired alerts fall back to cyan', () => {
    const alert = { equipped: true, v2xAlert: { until: 5 } };
    expect(vehicleStyle(alert, 4).accent).toBe(PALETTE.amber);
    expect(vehicleStyle(alert, 6).accent).toBe(PALETTE.cyan);
    expect(vehicleStyle({ equipped: true, emergency: true }, 0).role).toBe('emergency');
  });

  it('crimson wins over everything while a vehicle is in a conflict', () => {
    const v = { equipped: true, emergency: true, v2xAlert: { until: 99 } };
    expect(vehicleStyle(v, 0, true)).toMatchObject({ accent: PALETTE.crimson, role: 'conflict' });
    expect(vehicleStyle({ equipped: false }, 0, true).accent).toBe(PALETTE.crimson);
  });

  it('accents are boosted above 1 (bloom) and signal yellow is amber', () => {
    for (const k of ['cyan', 'amber', 'crimson']) expect(GLOW[k]).toBeGreaterThan(1);
    expect(signalLamp('yellow').color).toBe(PALETTE.amber);
    expect(signalLamp('green').color).toBe(PALETTE.signalGreen);
    expect(signalLamp('red').color).toBe(PALETTE.signalRed);
  });
});

describe('fog (M6-02)', () => {
  const base = { cameraHeight: 270, extent: 160 };
  it('is clear near the junction and fully opaque at the map edge', () => {
    expect(fogFactorAt({ ...base, radius: 0 })).toBe(0);
    expect(fogFactorAt({ ...base, radius: 0.3 * 160 })).toBe(0);
    expect(fogFactorAt({ ...base, radius: 160 })).toBe(1);
    expect(fogFactorAt({ ...base, radius: 400 })).toBe(1);
  });
  it('increases monotonically with radius', () => {
    let prev = -1;
    for (let r = 0; r <= 200; r += 10) {
      const f = fogFactorAt({ ...base, radius: r, start: 0.45, end: 1 });
      expect(f).toBeGreaterThanOrEqual(prev);
      prev = f;
    }
  });
  it('range is strictly increasing even for degenerate input', () => {
    const { near, far } = fogRange({ cameraHeight: 100, extent: 0 });
    expect(far).toBeGreaterThan(near);
  });
  it('radial patch switches three.js fog to true distance, and is idempotent', () => {
    expect(enableRadialFog()).toBe(true);
    expect(enableRadialFog()).toBe(true);
    expect(THREE.ShaderChunk.fog_vertex).toContain('length( mvPosition.xyz )');
    expect(THREE.ShaderChunk.fog_vertex).not.toContain('- mvPosition.z');
  });
});
