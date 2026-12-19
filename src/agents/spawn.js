// Vehicle spawning from demand (M1-05).
//
// Each approach gets an independent Poisson arrival process: exponential
// inter-arrival times drawn from the `demand` RNG stream at the configured
// rate (vehicles/hour). A spawn is delayed, not dropped, while the lane's
// entrance is blocked, so realized demand never exceeds road capacity.
//
// Headless: deterministic via world.streams.demand only.

import { APPROACH_IDS } from '../sim/network.js';
import { createVehicle, VEHICLE_TYPES, vehicleRoute } from './vehicle.js';
import { DEMAND, EMERGENCY, SIGNAL, V2X } from '../sim/config.js';

// How far back along an inbound lane must be clear before a vehicle may spawn.
const SPAWN_CLEAR_GAP = 12; // m between the leader's rear bumper and s = 0
const RETRY_SECONDS = 0.25; // re-check a blocked spawn this often

function pickMovementType(rng, mix = DEMAND) {
  const r = rng.next();
  if (r < mix.left) return 'left';
  if (r < mix.left + mix.straight) return 'straight';
  return 'right';
}

function pickVehicleType(rng) {
  const r = rng.next();
  if (r < VEHICLE_TYPES.car.share) return 'car';
  if (r < VEHICLE_TYPES.car.share + VEHICLE_TYPES.van.share) return 'van';
  return 'truck';
}

function laneIsClear(world, laneId, newLength) {
  // The spawn point is s = 0; the leader's rear bumper must be past the gap.
  for (const o of world.vehicles) {
    if (o.route[o.seg] === laneId && o.s - o.length < SPAWN_CLEAR_GAP + newLength) {
      return false;
    }
  }
  return true;
}

function trySpawn(world, approachId, penetrationRate, overrides = {}) {
  const { network, streams } = world;
  const approach = network.approaches[approachId];
  const rng = streams.demand;

  const movementType = pickMovementType(rng);
  const candidates = approach.inboundLanes.filter((laneId) =>
    network.lanes[laneId].movements.includes(movementType),
  );
  if (candidates.length === 0) return false;
  const laneId = candidates[rng.int(0, candidates.length - 1)];

  const type = overrides.type ?? pickVehicleType(rng);
  const length = VEHICLE_TYPES[type].length;
  if (!laneIsClear(world, laneId, length)) return false;

  const route = vehicleRoute(network, laneId, movementType);
  if (!route) return false;
  // Per-driver reaction time from the behavior stream (M2-01), ~N(1.1, 0.25) s.
  const reactionTime = Math.min(2.0, Math.max(0.5, world.streams.behavior.normal(1.1, 0.25)));
  // Baseline signal-violation propensity (M2-06), same stream. Emergency
  // vehicles obey signals like everyone else — priority comes from signal
  // preemption and others yielding, not from unprotected red-running, which
  // would collide with non-yielding traffic.
  const vr = world.streams.behavior.next();
  const signalViolation =
    vr < SIGNAL.violationRedShare
      ? 'red'
      : vr < SIGNAL.violationRedShare + SIGNAL.violationYellowShare
        ? 'yellow'
        : null;
  const vehicle = createVehicle({
    id: world.vehicleSeq,
    approach: approachId,
    type,
    route,
    movementType,
    reactionTime,
    signalViolation,
    emergency: overrides.emergency ?? false,
    // V2X equipment (M3-03): drawn from the network stream so demand and
    // driver-behavior draws are never perturbed. At 0% penetration the draw
    // is skipped entirely, keeping the run bit-identical to baseline.
    // Emergency vehicles are always equipped — they cannot request priority
    // without a radio.
    equipped:
      (overrides.emergency ?? false) ||
      (penetrationRate > 0 ? world.streams.network.chance(penetrationRate) : false),
  });
  world.vehicleSeq += 1;
  vehicle.spawnTime = world.time;
  world.vehicles.push(vehicle);
  return true;
}

/**
 * Engine system factory. `ratePerApproachPerHour` defaults to DEMAND's value.
 */
export function createSpawnSystem({
  ratePerApproachPerHour = DEMAND.ratePerApproachPerHour,
  penetrationRate = V2X.penetrationRate,
  emergencyRatePerApproachPerHour = EMERGENCY.ratePerApproachPerHour,
} = {}) {
  const meanHeadway = 3600 / ratePerApproachPerHour; // seconds between arrivals
  return (world) => {
    if (!world.spawnState) world.spawnState = {};
    for (const approachId of APPROACH_IDS) {
      let st = world.spawnState[approachId];
      if (!st) {
        // First arrival is one exponential draw out, not at t = 0.
        st = world.spawnState[approachId] = {
          nextAt: world.time + world.streams.demand.exponential(meanHeadway),
        };
      }
      while (st.nextAt <= world.time) {
        if (trySpawn(world, approachId, penetrationRate)) {
          st.nextAt += world.streams.demand.exponential(meanHeadway);
        } else {
          // Lane blocked: retry soon instead of dropping the vehicle.
          st.nextAt = world.time + RETRY_SECONDS;
          break;
        }
      }
    }

    // Emergency channel (M4-01): a separate low-rate Poisson per approach.
    // Draws come after the regular demand draws so ordinary traffic is
    // unaffected; the spawn itself still consumes demand-stream draws.
    if (emergencyRatePerApproachPerHour > 0) {
      const emHeadway = 3600 / emergencyRatePerApproachPerHour;
      for (const approachId of APPROACH_IDS) {
        const key = `emg:${approachId}`;
        let est = world.spawnState[key];
        if (!est) {
          est = world.spawnState[key] = {
            nextAt: world.time + world.streams.demand.exponential(emHeadway),
          };
        }
        while (est.nextAt <= world.time) {
          if (trySpawn(world, approachId, penetrationRate, { type: 'emergency', emergency: true })) {
            est.nextAt += world.streams.demand.exponential(emHeadway);
          } else {
            est.nextAt = world.time + RETRY_SECONDS;
            break;
          }
        }
      }
    }
  };
}
