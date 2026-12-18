import { createEngine } from './sim/engine.js';
import { createSignalController, signalSystem, DEFAULT_PLAN } from './sim/signal.js';
import { createSpawnSystem } from './agents/spawn.js';
import { vehicleSystem } from './agents/vehicle.js';
import { startLoop } from './loop.js';
import { createRenderer } from './render/renderer.js';

const params = new URLSearchParams(window.location.search);
const seed = Number.parseInt(params.get('seed') ?? '1', 10) || 1;

const signal = createSignalController({ plan: DEFAULT_PLAN });
const engine = createEngine({
  seed,
  systems: [signalSystem(signal), createSpawnSystem(), vehicleSystem],
});

const renderer = createRenderer({ world: engine.world, canvas: document.getElementById('scene') });
const hud = document.getElementById('hud');

startLoop({
  engine,
  // Sim runs at 1x; bump ?speed=N to fast-forward.
  speed: Number.parseFloat(params.get('speed') ?? '1') || 1,
  onFrame(world) {
    renderer.render();
    hud.innerHTML =
      `<b>V2X Crossroads</b>\n` +
      `seed ${world.seed}   tick ${world.tick}\n` +
      `time ${world.time.toFixed(1)} s   vehicles ${world.vehicles.length}\n` +
      `phase ${world.signal?.phaseId() ?? '-'} (${world.signal?.getState().stage ?? '-'})`;
  },
});
