// Seeded random number generation (M1-02).
//
// One master seed produces three independent streams so that changing V2X
// settings (which consume `network` draws) can never change the traffic
// (`demand`) or the drivers (`behavior`).

export const STREAM_NAMES = Object.freeze(['demand', 'behavior', 'network']);

const TWO_POW_32 = 4294967296;

// FNV-1a, 32-bit.
function hashString(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

// MurmurHash3 32-bit finalizer. A bijection on uint32, so it spreads nearby
// seeds (1, 2, 3, ...) into unrelated stream states.
function mix32(x) {
  x ^= x >>> 16;
  x = Math.imul(x, 0x85ebca6b);
  x ^= x >>> 13;
  x = Math.imul(x, 0xc2b2ae35);
  x ^= x >>> 16;
  return x >>> 0;
}

function assertSeed(seed) {
  if (!Number.isInteger(seed) || seed < 0 || seed >= TWO_POW_32) {
    throw new RangeError(`seed must be an integer in [0, 2^32), got ${seed}`);
  }
}

/** Derive the 32-bit state for a named stream from the master seed. */
export function deriveSeed(seed, name) {
  assertSeed(seed);
  return mix32((seed ^ mix32(hashString(name))) >>> 0);
}

/**
 * Create one PRNG (mulberry32) from a uint32 state.
 * Every method is a pure function of the stream state, so call order is the
 * only thing that determines output.
 */
export function createRng(state32) {
  assertSeed(state32);
  let a = state32 >>> 0;

  const next = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / TWO_POW_32; // [0, 1)
  };

  return {
    /** Uniform float in [0, 1). */
    next,
    /** Uniform float in [min, max). */
    uniform(min, max) {
      return min + (max - min) * next();
    },
    /** Uniform integer in [min, max], both inclusive. */
    int(min, max) {
      return min + Math.floor(next() * (max - min + 1));
    },
    /** True with probability p. Always consumes exactly one draw. */
    chance(p) {
      return next() < p;
    },
    /** Exponential with the given mean (e.g. Poisson inter-arrival times). */
    exponential(mean) {
      return -mean * Math.log(1 - next()); // 1 - u is in (0, 1], never log(0)
    },
    /** Normal via Box-Muller. Always consumes exactly two draws. */
    normal(mean = 0, sd = 1) {
      const u1 = 1 - next();
      const u2 = next();
      return mean + sd * Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
    },
    /** Snapshot of the stream position (for state hashing and tests). */
    getState() {
      return a >>> 0;
    },
    setState(s) {
      a = s | 0;
    },
  };
}

/**
 * Build the three independent streams for a run.
 * @param {number} seed integer in [0, 2^32)
 * @returns {{demand: object, behavior: object, network: object}}
 */
export function makeStreams(seed) {
  assertSeed(seed);
  const streams = {};
  for (const name of STREAM_NAMES) {
    streams[name] = createRng(deriveSeed(seed, name));
  }
  return Object.freeze(streams);
}
