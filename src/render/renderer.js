// Three.js renderer (M1-09, visual layer M6-01 and M6-02).
//
// READ-ONLY consumer of world state: it never mutates the sim. It draws the
// charcoal environment (ground, roads, corner buildings), vehicles and
// pedestrians as InstancedMeshes, and the signal heads and stop bars, all from
// the palette in palette.js. Accent colours glow through the bloom pass in
// postfx.js; distance fog hides the map edge.
//
// Coordinate mapping: sim (x = east, y = north) -> three (x, 0, -y). The
// default camera hovers straight above the junction with north at the top of
// the screen. It is a perspective camera (not orthographic) because distance
// fog needs depth that varies across the ground plane.
//
// Vehicles are two instanced draw calls: a lit body whose colour says whether
// the car has a V2X radio, plus a thin unlit "accent plate" on the roof that
// carries the glow (cyan V2X, amber alert/emergency, crimson conflict). Cars
// without an accent get a zero-scale plate, so the cost is flat in vehicles.

import * as THREE from 'three';
import { vehiclePose } from '../agents/vehicle.js';
import { APPROACH_IDS } from '../sim/network.js';
import { buildingFootprints } from '../sim/occlusion.js';
import { PALETTE, GLOW, vehicleStyle, signalLamp } from './palette.js';
import { fogRange } from './fog.js';
import { enableRadialFog } from './radialFog.js';
import { createPostFx, BLOOM_DEFAULTS } from './postfx.js';

const MAX_VEHICLES = 1024;
const MAX_PEDESTRIANS = 256;
const BODY_HEIGHT = { car: 1.5, van: 1.9, truck: 2.8, emergency: 2.2 };
const BUILDING_HEIGHT = 14;
const FOV = 40; // degrees, vertical
// Visible half-height as a multiple of the network extent. The 150 m approach
// legs are far longer than the junction, so frame the junction and let fog
// fade the legs out instead of shrinking everything to fit them.
const FRAME_MARGIN = 0.62;
const DEFAULT_PIXEL_RATIO_CAP = 1.5;

// y offsets (m) that stack the flat ground layers without z-fighting.
const Y = { road: 0.06, junction: 0.07, marks: 0.12, bar: 0.16 };

function toThree(x, y) {
  return { x, z: -y };
}

const _c = new THREE.Color();
/** sRGB hex -> linear THREE.Color, optionally pushed above 1 for bloom. */
function hdr(hex, glow = 1) {
  _c.setHex(hex);
  if (glow !== 1) _c.multiplyScalar(glow);
  return _c;
}

/** One LineSegments object for many polylines ({points: [{x, y}]}). */
function segmentsFromPaths(paths, color, opacity, y = Y.marks) {
  const pos = [];
  for (const path of paths) {
    for (let i = 0; i + 1 < path.points.length; i++) {
      const a = toThree(path.points[i].x, path.points[i].y);
      const b = toThree(path.points[i + 1].x, path.points[i + 1].y);
      pos.push(a.x, y, a.z, b.x, y, b.z);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  return new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color, transparent: true, opacity }));
}

function flatBox(sx, sz, cx, cz, y, color) {
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(sx, 0.04, sz),
    new THREE.MeshBasicMaterial({ color }),
  );
  mesh.position.set(cx, y, cz);
  return mesh;
}

export function createRenderer({
  world,
  canvas,
  bloom = {},
  pixelRatioCap = DEFAULT_PIXEL_RATIO_CAP,
}) {
  if (!enableRadialFog()) {
    console.warn('radial fog patch did not apply; the map edge will not fade (three.js fog chunk changed)');
  }

  const { network } = world;
  const extent = network.extent;
  const half = network.junction.halfSize;

  const gl = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  gl.info.autoReset = false; // count draw calls over the whole composed frame

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(PALETTE.background);
  scene.fog = new THREE.Fog(PALETTE.background, 100, 1000); // range set in frameCamera()

  // r155+ lights are in physical units: multiply by PI to match the old
  // intensity feel (see the three.js migration guide).
  scene.add(new THREE.AmbientLight(0xffffff, 0.55 * Math.PI));
  const sun = new THREE.DirectionalLight(0xffffff, 0.55 * Math.PI);
  sun.position.set(60, 120, 40);
  scene.add(sun);

  // ---- environment -------------------------------------------------------
  // Ground disc, larger than the network so fog (not geometry) ends the world.
  const ground = new THREE.Mesh(
    new THREE.CircleGeometry(extent * 1.9, 72),
    new THREE.MeshBasicMaterial({ color: PALETTE.ground }),
  );
  ground.rotation.x = -Math.PI / 2;
  scene.add(ground);

  // Road surface: one strip per approach plus the junction box.
  scene.add(flatBox(half * 2, half * 2, 0, 0, Y.junction, PALETTE.road));
  for (const id of APPROACH_IDS) {
    const side = network.approaches[id].side;
    const len = extent - half;
    const mid = half + len / 2;
    const horizontal = side.x !== 0;
    const c = toThree(side.x * mid, side.y * mid);
    scene.add(
      flatBox(horizontal ? len : half * 2, horizontal ? half * 2 : len, c.x, c.z, Y.road, PALETTE.road),
    );
  }

  // Lane guides and junction movement curves: faint, they only hint at structure.
  // Each family is merged into one LineSegments object (one draw call each).
  scene.add(segmentsFromPaths(Object.values(network.lanes), PALETTE.laneMark, 0.5));
  scene.add(segmentsFromPaths(Object.values(network.movements), PALETTE.laneMark, 0.22));

  // Corner buildings: the same footprints the occlusion model uses, so what
  // blocks the radio and the driver's view on screen is what blocks it in the sim.
  const edgeMat = new THREE.LineBasicMaterial({ color: PALETTE.laneMark, transparent: true, opacity: 0.7 });
  for (const b of buildingFootprints(network)) {
    const w = b.maxX - b.minX;
    const d = b.maxY - b.minY;
    const c = toThree((b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2);
    const geo = new THREE.BoxGeometry(w, BUILDING_HEIGHT, d);
    const mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color: PALETTE.building }));
    mesh.position.set(c.x, BUILDING_HEIGHT / 2, c.z);
    scene.add(mesh);
    const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geo), edgeMat);
    edges.position.copy(mesh.position);
    scene.add(edges);
  }

  // ---- signals -----------------------------------------------------------
  // Each approach has a stop bar across its inbound lanes that glows in the
  // current signal state, and a signal head beside the curb: a lamp on a post
  // with an amber ring on the ground marking it as signal infrastructure.
  const signalParts = {};
  for (const id of APPROACH_IDS) {
    const { stopLine, side } = network.approaches[id];
    const dx = stopLine.to.x - stopLine.from.x;
    const dy = stopLine.to.y - stopLine.from.y;
    const length = Math.hypot(dx, dy);
    const mid = toThree((stopLine.from.x + stopLine.to.x) / 2, (stopLine.from.y + stopLine.to.y) / 2);

    const bar = new THREE.Mesh(
      new THREE.BoxGeometry(length, 0.08, 0.7),
      new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }),
    );
    bar.position.set(mid.x, Y.bar, mid.z);
    bar.rotation.y = -Math.atan2(-dy, dx);
    scene.add(bar);

    // Curb end of the stop line = the endpoint farthest from the approach axis.
    const across = { x: Math.abs(side.y), y: Math.abs(side.x) }; // unit vector across the road
    const lateral = (p) => p.x * across.x + p.y * across.y;
    const curb = Math.abs(lateral(stopLine.from)) > Math.abs(lateral(stopLine.to)) ? stopLine.from : stopLine.to;
    const sgn = Math.sign(lateral(curb)) || 1;
    const head = toThree(curb.x + across.x * sgn * 1.8, curb.y + across.y * sgn * 1.8);

    const lamp = new THREE.Mesh(
      new THREE.SphereGeometry(0.9, 14, 14),
      new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }),
    );
    lamp.position.set(head.x, 2.4, head.z);
    scene.add(lamp);

    const post = new THREE.Mesh(
      new THREE.CylinderGeometry(0.14, 0.14, 2.4, 8),
      new THREE.MeshLambertMaterial({ color: PALETTE.building }),
    );
    post.position.set(head.x, 1.2, head.z);
    scene.add(post);

    const ring = new THREE.Mesh(
      new THREE.RingGeometry(1.1, 1.5, 28),
      new THREE.MeshBasicMaterial({ color: hdr(PALETTE.amber, 1.1).clone(), toneMapped: false }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(head.x, Y.marks, head.z);
    scene.add(ring);

    signalParts[id] = { bar, lamp };
  }

  // ---- vehicles ----------------------------------------------------------
  const bodyMesh = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1, 1, 1),
    new THREE.MeshLambertMaterial({ color: 0xffffff }),
    MAX_VEHICLES,
  );
  bodyMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  bodyMesh.frustumCulled = false;
  _c.setHex(PALETTE.carGray);
  for (let i = 0; i < MAX_VEHICLES; i++) bodyMesh.setColorAt(i, _c); // allocates instanceColor
  bodyMesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
  scene.add(bodyMesh);

  const accentMesh = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1, 1, 1),
    new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }),
    MAX_VEHICLES,
  );
  accentMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  accentMesh.frustumCulled = false;
  for (let i = 0; i < MAX_VEHICLES; i++) accentMesh.setColorAt(i, _c);
  accentMesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
  scene.add(accentMesh);

  // ---- pedestrians -------------------------------------------------------
  const pedMesh = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.5, 0.5, 1.7, 10),
    new THREE.MeshLambertMaterial({ color: PALETTE.pedestrian }),
    MAX_PEDESTRIANS,
  );
  pedMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  pedMesh.frustumCulled = false;
  pedMesh.count = 0;
  scene.add(pedMesh);

  // ---- camera, sizing, post-processing -----------------------------------
  const camera = new THREE.PerspectiveCamera(FOV, 1, 1, 1000);
  camera.up.set(0, 0, -1); // north (-z in three) is up on screen
  const viewSize = extent * FRAME_MARGIN;

  function frameCamera(aspect) {
    // Fit the whole network: limited by height in landscape, width in portrait.
    const cameraHeight = viewSize / (Math.tan((FOV / 2) * (Math.PI / 180)) * Math.min(1, aspect));
    camera.aspect = aspect;
    // Nothing rises more than ~15 m above the ground, so push the near plane
    // out for depth precision on the flat layers. Camera rigs that move the
    // camera (M6-05) must reset near/far themselves.
    camera.near = Math.max(1, cameraHeight * 0.4);
    camera.far = cameraHeight * 2.5;
    camera.position.set(0, cameraHeight, 0);
    camera.lookAt(0, 0, 0);
    camera.updateProjectionMatrix();
    const { near, far } = fogRange({ cameraHeight, extent });
    scene.fog.near = near;
    scene.fog.far = far;
  }

  let pixelRatio = Math.min(window.devicePixelRatio || 1, pixelRatioCap);
  const initW = canvas.clientWidth || window.innerWidth;
  const initH = canvas.clientHeight || window.innerHeight;
  gl.setPixelRatio(pixelRatio);
  gl.setSize(initW, initH, false);
  frameCamera(initW / initH);
  const postfx = createPostFx({
    renderer: gl,
    scene,
    camera,
    width: initW,
    height: initH,
    pixelRatio,
    bloom: { ...BLOOM_DEFAULTS, ...bloom },
  });

  function resize() {
    const w = canvas.clientWidth || window.innerWidth;
    const h = canvas.clientHeight || window.innerHeight;
    pixelRatio = Math.min(window.devicePixelRatio || 1, pixelRatioCap);
    gl.setPixelRatio(pixelRatio);
    gl.setSize(w, h, false);
    postfx.setSize(w, h, pixelRatio);
    frameCamera(w / h);
  }
  window.addEventListener('resize', resize);

  const dummy = new THREE.Object3D();

  return {
    /**
     * Draw one frame from world state.
     * @param {object} [w] world to draw (defaults to the one given at creation;
     *        the live app swaps worlds when the run restarts)
     * @param {{conflictIds?: Set<number>}} [ui] read-only UI hints: vehicle ids
     *        currently flagged in a collision or near-miss
     */
    render(w = world, { conflictIds } = {}) {
      gl.info.reset();
      const list = w.vehicles;
      const n = Math.min(list.length, MAX_VEHICLES);
      bodyMesh.count = n;
      accentMesh.count = n;
      for (let i = 0; i < n; i++) {
        const v = list[i];
        const p = vehiclePose(network, v);
        const t = toThree(p.x, p.y);
        const style = vehicleStyle(v, w.time, conflictIds?.has(v.id) ?? false);
        const h = BODY_HEIGHT[v.type] ?? BODY_HEIGHT.car;
        // +Z of the box is the front; rotate so it points along travel heading.
        const yaw = Math.atan2(Math.cos(p.heading), -Math.sin(p.heading));

        dummy.position.set(t.x, h / 2 + 0.1, t.z);
        dummy.rotation.set(0, yaw, 0);
        dummy.scale.set(v.width, h, v.length);
        dummy.updateMatrix();
        bodyMesh.setMatrixAt(i, dummy.matrix);
        bodyMesh.setColorAt(i, hdr(style.body));

        if (style.accent !== null) {
          dummy.position.set(t.x, h + 0.16, t.z);
          dummy.scale.set(v.width * 0.78, 0.14, v.length * 0.55);
          accentMesh.setColorAt(i, hdr(style.accent, style.glow));
        } else {
          dummy.scale.set(0, 0, 0); // no accent: zero-size plate, nothing drawn
        }
        dummy.updateMatrix();
        accentMesh.setMatrixAt(i, dummy.matrix);
      }
      bodyMesh.instanceMatrix.needsUpdate = true;
      bodyMesh.instanceColor.needsUpdate = true;
      accentMesh.instanceMatrix.needsUpdate = true;
      accentMesh.instanceColor.needsUpdate = true;

      const peds = w.pedestrians ?? [];
      const pn = Math.min(peds.length, MAX_PEDESTRIANS);
      pedMesh.count = pn;
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      for (let i = 0; i < pn; i++) {
        const t = toThree(peds[i].x, peds[i].y);
        dummy.position.set(t.x, 0.95, t.z);
        dummy.updateMatrix();
        pedMesh.setMatrixAt(i, dummy.matrix);
      }
      pedMesh.instanceMatrix.needsUpdate = true;

      if (w.signal) {
        for (const id of APPROACH_IDS) {
          const lamp = signalLamp(w.signal.signalFor(id));
          const { bar, lamp: head } = signalParts[id];
          bar.material.color.copy(hdr(lamp.color, lamp.glow));
          head.material.color.copy(hdr(lamp.color, lamp.glow));
        }
      }
      postfx.render();
    },

    /** Update bloom {strength, radius, threshold}; strength 0 turns it off. */
    setBloom(next) {
      return postfx.setBloom(next);
    },
    getBloom() {
      return postfx.getBloom();
    },
    /** Draw-call and triangle counts of the last frame, for the perf readout. */
    stats() {
      return { drawCalls: gl.info.render.calls, triangles: gl.info.render.triangles };
    },
    /** The accent glow multipliers, exposed for the HUD legend. */
    glow: GLOW,
    dispose() {
      window.removeEventListener('resize', resize);
      postfx.dispose();
      gl.dispose();
    },
  };
}
