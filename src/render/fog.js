// Distance-fog range for the map edge (M6-02). Pure maths, no Three.js.
//
// THREE.Fog works on distance from the camera. From a camera hovering at
// height `h` above the junction, a ground point at radius r is sqrt(h^2+r^2)
// away. To hide the map edge we want the ground fully fogged at the radius
// where the network (and the ground disc) ends, and clear well inside it.
// Computing near/far from those radii keeps the fade in the same place for
// any camera height, so it behaves the same whether the camera is high above
// the junction or low in orbit.

/**
 * @param {object} p
 * @param {number} p.cameraHeight  camera height above the ground plane (m)
 * @param {number} p.extent        farthest network distance from the centre (m)
 * @param {number} [p.start=FOG_START] fog begins at this fraction of extent
 * @param {number} [p.end=FOG_END]     ground is fully fogged at this fraction
 * @returns {{near: number, far: number}}
 */
/** Fraction of the network extent where fog begins / where the ground is fully fogged. */
export const FOG_START = 0.45;
export const FOG_END = 1.0;

export function fogRange({ cameraHeight, extent, start = FOG_START, end = FOG_END }) {
  const dist = (r) => Math.hypot(cameraHeight, r);
  const near = dist(start * extent);
  // Guarantee a strictly increasing range even for degenerate inputs.
  const far = Math.max(dist(end * extent), near + 1e-3);
  return { near, far };
}

/** Fog strength at a ground radius, 0 (clear) to 1 (fully fogged). */
export function fogFactorAt({ cameraHeight, extent, radius, start, end }) {
  const { near, far } = fogRange({ cameraHeight, extent, start, end });
  const d = Math.hypot(cameraHeight, radius);
  return Math.min(1, Math.max(0, (d - near) / (far - near)));
}
