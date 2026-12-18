// Baseline sanity measurement (M2-07).
//
// Runs the headless sim at a chosen demand rate and reports discharge flow
// per movement (veh/h), aggregate flow metrics, and signal violations.
// Used to produce the numbers documented in docs/baseline.md.
//
// Usage: node src/batch/measureBaseline.js [ratePerApproachPerHour] [warmupSeconds] [measureSeconds] [seed]
//   defaults: 800 veh/h/approach, 1800 s warm-up, 3600 s measured, seed 42

import { createEngine } from '../sim/engine.js';
import { createSignalController, signalSystem, DEFAULT_PLAN } from '../sim/signal.js';
import { createSpawnSystem } from '../agents/spawn.js';
import { vehicleSystem } from '../agents/vehicle.js';
import { zoneTrackerSystem, collectConflictEvents } from '../metrics/conflicts.js';
import { computeFlowMetrics, dischargeByMovement } from '../metrics/flow.js';

const [rate, warmupS, measureS, seed] = process.argv.slice(2).map(Number);
const RATE = Number.isFinite(rate) ? rate : 800;
const WARMUP = Number.isFinite(warmupS) ? warmupS : 1800;
const MEASURE = Number.isFinite(measureS) ? measureS : 3600;
const SEED = Number.isFinite(seed) ? seed : 42;

const signal = createSignalController({ plan: DEFAULT_PLAN });
const engine = createEngine({
  seed: SEED,
  systems: [signalSystem(signal), createSpawnSystem({ ratePerApproachPerHour: RATE }), vehicleSystem, zoneTrackerSystem],
});

const totalTicks = Math.round(((WARMUP + MEASURE) * 1000) / 50); // DT = 0.05 s -> ticks = s*20
const warmupTick = Math.round(WARMUP * 20);

// Collect conflict events only during the measured window to keep it fast.
let collisions = 0;
let ttc = 0;
let pet = 0;
const t0 = Date.now();
for (let t = 0; t < totalTicks; t++) {
  engine.step();
  if (engine.world.tick > warmupTick && engine.world.tick % 10 === 0) {
    for (const ev of collectConflictEvents(engine.world)) {
      if (ev.type === 'collision') collisions++;
      else if (ev.type === 'near-miss-ttc') ttc++;
      else pet++;
    }
  }
}

const world = engine.world;
const discharge = dischargeByMovement(world, { warmupSeconds: WARMUP });
const flow = computeFlowMetrics(world, { warmupSeconds: WARMUP });

console.log(`seed=${SEED} demand=${RATE} veh/h/approach warmup=${WARMUP}s measure=${MEASURE}s (${((Date.now() - t0) / 1000).toFixed(1)}s wall)`);
console.log('\nDischarge per movement (veh/h):');
const ids = Object.keys(discharge).sort();
for (const id of ids) console.log(`  ${id.padEnd(18)} ${discharge[id].toFixed(0)}`);
const vals = ids.map((k) => discharge[k]);
console.log(`  min=${Math.min(...vals).toFixed(0)} max=${Math.max(...vals).toFixed(0)} mean=${(vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(0)}`);

console.log('\nFlow metrics (post-warm-up):');
console.log(`  completed=${flow.completed} throughput=${flow.throughputPerHour.toFixed(0)}/h`);
console.log(`  avgTravel=${flow.avgTravelSeconds.toFixed(1)}s avgDelay=${flow.avgDelaySeconds.toFixed(1)}s`);
console.log(`  stops/veh=${flow.avgStopsPerVehicle.toFixed(2)} idleShare=${(flow.idleShare * 100).toFixed(1)}%`);
console.log(`  signalViolations=${flow.signalViolations}`);
console.log(`  activeVehicles=${world.vehicles.length} spawned=${world.vehicleSeq}`);

console.log('\nConflicts (measured window, sampled every 10 ticks):');
console.log(`  collisions=${collisions} ttcNearMisses=${ttc} petNearMisses=${pet}`);
