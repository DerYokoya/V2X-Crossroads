// Minimal Three.js renderer for M1-09.
//
// READ-ONLY consumer of world state: it never mutates the sim. Draws the lane
// network as lines, vehicles as an InstancedMesh of boxes, and one signal
// light per approach colored from world.signal.
//
// Coordinate mapping: sim (x = east, y = north) -> three (x, 0, -y), so the
// camera looks straight down with north at the top of the screen.

import * as THREE from 'three';
import { vehiclePose } from '../agents/vehicle.js';
import { APPROACH_IDS } from '../sim/network.js';

const COLORS = {
  ground: 0x101318,
  lane: 0x3a4150,
  stopLine: 0x8a9099,
  vehicle: 0xb8c0cc,
  signalGreen: 0x22c55e,
  signalYellow: 0xf5b301,
  signalRed: 0xef4444,
};
const SIGNAL_COLOR = { green: COLORS.signalGreen, yellow: COLORS.signalYellow, red: COLORS.signalRed };
const MAX_VEHICLES = 1024;

function toThree(x, y) {
  return { x, z: -y };
}

function lineFromPoints(points, color, dashed = false) {
  const geo = new THREE.BufferGeometry().setFromPoints(
    points.map((p) => {
      const t = toThree(p.x, p.y);
      return new THREE.Vector3(t.x, 0, t.z);
    }),
  );
  const mat = new THREE.LineBasicMaterial({ color, transparent: true, opacity: dashed ? 0.9 : 0.55 });
  return new THREE.Line(geo, mat);
}

export function createRenderer({ world, canvas }) {
  const { network } = world;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(COLORS.ground);
  scene.add(new THREE.AmbientLight(0xffffff, 0.9));
  const sun = new THREE.DirectionalLight(0xffffff, 0.6);
  sun.position.set(50, 100, 30);
  scene.add(sun);

  // Ground plane sized to the network extent.
  const extent = network.extent + 30;
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(extent * 2, extent * 2),
    new THREE.MeshLambertMaterial({ color: 0x171b22 }),
  );
  ground.rotation.x = -Math.PI / 2;
  scene.add(ground);

  // Lane and movement paths.
  for (const lane of Object.values(network.lanes)) {
    scene.add(lineFromPoints(lane.points, COLORS.lane));
  }
  for (const mov of Object.values(network.movements)) {
    scene.add(lineFromPoints(mov.points, COLORS.lane));
  }
  // Stop lines across each approach.
  for (const approach of Object.values(network.approaches)) {
    const sl = approach.stopLine;
    scene.add(
      lineFromPoints([sl.from, sl.to], COLORS.stopLine),
    );
  }

  // Signal lights: one small sphere per approach at its stop line midpoint.
  const signalMeshes = {};
  for (const id of APPROACH_IDS) {
    const sl = network.approaches[id].stopLine;
    const mid = { x: (sl.from.x + sl.to.x) / 2, y: (sl.from.y + sl.to.y) / 2 };
    const t = toThree(mid.x, mid.y);
    const mesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.9, 12, 12),
      new THREE.MeshBasicMaterial({ color: COLORS.signalRed }),
    );
    mesh.position.set(t.x, 2.5, t.z);
    scene.add(mesh);
    signalMeshes[id] = mesh;
  }

  // Vehicles: one InstancedMesh, one box per vehicle.
  const vehicleGeo = new THREE.BoxGeometry(1.9, 1.7, 4.6);
  const vehicleMat = new THREE.MeshLambertMaterial({ color: COLORS.vehicle });
  const vehicles = new THREE.InstancedMesh(vehicleGeo, vehicleMat, MAX_VEHICLES);
  vehicles.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  scene.add(vehicles);

  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 500);
  const viewSize = extent * 1.05;
  camera.top = viewSize;
  camera.bottom = -viewSize;
  camera.left = -viewSize;
  camera.right = viewSize;
  camera.position.set(0, 200, 0);
  camera.lookAt(0, 0, 0);

  const dummy = new THREE.Object3D();

  function resize() {
    const w = canvas.clientWidth || window.innerWidth;
    const h = canvas.clientHeight || window.innerHeight;
    renderer.setSize(w, h, false);
    // Keep the frustum square-ish: fit the larger dimension.
    const aspect = w / h;
    camera.left = -viewSize * aspect;
    camera.right = viewSize * aspect;
    camera.top = viewSize;
    camera.bottom = -viewSize;
    camera.updateProjectionMatrix();
  }
  window.addEventListener('resize', resize);
  resize();

  return {
    /** Draw one frame from current world state. */
    render() {
      const list = world.vehicles;
      const n = Math.min(list.length, MAX_VEHICLES);
      vehicles.count = n;
      for (let i = 0; i < n; i++) {
        const v = list[i];
        const p = vehiclePose(network, v);
        const t = toThree(p.x, p.y);
        dummy.position.set(t.x, 0.85, t.z);
        // +Z of the box is the front; rotate so it points along travel heading.
        dummy.rotation.set(0, Math.atan2(Math.cos(p.heading), -Math.sin(p.heading)), 0);
        dummy.scale.set(v.width / 1.9, 1, v.length / 4.6);
        dummy.updateMatrix();
        vehicles.setMatrixAt(i, dummy.matrix);
      }
      vehicles.instanceMatrix.needsUpdate = true;

      if (world.signal) {
        for (const id of APPROACH_IDS) {
          signalMeshes[id].material.color.setHex(SIGNAL_COLOR[world.signal.signalFor(id)] ?? COLORS.signalRed);
        }
      }
      renderer.render(scene, camera);
    },
    dispose() {
      window.removeEventListener('resize', resize);
      renderer.dispose();
    },
  };
}
