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

import { vehiclePoseCached } from '../agents/vehicle.js';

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
    // Return the cached pose object itself — callers only read x/y, and
    // avoiding a fresh {x,y} per call matters at O(vehicles^2) call rates.
    return vehiclePoseCached(world, agent);
  }
  return agent;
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

// Large-vehicle blockers and building footprints are recomputed on every
// canSee call, which made V2X broadcast O(vehicles^3) per tick at high
// demand. Vehicle poses are constant within a tick, so we cache the blocker
// list per world.tick — results are identical, just computed once.
function losBlockers(world) {
  const c = world._losCache;
  if (c && c.tick === world.tick) return c;
  const vehicles = [];
  for (const v of world.vehicles) {
    if (v.length < LARGE_VEHICLE_LENGTH) continue;
    const pv = vehiclePoseCached(world, v);
    vehicles.push({ id: v.id, x: pv.x, y: pv.y, r: v.width / 2 + VEHICLE_BLOCK_MARGIN });
  }
  const cache = { tick: world.tick, boxes: buildingFootprints(world.network), vehicles };
  world._losCache = cache;
  return cache;
}

/**
 * @param {object} world
 * @param {object} a agent A: {x, y} or a vehicle
 * @param {object} b agent B: {x, y} or a vehicle
 * @param {Set<number>|number[]} [exclude] vehicle ids that must not block
 */
export function canSee(world, a, b, exclude = []) {
  // Hot path: broadcast calls this O(vehicles^2) times per tick, so avoid
  // allocating a Set when `exclude` is empty — the endpoint ids are checked
  // by direct comparison instead.
  const excl = exclude.length
    ? new Set(Array.isArray(exclude) ? exclude : [exclude])
    : null;
  const aid = a && a.id;
  const bid = b && b.id;
  const pa = posOf(world, a);
  const pb = posOf(world, b);
  const { boxes, vehicles } = losBlockers(world);

  for (const box of boxes) {
    if (segmentHitsBox(pa.x, pa.y, pb.x, pb.y, box)) return false;
  }

  const minX = Math.min(pa.x, pb.x);
  const maxX = Math.max(pa.x, pb.x);
  const minY = Math.min(pa.y, pb.y);
  const maxY = Math.max(pa.y, pb.y);
  for (const v of vehicles) {
    if (v.id === aid || v.id === bid || (excl && excl.has(v.id))) continue;
    // Cheap bbox reject before the exact distance test: a blocker whose
    // center is outside the segment bounds plus its radius cannot intersect.
    if (v.x < minX - v.r || v.x > maxX + v.r || v.y < minY - v.r || v.y > maxY + v.r) continue;
    if (distToSegment(v.x, v.y, pa.x, pa.y, pb.x, pb.y) < v.r) return false;
  }
  return true;
}


