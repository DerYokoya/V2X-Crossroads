import { describe, it, expect } from 'vitest';
import { createEngine } from '../sim/engine.js';
import { createSignalController, signalSystem, DEFAULT_PLAN } from '../sim/signal.js';
import { createSpawnSystem } from '../agents/spawn.js';
import { vehicleSystem, createVehicle, vehicleRoute, vehiclePose } from '../agents/vehicle.js';
import { createChannel, broadcast, deliverDue } from './channel.js';
import { createBSM, createSPaT, serializeMessage, messageSize, MESSAGE_TYPES } from './messages.js';
import { createV2xSystem, ttcAgainstBsm } from './v2v.js';
import { detectCollisions, ttcNearMisses } from '../metrics/conflicts.js';
import { canSee } from '../sim/occlusion.js';
import { worldStateHash } from '../sim/determinism.test.js';
import { V2X, DT } from '../sim/config.js';
import { buildNetwork } from '../sim/network.js';
import { createAdaptiveSignal } from '../policy/adaptiveSignal.js';
import { POLICIES, policyConfig, createSignalForPolicy } from '../policy/policies.js';
import { v2xNetworkStats } from './stats.js';

function makeSim(seed, { penetrationRate, demand, withV2x = true, extraSystems = [] } = {}) {
  const signal = createSignalController({ plan: DEFAULT_PLAN });
  const channel = createChannel();
  const systems = [
    signalSystem(signal),
    createSpawnSystem({
      penetrationRate: penetrationRate ?? V2X.penetrationRate,
      emergencyRatePerApproachPerHour: 0, // M4 feature; tested in policy/emergency.test.js
      ...(demand ? { ratePerApproachPerHour: demand } : {}),
    }),
    withV2x ? createV2xSystem(channel) : null,
    vehicleSystem,
    ...extraSystems,
  ].filter(Boolean);
  const engine = createEngine({ seed, systems, network: buildNetwork() });
  return { engine, channel };
}

// Do two vehicles' movement ids conflict (same test the warning system uses)?
function conflictsWith(world, a, b) {
  const c = world.conflicts.get(a.movementId);
  if (!c) return false;
  return c.has ? c.has(b.movementId) : c.includes(b.movementId);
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
  it('equipped fraction approximates the configured penetration rate', { timeout: 30000 }, () => {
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
        createSpawnSystem({
          penetrationRate: 0,
          ratePerApproachPerHour: 300,
          emergencyRatePerApproachPerHour: 0,
        }),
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
    // Queue a delivery for this tick from a phantom closing vehicle 6 m
    // behind at +10 m/s -> TTC 0.6 s -> hard brake.
    channel.pending.push({
      deliverAt: engine.world.time,
      to: v.id,
      msg: {
        type: 'BSM', sender: 999999, time: engine.world.time,
        payload: {
          x: p.x - 5 * Math.cos(p.heading),
          y: p.y - 5 * Math.sin(p.heading),
          heading: p.heading,
          speed: v.v + 10, accel: 0, length: 4.5, width: 1.8, type: 'car',
          approach: 'X', movementType: 'straight',
        },
      },
    });
    engine.step(); // v2x delivers + sets alert
    expect(v.v2xAlert).toBeTruthy();
    // Braking requires TTC < 0.6 s held for 0.4 s (8 ticks).
    for (let i = 0; i < 10; i++) engine.step();
    expect(v.a).toBeLessThanOrEqual(-V2X.brakeDecel + 1e-9);
  });

  it('hidden-vehicle (occluded) conflicts drop with full penetration', { timeout: 240000 }, () => {
    const run = (pen) => {
      const { engine } = makeSim(77, { penetrationRate: pen, demand: 500 });
      let collisions = 0;
      let occludedMisses = 0;
      for (let i = 0; i < 21600; i++) { // 18 sim-minutes; shorter runs are too noisy
        engine.step();
        if (engine.world.tick % 20 === 0) {
          collisions += detectCollisions(engine.world).length;
          const byId = new Map(engine.world.vehicles.map((v) => [v.id, v]));
          for (const e of ttcNearMisses(engine.world)) {
            const a = byId.get(e.vehicles[0]);
            const b = byId.get(e.vehicles[1]);
            // Only geometrically conflicting movement pairs — the hidden-
            // vehicle/junction scenario the V2V warning actually targets.
            if (a && b && !canSee(engine.world, a, b) && conflictsWith(engine.world, a, b)) {
              occludedMisses += 1;
            }
          }
        }
      }
      return { collisions, occludedMisses };
    };
    const base = run(0);
    const v2x = run(1.0);
    expect(base.collisions).toBe(0);
    expect(v2x.collisions).toBe(0);
    // The hidden-vehicle scenario: pairs that cannot see each other still
    // get warned over the radio, so occluded near-misses on conflicting
    // paths must fall. Post-M4 the junction runs a denser conflict graph and
    // platooned traffic, so the reduction is ~20% rather than the ~60%
    // measured before those changes.
    expect(v2x.occludedMisses).toBeLessThan(base.occludedMisses * 0.85);
  });
});

describe('M3-05 V2I speed advisory (SPaT)', () => {
  it('timingFor reports green-in and green-length per approach', () => {
    const { engine } = makeSim(11, { penetrationRate: 1.0 });
    engine.run(30);
    const sig = engine.world.signal;
    for (const id of ['N', 'S', 'E', 'W']) {
      const t = sig.timingFor(id);
      expect(t.greenIn).toBeGreaterThanOrEqual(0);
      expect(t.greenLength).toBeGreaterThanOrEqual(0);
      // greenIn + (time already green) must be consistent with signalFor.
      if (sig.signalFor(id) === 'green') expect(t.greenIn).toBe(0);
    }
    const msg = createSPaT(engine.world);
    expect(msg.payload.timing.N).toBeDefined();
    expect(msg.payload.timing.N.greenIn).toBeGreaterThanOrEqual(0);
  });

  it('equipped vehicles make fewer full stops than baseline (same seed)', { timeout: 240000 }, () => {
    const run = (pen) => {
      const { engine } = makeSim(55, { penetrationRate: pen, demand: 500 });
      // Isolate the SPaT advisory from M4-03 platooning: tighter platoon
      // gaps add car-following stops that would mask the advisory effect.
      engine.world.platoon = false;
      engine.run(7200); // 6 sim-minutes
      const done = engine.world.completed;
      return {
        stops: done.reduce((s, v) => s + v.stops, 0),
        completed: done.length,
        violations: done.reduce((s, v) => s + v.signalViolations, 0),
      };
    };
    const base = run(0);
    const v2x = run(1.0);
    expect(base.completed).toBeGreaterThan(50);
    expect(v2x.stops).toBeLessThan(base.stops);
    // Advisory must not create red-light violations.
    expect(v2x.violations).toBeLessThanOrEqual(base.violations + 5);
  });
});

describe('M3-06 adaptive signal', () => {
  it('skips green early when served approaches have no reported demand', () => {
    const ctrl = createAdaptiveSignal({ plan: DEFAULT_PLAN });
    const net = buildNetwork();
    const stop = net.approaches.E.stopLine.from;
    const world = {
      time: 0,
      network: net,
      // Only an eastbound vehicle reports in — NS has zero demand.
      v2xReports: {
        1: { time: 0, payload: { approach: 'E', x: stop.x, y: stop.y, speed: 8 } },
      },
    };
    // Keep the report fresh while stepping; find when EW phase starts.
    let tEW = null;
    for (let i = 0; i < 800 && tEW === null; i++) {
      world.time = i * DT;
      world.v2xReports[1].time = world.time;
      ctrl.step(DT, world);
      if (ctrl.phaseId() === 'EW' && ctrl.getState().stage === 'green') tEW = world.time;
    }
    // Nominal NS green is 20 s + yellow/all-red; adaptive should skip to EW
    // shortly after minGreen (8 s).
    expect(tEW).not.toBeNull();
    expect(tEW).toBeLessThan(15);
  });

  it('runs collision-free with the V2X fleet for 6 sim-minutes', { timeout: 240000 }, () => {
    const signal = createAdaptiveSignal({ plan: DEFAULT_PLAN });
    const { engine } = (() => {
      const channel = createChannel();
      const e = createEngine({
        seed: 66,
        systems: [
          signalSystem(signal),
          createSpawnSystem({ penetrationRate: 1.0, ratePerApproachPerHour: 400 }),
          createV2xSystem(channel),
          vehicleSystem,
        ],
        network: buildNetwork(),
      });
      return { engine: e };
    })();
    let collisions = 0;
    for (let i = 0; i < 7200; i++) {
      engine.step();
      if (engine.world.tick % 20 === 0) collisions += detectCollisions(engine.world).length;
    }
    expect(collisions).toBe(0);
    expect(engine.world.signal.getState().adaptive).toBe(true);
    expect(engine.world.completed.length).toBeGreaterThan(50);
  });
});

describe('M3-07 policy swap interface', () => {
  it('exposes baseline, v2x, and v2x-adaptive policies', () => {
    expect(policyConfig('baseline').penetrationRate).toBe(0);
    expect(policyConfig('baseline').v2x).toBe(false);
    expect(policyConfig('v2x').penetrationRate).toBeGreaterThan(0);
    expect(policyConfig('v2x-adaptive').signal).toBe('adaptive');
    expect(() => policyConfig('nope')).toThrow();
  });

  it('every policy runs through the same engine code path', () => {
    for (const name of Object.keys(POLICIES)) {
      const p = policyConfig(name);
      const signal = createSignalForPolicy(name);
      const channel = createChannel();
      const systems = [
        signalSystem(signal),
        createSpawnSystem({ penetrationRate: p.penetrationRate, ratePerApproachPerHour: 300 }),
        p.v2x ? createV2xSystem(channel) : null,
        vehicleSystem,
      ].filter(Boolean);
      const engine = createEngine({ seed: 5, systems, network: buildNetwork() });
      engine.run(1000);
      expect(engine.world.signal).toBeTruthy();
      expect(engine.world.vehicles.length + engine.world.completed.length).toBeGreaterThan(0);
    }
  });
});

describe('M3-08 network stats', () => {
  it('reports sent/delivered/dropped/latency/bytes per run', () => {
    const { engine } = makeSim(88, { penetrationRate: 1.0, demand: 400 });
    engine.run(4000);
    const s = v2xNetworkStats(engine.world);
    expect(s.v2xMessagesSent).toBeGreaterThan(0);
    expect(s.v2xDelivered).toBeGreaterThan(0);
    expect(s.v2xDropped).toBeGreaterThanOrEqual(0);
    expect(s.v2xDelivered + s.v2xDropped).toBeLessThanOrEqual(s.v2xReceptions);
    // latency = 0.1 + U[0,0.05] plus up to one tick of delivery quantization.
    expect(s.v2xMeanLatencyMs).toBeGreaterThan(90);
    expect(s.v2xMeanLatencyMs).toBeLessThan(250);
    expect(s.v2xBytesSent).toBeGreaterThan(1000);
  });
});
