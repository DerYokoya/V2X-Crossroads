// Engine system list for one policy configuration (M3-07, shared by M5-01 and M6-03).
//
// The batch harness and the live app both build their engines from this one
// function, so a run in the browser follows exactly the same code path as an
// experiment run. There is no "demo mode" physics.
//
// Order matters for determinism: signal, spawn, [v2x], [pedestrians],
// vehicles, zone tracker, conflict sampler.

import { createSpawnSystem } from '../agents/spawn.js';
import { vehicleSystem } from '../agents/vehicle.js';
import { createPedSpawnSystem, pedestrianSystem } from '../agents/pedestrian.js';
import { createV2xSystem } from '../v2x/v2v.js';
import { createChannel } from '../v2x/channel.js';
import { signalSystem, DEFAULT_PLAN } from '../sim/signal.js';
import { createSignalForPolicy, policyConfig } from './policies.js';
import { detectCollisions, ttcNearMisses, zoneTrackerSystem, pedStrikeSystem } from '../metrics/conflicts.js';
import { DEMAND, EMERGENCY, PEDESTRIAN } from '../sim/config.js';

/** Ticks between conflict-event samples (1 s at DT = 0.05). */
export const SAMPLE_EVERY = 20;

/**
 * @param {object} config
 * @param {string} [config.policy]          'baseline' | 'v2x' | 'v2x-adaptive'
 * @param {number} [config.demand]          veh/h per approach
 * @param {number} [config.penetrationRate] overrides the policy's equipped fraction
 * @param {number} [config.emergencyRate]   emergency veh/h per approach (0 disables)
 * @param {number} [config.pedRate]         pedestrians/h per approach (0 disables)
 * @param {object} [config.channel]         overrides for createChannel
 * @param {object} [config.signalPlan]      fixed-time plan override
 * @param {object} [config.signalOptions]   adaptive controller overrides
 * @param {Function} [config.onConflictSample] optional (world, collisions, nearMisses)
 *        callback, called once per sample. Read-only; used by the live UI to
 *        highlight involved vehicles. Never passed by the batch harness.
 * @returns {{systems: Function[], penetrationRate: number}}
 */
export function buildSystems({
  policy = 'baseline',
  demand = DEMAND.ratePerApproachPerHour,
  penetrationRate,
  emergencyRate = EMERGENCY.ratePerApproachPerHour,
  pedRate = PEDESTRIAN.ratePerApproachPerHour,
  channel = {},
  signalPlan,
  signalOptions = {},
  onConflictSample,
} = {}) {
  const p = policyConfig(policy);
  const pen = penetrationRate ?? p.penetrationRate;

  const systems = [
    signalSystem(createSignalForPolicy(policy, { plan: signalPlan ?? DEFAULT_PLAN, ...signalOptions })),
    createSpawnSystem({
      penetrationRate: pen,
      ratePerApproachPerHour: demand,
      emergencyRatePerApproachPerHour: emergencyRate,
    }),
  ];
  if (p.v2x) systems.push(createV2xSystem(createChannel(channel)));
  if (pedRate > 0) {
    systems.push(createPedSpawnSystem({ ratePerApproachPerHour: pedRate }), pedestrianSystem);
  }
  systems.push(vehicleSystem, zoneTrackerSystem, pedStrikeSystem);

  // Conflict-event counters sampled during the run: collisions and TTC
  // near-misses are instantaneous, so they must be accumulated tick-by-tick.
  // PET near-misses come from zoneTrackerSystem's interval history at the end.
  systems.push((world) => {
    if (world.tick % SAMPLE_EVERY !== 0) return;
    const collisions = detectCollisions(world);
    const nearMisses = ttcNearMisses(world);
    world.collisionCount = (world.collisionCount ?? 0) + collisions.length;
    world.ttcCount = (world.ttcCount ?? 0) + nearMisses.length;
    if (onConflictSample) onConflictSample(world, collisions, nearMisses);
  });

  return { systems, penetrationRate: pen };
}
