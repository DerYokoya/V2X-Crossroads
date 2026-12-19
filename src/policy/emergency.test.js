import { describe, it, expect } from 'vitest';
import { createEngine } from '../sim/engine.js';
import { createSignalController, signalSystem, DEFAULT_PLAN } from '../sim/signal.js';
import { createSpawnSystem } from '../agents/spawn.js';
import { vehicleSystem, vehiclePose, createVehicle, vehicleRoute } from '../agents/vehicle.js';
import { createChannel } from '../v2x/channel.js';
import { createV2xSystem } from '../v2x/v2v.js';
import { createPRM } from '../v2x/messages.js';
import { createAdaptiveSignal } from './adaptiveSignal.js';
import { computeFlowMetrics } from '../metrics/flow.js';
import { buildNetwork } from '../sim/network.js';
import { DT } from '../sim/config.js';

function makeSim(seed, { signal, penetrationRate = 1.0, emergencyRate = 60, demand = 300 } = {}) {
  const sig = signal ?? createSignalController({ plan: DEFAULT_PLAN });
  const channel = createChannel();
  const engine = createEngine({
    seed,
    systems: [
      signalSystem(sig),
      createSpawnSystem({
        penetrationRate,
        ratePerApproachPerHour: demand,
        emergencyRatePerApproachPerHour: emergencyRate,
      }),
      createV2xSystem(channel),
      vehicleSystem,
    ],
    network: buildNetwork(),
  });
  return { engine, channel, signal: sig };
}

describe('M4-01 emergency vehicle priority', () => {
  it('emergency vehicles spawn equipped and always radio-equipped', { timeout: 30000 }, () => {
    const { engine } = makeSim(3, { penetrationRate: 0, emergencyRate: 120 });
    engine.run(7200); // 6 sim-minutes at 120/h/approach -> ~24 expected
    const em = engine.world.completed.concat(engine.world.vehicles).filter((v) => v.emergency);
    expect(em.length).toBeGreaterThan(3);
    for (const v of em) {
      expect(v.type).toBe('emergency');
      expect(v.equipped).toBe(true); // even at 0% fleet penetration
    }
  });

  it('emergency vehicles broadcast PRM priority requests', { timeout: 30000 }, () => {
    const { engine } = makeSim(3, { penetrationRate: 1.0, emergencyRate: 120 });
    engine.run(3600);
    const em = engine.world.vehicles.find((v) => v.emergency) ??
      engine.world.completed.find((v) => v.emergency);
    expect(em).toBeTruthy();
    const msg = createPRM(engine.world, em);
    expect(msg.type).toBe('PRM');
    expect(msg.sender).toBe(em.id);
    expect(msg.payload.approach).toBe(em.approach);
    expect(msg.payload.movementId).toBe(em.movementId);
    expect(engine.world.v2xStats.bytesSent).toBeGreaterThan(0);
  });

  it('adaptive signal preempts green for a reported emergency', () => {
    const ctrl = createAdaptiveSignal({ plan: DEFAULT_PLAN });
    const net = buildNetwork();
    const stop = net.approaches.E.stopLine.from;
    const world = {
      time: 0,
      network: net,
      v2xReports: {
        9: {
          type: 'PRM',
          time: 0,
          payload: { approach: 'E', x: stop.x, y: stop.y, speed: 12 },
        },
      },
    };
    // NS green is nominal 20 s; with an E-bound emergency reported, green
    // should end shortly after preemptMinGreen (4 s).
    let tEW = null;
    for (let i = 0; i < 800 && tEW === null; i++) {
      world.time = i * DT;
      world.v2xReports[9].time = world.time;
      ctrl.step(DT, world);
      if (ctrl.phaseId() === 'EW' && ctrl.getState().stage === 'green') tEW = world.time;
    }
    expect(tEW).not.toBeNull();
    expect(tEW).toBeLessThan(15); // vs ~24 s without preemption
  });

  it('equipped vehicles yield earlier to emergency BSMs', () => {
    const { engine, channel } = makeSim(8, { penetrationRate: 1.0, emergencyRate: 0 });
    engine.run(400);
    const v = engine.world.vehicles.find((x) => x.equipped && x.v > 3);
    expect(v).toBeTruthy();
    // Pick a movement id that genuinely conflicts with v's, so the warning
    // passes the conflict-pair filter.
    const conflictIds = [...(engine.world.conflicts.get(v.movementId) ?? [])].filter(
      (z) => engine.world.network.movements[z],
    );
    expect(conflictIds.length).toBeGreaterThan(0);
    const p = vehiclePose(engine.world.network, v);
    // Phantom emergency 8 m behind, +8 m/s -> TTC 1.0 s: inside yieldTtc
    // (1.2) but outside the normal 0.6 s brake threshold.
    channel.pending.push({
      deliverAt: engine.world.time,
      to: v.id,
      msg: {
        type: 'BSM', sender: 999999, time: engine.world.time,
        payload: {
          x: p.x - 8 * Math.cos(p.heading),
          y: p.y - 8 * Math.sin(p.heading),
          heading: p.heading,
          speed: v.v + 8, accel: 0, length: 8, width: 2.4, type: 'emergency',
          approach: 'X', movementType: 'straight', movementId: conflictIds[0],
          emergency: true,
        },
      },
    });
    engine.step();
    expect(v.v2xAlert?.emergency).toBe(true);
    for (let i = 0; i < 6; i++) engine.step(); // 0.3 s > 0.2 s persistence
    expect(v.a).toBeLessThanOrEqual(-3 + 1e-9);
  });

  it('adaptive signal + V2X gets an emergency vehicle through faster', { timeout: 60000 }, () => {
    // Deterministic scenario: no spawn system, one emergency vehicle placed
    // mid-approach on E (the second-served phase). Fixed time makes it wait
    // out the rest of NS green; the adaptive controller preempts once the
    // PRM/BSM report arrives. Measure seconds until it enters the junction.
    const run = (signal, penetrationRate) => {
      const engine = createEngine({
        seed: 5,
        systems: [
          signalSystem(signal),
          createSpawnSystem({
            penetrationRate,
            ratePerApproachPerHour: 0,
            emergencyRatePerApproachPerHour: 0,
          }),
          createV2xSystem(createChannel()),
          vehicleSystem,
        ],
        network: buildNetwork(),
      });
      const net = engine.world.network;
      const v = createVehicle({
        id: 1,
        approach: 'E',
        type: 'emergency',
        route: vehicleRoute(net, 'E-in-0', 'straight'),
        movementType: 'straight',
        emergency: true,
        equipped: true,
      });
      v.seg = 0;
      v.s = 100;
      v.v = 10;
      engine.world.vehicles.push(v);
      engine.world.vehicleSeq = 2;
      let tEnter = null;
      for (let i = 0; i < 4000 && tEnter === null; i++) {
        engine.step();
        if (v.seg > 0) tEnter = engine.world.time;
      }
      return { tEnter, engine };
    };

    const fixed = run(createSignalController({ plan: DEFAULT_PLAN }), 0);
    const adaptive = run(createAdaptiveSignal({ plan: DEFAULT_PLAN }), 1.0);
    expect(fixed.tEnter).not.toBeNull();
    expect(adaptive.tEnter).not.toBeNull();
    // Preemption + demand-aware skipping should save a substantial wait.
    expect(adaptive.tEnter).toBeLessThan(fixed.tEnter - 5);
    // Emergency delay is measured by the flow metrics (M4-01 AC).
    const m = computeFlowMetrics(adaptive.engine.world, { warmupSeconds: 0 });
    expect(m.emergency).toBeDefined();
  });
});
