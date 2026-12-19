// Radial (true-distance) fog for the map edge (M6-02).
//
// Stock three.js fog measures view-space depth (`-mvPosition.z`). For a camera
// looking straight down every ground point has the same depth, so stock fog
// never fades the ground and cannot hide the map edge. Switching the fog
// vertex chunk to Euclidean distance fixes that and keeps working when the
// camera tilts, orbits or follows a car (M6-05).
//
// This patches a built-in shader chunk, so it is guarded: it checks the chunk
// text before and after, and reports failure instead of silently doing
// nothing if a three.js upgrade changes that line.

import * as THREE from 'three';

const STOCK = 'vFogDepth = - mvPosition.z;';
const RADIAL = 'vFogDepth = length( mvPosition.xyz );';

/**
 * Patch the fog vertex chunk once, before any material is compiled.
 * @returns {boolean} true when radial fog is active
 */
export function enableRadialFog() {
  const chunk = THREE.ShaderChunk.fog_vertex;
  if (chunk.includes(RADIAL)) return true; // already patched
  if (!chunk.includes(STOCK)) return false; // three.js changed this chunk
  THREE.ShaderChunk.fog_vertex = chunk.replace(STOCK, RADIAL);
  return true;
}
