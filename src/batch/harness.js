// Simulation harness for batch runs (M5-01).
//
// runSimulation(config) executes one headless run and returns a flat record
// of metrics. Until M2 metrics (throughput, delay, conflicts) land, it
// reports engine/signal stats only — the batch machinery does not change
// when real metrics are added; they just become extra fields here.

import { createEngine } from '../sim/engine.js';
import { createSignalController, signalSystem, DEFAULT_PLAN } from '../sim/signal.js';

const DEFAULT_TICKS = 20000; // 1000 s of sim time at DT = 0.05

/**
 * @param {object} config
 * @param {number} config.seed run seed (required for reproducibility)
 * @param {number} [config.ticks] ticks to simulate
 * @param {object} [config.signalPlan] optional signal plan override
 */
export function runSimulation({ seed, ticks = DEFAULT_TICKS, signalPlan } = {}) {
  if (!Number.isInteger(seed)) throw new Error('runSimulation requires an integer seed');
  const signal = createSignalController({ plan: signalPlan ?? DEFAULT_PLAN });
  const engine = createEngine({ seed, systems: [signalSystem(signal)] });
  engine.run(ticks);

  const s = signal.getState();
  return {
    seed,
    ticks,
    simulatedSeconds: engine.world.time,
    finalPhase: s.phaseId,
    finalStage: s.stage,
    signalCycleTime: s.cycleTime,
  };
}
