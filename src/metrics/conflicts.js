// Conflict detection metrics (M2-03).
//
// Three event kinds, each logged with time, location, and involved vehicles:
//   - collision:    oriented-box overlap right now
//   - near-miss-ttc: predicted time-to-collision below threshold
//   - near-miss-pet: post-encroachment time below threshold, from zone
//                    occupancy intervals recorded by zoneTrackerSystem
//
// Thresholds (documented choices):
//   TTC  < 1.5 s  with closest-approach distance < 8 m  -> near miss
//   PET  < 2.0 s  between conflicting movement zones     -> near miss
//
// Headless: pure geometry over world state.

import { vehiclePose, vehiclePoseCached } from '../agents/vehicle.js';

export const CONFLICT_THRESHOLDS = Object.freeze({
  ttcSeconds: 1.5,
  ttcMinDistance: 8, // m, closest approach must be under this to count
  petSeconds: 2.0,
  petWindowSeconds: 300, // only pair intervals seen within this window
});

// ---------- oriented-box collision ----------

function obbOf(network, v) {
  const p = vehiclePose(network, v);
  const fx = Math.cos(p.heading);
  const fy = Math.sin(p.heading);
  const rx = -fy;
  const ry = fx;
  const hl = v.length / 2;
  const hw = v.width / 2;
  return {
    x: p.x,
    y: p.y,
    corners: [
      [p.x + fx * hl + rx * hw, p.y + fy * hl + ry * hw],
      [p.x + fx * hl - rx * hw, p.y + fy * hl - ry * hw],
      [p.x - fx * hl + rx * hw, p.y - fy * hl + ry * hw],
      [p.x - fx * hl - rx * hw, p.y - fy * hl - ry * hw],
    ],
    axes: [
      [fx, fy],
      [rx, ry],
    ],
  };
}

function obbOverlap(a, b) {
  for (const box of [a, b]) {
    for (const [ax, ay] of box.axes) {
      let minA = Infinity, maxA = -Infinity, minB = Infinity, maxB = -Infinity;
      for (const [x, y] of a.corners) {
        const d = x * ax + y * ay;
        if (d < minA) minA = d;
        if (d > maxA) maxA = d;
      }
      for (const [x, y] of b.corners) {
        const d = x * ax + y * ay;
        if (d < minB) minB = d;
        if (d > maxB) maxB = d;
      }
      if (maxA <= minB || maxB <= minA) return false;
    }
  }
  return true;
}

/**
 * Do two vehicles collide right now? Vehicles on the same path are checked by
 * arc distance (front-to-front < ahead vehicle's length), which stays exact
 * for long vehicles straddling a path boundary. Vehicles on different paths
 * use oriented-box overlap.
 */
export function vehiclesCollide(network, a, b) {
  if (a.route[a.seg] === b.route[b.seg]) {
    const ahead = a.s >= b.s ? a : b;
    const behind = a.s >= b.s ? b : a;
    return ahead.s - behind.s < ahead.length;
  }
  return obbOverlap(obbOf(network, a), obbOf(network, b));
}

/** Vehicles whose bodies overlap right now. */
export function detectCollisions(world) {
  const events = [];
  const n = world.vehicles.length;
  // Pose each vehicle once (tick-cached) and reject distant pairs cheaply:
  // two vehicles can only overlap when their center distance is below
  // max(len)/2+len/2... conservative bound max(la,lb) + (wa+wb)/2 covers both
  // the same-path arc check and oriented-box overlap in all orientations.
  const vs = world.vehicles.map((v) => {
    const p = vehiclePoseCached(world, v);
    return { v, x: p.x, y: p.y };
  });
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const a = vs[i];
      const b = vs[j];
      const reach = Math.max(a.v.length, b.v.length) + (a.v.width + b.v.width) / 2 + 0.05;
      const dx = a.x - b.x;
      const dy = a.y - b.y;
      if (dx * dx + dy * dy > reach * reach) continue;
      if (vehiclesCollide(world.network, a.v, b.v)) {
        events.push({
          type: 'collision',
          time: world.time,
          x: (a.x + b.x) / 2,
          y: (a.y + b.y) / 2,
          vehicles: [a.v.id, b.v.id],
        });
      }
    }
  }
  return events;
}

// ---------- TTC near misses ----------

/**
 * Closing pairs whose predicted time-to-collision is below the threshold.
 * Uses center positions and velocity vectors; closest-approach distance must
 * also be under ttcMinDistance so distant parallel traffic does not count.
 */
export function ttcNearMisses(world, { ttcSeconds = CONFLICT_THRESHOLDS.ttcSeconds, ttcMinDistance = CONFLICT_THRESHOLDS.ttcMinDistance } = {}) {
  const events = [];
  const vs = world.vehicles.map((v) => {
    const p = vehiclePoseCached(world, v);
    return { v, x: p.x, y: p.y, vx: v.v * Math.cos(p.heading), vy: v.v * Math.sin(p.heading) };
  });
  for (let i = 0; i < vs.length; i++) {
    for (let j = i + 1; j < vs.length; j++) {
      const a = vs[i];
      const b = vs[j];
      const rx = b.x - a.x;
      const ry = b.y - a.y;
      const wx = b.vx - a.vx;
      const wy = b.vy - a.vy;
      const w2 = wx * wx + wy * wy;
      if (w2 < 1e-6) continue;
      const ttc = -(rx * wx + ry * wy) / w2;
      if (ttc <= 0 || ttc >= ttcSeconds) continue;
      const cx = rx + wx * ttc;
      const cy = ry + wy * ttc;
      if (Math.hypot(cx, cy) >= ttcMinDistance) continue;
      events.push({
        type: 'near-miss-ttc',
        time: world.time,
        x: a.x + (b.x - a.x) / 2,
        y: a.y + (b.y - a.y) / 2,
        vehicles: [a.v.id, b.v.id],
        ttc: Number(ttc.toFixed(3)),
      });
    }
  }
  return events;
}

// ---------- PET via zone occupancy intervals ----------

/**
 * Engine system: records when each vehicle enters and exits a movement zone.
 * Intervals land in world.zoneHistory[moveId]; open intervals in
 * world.zoneOpen. Add to the systems list after vehicleSystem.
 */
export function zoneTrackerSystem(world) {
  if (!world.zoneOpen) {
    world.zoneOpen = new Map(); // vehicleId -> {zone, enter, ex, ey}
    world.zoneHistory = new Map(); // moveId -> [{vid, enter, exit, ex, ey, nx, ny}]
  }
  const { network } = world;
  const current = new Map(); // vid -> zoneId for vehicles on a movement now
  for (const v of world.vehicles) {
    const pid = v.route[v.seg];
    if (network.movements[pid]) {
      const p = vehiclePoseCached(world, v);
      current.set(v.id, { zone: pid, x: p.x, y: p.y });
    }
  }
  // Close intervals for vehicles no longer on their recorded zone.
  for (const [vid, open] of [...world.zoneOpen]) {
    const now = current.get(vid);
    if (!now || now.zone !== open.zone) {
      const v = world.vehicles.find((x) => x.id === vid);
      const p = v ? vehiclePoseCached(world, v) : { x: open.x, y: open.y };
      const rec = {
        vid,
        zone: open.zone,
        enter: open.enter,
        exit: world.time,
        ex: open.x,
        ey: open.y,
        nx: p.x,
        ny: p.y,
      };
      let hist = world.zoneHistory.get(open.zone);
      if (!hist) world.zoneHistory.set(open.zone, (hist = []));
      hist.push(rec);
      if (hist.length > 4000) hist.splice(0, hist.length - 4000);
      world.zoneOpen.delete(vid);
    }
  }
  // Open intervals for new zone occupants.
  for (const [vid, cur] of current) {
    if (!world.zoneOpen.has(vid)) {
      world.zoneOpen.set(vid, { zone: cur.zone, enter: world.time, x: cur.x, y: cur.y });
    }
  }
}

/**
 * PET near misses: pairs of vehicles that occupied conflicting movement zones.
 * PET = time between the first interval's exit and the second's entry (0 when
 * intervals overlap, which is collision territory and skipped here).
 */
export function petNearMisses(world, { petSeconds = CONFLICT_THRESHOLDS.petSeconds, petWindowSeconds = CONFLICT_THRESHOLDS.petWindowSeconds } = {}) {
  const events = [];
  const { network } = world;
  const cutoff = world.time - petWindowSeconds;
  for (const [m1, conflicts] of world.conflicts ?? []) {
    if (!network.movements[m1]) continue; // only movement zones produce PET
    const hist1 = (world.zoneHistory?.get(m1) ?? []).filter((r) => r.exit >= cutoff);
    if (hist1.length === 0) continue;
    for (const m2 of conflicts) {
      if (!network.movements[m2] || m2 <= m1) continue; // each pair once
      const hist2 = (world.zoneHistory?.get(m2) ?? []).filter((r) => r.exit >= cutoff);
      for (const a of hist1) {
        for (const b of hist2) {
          let gap;
          let later;
          if (b.enter >= a.exit) {
            gap = b.enter - a.exit;
            later = b;
          } else if (a.enter >= b.exit) {
            gap = a.enter - b.exit;
            later = a;
          } else {
            continue; // overlapping occupancy -> collision domain
          }
          if (gap > 0 && gap < petSeconds) {
            events.push({
              type: 'near-miss-pet',
              time: later.enter,
              x: later.nx,
              y: later.ny,
              vehicles: [a.vid, b.vid],
              pet: Number(gap.toFixed(3)),
              zones: [m1, m2],
            });
          }
        }
      }
    }
  }
  return events;
}

// ---------- vehicle–pedestrian strikes (M4-02) ----------

// Pedestrian body allowance beyond the vehicle's oriented box, in meters.
const PED_MARGIN = 0.3;

/**
 * Engine system: record an incident when a pedestrian's position falls
 * inside a vehicle's oriented box. Runs every tick because a strike overlap
 * lasts well under the 1 s conflict-sample interval. Incidents are deduped
 * per ped-vehicle pair via world._pedOpen so one overlap counts once.
 * Results land in world.pedStrikeEvents; the batch harness reports the count.
 */
export function pedStrikeSystem(world) {
  const peds = world.pedestrians;
  if (!world.pedStrikeEvents) world.pedStrikeEvents = [];
  const open = (world._pedOpen ??= new Set());
  if (!peds || peds.length === 0 || world.vehicles.length === 0) {
    open.clear();
    return;
  }
  // Pose each vehicle once per tick; the cache is shared with the samplers.
  const vs = world.vehicles.map((v) => {
    const p = vehiclePoseCached(world, v);
    return { v, x: p.x, y: p.y, c: Math.cos(p.heading), s: Math.sin(p.heading) };
  });
  const seen = new Set();
  for (const ped of peds) {
    for (const { v, x, y, c, s } of vs) {
      const dx = ped.x - x;
      const dy = ped.y - y;
      const reach = Math.hypot(v.length / 2 + PED_MARGIN, v.width / 2 + PED_MARGIN);
      if (dx * dx + dy * dy > reach * reach) continue;
      const along = dx * c + dy * s;
      const lat = -dx * s + dy * c;
      if (Math.abs(along) > v.length / 2 + PED_MARGIN) continue;
      if (Math.abs(lat) > v.width / 2 + PED_MARGIN) continue;
      const key = `${ped.id}|${v.id}`;
      seen.add(key);
      if (!open.has(key)) {
        open.add(key);
        world.pedStrikeEvents.push({
          type: 'collision-ped',
          time: world.time,
          x: ped.x,
          y: ped.y,
          vehicles: [v.id, ped.id],
        });
      }
    }
  }
  for (const k of [...open]) if (!seen.has(k)) open.delete(k);
}

/** All conflict events for the current world state. */
export function collectConflictEvents(world) {
  return [...detectCollisions(world), ...ttcNearMisses(world), ...petNearMisses(world)];
}
