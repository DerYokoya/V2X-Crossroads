// Flow metrics (M2-04): throughput, travel delay, stops, and idle time.
//
// Vehicles record spawnTime (spawn.js) and exitTime (vehicleSystem pushes
// finished vehicles onto world.completed). computeFlowMetrics() aggregates
// completed trips that spawned at or after `warmupSeconds`, so the warm-up
// period does not contaminate the statistics.
//
// Definitions:
//   travel time  = exitTime - spawnTime
//   free-flow    = total route length / vehicle's desired speed v0
//   delay        = travel time - free-flow time (always >= ~0; IDM accel and
//                  queuing only add time)
//   idle share   = sum(idleTime) / sum(travelTime) over counted vehicles
//   throughput   = counted completions / observed hours, where the observed
//                  window is [warmupSeconds, world.time]
//
// Headless: pure functions over world state.

import { pathOf } from '../agents/vehicle.js';

/** Total length of a vehicle's route in meters. */
export function routeLength(network, route) {
  let total = 0;
  for (const pid of route) total += pathOf(network, pid).length;
  return total;
}

/** Seconds a vehicle would need at its desired speed with no interaction. */
export function freeFlowSeconds(network, v) {
  return routeLength(network, v.route) / v.v0;
}

function emptyBucket() {
  return { completed: 0, travelSeconds: 0, delaySeconds: 0, stops: 0, idleSeconds: 0, violations: 0 };
}

function summarize(bucket, windowSeconds) {
  const n = bucket.completed;
  const hours = windowSeconds / 3600;
  return {
    completed: n,
    throughputPerHour: hours > 0 ? n / hours : 0,
    avgTravelSeconds: n ? bucket.travelSeconds / n : 0,
    avgDelaySeconds: n ? bucket.delaySeconds / n : 0,
    totalStops: bucket.stops,
    avgStopsPerVehicle: n ? bucket.stops / n : 0,
    totalIdleSeconds: bucket.idleSeconds,
    avgIdleSecondsPerVehicle: n ? bucket.idleSeconds / n : 0,
    idleShare: bucket.travelSeconds > 0 ? bucket.idleSeconds / bucket.travelSeconds : 0,
    signalViolations: bucket.violations,
  };
}

/**
 * Aggregate flow metrics for a finished (or in-progress) run.
 * Only vehicles that completed their route AND spawned at/after warmupSeconds
 * are counted; trips still on the road at world.time are excluded.
 */
export function computeFlowMetrics(world, { warmupSeconds = 0 } = {}) {
  const windowSeconds = Math.max(0, world.time - warmupSeconds);
  const overall = emptyBucket();
  const byApproach = {};

  for (const v of world.completed ?? []) {
    const spawnTime = v.spawnTime ?? 0;
    if (spawnTime < warmupSeconds) continue;
    const exitTime = v.exitTime ?? world.time;
    const travel = exitTime - spawnTime;
    const delay = travel - freeFlowSeconds(world.network, v);
    const stops = v.stops ?? 0;
    const idle = v.idleTime ?? 0;
    const violations = v.signalViolations ?? 0;

    const add = (b) => {
      b.completed += 1;
      b.travelSeconds += travel;
      b.delaySeconds += delay;
      b.stops += stops;
      b.idleSeconds += idle;
      b.violations += violations;
    };
    add(overall);
    const ap = (byApproach[v.approach] ??= emptyBucket());
    add(ap);
  }

  const out = {
    warmupSeconds,
    observedSeconds: windowSeconds,
    ...summarize(overall, windowSeconds),
    byApproach: {},
  };
  for (const [id, b] of Object.entries(byApproach)) {
    out.byApproach[id] = summarize(b, windowSeconds);
  }

  // Emergency vehicles (M4-01): delay = travel time - free-flow time,
  // same definition as the fleet average, reported separately.
  const em = { count: 0, delaySeconds: 0, travelSeconds: 0 };
  for (const v of world.completed ?? []) {
    if (!v.emergency || (v.spawnTime ?? 0) < warmupSeconds) continue;
    em.count += 1;
    em.delaySeconds += (v.exitTime ?? world.time) - (v.spawnTime ?? 0) - freeFlowSeconds(world.network, v);
    em.travelSeconds += (v.exitTime ?? world.time) - (v.spawnTime ?? 0);
  }
  out.emergency = {
    completed: em.count,
    avgDelaySeconds: em.count ? em.delaySeconds / em.count : 0,
    avgTravelSeconds: em.count ? em.travelSeconds / em.count : 0,
  };
  return out;
}

/**
 * Discharge flow per movement path (M2-07): completed trips whose exitTime
 * falls in [warmupSeconds, world.time], expressed as vehicles/hour. Under
 * oversaturated demand this approximates saturation flow per lane, since
 * each movement is fed by exactly one inbound lane.
 */
export function dischargeByMovement(world, { warmupSeconds = 0 } = {}) {
  const windowSeconds = Math.max(0, world.time - warmupSeconds);
  const hours = windowSeconds / 3600;
  const counts = {};
  for (const v of world.completed ?? []) {
    if ((v.exitTime ?? 0) < warmupSeconds) continue;
    const mid = v.route[1]; // movement path id
    counts[mid] = (counts[mid] ?? 0) + 1;
  }
  const perHour = {};
  for (const [id, c] of Object.entries(counts)) {
    perHour[id] = hours > 0 ? c / hours : 0;
  }
  return perHour;
}
