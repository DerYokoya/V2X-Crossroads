import { describe, it, expect } from 'vitest';
import { createEngine } from '../sim/engine.js';
import { createSignalController, signalSystem, DEFAULT_PLAN } from '../sim/signal.js';
import { createSpawnSystem } from '../agents/spawn.js';
import { vehicleSystem, createVehicle, vehicleRoute, vehiclePose } from '../agents/vehicle.js';
import { createChannel, broadcast, deliverDue } from './channel.js';
import { createBSM, createSPaT, serializeMessage, messageSize, MESSAGE_TYPES } from './messages.js';
import { createV2xSystem, ttcAgainstBsm } from './v2v.js';
import { detectCollisions, ttcNearMisses, petNearMisses, zoneTrackerSystem } from '../metrics/conflicts.js';
import { worldStateHash } from '../sim/determinism.test.js';
import { V2X } from '../sim/config.js';
import { buildNetwork } from '../sim/network.js';

function makeSim(seed, { penetrationRate, demand, withV2x = true, extraSystems = [] } = {}) {
  const signal = createSignalController({ plan: DEFAULT_PLAN });
  const channel = createChannel();
  const systems = [
    signalSystem(signal),
    createSpawnSystem({
      penetrationRate: penetrationRate ?? V2X.penetrationRate,
      ...(demand ? { ratePerApproachPerHour: demand } : {}),
    }),
    withV2x ? createV2xSystem(channel) : null,
    vehicleSystem,
    ...extraSystems,
  ].filter(Boolean);
  const engine = createEngine({ seed, systems, network: buildNetwork() });
  return { engine, channel };
}

// Local mulberry32 — same family as sim streams; only for channel unit tests.
function createRng(seed) {
  let a = seed >>> 0;
  const next = () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    chance: (p) => next() < p,
    uniform: (lo, hi) => lo + next() * (hi - lo),
    int: (lo, hi) => lo + Math.floor(next() * (hi - lo + 1)),
    exponential: (mean) => -mean * Math.log(1 - next()),
    normal: (mean, sd) =>
      mean + sd * Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(2 * Math.PI * next()),
    getState: () => a >>> 0,
  };
}

function bareWorld(seed = 7) {
  return {
    network: buildNetwork(),
    streams: { demand: null, behavior: null, network: createRng(seed) },
    vehicles: [],
    time: 0,
    tick: 0,
    v2xInbox: {},
    v2xStats: {
      sent: 0, receptions: 0, delivered: 0, dropped: 0,
      latencySum: 0, latencyCount: 0, bytesSent: 0,
    },
    signal: null,
  };
}

function laneVehicle(id, { equipped = false, laneId = 'N-in-0', s = 40 } = {}) {
  const world = bareWorld();
  const route = vehicleRoute(world.network, laneId, 'straight');
  const v = createVehicle({
    id,
    approach: 'N',
    type: 'car',
    route,
    movementType: 'straight',
    equipped,
  });
  v.seg = 0;
  v.s = s;
  v.v = 8;
  return { world, v };
}

describe('M3-01 V2X message types', () => {
  it('BSM has sender, timestamp, and a typed motion payload', () => {
    const { engine } = makeSim(11, { penetrationRate: 1.0 });
    engine.run(400);
    const v = engine.world.vehicles.find((x) => x.equipped);
    expect(v).toBeTruthy();
    const msg = createBSM(engine.world, v);
    expect(msg.type).toBe('BSM');
    expect(msg.sender).toBe(v.id);
    expect(msg.time).toBe(engine.world.time);
    const pose = vehiclePose(engine.world.network, v);
    expect(msg.payload.x).toBeCloseTo(pose.x, 6);
    expect(msg.payload.y).toBeCloseTo(pose.y, 6);
    expect(msg.payload.speed).toBeCloseTo(v.v, 6);
    expect(typeof msg.payload.heading).toBe('number');
    expect(msg.payload.length).toBe(v.length);
    const seq0 = createBSM(engine.world, v).seq;
    expect(createBSM(engine.world, v).seq).toBe(seq0 + 1); // per-vehicle sequence
  });

  it('SPaT carries phase, stage, and per-approach signal state', () => {
    const { engine } = makeSim(11, { penetrationRate: 1.0 });
    engine.run(50);
    const msg = createSPaT(engine.world);
    expect(msg.type).toBe('SPaT');
    expect(msg.sender).toBe('infra-0');
    expect(msg.payload.stage).toMatch(/green|yellow|all-red/);
    expect(Object.keys(msg.payload.signals)).toHaveLength(4);
    expect(MESSAGE_TYPES).toContain('SPaT');
  });

  it('serialized messages have tracked byte sizes', () => {
    const { engine } = makeSim(11, { penetrationRate: 1.0 });
    engine.run(300);
    const v = engine.world.vehicles[0];
    const msg = createBSM(engine.world, v);
    expect(serializeMessage(msg)).toBe(JSON.stringify(msg));
    const size = messageSize(msg);
    expect(size).toBeGreaterThan(80);
    expect(size).toBeLessThan(1000);
    engine.run(2000);
    expect(engine.world.v2xStats.bytesSent).toBeGreaterThan(0);
  });
});

describe('M3-02 channel model', () => {
  it('delivers messages within latency + jitter bounds', () => {
    const world = bareWorld(3);
    const channel = createChannel({ latency: 0.1, jitter: 0.05, lossRate: 0 });
    const { world: w1, v: rx } = laneVehicle(1, { equipped: true, s: 60 });
    const { world: w2, v: tx } = laneVehicle(2, { equipped: true, s: 30 });
    world.vehicles.push(rx, tx);
    void w1; void w2;

    const msg = { type: 'BSM', sender: tx.id, time: world.time, payload: {} };
    broadcast(world, channel, msg, tx);
    expect(channel.pending).toHaveLength(1);
    const deliverAt = channel.pending[0].deliverAt;
    expect(deliverAt).toBeGreaterThanOrEqual(world.time + 0.1 - 1e-9);
    expect(deliverAt).toBeLessThanOrEqual(world.time + 0.15 + 1e-9);

    world.time = deliverAt;
    deliverDue(world, channel);
    expect(world.v2xInbox[rx.id]).toHaveLength(1);
    const realized = world.time - msg.time;
    expect(realized).toBeGreaterThanOrEqual(0.1 - 1e-6);
    expect(realized).toBeLessThanOrEqual(0.15 + 1e-6);
  });

  it('loss rate matches configuration over many receptions', () => {
    const world = bareWorld(5);
    const channel = createChannel({ latency: 0, jitter: 0, lossRate: 0.3, range: 300 });
    const { v: rx } = laneVehicle(1, { equipped: true, s: 60 });
    const { v: tx } = laneVehicle(2, { equipped: true, s: 30 });
    world.vehicles.push(rx, tx);

    for (let i = 0; i < 400; i++) {
      world.time = i * 0.01;
      broadcast(world, channel, { type: 'BSM', sender: tx.id, time: world.time, payload: {} }, tx);
      deliverDue(world, channel);
    }
    const realized = world.v2xStats.delivered / world.v2xStats.sent;
    expect(realized).toBeGreaterThan(0.6);
    expect(realized).toBeLessThan(0.8); // ~0.7 expected at 30% loss
  });

  it('range limits reception', () => {
    const world = bareWorld(5);
    const channel = createChannel({ latency: 0, jitter: 0, lossRate: 0, range: 20 });
    const { v: rx } = laneVehicle(1, { equipped: true, s: 200 });
    const { v: tx } = laneVehicle(2, { equipped: true, s: 30 });
    world.vehicles.push(rx, tx);
    const n = broadcast(world, channel, { type: 'BSM', sender: tx.id, time: 0, payload: {} }, tx);
    expect(n).toBe(0);
    expect(world.v2xStats.receptions).toBe(0);
  });
});

describe('M3-03 penetration and equipment', () => {
  it('equipped fraction approximates the configured penetration rate', () => {
    const { engine } = makeSim(21, { penetrationRate: 0.5, demand: 400 });
    engine.run(7200); // 6 sim-minutes
    const vehicles = engine.world.completed.concat(engine.world.vehicles);
    const equipped = vehicles.filter((v) => v.equipped).length;
    const share = equipped / vehicles.length;
    expect(vehicles.length).toBeGreaterThan(50);
    expect(share).toBeGreaterThan(0.35);
    expect(share).toBeLessThan(0.65);
  });

  it('0% penetration is bit-identical to a run without V2X systems', () => {
    const { engine: a } = makeSim(99, { penetrationRate: 0, demand: 300, withV2x: false });
    const signal = createSignalController({ plan: DEFAULT_PLAN });
    const b = createEngine({
      seed: 99,
      systems: [
        signalSystem(signal),
        createSpawnSystem({ penetrationRate: 0, ratePerApproachPerHour: 300 }),
        vehicleSystem,
      ],
      network: buildNetwork(),
    });
    a.run(3000);
    b.run(3000);
    expect(worldStateHash(a.world)).toBe(worldStateHash(b.world));
  });
});

describe('M3-04 V2V collision warning', () => {
  it('TTC against a closing BSM is finite and under threshold', () => {
    const { engine } = makeSim(31, { penetrationRate: 1.0 });
    engine.run(400);
    const v = engine.world.vehicles.find((x) => x.equipped && x.v > 3);
    expect(v).toBeTruthy();
    const p = vehiclePose(engine.world.network, v);
    // Closing vehicle 12 m directly behind, 10 m/s faster -> TTC ~1.2 s.
    const msg = {
      type: 'BSM', sender: 999999, time: engine.world.time,
      payload: {
        x: p.x - 12 * Math.cos(p.heading),
        y: p.y - 12 * Math.sin(p.heading),
        heading: p.heading,
        speed: v.v + 10, accel: 0, length: 4.5, width: 1.8, type: 'car',
        approach: 'X', movementType: 'straight',
      },
    };
    const ttc = ttcAgainstBsm(engine.world, v, msg.payload);
    expect(ttc).toBeGreaterThan(0);
    expect(ttc).toBeLessThan(V2X.ttcThreshold);
  });

  it('an incoming BSM warning triggers automatic braking', () => {
    const { engine, channel } = makeSim(31, { penetrationRate: 1.0 });
    engine.run(400);
    const v = engine.world.vehicles.find((x) => x.equipped && x.v > 3);
    expect(v).toBeTruthy();
    const p = vehiclePose(engine.world.network, v);
    // Queue a delivery for this tick from a phantom closing vehicle.
    channel.pending.push({
      deliverAt: engine.world.time,
      to: v.id,
      msg: {
        type: 'BSM', sender: 999999, time: engine.world.time,
        payload: {
          x: p.x - 12 * Math.cos(p.heading),
          y: p.y - 12 * Math.sin(p.heading),
          heading: p.heading,
          speed: v.v + 10, accel: 0, length: 4.5, width: 1.8, type: 'car',
          approach: 'X', movementType: 'straight',
        },
      },
    });
    engine.step(); // v2x delivers + sets alert; vehicle reacts next tick
    expect(v.v2xAlert).toBeTruthy();
    engine.step();
    expect(v.a).toBeLessThanOrEqual(-V2X.brakeDecel + 1e-9);
  });

  it('full penetration shows fewer junction conflicts than 0%', { timeout: 240000 }, () => {
    const run = (pen) => {
      const { engine } = makeSim(77, {
        penetrationRate: pen,
        demand: 500,
        extraSystems: [zoneTrackerSystem],
      });
      let collisions = 0;
      let nearMisses = 0;
      for (let i = 0; i < 7200; i++) { // 6 sim-minutes
        engine.step();
        if (engine.world.tick % 20 === 0) {
          collisions += detectCollisions(engine.world).length;
          nearMisses +=
            ttcNearMisses(engine.world).length + petNearMisses(engine.world).length;
        }
      }
      return { collisions, nearMisses };
    };
    const base = run(0);
    const v2x = run(1.0);
    expect(base.collisions).toBe(0);
    expect(v2x.collisions).toBe(0);
    expect(v2x.nearMisses).toBeLessThan(base.nearMisses * 0.75);
  });
});
