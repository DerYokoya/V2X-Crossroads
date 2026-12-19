// Live run sessions for the browser app (M6-03).
//
// A session is one engine built from the SAME system list the batch
// experiments use (policy/buildSystems.js). The app runs a pair in lockstep:
//   live  the V2X run the person watches
//   base  a shadow baseline run on the same seed and demand
// Because both arms share a seed they see identical traffic, so the HUD
// deltas are real same-seed, same-sim-time comparisons (plan section 7),
// not made-up numbers.
//
// Lives outside the headless folders because it is app glue (it attaches the
// UI-only message trace and conflict highlights), but it contains no clock,
// no DOM and no RNG, so it also runs in Node for tests.

import { createEngine } from './sim/engine.js';
import { buildNetwork } from './sim/network.js';
import { buildSystems } from './policy/buildSystems.js';
import { createTrace } from './v2x/trace.js';

/** How long (sim seconds) a vehicle stays highlighted after a conflict event. */
export const CONFLICT_FLASH_SECONDS = 2;

export function createSession({
  seed,
  policy = 'v2x',
  penetrationRate,
  demand,
  trace = false,
  channel,
} = {}) {
  const flashUntil = new Map(); // vehicleId -> sim time the highlight expires

  const { systems, penetrationRate: pen } = buildSystems({
    policy,
    penetrationRate,
    demand,
    channel,
    // Called once per sim second with the collisions and TTC near-misses the
    // metrics already computed; we only remember which vehicles were involved.
    onConflictSample(world, collisions, nearMisses) {
      for (const ev of collisions) for (const id of ev.vehicles) flashUntil.set(id, world.time + CONFLICT_FLASH_SECONDS);
      for (const ev of nearMisses) for (const id of ev.vehicles) flashUntil.set(id, world.time + CONFLICT_FLASH_SECONDS);
    },
  });

  const engine = createEngine({ seed, systems, network: buildNetwork() });
  engine.world.platoon = true; // same default as the batch harness
  if (trace) engine.world.v2xTrace = createTrace();

  return {
    seed,
    policy,
    penetrationRate: pen,
    engine,
    world: engine.world,
    step() {
      engine.step();
    },
    /** Ids of vehicles currently flagged in a collision or near-miss. */
    conflictIds() {
      const now = engine.world.time;
      const out = new Set();
      for (const [id, until] of flashUntil) {
        if (until > now) out.add(id);
        else flashUntil.delete(id);
      }
      return out;
    },
  };
}

/**
 * A live V2X run and its shadow baseline, stepped together.
 * `pair.world` is the live world (what the renderer draws).
 */
export function createPair({ seed, policy = 'v2x', penetrationRate, demand, channel } = {}) {
  const live = createSession({ seed, policy, penetrationRate, demand, channel, trace: true });
  const base = createSession({ seed, policy: 'baseline', demand });
  return {
    live,
    base,
    get world() {
      return live.world;
    },
    step() {
      live.step();
      base.step();
    },
  };
}
