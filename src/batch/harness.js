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
import { buildSystems } from '../policy/buildSystems.js';
import { buildNetwork } from '../sim/network.js';
import { computeFlowMetrics } from '../metrics/flow.js';
import { petNearMisses } from '../metrics/conflicts.js';
import { v2xNetworkStats } from '../v2x/stats.js';
import { fleetEmissionsProxy } from '../metrics/emissions.js';
import { DEMAND, EMERGENCY, PEDESTRIAN } from '../sim/config.js';

const DEFAULT_TICKS = 36000; // 30 sim-minutes at DT = 0.05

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
  // System list comes from the shared builder so the live app and the
  // experiments run the same code path (M3-07, M6-03).
  const { systems, penetrationRate: pen } = buildSystems({
    policy,
    demand,
    penetrationRate,
    emergencyRate,
    pedRate,
    channel,
    signalPlan,
    signalOptions,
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
    pedStrikes: (world.pedStrikeEvents ?? []).length,
    ttcNearMisses: world.ttcCount,
    petNearMisses: petNearMisses(world, { petWindowSeconds: world.time }).length,
    co2Kg: emissions.co2Kg,
    ...v2xNetworkStats(world),
  };
}
