import { createEngine } from './sim/engine.js';
import { startLoop } from './loop.js';

// Placeholder entry point until the Three.js renderer lands (M1-09).
const params = new URLSearchParams(window.location.search);
const seed = Number.parseInt(params.get('seed') ?? '1', 10) || 1;

const engine = createEngine({ seed });
const status = document.getElementById('status');

startLoop({
  engine,
  onFrame(world) {
    status.textContent =
      `seed  ${world.seed}\n` +
      `tick  ${world.tick}\n` +
      `time  ${world.time.toFixed(2)} s   (dt = ${engine.dt} s)`;
  },
});
