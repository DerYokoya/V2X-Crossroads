import { DT } from './config.js';

/**
 * Converts variable render-frame durations into a whole number of fixed
 * simulation steps (M1-03). It is pure: the caller passes the elapsed time in,
 * so this file never reads a clock.
 *
 * The frame time is clamped to `maxFrameSeconds` so a stalled tab cannot cause
 * a huge catch-up burst (the "spiral of death").
 */
export function createAccumulator({ dt = DT, maxFrameSeconds = 0.25 } = {}) {
  let carry = 0;
  return {
    /** Add elapsed seconds; returns how many fixed steps to run now. */
    add(frameSeconds) {
      carry += Math.min(Math.max(frameSeconds, 0), maxFrameSeconds);
      const steps = Math.floor(carry / dt + 1e-9);
      carry -= steps * dt;
      if (carry < 0) carry = 0;
      return steps;
    },
    /** Fraction of a step left over, in [0, 1). For render interpolation. */
    get alpha() {
      return carry / dt;
    },
    reset() {
      carry = 0;
    },
  };
}
