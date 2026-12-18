import { makeStreams } from './rng.js';

/**
 * The single mutable state container for a run. Systems mutate it; the
 * renderer and UI only read it.
 * `time` is always derived as tick * DT so it never accumulates float drift.
 */
export function createWorld(seed) {
  return {
    seed,
    tick: 0,
    time: 0,
    streams: makeStreams(seed),
    // Filled in by later issues: lanes (M1-04), vehicles (M1-05), signal (M1-07).
  };
}
