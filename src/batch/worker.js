// Worker-thread entry point for the batch runner.
// Receives { tasks: [{ experimentId, seed, ...config }] } via workerData and
// posts back one flat result row per task.

import { parentPort, workerData } from 'node:worker_threads';
import { runSimulation } from './harness.js';

const rows = [];
for (const task of workerData.tasks) {
  const { experimentId, seed, ...config } = task;
  rows.push({ experimentId, seed, ...config, ...runSimulation({ seed, ...config }) });
}
parentPort.postMessage(rows);
