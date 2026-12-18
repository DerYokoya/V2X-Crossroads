import { describe, it, expect } from 'vitest';
import { buildNetwork, getRoute } from '../sim/network.js';
import { createEngine } from '../sim/engine.js';
import { createSignalController, signalSystem, DEFAULT_PLAN } from '../sim/signal.js';
import { createSpawnSystem } from '../agents/spawn.js';
import { vehicleSystem } from '../agents/vehicle.js';
import { computeFlowMetrics, routeLength, freeFlowSeconds } from './flow.js';

const network = buildNetwork();
const route = getRoute(network, 'N-in-0', 'straight');
const freeFlow = routeLength(network, route) / 12; // v0 = 12 for a car

function fakeVehicle(over = {}) {
  return {
    approach: 'N',
    route,
    v0: 12,
    spawnTime: 0,
    exitTime: 100,
    stops: 0,
    idleTime: 0,
    signalViolations: 0,
    ...over,
  };
}

describe('flow metrics (M2-04)', () => {
  it('aggregates hand-calculated values', () => {
    const world = {
      network,
      time: 3600,
      completed: [
        fakeVehicle({ spawnTime: 0, exitTime: 100, stops: 2, idleTime: 30 }),
        fakeVehicle({ spawnTime: 200, exitTime: 260, stops: 0, idleTime: 10, approach: 'E' }),
      ],
    };
    const m = computeFlowMetrics(world);
    expect(m.completed).toBe(2);
    expect(m.throughputPerHour).toBeCloseTo(2, 6);
    expect(m.avgTravelSeconds).toBeCloseTo(80, 6);
    // delay = travel - freeFlow for each: (100-ff) + (60-ff) over 2
    expect(m.avgDelaySeconds).toBeCloseTo(80 - freeFlow, 6);
    expect(m.totalStops).toBe(2);
    expect(m.avgStopsPerVehicle).toBeCloseTo(1, 6);
    expect(m.totalIdleSeconds).toBe(40);
    expect(m.avgIdleSecondsPerVehicle).toBeCloseTo(20, 6);
    expect(m.idleShare).toBeCloseTo(40 / 160, 6);
    // Per-approach split.
    expect(m.byApproach.N.completed).toBe(1);
    expect(m.byApproach.E.completed).toBe(1);
    expect(m.byApproach.N.throughputPerHour).toBeCloseTo(1, 6);
  });

  it('excludes trips spawned during the warm-up period', () => {
    const world = {
      network,
      time: 3600,
      completed: [
        fakeVehicle({ spawnTime: 0, exitTime: 100 }), // before warmup: excluded
        fakeVehicle({ spawnTime: 200, exitTime: 260 }), // after warmup: counted
      ],
    };
    const m = computeFlowMetrics(world, { warmupSeconds: 150 });
    expect(m.completed).toBe(1);
    expect(m.observedSeconds).toBe(3450);
    expect(m.throughputPerHour).toBeCloseTo(3600 / 3450, 6);
    expect(m.avgTravelSeconds).toBeCloseTo(60, 6);
  });

  it('returns zeros for an empty run', () => {
    const m = computeFlowMetrics({ network, time: 600, completed: [] });
    expect(m.completed).toBe(0);
    expect(m.throughputPerHour).toBe(0);
    expect(m.avgDelaySeconds).toBe(0);
    expect(m.idleShare).toBe(0);
  });

  it('freeFlowSeconds equals route length over desired speed', () => {
    const v = fakeVehicle();
    expect(freeFlowSeconds(network, v)).toBeCloseTo(routeLength(network, route) / 12, 9);
  });

  it('works on a real engine run: spawn/exit times recorded, metrics sane', () => {
    const signal = createSignalController({ plan: DEFAULT_PLAN });
    const engine = createEngine({
      seed: 11,
      systems: [
        signalSystem(signal),
        createSpawnSystem({ ratePerApproachPerHour: 720 }),
        vehicleSystem,
      ],
    });
    engine.run(3600); // 180 s
    const done = engine.world.completed;
    expect(done.length).toBeGreaterThan(0);
    for (const v of done.slice(0, 20)) {
      expect(v.spawnTime).toBeLessThan(v.exitTime);
      expect(v.stops).toBeGreaterThanOrEqual(0);
    }
    const m = computeFlowMetrics(engine.world, { warmupSeconds: 30 });
    expect(m.completed).toBeGreaterThan(0);
    expect(m.throughputPerHour).toBeGreaterThan(0);
    expect(m.avgDelaySeconds).toBeGreaterThan(0);
    expect(m.avgIdleSecondsPerVehicle).toBeGreaterThanOrEqual(0);
    expect(Object.keys(m.byApproach).length).toBeGreaterThan(0);
  });
});
