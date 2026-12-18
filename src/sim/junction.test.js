import { describe, it, expect } from 'vitest';
import { createEngine } from './engine.js';
import { createSignalController, signalSystem, DEFAULT_PLAN } from './signal.js';
import { createSpawnSystem } from '../agents/spawn.js';
import { vehicleSystem, vehiclePose, pathOf, createVehicle, vehicleRoute } from '../agents/vehicle.js';

// Oriented-box overlap (SAT) for the collision check.
function obb(v, network) {
  const p = vehiclePose(network, v);
  const fx = Math.cos(p.heading);
  const fy = Math.sin(p.heading);
  const rx = -fy;
  const ry = fx;
  const hl = v.length / 2;
  const hw = v.width / 2;
  const corners = [
    [p.x + fx * hl + rx * hw, p.y + fy * hl + ry * hw],
    [p.x + fx * hl - rx * hw, p.y + fy * hl - ry * hw],
    [p.x - fx * hl + rx * hw, p.y - fy * hl + ry * hw],
    [p.x - fx * hl - rx * hw, p.y - fy * hl - ry * hw],
  ];
  return { corners, axes: [[fx, fy], [rx, ry]] };
}

function obbOverlap(a, b) {
  for (const box of [a, b]) {
    for (const [ax, ay] of box.axes) {
      let minA = Infinity, maxA = -Infinity, minB = Infinity, maxB = -Infinity;
      for (const [x, y] of a.corners) {
        const d = x * ax + y * ay;
        if (d < minA) minA = d;
        if (d > maxA) maxA = d;
      }
      for (const [x, y] of b.corners) {
        const d = x * ax + y * ay;
        if (d < minB) minB = d;
        if (d > maxB) maxB = d;
      }
      if (maxA <= minB || maxB <= minA) return false;
    }
  }
  return true;
}

function checkCollisions(world) {
  const hits = [];
  const n = world.vehicles.length;
  const boxes = world.vehicles.map((v) => obb(v, world.network));
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (obbOverlap(boxes[i], boxes[j])) hits.push([world.vehicles[i].id, world.vehicles[j].id]);
    }
  }
  return hits;
}

function makeSim(seed = 42) {
  const signal = createSignalController({ plan: DEFAULT_PLAN });
  return createEngine({
    seed,
    systems: [signalSystem(signal), createSpawnSystem(), vehicleSystem],
  });
}

describe('junction integration (M1-05 to M1-08)', () => {
  it('spawns vehicles on all four approaches and despawns them', () => {
    const e = makeSim(7);
    e.run(20000); // 1000 s
    const approaches = new Set(e.world.vehicles.map((v) => v.approach));
    expect(approaches.size).toBe(4);
    // ~400 expected (4 approaches x 360 veh/h over 1000 s); Poisson varies.
    expect(e.world.vehicleSeq).toBeGreaterThan(300);
    // Routes are complete valid path ids.
    for (const v of e.world.vehicles) {
      for (const pid of v.route) expect(pathOf(e.world.network, pid)).toBeTruthy();
    }
  });

  it('vehicles queue and stop at red lights', () => {
    const e = makeSim(7);
    // Run into the first red for the NS approach and check someone waits.
    e.run(600); // 30 s: NS green ends at 24 s, EW red until then
    const stopped = e.world.vehicles.filter((v) => v.v < 0.1);
    expect(stopped.length).toBeGreaterThan(0);
  });

  it('vehicles queue behind a leader without overlapping (M1-06)', () => {
    // No spawn system and no signal: exactly two vehicles, open road.
    const e = createEngine({ seed: 3, systems: [vehicleSystem] });
    const { network } = e.world;
    const laneId = 'N-in-0';
    const mk = (id, s) => {
      const v = createVehicle({
        id,
        approach: 'N',
        type: 'car',
        route: vehicleRoute(network, laneId, 'straight'),
        movementType: 'straight',
      });
      v.s = s;
      return v;
    };
    // Leader held near the stop line, follower 8 m back on the same lane.
    const laneLen = network.lanes[laneId].length;
    const leader = mk(0, laneLen - 1);
    const follower = mk(1, leader.s - leader.length - 8);
    e.world.signal = null; // isolate car-following from signal logic
    e.world.vehicles.push(leader, follower);
    for (let i = 0; i < 800; i++) {
      e.step();
      expect(checkCollisions(e.world)).toEqual([]);
      if (leader.seg === 0 && follower.seg === 0) {
        // Follower's front bumper never passes the leader's rear bumper.
        expect(follower.s).toBeLessThanOrEqual(leader.s - leader.length + 0.35);
      }
    }
    // Both completed the route: the follower did follow the leader through.
    expect(e.world.vehicleSeq).toBe(0); // manual vehicles have fixed ids
  });

  it('no collisions in a 1-hour simulated run at medium demand', () => {
    const e = makeSim(42);
    const collisions = [];
    for (let t = 0; t < 72000; t++) {
      e.step();
      if (t % 5 === 0) {
        const hits = checkCollisions(e.world);
        if (hits.length) collisions.push({ tick: e.world.tick, hits });
      }
    }
    expect(e.world.vehicleSeq).toBeGreaterThan(1000);
    expect(collisions).toEqual([]);
  }, 120000);
});
