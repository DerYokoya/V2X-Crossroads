import { createPair } from './session.js';
import { startLoop } from './loop.js';
import { createRenderer } from './render/renderer.js';
import { BLOOM_DEFAULTS } from './render/postfx.js';
import { createArcLayer } from './render/arcLayer.js';
import { createCameraRig } from './render/cameraRig.js';
import { vehiclePose } from './agents/vehicle.js';
import { createHud } from './ui/hud.js';
import { createResultsPanel } from './ui/results.js';
import { bindControls } from './ui/controls.js';
import { hudView, followView } from './ui/hudModel.js';
import { V2X, DEMAND, TICKS_PER_SECOND } from './sim/config.js';

// URL parameters (all optional):
//   seed=N      run seed (default 1)
//   speed=N     sim speed multiplier (default 1)
//   pen=N       initial V2X adoption in percent, 0-100 (default 50)
//   demand=N    vehicles/hour/approach (default 200); try 600 to stress the renderer
//   policy=...  v2x (default) | v2x-adaptive
//   warmup=N    pre-run N sim seconds (headless, instant) so the road starts busy;
//               applies to every restart too. Handy for screenshots and video.
//   bloom=X     bloom strength, 0 turns bloom off (default 0.9)
//   pr=X        device-pixel-ratio cap (default 1.5)
//   links=0     start with message link arcs hidden (L toggles)
//   split=1     start side by side: baseline | V2X (V toggles)
//   shadows=0   turn blob shadows off (a weak GPU may prefer it)
const params = new URLSearchParams(window.location.search);
const num = (key, fallback) => {
  const v = Number.parseFloat(params.get(key) ?? '');
  return Number.isFinite(v) ? v : fallback;
};

const seed = Math.trunc(num('seed', 1)) || 1;
const speed = num('speed', 1) || 1;
const demand = num('demand', DEMAND.ratePerApproachPerHour);
const policy = params.get('policy') === 'v2x-adaptive' ? 'v2x-adaptive' : 'v2x';
const warmupSeconds = Math.max(0, num('warmup', 0));
const initialPenetration = Math.min(1, Math.max(0, num('pen', V2X.penetrationRate * 100) / 100));
const initialBloom = Math.max(0, num('bloom', BLOOM_DEFAULTS.strength));
const pixelRatioCap = num('pr', 1.5);
const shadows = params.get('shadows') !== '0';

// A live V2X run plus a shadow baseline on the same seed, stepped in lockstep.
const makePair = (penetrationRate) => {
  const p = createPair({ seed, policy, penetrationRate, demand });
  for (let i = 0; i < warmupSeconds * TICKS_PER_SECOND; i++) p.step();
  return p;
};
let pair = makePair(initialPenetration);

const canvasLive = document.getElementById('scene');
const canvasBase = document.getElementById('scene-b');

const renderer = createRenderer({
  world: pair.world,
  canvas: canvasLive,
  bloom: { strength: initialBloom },
  pixelRatioCap,
  shadows,
});
let rendererBase = null; // created the first time side-by-side is switched on
const arcs = createArcLayer({ scene: renderer.scene });

let linksOn = params.get('links') !== '0';
let splitOn = false;

// ---- camera rig and controls (M6-05) ----
const rig = createCameraRig({
  camera: renderer.camera,
  applyTop: () => renderer.frameTop(),
  onManual: (on) => renderer.setManualCamera(on),
});

/** Where a vehicle is right now, for the follow camera. Null once it has left. */
function resolveVehicle(id, source) {
  const w = source === 'base' ? pair.base.world : pair.live.world;
  const v = w.vehicles.find((x) => x.id === id);
  if (!v) return null;
  const p = vehiclePose(w.network, v);
  return { x: p.x, y: p.y, heading: p.heading };
}

function setLinks(on) {
  linksOn = on;
  hud.setToggle('links', on);
}

// ---- side by side (M6-06) ----
function setSplit(on) {
  splitOn = on;
  document.body.classList.toggle('split', on);
  if (on && !rendererBase) {
    rendererBase = createRenderer({
      world: pair.base.world,
      canvas: canvasBase,
      bloom: { strength: renderer.getBloom().strength },
      pixelRatioCap,
      shadows,
    });
    controls.addTarget({ canvas: canvasBase, renderer: rendererBase, source: 'base' });
  }
  if (!on && rendererBase) rendererBase.releaseCameraSync();
  // The canvases just changed size; both panes re-fit before the next frame.
  renderer.resize();
  rendererBase?.resize();
  hud.setToggle('split', on);
}

const hud = createHud({
  root: document.getElementById('hud-root'),
  initial: { penetration: initialPenetration, bloom: initialBloom, links: linksOn, split: params.get('split') === '1' },
  // Equipment is decided at spawn, so a new adoption rate means a fresh run
  // (same seed, so the traffic is identical and only the radios change).
  onPenetration: (fraction) => {
    pair = makePair(fraction);
  },
  onBloom: (strength) => {
    renderer.setBloom({ strength });
    rendererBase?.setBloom({ strength });
  },
  onLinks: setLinks,
  onSplit: setSplit,
  onTop: () => rig.setTop(),
  onDrone: () => rig.toggleDrone(),
});

// Precomputed experiment results (M6-09). The chart marks the live adoption rate.
const resultsPanel = createResultsPanel({ root: document.getElementById('hud-root'), getLivePenetration: () => pair.live.penetrationRate });
if (params.get('results') === '1') resultsPanel.open();

const controls = bindControls({
  rig,
  actions: { toggleLinks: () => setLinks(!linksOn), toggleSplit: () => setSplit(!splitOn) },
});
controls.addTarget({ canvas: canvasLive, renderer, source: 'live' });
if (params.get('split') === '1') setSplit(true);

// The loop drives one engine-shaped object; it forwards to the current pair
// so restarting swaps the pair without touching the loop.
const engine = {
  get world() {
    return pair.world;
  },
  step() {
    pair.step();
  },
};

const HUD_INTERVAL_MS = 250;
let lastHud = 0;
let lastFrame = null;
let fps = 0;

startLoop({
  engine,
  speed,
  onFrame() {
    const now = performance.now();
    const dt = lastFrame === null ? 0 : Math.min(0.1, (now - lastFrame) / 1000);
    if (lastFrame !== null) {
      const inst = 1000 / Math.max(1, now - lastFrame);
      fps = fps === 0 ? inst : fps * 0.92 + inst * 0.08; // smoothed
    }
    lastFrame = now;

    controls.update(dt);
    rig.update(dt, resolveVehicle);
    const followId = rig.followId;
    const followSource = rig.followSource;

    arcs.update(pair.live.world, linksOn);
    renderer.render(pair.live.world, {
      conflictIds: pair.live.conflictIds(),
      followId: followSource === 'live' ? followId : null,
    });
    if (splitOn && rendererBase) {
      rendererBase.syncCameraFrom(renderer);
      rendererBase.render(pair.base.world, { followId: followSource === 'base' ? followId : null });
    }

    if (now - lastHud >= HUD_INTERVAL_MS) {
      lastHud = now;
      const followWorld = followSource === 'base' ? pair.base.world : pair.live.world;
      hud.update(
        hudView(pair, {
          fps,
          drawCalls: renderer.stats().drawCalls + (splitOn && rendererBase ? rendererBase.stats().drawCalls : 0),
          speed,
          cameraMode: rig.mode === 'top' ? 'top-down' : rig.mode,
          split: splitOn,
          follow: followView(followWorld, followId),
        }),
      );
    }
  },
});
