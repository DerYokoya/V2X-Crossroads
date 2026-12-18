// Line-of-sight occlusion model (M2-02).
//
// Two kinds of blockers:
//   - Corner buildings: four blocks sitting on the junction corners, sized and
//     placed relative to the junction box so they mask cross-traffic views.
//   - Large vehicles: trucks/buses (length >= LARGE_VEHICLE_LENGTH) block the
//     view between other agents when the sightline passes through their body.
//
// canSee(world, a, b) answers whether agent a can see agent b. Agents are
// {x, y} points or vehicle objects (pose resolved via vehiclePose). Pass
// `exclude` ids for vehicles that should not block (e.g. the agents themselves).
//
// Headless: pure geometry, no DOM, no RNG.

import { vehiclePose } from '../agents/vehicle.js';

export const BUILDING = Object.freeze({
  size: 16, // m, square footprint
  gap: 4, // m between junction box edge and building face
});

// Vehicles at least this long count as visual blockers.
export const LARGE_VEHICLE_LENGTH = 8;
// Extra margin around a large vehicle's body that still counts as blocked.
const VEHICLE_BLOCK_MARGIN = 1.0;

/** Corner building footprints for a built network. */
export function buildingFootprints(network) {
  const half = network.junction.halfSize + BUILDING.gap + BUILDING.size / 2;
  const h = BUILDING.size / 2;
  return [
    { minX: half - h, maxX: half + h, minY: half - h, maxY: half + h }, // NE
    { minX: -half - h, maxX: -half + h, minY: half - h, maxY: half + h }, // NW
    { minX: half - h, maxX: half + h, minY: -half - h, maxY: -half + h }, // SE
    { minX: -half - h, maxX: -half + h, minY: -half - h, maxY: -half + h }, // SW
  ];
}

function posOf(world, agent) {
  if (agent && agent.route) {
    const p = vehiclePose(world.network, agent);
    return { x: p.x, y: p.y };
  }
  return { x: agent.x, y: agent.y };
}

// Does segment p->q intersect AABB b? Slab method.
function segmentHitsBox(px, py, qx, qy, b) {
  const dx = qx - px;
  const dy = qy - py;
  let t0 = 0;
  let t1 = 1;
  for (const [p, d, min, max] of [
    [px, dx, b.minX, b.maxX],
    [py, dy, b.minY, b.maxY],
  ]) {
    if (d === 0) {
      if (p < min || p > max) return false;
    } else {
      let ta = (min - p) / d;
      let tb = (max - p) / d;
      if (ta > tb) [ta, tb] = [tb, ta];
      t0 = Math.max(t0, ta);
      t1 = Math.min(t1, tb);
      if (t0 > t1) return false;
    }
  }
  return true;
}

// Distance from point to segment.
function distToSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

/**
 * @param {object} world
 * @param {object} a agent A: {x, y} or a vehicle
 * @param {object} b agent B: {x, y} or a vehicle
 * @param {Set<number>|number[]} [exclude] vehicle ids that must not block
 */
export function canSee(world, a, b, exclude = []) {
  const excl = new Set(Array.isArray(exclude) ? exclude : [exclude]);
  for (const agent of [a, b]) if (agent && agent.id !== undefined) excl.add(agent.id);
  const pa = posOf(world, a);
  const pb = posOf(world, b);

  for (const box of buildingFootprints(world.network)) {
    if (segmentHitsBox(pa.x, pa.y, pb.x, pb.y, box)) return false;
  }

  for (const v of world.vehicles) {
    if (v.length < LARGE_VEHICLE_LENGTH || excl.has(v.id)) continue;
    const pv = vehiclePose(world.network, v);
    const blockRadius = v.width / 2 + VEHICLE_BLOCK_MARGIN;
    if (distToSegment(pv.x, pv.y, pa.x, pa.y, pb.x, pb.y) < blockRadius) return false;
  }
  return true;
}
