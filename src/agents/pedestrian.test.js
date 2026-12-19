import { describe, it, expect } from 'vitest';
import { createEngine } from '../sim/engine.js';
import { createSpawnSystem } from './spawn.js';
import { vehicleSystem, createVehicle, vehicleRoute, vehiclePose } from './vehicle.js';
import {
  crosswalkPath,
  inCrosswalk,
  pedestrianSystem,
  createPedSpawnSystem,
} from './pedestrian.js';
import { createChannel } from '../v2x/channel.js';
import { createV2xSystem } from '../v2x/v2v.js';
import { PEDESTRIAN } from '../sim/config.js';
import { buildNetwork } from '../sim/network.js';
import { DEFAULT_PLAN } from '../sim/signal.js';
import { signalSystem, createSignalController } from '../sim/signal.js';

function makeSim(seed, { penetrationRate = 1.0, pedRate = 200, demand = 200, signal = true } = {}) {
  const channel = createChannel();
  const systems = [
    signal ? signalSystem(createSignalController({ plan: DEFAULT_PLAN })) : null,
    createSpawnSystem({
      penetrationRate,
      ratePerApproachPerHour: demand,
      emergencyRatePerApproachPerHour: 0,
    }),
    createPedSpawnSystem({ ratePerApproachPerHour: pedRate }),
    createV2xSystem(channel),
    vehicleSystem,
    pedestrianSystem,
  ].filter(Boolean);
  const engine = createEngine({ seed, systems, network: buildNetwork() });
  return { engine, channel };
}

// Pedestrian-vs-vehicle overlap (center distance in vehicle frame).
function pedVehicleConflict(world, ped, v) {
  const p = vehiclePose(world.network, v);
  const dx = ped.x - p.x;
  const dy = ped.y - p.y;
  const along = Math.abs(dx * Math.cos(p.heading) + dy * Math.sin(p.heading));
  const lat = Math.abs(-dx * Math.sin(p.heading) + dy * Math.cos(p.heading));
  return along < v.length / 2 + 0.4 && lat < v.width / 2 + 0.4;
}

describe('M4-02 V2P pedestrians and PSM', () => {
  it('crosswalk geometry: station before stop line, spans road width', () => {
    const net = buildNetwork();
    const cw = crosswalkPath(net, 'N');
    const lane = net.lanes['N-in-0'];
    expect(cw.crosswalkS).toBeCloseTo(lane.length - PEDESTRIAN.crosswalkOffset, 6);
    expect(cw.length).toBeGreaterThan(10);
    expect(inCrosswalk(net, 'N', cw.center.x, cw.center.y)).toBe(true);
  });

  it('pedestrians spawn, cross, and broadcast PSM to equipped vehicles', () => {
    const { engine } = makeSim(9, { penetrationRate: 1.0, pedRate: 400 });
    engine.run(1800);
    expect(engine.world.pedSeq).toBeGreaterThan(0);
    const heard = engine.world.vehicles.filter((v) => v.psmPeds && v.psmPeds.size > 0);
    expect(heard.length).toBeGreaterThan(0);
    expect(engine.world.v2xStats.bytesSent).toBeGreaterThan(0);
  });

  it('equipped vehicles stop before an occupied crosswalk; unequipped drive through', () => {
    const { engine } = makeSim(9, { penetrationRate: 0, pedRate: 0, demand: 0, signal: false });
    const net = engine.world.network;
    const cw = crosswalkPath(net, 'N');
    const laneLen = net.lanes['N-in-0'].length;
    const cwStop = laneLen - PEDESTRIAN.crosswalkOffset - 1.0;

    const mk = (id, equipped) => {
      const v = createVehicle({
        id,
        approach: 'N',
        type: 'car',
        route: vehicleRoute(net, 'N-in-0', 'straight'),
        movementType: 'straight',
        equipped,
      });
      v.seg = 0;
      v.s = cw.crosswalkS - 15;
      v.v = 8;
      return v;
    };

    // Equipped vehicle with a permanently-occupied crosswalk (fresh PSM).
    const eq = mk(900, true);
    engine.world.vehicles.push(eq);
    for (let i = 0; i < 400; i++) {
      eq.psmPeds = new Map([['pedX', { x: cw.center.x, y: cw.center.y, t: engine.world.time }]]);
      engine.step();
    }
    expect(eq.s).toBeLessThanOrEqual(cwStop + 0.2);
    expect(eq.v).toBe(0);

    // Unequipped vehicle ignores PSMs entirely and drives through (it has
    // advanced onto the movement segment, past the crosswalk).
    const engine2 = makeSim(9, { penetrationRate: 0, pedRate: 0, demand: 0, signal: false }).engine;
    const plain = mk(901, false);
    engine2.world.vehicles.push(plain);
    for (let i = 0; i < 400; i++) engine2.step();
    expect(plain.seg).toBeGreaterThan(0);
  });

  it('hidden-pedestrian scenario: full penetration yields fewer conflicts', { timeout: 240000 }, () => {
    const run = (pen) => {
      const { engine } = makeSim(31, { penetrationRate: pen, pedRate: 300, demand: 250 });
      let conflicts = 0;
      for (let i = 0; i < 7200; i++) {
        engine.step();
        if (engine.world.tick % 10 === 0) {
          for (const ped of engine.world.pedestrians) {
            for (const v of engine.world.vehicles) {
              // Only count conflicts while the vehicle is MOVING: a vehicle
              // correctly yielded at the crosswalk edge sits near crossing
              // pedestrians by design, and dwell time would otherwise
              // dominate the count and invert the comparison.
              if (v.v > 1 && pedVehicleConflict(engine.world, ped, v)) conflicts += 1;
            }
          }
        }
      }
      return conflicts;
    };
    const base = run(0);
    const v2x = run(1.0);
    expect(v2x).toBeLessThan(base);
  });
});

describe('M4-03 platooning', () => {
  // Two vehicles at steady speed on one lane: leader ahead, follower behind.
  // Returns the equilibrium gap after 3 s.
  function pairGap({ equipped, lossRate = 0 }) {
    const channel = createChannel({ lossRate });
    const engine = createEngine({
      seed: 1,
      systems: [
        createSpawnSystem({
          penetrationRate: 0,
          ratePerApproachPerHour: 0,
          emergencyRatePerApproachPerHour: 0,
        }),
        createV2xSystem(channel),
        vehicleSystem,
      ],
      network: buildNetwork(),
    });
    const net = engine.world.network;
    for (const [id, s] of [
      [1, 100],
      [2, 92],
    ]) {
      const v = createVehicle({
        id,
        approach: 'N',
        type: 'car',
        route: vehicleRoute(net, 'N-in-0', 'straight'),
        movementType: 'straight',
        equipped,
      });
      v.seg = 0;
      v.s = s;
      v.v = 10;
      engine.world.vehicles.push(v);
    }
    engine.run(60);
    const f = engine.world.vehicles.find((v) => v.id === 2);
    const l = engine.world.vehicles.find((v) => v.id === 1);
    return l.s - l.length - f.s;
  }

  it('equipped followers close up on leaders when BSMs are fresh', () => {
    const normal = pairGap({ equipped: false });
    const platoon = pairGap({ equipped: true });
    expect(platoon).toBeLessThan(normal * 0.8);
  });

  it('falls back to normal gaps when BSMs are lost', () => {
    const normal = pairGap({ equipped: false });
    const lost = pairGap({ equipped: true, lossRate: 1.0 });
    expect(lost).toBeGreaterThan(normal * 0.9);
  });
});
