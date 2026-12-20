// Blob shadows (M6-08, first cut): one soft dark ellipse under each vehicle
// and pedestrian, drawn as a single instanced mesh. It grounds the cars on the
// charcoal road and costs one extra draw call. There is no true ambient
// occlusion here; that is deliberately left for later.
//
// The shadow texture is generated in JS (a radial falloff in a DataTexture), so
// no canvas or image asset is needed and the maths is testable in Node.

import * as THREE from 'three';

/** Shadow strength 0..1 at normalised radius r (0 = centre, 1 = edge). */
export function blobAlpha(r) {
  if (r >= 1) return 0;
  if (r <= 0) return 1;
  // Flat-ish core that falls smoothly to nothing at the rim.
  const t = 1 - r;
  const s = t * t * (3 - 2 * t); // smoothstep(0, 1, 1 - r)
  return s * s;
}

/** RGBA pixels (black, alpha = blobAlpha) for a size x size texture. */
export function makeBlobPixels(size = 64) {
  const px = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = ((x + 0.5) / size) * 2 - 1;
      const v = ((y + 0.5) / size) * 2 - 1;
      const a = blobAlpha(Math.hypot(u, v));
      const i = (y * size + x) * 4;
      px[i + 3] = Math.round(a * 255); // rgb stays 0: black
    }
  }
  return px;
}

export function makeBlobTexture(size = 64) {
  const tex = new THREE.DataTexture(makeBlobPixels(size), size, size, THREE.RGBAFormat);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

/** Light direction the soft shadow is nudged away from (matches renderer sun at 60,120,40). */
const SUN_XZ = (() => {
  const l = Math.hypot(60, 40);
  return { x: 60 / l, z: 40 / l };
})();

/**
 * Where and how big a vehicle's shadow is, in three.js ground coordinates.
 * Taller vehicles throw a slightly longer shadow, shifted away from the sun.
 * @returns {{x: number, z: number, sx: number, sz: number}}
 */
export function shadowFootprint({ x, z, width, length, height }) {
  const shift = height * 0.55;
  return {
    x: x - SUN_XZ.x * shift,
    z: z - SUN_XZ.z * shift,
    sx: width * 2.4,
    sz: length * 1.7,
  };
}
