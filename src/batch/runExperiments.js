#!/usr/bin/env node
// Batch experiment runner (M5-01).
//
// Usage:
//   node src/batch/runExperiments.js [--seeds=N] [--seed-start=S] [--experiment=ID]
//                                    [--out=DIR] [--workers=N]
//
// --seed-start=S runs seeds S..S+N-1 (default S=1) so a long experiment can
// be split into chunks and recombined with src/batch/merge.js.
//
// Runs every config x seed of each experiment in EXPERIMENTS across worker
// threads, then writes results/<tag>.json and results/<tag>.csv.
// From inside src/: `node batch/runExperiments.js` also works.

import { Worker } from 'node:worker_threads';
import { availableParallelism } from 'node:os';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { EXPERIMENTS } from './experiments.js';

function parseArgs(argv) {
  const args = { seeds: null, seedStart: 1, experiment: null, out: 'results', workers: null };
  for (const a of argv) {
    if (a.startsWith('--seeds=')) args.seeds = Number(a.slice(8));
    else if (a.startsWith('--seed-start=')) args.seedStart = Number(a.slice(13));
    else if (a.startsWith('--experiment=')) args.experiment = a.slice(13);
    else if (a.startsWith('--out=')) args.out = a.slice(6);
    else if (a.startsWith('--workers=')) args.workers = Number(a.slice(10));
    else if (a === '--help' || a === '-h') args.help = true;
    else throw new Error(`unknown argument: ${a}`);
  }
  return args;
}

function buildTasks(experiments, seedOverride, seedStart = 1) {
  const tasks = [];
  for (const exp of experiments) {
    const nSeeds = seedOverride ?? exp.seeds;
    for (const config of exp.configs) {
      for (let seed = seedStart; seed < seedStart + nSeeds; seed++) {
        tasks.push({ experimentId: exp.id, seed, ...config });
      }
    }
  }
  return tasks;
}

function chunkRoundRobin(tasks, n) {
  const chunks = Array.from({ length: n }, () => []);
  tasks.forEach((t, i) => chunks[i % n].push(t));
  return chunks.filter((c) => c.length > 0);
}

function runWorker(chunk) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./worker.js', import.meta.url), {
      workerData: { tasks: chunk },
    });
    worker.once('message', resolve);
    worker.once('error', reject);
    worker.once('exit', (code) => {
      if (code !== 0) reject(new Error(`worker exited with code ${code}`));
    });
  });
}

function csvEscape(value) {
  if (value === null || value === undefined) return '';
  const s = typeof value === 'object' ? JSON.stringify(value) : String(value);
  return /[",\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
}

function toCsv(rows) {
  const columns = [...new Set(rows.flatMap((r) => Object.keys(r)))];
  const lines = [columns.join(',')];
  for (const row of rows) lines.push(columns.map((c) => csvEscape(row[c])).join(','));
  return lines.join('\n') + '\n';
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log('Usage: node src/batch/runExperiments.js [--seeds=N] [--seed-start=S] [--experiment=ID] [--out=DIR] [--workers=N]');
    return;
  }

  const experiments = args.experiment
    ? EXPERIMENTS.filter((e) => e.id === args.experiment)
    : EXPERIMENTS;
  if (experiments.length === 0) throw new Error(`no experiment named "${args.experiment}"`);

  const tasks = buildTasks(experiments, args.seeds, args.seedStart);
  const nWorkers = Math.max(1, Math.min(args.workers ?? availableParallelism(), tasks.length));
  console.log(`running ${tasks.length} simulations on ${nWorkers} worker(s)`);

  const chunks = chunkRoundRobin(tasks, nWorkers);
  const results = (await Promise.all(chunks.map(runWorker))).flat();

  mkdirSync(args.out, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const base = join(args.out, `experiments-${stamp}`);
  writeFileSync(`${base}.json`, JSON.stringify({ generatedAt: new Date().toISOString(), results }, null, 2));
  writeFileSync(`${base}.csv`, toCsv(results));
  console.log(`wrote ${base}.json and ${base}.csv (${results.length} rows)`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
