#!/usr/bin/env node
// Distil the final experiment results into the small JSON file the in-app
// results panel reads (M6-09).
//
// Usage: node src/batch/resultsData.js [--dir=results/final] [--out=src/ui/resultsData.json]
//
// It reuses buildFindings() from findings.js, so the panel shows exactly the
// paired effects (V2X minus matched baseline, same seeds, mean +/- 95% CI) that
// docs/e1-e6-findings.md prints. Nothing is recomputed or smoothed here, only
// reshaped. A test regenerates this file and fails if the committed copy has
// drifted from results/final.
//
// Output is deterministic (no timestamps) so it diffs cleanly.

import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { buildFindings, verdict } from './findings.js';

/** Metrics the panel can chart, in menu order. */
export const PANEL_METRICS = [
  { key: 'avgDelaySeconds', label: 'Delay', unit: 's', digits: 2, lowerIsBetter: true },
  { key: 'avgStopsPerVehicle', label: 'Stops per vehicle', unit: '', digits: 2, lowerIsBetter: true },
  { key: 'throughputPerHour', label: 'Throughput', unit: 'veh/h', digits: 0, lowerIsBetter: false },
  { key: 'petNearMisses', label: 'PET near-misses', unit: 'per run', digits: 1, lowerIsBetter: true },
  { key: 'ttcNearMisses', label: 'TTC near-misses', unit: 'per run', digits: 0, lowerIsBetter: true },
  { key: 'collisions', label: 'Collisions', unit: 'per run', digits: 2, lowerIsBetter: true },
  { key: 'pedStrikes', label: 'Pedestrian strikes', unit: 'per run', digits: 1, lowerIsBetter: true },
];

const EXPERIMENTS = {
  e1: { title: 'E1  Baseline vs V2X', seeds: 100, demand: 200 },
  e2: { title: 'E2  Adoption sweep', seeds: 100, demand: 200, xKey: 'penetrationRate', xLabel: 'V2X adoption' },
  e3: { title: 'E3  Network conditions', seeds: 30, demand: 200 },
  e4: { title: 'E4  Demand sweep', seeds: 30, demand: null, xKey: 'demand', xLabel: 'Demand (veh/h/approach)' },
  e5: { title: 'E5  Radio occlusion', seeds: 30, demand: 200 },
  e6: { title: 'E6  Emergency priority', seeds: 30, demand: 200 },
};

const pick = (d) => ({ mean: d.mean, ci95: d.ci95, n: d.n });

export function buildResultsData(dir = 'results/final') {
  const findings = buildFindings(dir);
  const out = { source: dir, warmupSeconds: 300, metrics: PANEL_METRICS, experiments: {} };
  for (const [id, meta] of Object.entries(EXPERIMENTS)) {
    const rows = findings[id].map((c) => {
      const effects = {};
      for (const m of PANEL_METRICS) effects[m.key] = pick(c.diffs[m.key]);
      if (c.diffs.emAvgDelaySeconds) effects.emAvgDelaySeconds = pick(c.diffs.emAvgDelaySeconds);
      return {
        condition: c.label,
        arm: c.arm,
        x: meta.xKey ? c.sample[meta.xKey] : null,
        seeds: c.diffs.avgDelaySeconds.n,
        effects,
        verdict: verdict(c.diffs.avgDelaySeconds),
      };
    });
    out.experiments[id] = { title: meta.title, seeds: meta.seeds, xLabel: meta.xLabel ?? null, rows };
  }
  return out;
}

function main() {
  const arg = (name, dflt) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? dflt;
  const data = buildResultsData(arg('dir', 'results/final'));
  const out = arg('out', 'src/ui/resultsData.json');
  writeFileSync(out, JSON.stringify(data, null, 1) + '\n');
  console.log(`wrote ${out} (${readFileSync(out).length} bytes)`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
