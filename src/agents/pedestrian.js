// Pedestrian agents and crosswalk crossings (M4-02).
//
// Each approach has one marked crosswalk PEDESTRIAN.crosswalkOffset meters
// before its stop line, spanning the full road width. Pedestrians spawn on
// the sidewalks and walk straight across.
//
// Vehicles have NO pedestrian perception — the only way they learn a
// pedestrian is on the road is a PSM radio message (V2X). That makes every
// yield a V2X effect and every occluded pedestrian a "hidden" one.
//
// Headless: spawn draws come from the network RNG stream; motion is
// deterministic kinematics.

import { PEDESTRIAN } from '../sim/config.js';
import { samplePath } from '../sim/network.js';

/**
 * Crossing geometry for one approach: a straight segment across the road at
 * the crosswalk station, plus the station's arc position on inbound lanes
 * (all inbound lanes of an approach share length and orientation).
 */
export function crosswalkPath(network, approachId) {
  const approach = network.approaches[approachId];
  const lane = network.lanes[approach.inboundLanes[0]];
  const crosswalkS = lane.length - PEDESTRIAN.crosswalkOffset;
  const c = samplePath(lane, crosswalkS);
  const heading = lane.heading;
  const halfW = approach.roadHalfWidth + network.config.laneWidth / 2;
  // Unit vector across the road (perpendicular to travel direction).
  const ax = -heading.y;
  const ay = heading.x;
  return {
    points: [
      { x: c.x - ax * halfW, y: c.y - ay * halfW },
      { x: c.x + ax * halfW, y: c.y + ay * halfW },
    ],
    length: 2 * halfW,
    crosswalkS,
    center: c,
    across: { x: ax, y: ay },
  };
}

/**
 * Is world point (x, y) inside approach's crosswalk rectangle? The rect
 * spans the road width and +/- 2 m along the approach around the crosswalk
 * station, measured back from the stop line.
 */
export function inCrosswalk(network, approachId, x, y) {
  const approach = network.approaches[approachId];
  const lane = network.lanes[approach.inboundLanes[0]];
  const end = lane.points[lane.points.length - 1]; // stop line point
  const h = lane.heading;
  const dx = x - end.x;
  const dy = y - end.y;
  const along = -(dx * h.x + dy * h.y); // >0 = before the stop line
  const lat = dx * -h.y + dy * h.x; // lateral offset from lane end
  const roadHalf = approach.roadHalfWidth + network.config.laneWidth / 2;
  return (
    along > PEDESTRIAN.crosswalkOffset - 2 &&
    along < PEDESTRIAN.crosswalkOffset + 2 &&
    Math.abs(lat) < roadHalf
  );
}

/** Advance pedestrians along their crossing paths; drop them at the end. */
export function pedestrianSystem(world, dt) {
  const list = world.pedestrians;
  for (let i = list.length - 1; i >= 0; i--) {
    const p = list[i];
    p.s += p.speed * dt;
    if (p.s >= p.path.length) {
      list.splice(i, 1);
      continue;
    }
    const t = p.s / p.path.length;
    p.x = p.path.points[0].x + (p.path.points[1].x - p.path.points[0].x) * t;
    p.y = p.path.points[0].y + (p.path.points[1].y - p.path.points[0].y) * t;
  }
}

/**
 * Spawn system factory: Poisson pedestrian arrivals per approach crosswalk,
 * drawn from the network stream. Minimum headway keeps pedestrians from
 * stacking on the same crosswalk.
 */
export function createPedSpawnSystem({
  ratePerApproachPerHour = PEDESTRIAN.ratePerApproachPerHour,
} = {}) {
  const meanHeadway = 3600 / ratePerApproachPerHour;
  const minHeadway = 4; // s between pedestrians on one crosswalk
  return (world) => {
    if (!world.pedSpawnState) world.pedSpawnState = {};
    if (!world.pedestrians) world.pedestrians = [];
    if (world.pedSeq === undefined) world.pedSeq = 0;
    for (const approachId of Object.keys(world.network.approaches)) {
      let st = world.pedSpawnState[approachId];
      if (!st) {
        st = world.pedSpawnState[approachId] = {
          nextAt: world.time + world.streams.network.exponential(meanHeadway),
        };
      }
      while (st.nextAt <= world.time) {
        const dir = world.streams.network.chance(0.5) ? 1 : -1;
        const jitter = world.streams.network.uniform(-2, 2);
        const path = crosswalkPath(world.network, approachId);
        const startS = dir > 0 ? -1.5 : path.length + 1.5;
        const endS = dir > 0 ? path.length + 1.5 : -1.5;
        const at = (s) => ({
          x: path.points[0].x + path.across.x * (s + jitter),
          y: path.points[0].y + path.across.y * (s + jitter),
        });
        const ped = {
          id: `ped${world.pedSeq++}`,
          kind: 'pedestrian',
          approach: approachId,
          path: { points: [at(startS), at(endS)], length: Math.abs(endS - startS) },
          s: 0,
          speed: PEDESTRIAN.speed * world.streams.network.uniform(0.85, 1.15),
          x: 0,
          y: 0,
        };
        const start = at(startS);
        ped.x = start.x;
        ped.y = start.y;
        world.pedestrians.push(ped);
        st.nextAt += world.streams.network.exponential(meanHeadway);
        // Keep pedestrians spaced on the same crosswalk.
        const prev = world.pedestrians[world.pedestrians.length - 2];
        if (prev && prev.approach === approachId) {
          st.nextAt = Math.max(st.nextAt, world.time + minHeadway);
        }
      }
    }
  };
}
