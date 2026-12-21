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
// Vehicles are a handful of instanced meshes: a lit body whose colour says
// whether the car has a V2X radio, a cabin on top (white texture pixels take
// the body colour, glass stays dark), four wheels, and a thin unlit "accent
// plate" on the roof that carries the glow (cyan V2X, amber alert/emergency,
// crimson conflict). Cars without an accent get a zero-scale plate. Each mesh
// is one draw call, except the cabin, whose six box faces draw as six groups,
// so the cost is flat in the number of vehicles.

import * as THREE from 'three';
import { vehiclePose } from '../agents/vehicle.js';
import { APPROACH_IDS } from '../sim/network.js';
import { buildingFootprints } from '../sim/occlusion.js';
import { PALETTE, GLOW, vehicleStyle, signalLamp } from './palette.js';
import { fogRange } from './fog.js';
import { enableRadialFog } from './radialFog.js';
import { createPostFx, BLOOM_DEFAULTS } from './postfx.js';
import { makeBlobTexture, shadowFootprint } from './blobShadow.js';

const MAX_VEHICLES = 1024;
const MAX_PEDESTRIANS = 256;
const BODY_HEIGHT = { car: 1.5, van: 1.9, truck: 2.8, emergency: 2.2 };
const WHEEL_RADIUS = { car: 0.36, van: 0.4, truck: 0.55, emergency: 0.42 };
// Cabin length and centre offset, as fractions of vehicle length (+ is forward).
const CABIN = {
  car: { len: 0.5, off: -0.07 },
  van: { len: 0.72, off: -0.08 },
  truck: { len: 0.24, off: 0.36 },
  emergency: { len: 0.62, off: -0.04 },
};
const CABIN_SHARE = 0.45; // part of the vehicle height taken by the cabin
const BUILDING_HEIGHT = 14;
const FOV = 40; // degrees, vertical
// Visible half-height as a multiple of the network extent. The 150 m approach
// legs are far longer than the junction, so frame the junction and let fog
// fade the legs out instead of shrinking everything to fit them.
const FRAME_MARGIN = 0.62;
const DEFAULT_PIXEL_RATIO_CAP = 1.5;

// y offsets (m) that stack the flat ground layers without z-fighting.
const Y = { road: 0.06, junction: 0.07, shadow: 0.09, marks: 0.12, bar: 0.16 };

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
  shadows = true,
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
    new THREE.CircleGeometry(extent * 8, 96),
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

  // ---- blob shadows (M6-08) ----------------------------------------------
  // One instanced soft ellipse per vehicle and pedestrian, just above the road
  // surface and below the lane markings. Black, transparent, no depth write.
  const shadowMesh = new THREE.InstancedMesh(
    new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({
      map: makeBlobTexture(),
      color: 0x000000,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
      toneMapped: false,
    }),
    MAX_VEHICLES + MAX_PEDESTRIANS,
  );
  shadowMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  shadowMesh.frustumCulled = false;
  shadowMesh.renderOrder = -1; // under everything else that is transparent
  shadowMesh.count = 0;
  shadowMesh.visible = shadows;
  scene.add(shadowMesh);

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

  // Cabin: white texture pixels take the body colour, glass stays dark.
  function glassMaterial(panes) {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 64;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, 128, 64);
    ctx.fillStyle = '#18242e';
    for (const [x, w] of panes) ctx.fillRect(x, 10, w, 46);
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    return new THREE.MeshLambertMaterial({ map });
  }
  const side = glassMaterial([[10, 50], [68, 50]]);
  const end = glassMaterial([[12, 104]]);
  const roof = new THREE.MeshLambertMaterial({ color: 0xffffff });
  // BoxGeometry face order: +x, -x, +y, -y, +z (front), -z (back).
  const cabinMesh = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1, 1, 1),
    [side, side, roof, roof, end, end],
    MAX_VEHICLES,
  );
  cabinMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  cabinMesh.frustumCulled = false;
  for (let i = 0; i < MAX_VEHICLES; i++) cabinMesh.setColorAt(i, _c);
  cabinMesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
  cabinMesh.count = 0;
  scene.add(cabinMesh);

  // Four wheels per vehicle in one instanced draw call, axles along local X.
  const wheelMesh = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(1, 1, 1, 12).rotateZ(Math.PI / 2),
    new THREE.MeshLambertMaterial({ color: 0x15171a }),
    MAX_VEHICLES * 4,
  );
  wheelMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  wheelMesh.frustumCulled = false;
  wheelMesh.count = 0;
  scene.add(wheelMesh);

  // InstancedMesh.raycast caches a bounding sphere on first use; with instances
  // that move every frame that cache goes stale. Give it a fixed sphere that
  // covers the whole scene so picking always tests the live instance matrices.
  bodyMesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(), extent * 3);
  cabinMesh.boundingSphere = bodyMesh.boundingSphere;

  // Selection ring under the followed vehicle (M6-05).
  const selectRing = new THREE.Mesh(
    new THREE.RingGeometry(0.62, 0.78, 40),
    new THREE.MeshBasicMaterial({ color: hdr(PALETTE.select, GLOW.select).clone(), toneMapped: false, side: THREE.DoubleSide }),
  );
  selectRing.rotation.x = -Math.PI / 2;
  selectRing.visible = false;
  scene.add(selectRing);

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

  // `manual`: a camera rig (M6-05) owns the camera, so resizing must not
  // re-frame the top-down view. `slave`: another renderer's camera is copied
  // in every frame (side-by-side view, M6-06).
  let manual = false;
  let slave = false;

  function frameCamera(aspect) {
    // Fit the whole network: limited by height in landscape, width in portrait.
    const cameraHeight = viewSize / (Math.tan((FOV / 2) * (Math.PI / 180)) * Math.min(1, aspect));
    camera.aspect = aspect;
    camera.up.set(0, 0, -1); // north (-z in three) is up on screen
    // Nothing rises more than ~15 m above the ground, so push the near plane
    // out for depth precision on the flat layers. The camera rig resets
    // near/far itself when it takes over the camera.
    camera.near = Math.max(1, cameraHeight * 0.4);
    camera.far = cameraHeight * 2.5;
    camera.position.set(0, cameraHeight, 0);
    camera.lookAt(0, 0, 0);
    camera.updateProjectionMatrix();
    const { near, far } = fogRange({ cameraHeight, extent });
    scene.fog.near = near;
    scene.fog.far = far;
  }

  /**
   * Fog for a free-moving camera. The top-down fog range is tuned to one
   * camera height, so for rig cameras we fade relative to the camera's distance
   * from the junction instead: everything farther than the far edge of the
   * map from where the camera sits melts into the background.
   */
  function fogForManualCamera() {
    const d = camera.position.length();
    scene.fog.near = Math.max(40, d + extent * 0.35);
    scene.fog.far = Math.max(scene.fog.near + 60, d + extent * 1.2);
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
    if (manual || slave) {
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    } else {
      frameCamera(w / h);
    }
  }
  window.addEventListener('resize', resize);

  const dummy = new THREE.Object3D();
  const raycaster = new THREE.Raycaster();
  const _v = new THREE.Vector3();
  let lastList = []; // vehicles in instance order, for picking
  let shadowsOn = shadows;

  // The accent plates cover far more pixels when the camera is close, so the
  // same bloom looks much heavier in a chase or low orbit view. Scale the
  // effective strength with camera height (full strength from top-down height,
  // down to 30% near the ground). The slider value stays the 'base'.
  let bloomBase = bloom.strength ?? BLOOM_DEFAULTS.strength;
  let bloomApplied = bloomBase;
  function bloomHeightScale() {
    return Math.min(1, Math.max(0.3, camera.position.y / 200));
  }

  return {
    /**
     * Draw one frame from world state.
     * @param {object} [w] world to draw (defaults to the one given at creation;
     *        the live app swaps worlds when the run restarts)
     * @param {{conflictIds?: Set<number>, followId?: number|null}} [ui] read-only
     *        UI hints: vehicle ids currently flagged in a collision or near-miss,
     *        and the vehicle the camera is following (gets a selection ring)
     */
    render(w = world, { conflictIds, followId = null } = {}) {
      gl.info.reset();
      if (manual && !slave) fogForManualCamera();
      const effective = bloomBase * bloomHeightScale();
      if (Math.abs(effective - bloomApplied) > 0.01) {
        bloomApplied = effective;
        postfx.setBloom({ strength: effective });
      }
      const list = w.vehicles;
      lastList = list;
      selectRing.visible = false;
      const n = Math.min(list.length, MAX_VEHICLES);
      bodyMesh.count = n;
      accentMesh.count = n;
      wheelMesh.count = n * 4;
      cabinMesh.count = n;
      for (let i = 0; i < n; i++) {
        const v = list[i];
        const p = vehiclePose(network, v);
        const t = toThree(p.x, p.y);
        const style = vehicleStyle(v, w.time, conflictIds?.has(v.id) ?? false);
        const h = BODY_HEIGHT[v.type] ?? BODY_HEIGHT.car;
        // +Z of the box is the front; rotate so it points along travel heading.
        const yaw = Math.atan2(Math.cos(p.heading), -Math.sin(p.heading));

        const r = WHEEL_RADIUS[v.type] ?? WHEEL_RADIUS.car;
        const lift = r * 0.8; // body rides just below the top of the wheels

        const cab = CABIN[v.type] ?? CABIN.car;
        const bodyH = h * (1 - CABIN_SHARE);
        const cabinH = h * CABIN_SHARE;
        const cx = t.x + Math.sin(yaw) * cab.off * v.length;
        const cz = t.z + Math.cos(yaw) * cab.off * v.length;

        dummy.position.set(t.x, bodyH / 2 + lift, t.z);
        dummy.rotation.set(0, yaw, 0);
        dummy.scale.set(v.width, bodyH, v.length);
        dummy.updateMatrix();
        bodyMesh.setMatrixAt(i, dummy.matrix);
        bodyMesh.setColorAt(i, hdr(style.body));

        dummy.position.set(cx, bodyH + cabinH / 2 + lift, cz);
        dummy.scale.set(v.width * 0.86, cabinH, v.length * cab.len);
        dummy.updateMatrix();
        cabinMesh.setMatrixAt(i, dummy.matrix);
        cabinMesh.setColorAt(i, hdr(style.body));

        if (style.accent !== null) {
          dummy.position.set(cx, h + lift + 0.06, cz);
          dummy.scale.set(v.width * 0.7, 0.14, v.length * cab.len * 0.8);
          accentMesh.setColorAt(i, hdr(style.accent, style.glow));
        } else {
          dummy.scale.set(0, 0, 0); // no accent: zero-size plate, nothing drawn
        }
        dummy.updateMatrix();
        accentMesh.setMatrixAt(i, dummy.matrix);

        const cos = Math.cos(yaw);
        const sin = Math.sin(yaw);
        for (let k = 0; k < 4; k++) {
          const lx = (k & 1 ? 0.5 : -0.5) * v.width;
          const lz = (k & 2 ? 0.32 : -0.32) * v.length;
          dummy.position.set(t.x + lx * cos + lz * sin, r, t.z - lx * sin + lz * cos);
          dummy.rotation.set(0, yaw, 0);
          dummy.scale.set(0.28, r, r);
          dummy.updateMatrix();
          wheelMesh.setMatrixAt(i * 4 + k, dummy.matrix);
        }

        if (shadowsOn) {
          const sh = shadowFootprint({ x: t.x, z: t.z, width: v.width, length: v.length, height: h });
          dummy.position.set(sh.x, Y.shadow, sh.z);
          dummy.rotation.set(0, yaw, 0);
          dummy.scale.set(sh.sx, 1, sh.sz);
          dummy.updateMatrix();
          shadowMesh.setMatrixAt(i, dummy.matrix);
        }

        if (followId !== null && v.id === followId) {
          selectRing.visible = true;
          selectRing.position.set(t.x, 0.2, t.z);
          selectRing.scale.setScalar(Math.max(v.length, v.width * 2) * 0.62);
        }
      }
      bodyMesh.instanceMatrix.needsUpdate = true;
      bodyMesh.instanceColor.needsUpdate = true;
      accentMesh.instanceMatrix.needsUpdate = true;
      accentMesh.instanceColor.needsUpdate = true;
      wheelMesh.instanceMatrix.needsUpdate = true;
      cabinMesh.instanceMatrix.needsUpdate = true;
      cabinMesh.instanceColor.needsUpdate = true;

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
        if (shadowsOn) {
          dummy.position.set(t.x - 0.3, Y.shadow, t.z - 0.2);
          dummy.scale.set(2.2, 1, 2.2);
          dummy.updateMatrix();
          shadowMesh.setMatrixAt(n + i, dummy.matrix);
          dummy.scale.set(1, 1, 1);
        }
      }
      shadowMesh.count = shadowsOn ? n + pn : 0;
      shadowMesh.visible = shadowsOn;
      shadowMesh.instanceMatrix.needsUpdate = true;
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

    /** Scene objects other layers (link arcs) attach to. */
    scene,
    camera,
    canvas,
    resize,

    /** A camera rig takes (true) or gives back (false) control of the camera. */
    setManualCamera(on) {
      manual = on;
    },
    /** Restore the default top-down framing. */
    frameTop() {
      manual = false;
      frameCamera((canvas.clientWidth || window.innerWidth) / (canvas.clientHeight || window.innerHeight));
    },
    /**
     * Copy another renderer's camera and fog (side-by-side view): both panes
     * always look at the same place from the same angle.
     */
    syncCameraFrom(other) {
      slave = true;
      camera.position.copy(other.camera.position);
      camera.quaternion.copy(other.camera.quaternion);
      camera.up.copy(other.camera.up);
      camera.fov = other.camera.fov;
      camera.near = other.camera.near;
      camera.far = other.camera.far;
      camera.aspect = (canvas.clientWidth || 1) / (canvas.clientHeight || 1);
      camera.updateProjectionMatrix();
      scene.fog.near = other.scene.fog.near;
      scene.fog.far = other.scene.fog.far;
    },
    /** Stop following another renderer's camera. */
    releaseCameraSync() {
      slave = false;
    },

    /**
     * Which vehicle is under a screen point? Raycasts the instanced bodies and
     * uses `instanceId` to find the vehicle; if the ray misses (cars are only
     * ~20 px long from the top-down view) it falls back to the nearest vehicle
     * within `tolerancePx` of the point. Returns a vehicle id or null.
     */
    pickVehicle(clientX, clientY, tolerancePx = 16) {
      const rect = canvas.getBoundingClientRect();
      const nx = ((clientX - rect.left) / rect.width) * 2 - 1;
      const ny = -((clientY - rect.top) / rect.height) * 2 + 1;
      camera.updateMatrixWorld();
      raycaster.setFromCamera({ x: nx, y: ny }, camera);
      const hit = raycaster.intersectObjects([bodyMesh, cabinMesh], false)[0];
      if (hit && hit.instanceId !== undefined && lastList[hit.instanceId]) {
        return lastList[hit.instanceId].id;
      }
      let best = null;
      let bestD = tolerancePx;
      const n = Math.min(lastList.length, MAX_VEHICLES);
      for (let i = 0; i < n; i++) {
        const p = vehiclePose(network, lastList[i]);
        _v.set(p.x, 1, -p.y).project(camera);
        if (_v.z > 1) continue; // behind the camera
        const sx = ((_v.x + 1) / 2) * rect.width;
        const sy = ((1 - _v.y) / 2) * rect.height;
        const d = Math.hypot(sx - (clientX - rect.left), sy - (clientY - rect.top));
        if (d < bestD) {
          bestD = d;
          best = lastList[i].id;
        }
      }
      return best;
    },

    /** Blob shadows on or off (they are cheap, but a weak GPU may prefer off). */
    setShadows(on) {
      shadowsOn = on;
    },
    getShadows() {
      return shadowsOn;
    },

    /** Update bloom {strength, radius, threshold}; strength 0 turns it off. */
    setBloom(next) {
      if (next.strength !== undefined) {
        bloomBase = next.strength;
        bloomApplied = bloomBase * bloomHeightScale();
        return postfx.setBloom({ ...next, strength: bloomApplied });
      }
      return postfx.setBloom(next);
    },
    /** Bloom settings; `strength` is the base value the slider sets. */
    getBloom() {
      return { ...postfx.getBloom(), strength: bloomBase };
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
