// Message link arcs on the GPU (M6-04).
//
// One additive LineSegments object holds every live arc, so the whole layer is
// a single draw call however many links are showing. Arcs are born from the
// sampled message trace (world.v2xTrace), age by SIM time, and fade out.
//
// Read-only: it consumes the trace and world state, never changes either.

import * as THREE from 'three';
import { PALETTE } from './palette.js';
import {
  ARC_SEGMENTS,
  LINK_LIFE,
  arcLift,
  arcPoint,
  drawnFraction,
  endpointPosition,
  indexVehicles,
  linkAlpha,
} from './arcs.js';

const MAX_ARCS = 96;
// 2 vertices per segment, plus 4 for the loss cross on dropped packets.
const VERTS_PER_ARC = ARC_SEGMENTS * 2 + 4;
const CROSS_HALF = 1.4; // m

const CYAN_GLOW = 1.7;
const AMBER_GLOW = 1.5;

const _cyan = new THREE.Color(PALETTE.cyan).multiplyScalar(CYAN_GLOW);
const _amber = new THREE.Color(PALETTE.amber).multiplyScalar(AMBER_GLOW);

export function createArcLayer({ scene }) {
  const positions = new Float32Array(MAX_ARCS * VERTS_PER_ARC * 3);
  const colors = new Float32Array(MAX_ARCS * VERTS_PER_ARC * 3);
  const geo = new THREE.BufferGeometry();
  const posAttr = new THREE.BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage);
  const colAttr = new THREE.BufferAttribute(colors, 3).setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('position', posAttr);
  geo.setAttribute('color', colAttr);
  geo.setDrawRange(0, 0);
  const lines = new THREE.LineSegments(
    geo,
    new THREE.LineBasicMaterial({
      vertexColors: true,
      blending: THREE.AdditiveBlending, // fading to black == fading out
      transparent: true,
      depthWrite: false,
      toneMapped: false,
    }),
  );
  lines.frustumCulled = false;
  lines.visible = false;
  scene.add(lines);

  let arcs = []; // {t, type, from, to, dropped}
  let lastTrace = null;
  let lastSeq = 0;
  let cursor = 0;

  function put(p, color, k) {
    positions[cursor * 3] = p.x;
    positions[cursor * 3 + 1] = p.z; // sim z (height) -> three y
    positions[cursor * 3 + 2] = -p.y; // sim y (north) -> three -z
    colors[cursor * 3] = color.r * k;
    colors[cursor * 3 + 1] = color.g * k;
    colors[cursor * 3 + 2] = color.b * k;
    cursor += 1;
  }

  return {
    /**
     * @param {object} world world being drawn
     * @param {boolean} enabled draw nothing (and keep nothing) when false
     * @returns {number} arcs currently drawn
     */
    update(world, enabled) {
      const trace = world.v2xTrace;
      if (!enabled || !trace) {
        lines.visible = false;
        arcs = [];
        lastTrace = trace ?? null;
        lastSeq = trace ? trace.lastSeq : 0;
        return 0;
      }
      // A restart creates a new world and a new trace: forget the old arcs.
      if (trace !== lastTrace) {
        arcs = [];
        lastTrace = trace;
        lastSeq = 0;
      }
      for (const e of trace.since(lastSeq)) {
        arcs.push({ t: e.t, type: e.type, from: e.from, to: e.to, dropped: e.kind === 'drop' });
        lastSeq = e.seq;
      }
      arcs = arcs.filter((a) => world.time - a.t < LINK_LIFE).slice(-MAX_ARCS);

      const index = indexVehicles(world);
      cursor = 0;
      let drawn = 0;
      for (const a of arcs) {
        const A = endpointPosition(world, index, a.type, a.from, 'from');
        const B = endpointPosition(world, index, a.type, a.to, 'to');
        if (!A || !B) continue;
        const k = linkAlpha(world.time - a.t);
        if (k <= 0.01) continue;
        const color = a.dropped ? _amber : _cyan;
        const lift = arcLift(A, B);
        const end = drawnFraction(a.dropped);
        let prev = A;
        for (let i = 1; i <= ARC_SEGMENTS; i++) {
          const cur = arcPoint(A, B, (i / ARC_SEGMENTS) * end, lift);
          put(prev, color, k);
          put(cur, color, k);
          prev = cur;
        }
        if (a.dropped) {
          // Loss marker: a small cross where the packet vanished.
          const d = CROSS_HALF;
          const e = prev;
          put({ x: e.x - d, y: e.y - d, z: e.z }, color, k);
          put({ x: e.x + d, y: e.y + d, z: e.z }, color, k);
          put({ x: e.x - d, y: e.y + d, z: e.z }, color, k);
          put({ x: e.x + d, y: e.y - d, z: e.z }, color, k);
        } else {
          for (let i = 0; i < 4; i++) put(prev, color, 0); // keep the stride fixed
        }
        drawn += 1;
      }
      posAttr.needsUpdate = true;
      colAttr.needsUpdate = true;
      geo.setDrawRange(0, cursor);
      lines.visible = drawn > 0;
      return drawn;
    },
    /** Remove from the scene and free GPU memory. */
    dispose() {
      scene.remove(lines);
      geo.dispose();
      lines.material.dispose();
    },
    get object() {
      return lines;
    },
  };
}
