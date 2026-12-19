// Simulation harness for batch runs (M5-01/M5-03).
//
// runSimulation(config) executes one headless run of the REAL sim — signal
// policy, demand spawning, V2X channel, pedestrians, emergency vehicles —
// and returns a flat record of metrics for aggregation (M5-02).
//
// Config fields (all optional except seed):
//   seed            integer run seed (required)
//   ticks           ticks to simulate (default 36000 = 30 sim-minutes)
//   warmupSeconds   flow-metrics warmup (default 300)
//   policy          'baseline' | 'v2x' | 'v2x-adaptive' (default 'baseline')
//   demand          veh/h per approach (default DEMAND.ratePerApproachPerHour)
//   penetrationRate override for the policy's equipped fraction
//   emergencyRate   emergency veh/h per approach (default EMERGENCY rate; 0 disables)
//   pedRate         pedestrians/h per approach (default PEDESTRIAN rate; 0 disables)
//   platoon         false disables M4-03 platooning for ablation
//   channel         overrides merged into createChannel (latency/jitter/lossRate/range/occlusion)
//   signalPlan      optional signal plan override for the fixed controller
//   signalOptions   overrides for the adaptive controller (e.g. { preemption: false })

import { createEngine } from '../sim/engine.js';
import { createSpawnSystem } from '../agents/spawn.js';
import { vehicleSystem } from '../agents/vehicle.js';
import { createPedSpawnSystem, pedestrianSystem } from '../agents/pedestrian.js';
import { createV2xSystem } from '../v2x/v2v.js';
import { createChannel } from '../v2x/channel.js';
import { signalSystem, DEFAULT_PLAN } from '../sim/signal.js';
import { createSignalForPolicy, policyConfig } from '../policy/policies.js';
import { buildNetwork } from '../sim/network.js';
import { computeFlowMetrics } from '../metrics/flow.js';
import {
  detectCollisions,
  ttcNearMisses,
  petNearMisses,
  zoneTrackerSystem,
} from '../metrics/conflicts.js';
import { v2xNetworkStats } from '../v2x/stats.js';
import { fleetEmissionsProxy } from '../metrics/emissions.js';
import { DEMAND, EMERGENCY, PEDESTRIAN } from '../sim/config.js';

const DEFAULT_TICKS = 36000; // 30 sim-minutes at DT = 0.05
const SAMPLE_EVERY = 20; // ticks between conflict-event samples (1 s)

/**
 * @param {object} config see header comment
 */
export function runSimulation({
  seed,
  ticks = DEFAULT_TICKS,
  warmupSeconds = 300,
  policy = 'baseline',
  demand = DEMAND.ratePerApproachPerHour,
  penetrationRate,
  emergencyRate = EMERGENCY.ratePerApproachPerHour,
  pedRate = PEDESTRIAN.ratePerApproachPerHour,
  platoon = true,
  channel = {},
  signalPlan,
  signalOptions = {},
} = {}) {
  if (!Number.isInteger(seed)) throw new Error('runSimulation requires an integer seed');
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
  systems.push(vehicleSystem, zoneTrackerSystem);

  // Conflict-event counters sampled during the run: collisions and TTC
  // near-misses are instantaneous, so they must be accumulated tick-by-tick.
  // PET near-misses come from zoneTrackerSystem's interval history at the end.
  systems.push((world) => {
    if (world.tick % SAMPLE_EVERY !== 0) return;
    world.collisionCount = (world.collisionCount ?? 0) + detectCollisions(world).length;
    world.ttcCount = (world.ttcCount ?? 0) + ttcNearMisses(world).length;
  });

  const engine = createEngine({ seed, systems, network: buildNetwork() });
  engine.world.platoon = platoon;

  engine.run(ticks);
  const world = engine.world;

  const flow = computeFlowMetrics(world, { warmupSeconds });
  const emissions = fleetEmissionsProxy(
    (world.completed ?? []).map((v) => ({
      idleTimeSeconds: v.idleTime ?? 0,
      stopCount: v.stops ?? 0,
    })),
  );

  return {
    seed,
    ticks,
    simulatedSeconds: world.time,
    policy,
    demand,
    penetrationRate: pen,
    emergencyRate,
    pedRate,
    platoon,
    channel: JSON.stringify(channel),
    signalOptions: JSON.stringify(signalOptions),
    completed: flow.completed,
    throughputPerHour: flow.throughputPerHour,
    avgTravelSeconds: flow.avgTravelSeconds,
    avgDelaySeconds: flow.avgDelaySeconds,
    avgStopsPerVehicle: flow.avgStopsPerVehicle,
    idleShare: flow.idleShare,
    signalViolations: flow.signalViolations,
    emCompleted: flow.emergency.completed,
    emAvgDelaySeconds: flow.emergency.avgDelaySeconds,
    collisions: world.collisionCount,
    ttcNearMisses: world.ttcCount,
    petNearMisses: petNearMisses(world, { petWindowSeconds: world.time }).length,
    co2Kg: emissions.co2Kg,
    ...v2xNetworkStats(world),
  };
}
