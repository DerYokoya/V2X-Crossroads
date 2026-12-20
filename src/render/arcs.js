// Message link arcs: pure geometry (M6-04). No Three.js, no DOM, so it is
// unit-tested in Node. arcLayer.js turns this into GPU lines.
//
// Each sampled V2X message from the trace (see v2x/trace.js) becomes a short
// lived arc between sender and receiver:
//   delivered  full arc, cyan
//   dropped    amber, drawn only part-way and ending in a small cross, so a
//              lost packet reads as "never arrived" without using crimson
//              (reserved for conflicts)
// BSM links are vehicle-to-vehicle, SPaT links are infrastructure-to-vehicle
// (the signal at the junction centre), PSM links start at a pedestrian.

import { vehiclePose } from '../agents/vehicle.js';

/** How long (sim seconds) an arc stays visible. */
export const LINK_LIFE = 1.2;
/** A dropped packet's arc stops at this fraction of the way to the receiver. */
export const DROP_FRACTION = 0.55;
export const ARC_SEGMENTS = 18;
/** Height of the infrastructure transmitter above the junction (m). */
export const SIGNAL_MAST_HEIGHT = 7;

/** id -> vehicle lookup for one frame. */
export function indexVehicles(world) {
  const map = new Map();
  for (const v of world.vehicles) map.set(v.id, v);
  return map;
}

/**
 * Where a link endpoint is right now, in sim coordinates ({x, y, z}), or null
 * when the agent no longer exists (the arc is then skipped).
 * @param {'from'|'to'} role
 */
export function endpointPosition(world, vehicleIndex, type, id, role) {
  if (role === 'from' && type === 'SPaT') return { x: 0, y: 0, z: SIGNAL_MAST_HEIGHT };
  if (role === 'from' && type === 'PSM') {
    const ped = (world.pedestrians ?? []).find((p) => p.id === id);
    return ped ? { x: ped.x, y: ped.y, z: 1.2 } : null;
  }
  const v = vehicleIndex.get(id);
  if (!v) return null;
  const p = vehiclePose(world.network, v);
  return { x: p.x, y: p.y, z: 2.2 };
}

/** Peak lift of the arc above the straight line between its endpoints (m). */
export function arcLift(a, b) {
  return 2 + 0.18 * Math.hypot(b.x - a.x, b.y - a.y);
}

/** Point at parameter t (0..1) on the quadratic arc from a to b. */
export function arcPoint(a, b, t, lift = arcLift(a, b)) {
  const cx = (a.x + b.x) / 2;
  const cy = (a.y + b.y) / 2;
  const cz = (a.z + b.z) / 2 + lift * 2; // control point; the curve peaks at `lift`
  const u = 1 - t;
  return {
    x: u * u * a.x + 2 * u * t * cx + t * t * b.x,
    y: u * u * a.y + 2 * u * t * cy + t * t * b.y,
    z: u * u * a.z + 2 * u * t * cz + t * t * b.z,
  };
}

/** Fade multiplier for an arc of the given age: 1 when new, 0 at LINK_LIFE. */
export function linkAlpha(age) {
  if (age <= 0) return 1;
  if (age >= LINK_LIFE) return 0;
  const k = 1 - age / LINK_LIFE;
  return k * k; // ease out: bright at first, then a quick fade
}

/** Fraction of the arc that is drawn. */
export function drawnFraction(dropped) {
  return dropped ? DROP_FRACTION : 1;
}
