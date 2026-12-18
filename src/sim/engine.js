import { DT } from './config.js';
import { createWorld } from './world.js';

/**
 * Fixed-timestep engine (M1-03).
 *
 * `systems` is an ordered list of `(world, dt) => void`. Order is the
 * iteration order, so it must stay stable for determinism.
 * No wall-clock time and no Math.random() in here: the engine only counts ticks.
 */
export function createEngine({ seed, systems = [], network } = {}) {
  const world = createWorld(seed, network);
  const pipeline = Object.freeze([...systems]);

  const engine = {
    world,
    /** Advance exactly one tick of DT seconds. */
    step() {
      for (const system of pipeline) system(world, DT);
      world.tick += 1;
      world.time = world.tick * DT;
    },
    /** Advance `ticks` ticks (headless runs). */
    run(ticks) {
      for (let i = 0; i < ticks; i++) engine.step();
    },
  };

  // dt is read-only: nothing, including the render loop, can change it.
  Object.defineProperty(engine, 'dt', { value: DT, enumerable: true, writable: false });
  return Object.freeze(engine);
}
