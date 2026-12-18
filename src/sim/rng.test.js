import { describe, it, expect } from 'vitest';
import { makeStreams, createRng, deriveSeed, STREAM_NAMES } from './rng.js';

const take = (rng, n) => Array.from({ length: n }, () => rng.next());

describe('makeStreams (M1-02)', () => {
  it('exposes demand, behavior and network streams', () => {
    const s = makeStreams(42);
    expect(Object.keys(s).sort()).toEqual([...STREAM_NAMES].sort());
    for (const name of STREAM_NAMES) expect(typeof s[name].next).toBe('function');
  });

  it('same seed gives the same sequence on every stream', () => {
    const a = makeStreams(12345);
    const b = makeStreams(12345);
    for (const name of STREAM_NAMES) {
      expect(take(a[name], 1000)).toEqual(take(b[name], 1000));
    }
  });

  it('different seeds give different sequences', () => {
    const a = makeStreams(1);
    const b = makeStreams(2);
    for (const name of STREAM_NAMES) {
      expect(take(a[name], 10)).not.toEqual(take(b[name], 10));
    }
  });

  it('streams within one seed are different from each other', () => {
    const s = makeStreams(7);
    const d = take(s.demand, 10);
    const b = take(s.behavior, 10);
    const n = take(s.network, 10);
    expect(d).not.toEqual(b);
    expect(d).not.toEqual(n);
    expect(b).not.toEqual(n);
  });

  it('consuming one stream never changes another', () => {
    const untouched = makeStreams(99);
    const busy = makeStreams(99);
    take(busy.network, 5000); // heavy V2X channel use
    take(busy.behavior, 123);
    expect(take(busy.demand, 100)).toEqual(take(untouched.demand, 100));
    const ref = makeStreams(99);
    take(ref.behavior, 123);
    expect(take(busy.behavior, 50)).toEqual(take(ref.behavior, 50));
  });

  it('is pinned to known values (guards against accidental algorithm changes)', () => {
    const s = makeStreams(1);
    expect(take(s.demand, 3)).toEqual([0.8932477787602693, 0.007310803281143308, 0.14975962112657726]);
    expect(s.behavior.next()).toBe(0.3185093984939158);
    expect(s.network.next()).toBe(0.6726959412917495);
  });

  it('rejects invalid seeds', () => {
    for (const bad of [-1, 1.5, NaN, Infinity, 2 ** 32, '5', undefined]) {
      expect(() => makeStreams(bad)).toThrow(RangeError);
    }
    expect(() => makeStreams(0)).not.toThrow();
    expect(() => makeStreams(2 ** 32 - 1)).not.toThrow();
  });

  it('deriveSeed is deterministic and name-dependent', () => {
    expect(deriveSeed(5, 'demand')).toBe(deriveSeed(5, 'demand'));
    expect(deriveSeed(5, 'demand')).not.toBe(deriveSeed(5, 'network'));
  });
});

describe('createRng helpers', () => {
  it('next() stays in [0, 1) with mean near 0.5', () => {
    const r = createRng(deriveSeed(3, 'demand'));
    let sum = 0;
    const n = 100000;
    for (let i = 0; i < n; i++) {
      const v = r.next();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
      sum += v;
    }
    expect(sum / n).toBeCloseTo(0.5, 2);
  });

  it('int() is inclusive on both ends and hits every value', () => {
    const r = createRng(deriveSeed(3, 'behavior'));
    const seen = new Set();
    for (let i = 0; i < 2000; i++) seen.add(r.int(2, 6));
    expect([...seen].sort()).toEqual([2, 3, 4, 5, 6]);
  });

  it('uniform() respects its bounds', () => {
    const r = createRng(deriveSeed(3, 'behavior'));
    for (let i = 0; i < 5000; i++) {
      const v = r.uniform(0.8, 1.5);
      expect(v).toBeGreaterThanOrEqual(0.8);
      expect(v).toBeLessThan(1.5);
    }
  });

  it('exponential() has the requested mean (Poisson inter-arrivals)', () => {
    const r = createRng(deriveSeed(3, 'demand'));
    const n = 100000;
    let sum = 0;
    for (let i = 0; i < n; i++) sum += r.exponential(4);
    expect(sum / n).toBeCloseTo(4, 1);
  });

  it('normal() has the requested mean and sd', () => {
    const r = createRng(deriveSeed(3, 'behavior'));
    const n = 100000;
    const xs = Array.from({ length: n }, () => r.normal(1.2, 0.2));
    const mean = xs.reduce((a, b) => a + b, 0) / n;
    const sd = Math.sqrt(xs.reduce((a, b) => a + (b - mean) ** 2, 0) / n);
    expect(mean).toBeCloseTo(1.2, 2);
    expect(sd).toBeCloseTo(0.2, 2);
  });

  it('chance() matches its probability', () => {
    const r = createRng(deriveSeed(3, 'network'));
    const n = 100000;
    let hits = 0;
    for (let i = 0; i < n; i++) if (r.chance(0.1)) hits++;
    expect(hits / n).toBeCloseTo(0.1, 2);
  });

  it('getState/setState replays the sequence', () => {
    const r = createRng(deriveSeed(8, 'demand'));
    take(r, 10);
    const saved = r.getState();
    const first = take(r, 20);
    r.setState(saved);
    expect(take(r, 20)).toEqual(first);
  });
});
