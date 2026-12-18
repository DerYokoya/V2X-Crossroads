import { describe, it, expect } from 'vitest';
import { createEngine } from './engine.js';
import { createSignalController, signalSystem, DEFAULT_PLAN } from './signal.js';
import { createSpawnSystem } from '../agents/spawn.js';
import { vehicleSystem } from '../agents/vehicle.js';

// FNV-1a 32-bit hash over a canonical serialization of world state.
function fnv1a(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/**
 * Canonical world-state snapshot for hashing. Covers everything that can
 * affect future evolution: tick/time, all three RNG stream positions, signal
 * state, spawn clocks, and every vehicle's full dynamic state.
 */
export function worldStateHash(world) {
  const vehicles = world.vehicles
    .map((v) =>
      [
        v.id,
        v.seg,
        v.s,
        v.v,
        v.a,
        v.route.join('|'),
        v.stopped ? 1 : 0,
        v.idleTime,
        v.stops,
      ].join(','),
    )
    .sort()
    .join(';');
  const streams = ['demand', 'behavior', 'network'].map((k) => world.streams[k].getState());
  const spawn = Object.entries(world.spawnState ?? {})
    .map(([k, s]) => `${k}:${s.nextAt}`)
    .sort()
    .join(';');
  const signal = world.signal ? JSON.stringify(world.signal.getState()) : 'none';
  return fnv1a(
    JSON.stringify({ tick: world.tick, time: world.time, streams, spawn, signal, vehicles }),
  );
}

function makeSim(seed) {
  const signal = createSignalController({ plan: DEFAULT_PLAN });
  return createEngine({
    seed,
    systems: [signalSystem(signal), createSpawnSystem(), vehicleSystem],
  });
}

describe('determinism (M1-10)', () => {
  it('same seed produces identical world-state hashes at ticks 100, 1000, 10000', () => {
    const a = makeSim(1234);
    const b = makeSim(1234);
    const checkpoints = [100, 1000, 10000];
    const hashesA = [];
    const hashesB = [];
    let next = 0;
    while (next < checkpoints.length) {
      a.step();
      b.step();
      if (a.world.tick === checkpoints[next]) {
        hashesA.push(worldStateHash(a.world));
        hashesB.push(worldStateHash(b.world));
        next++;
      }
    }
    expect(hashesA).toEqual(hashesB);
    // Sanity: the hash actually changes over time (not a constant).
    expect(new Set(hashesA).size).toBe(hashesA.length);
  });

  it('different seeds diverge', () => {
    const a = makeSim(1);
    const b = makeSim(2);
    a.run(2000);
    b.run(2000);
    expect(worldStateHash(a.world)).not.toBe(worldStateHash(b.world));
  });
});
