import { createAccumulator } from './sim/accumulator.js';

/**
 * Render loop driver (M1-03). Lives outside /sim because it reads the clock.
 * Each frame it feeds elapsed real time into the accumulator and calls
 * `engine.step()` that many times. The sim dt is never touched.
 *
 * `raf` and `now` are injectable so the loop can be tested without a browser.
 */
export function startLoop({
  engine,
  onFrame = () => {},
  speed = 1,
  raf = (cb) => requestAnimationFrame(cb),
  caf = (id) => cancelAnimationFrame(id),
  now = () => performance.now(),
}) {
  const acc = createAccumulator();
  let last = null;
  let handle = null;
  let running = true;

  const frame = (t) => {
    if (!running) return;
    const nowMs = t ?? now();
    if (last !== null) {
      const steps = acc.add(((nowMs - last) / 1000) * speed);
      for (let i = 0; i < steps; i++) engine.step();
    }
    last = nowMs;
    onFrame(engine.world, acc.alpha);
    handle = raf(frame);
  };
  handle = raf(frame);

  return {
    stop() {
      running = false;
      if (handle !== null) caf(handle);
    },
  };
}
