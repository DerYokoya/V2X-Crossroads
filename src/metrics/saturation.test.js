import { describe, it, expect } from 'vitest';
import { createEngine } from '../sim/engine.js';
import { createSignalController, signalSystem, DEFAULT_PLAN } from '../sim/signal.js';
import { createSpawnSystem } from '../agents/spawn.js';
import { vehicleSystem } from '../agents/vehicle.js';
import { vehiclesCollide } from './conflicts.js';
import { dischargeByMovement } from './flow.js';

// M2-07 sanity validation: under heavy oversaturation the junction must keep
// discharging (no deadlock), per-movement flows must stay in a sane band,
// and no collisions may occur. The absolute capacity is intentionally NOT
// asserted against real-world saturation flow — the v0 whole-path conflict
// model is conservative by design (see docs/baseline.md).

function checkCollisions(world) {
  const hits = [];
  const n = world.vehicles.length;
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (vehiclesCollide(world.network, world.vehicles[i], world.vehicles[j])) {
        hits.push([world.vehicles[i].id, world.vehicles[j].id]);
      }
    }
  }
  return hits;
}

describe('baseline saturation sanity (M2-07)', () => {
  it('oversaturated junction keeps discharging without collisions', () => {
    const signal = createSignalController({ plan: DEFAULT_PLAN });
    const engine = createEngine({
      seed: 42,
      systems: [
        signalSystem(signal),
        createSpawnSystem({ ratePerApproachPerHour: 800 }), // 3200/h demand
        vehicleSystem,
      ],
    });
    const collisions = [];
    const WARMUP_TICKS = 36000; // 1800 s
    const TOTAL_TICKS = 108000; // 5400 s = 1.5 h
    for (let t = 0; t < TOTAL_TICKS; t++) {
      engine.step();
      if (t > WARMUP_TICKS && t % 25 === 0) {
        const hits = checkCollisions(engine.world);
        if (hits.length) collisions.push({ tick: engine.world.tick, hits });
      }
    }

    const discharge = dischargeByMovement(engine.world, { warmupSeconds: 1800 });
    const flows = Object.values(discharge);
    const totalPerHour = flows.reduce((a, b) => a + b, 0);

    // Sanity band: catches deadlock (~0) and unphysical chaos (>> capacity).
    expect(totalPerHour).toBeGreaterThan(300);
    expect(totalPerHour).toBeLessThan(4000);
    // Every observed movement discharges at a non-negative, non-absurd rate.
    for (const f of flows) {
      expect(f).toBeGreaterThanOrEqual(0);
      expect(f).toBeLessThan(2500);
    }
    // Under heavy oversaturation the conservative conflict model starves some
    // movements (documented in docs/baseline.md), but the junction must keep
    // serving a substantial subset — not deadlock to a handful.
    expect(flows.length).toBeGreaterThanOrEqual(6);
    expect(collisions).toEqual([]);
  }, 120000);
});
