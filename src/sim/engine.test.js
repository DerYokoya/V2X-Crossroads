import { describe, it, expect } from 'vitest';
import { createEngine } from './engine.js';
import { createAccumulator } from './accumulator.js';
import { DT } from './config.js';
import { startLoop } from '../loop.js';

describe('fixed timestep engine (M1-03)', () => {
  it('DT is 0.05 s', () => {
    expect(DT).toBe(0.05);
  });

  it('step() advances exactly one tick of 0.05 s', () => {
    const e = createEngine({ seed: 1 });
    expect(e.world.tick).toBe(0);
    expect(e.world.time).toBe(0);
    e.step();
    expect(e.world.tick).toBe(1);
    expect(e.world.time).toBe(0.05);
    e.step();
    expect(e.world.tick).toBe(2);
    expect(e.world.time).toBe(2 * 0.05);
  });

  it('passes the fixed dt to every system, in order', () => {
    const calls = [];
    const e = createEngine({
      seed: 1,
      systems: [(w, dt) => calls.push(['a', dt, w.tick]), (w, dt) => calls.push(['b', dt, w.tick])],
    });
    e.run(2);
    expect(calls).toEqual([
      ['a', 0.05, 0],
      ['b', 0.05, 0],
      ['a', 0.05, 1],
      ['b', 0.05, 1],
    ]);
  });

  it('dt cannot be changed', () => {
    const e = createEngine({ seed: 1 });
    expect(e.dt).toBe(0.05);
    expect(() => {
      e.dt = 0.1;
    }).toThrow();
    expect(e.dt).toBe(0.05);
  });

  it('completes a headless run of 10,000 ticks in Node', () => {
    const e = createEngine({ seed: 1 });
    e.run(10000);
    expect(e.world.tick).toBe(10000);
    expect(e.world.time).toBeCloseTo(500, 9);
  });

  it('same seed and systems give identical state (including RNG position)', () => {
    const make = () =>
      createEngine({
        seed: 77,
        systems: [(w) => w.streams.demand.next(), (w) => w.streams.behavior.next()],
      });
    const a = make();
    const b = make();
    a.run(1000);
    b.run(1000);
    expect(a.world.tick).toBe(b.world.tick);
    expect(a.world.streams.demand.getState()).toBe(b.world.streams.demand.getState());
    expect(a.world.streams.behavior.getState()).toBe(b.world.streams.behavior.getState());
  });
});

describe('accumulator', () => {
  it('turns frame time into whole steps and keeps the remainder', () => {
    const acc = createAccumulator();
    expect(acc.add(0.016)).toBe(0); // 16 ms total, under one 50 ms step
    expect(acc.add(0.016)).toBe(0); // 32 ms
    expect(acc.add(0.016)).toBe(0); // 48 ms
    expect(acc.add(0.016)).toBe(1); // 64 ms -> one step, 14 ms carried over
    expect(acc.alpha).toBeCloseTo(0.014 / 0.05, 6);
  });

  it('total steps match elapsed time regardless of frame size', () => {
    for (const frame of [1 / 144, 1 / 60, 1 / 30, 0.1]) {
      const acc = createAccumulator();
      let steps = 0;
      const frames = Math.round(10 / frame);
      for (let i = 0; i < frames; i++) steps += acc.add(frame);
      // 10 s of real time is about 200 steps, within one frame of rounding.
      expect(Math.abs(steps - 200)).toBeLessThanOrEqual(2);
    }
  });

  it('clamps long stalls so a hidden tab cannot cause a huge burst', () => {
    const acc = createAccumulator({ maxFrameSeconds: 0.25 });
    expect(acc.add(60)).toBe(5); // 0.25 s / 0.05 s
  });

  it('ignores negative elapsed time', () => {
    const acc = createAccumulator();
    expect(acc.add(-1)).toBe(0);
  });

  it('exposes a leftover fraction in [0, 1)', () => {
    const acc = createAccumulator();
    acc.add(0.075);
    expect(acc.alpha).toBeGreaterThanOrEqual(0);
    expect(acc.alpha).toBeLessThan(1);
    expect(acc.alpha).toBeCloseTo(0.5, 6);
  });
});

describe('render loop (M1-03)', () => {
  // Fake requestAnimationFrame we can drive by hand.
  function fakeRaf() {
    let cb = null;
    return {
      raf: (fn) => {
        cb = fn;
        return 1;
      },
      caf: () => {
        cb = null;
      },
      tick: (t) => cb && cb(t),
      get pending() {
        return cb !== null;
      },
    };
  }

  it('steps the engine by accumulated real time and never changes dt', () => {
    const e = createEngine({ seed: 5 });
    const f = fakeRaf();
    startLoop({ engine: e, raf: f.raf, caf: f.caf, now: () => 0 });
    f.tick(0); // first frame only sets the clock
    for (let i = 1; i <= 60; i++) f.tick(i * (1000 / 60)); // 1 s at 60 fps
    expect(Math.abs(e.world.tick - 20)).toBeLessThanOrEqual(1);
    expect(e.dt).toBe(0.05);
  });

  it('gives the same tick count at 144 fps and 30 fps', () => {
    const run = (fps) => {
      const e = createEngine({ seed: 5 });
      const f = fakeRaf();
      startLoop({ engine: e, raf: f.raf, caf: f.caf, now: () => 0 });
      f.tick(0);
      for (let i = 1; i <= fps * 5; i++) f.tick(i * (1000 / fps));
      return e.world.tick;
    };
    expect(Math.abs(run(144) - run(30))).toBeLessThanOrEqual(2);
    expect(Math.abs(run(144) - 100)).toBeLessThanOrEqual(2);
  });

  it('stop() ends the loop', () => {
    const e = createEngine({ seed: 5 });
    const f = fakeRaf();
    const loop = startLoop({ engine: e, raf: f.raf, caf: f.caf, now: () => 0 });
    f.tick(0);
    loop.stop();
    expect(f.pending).toBe(false);
  });
});
