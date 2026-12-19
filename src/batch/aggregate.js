#!/usr/bin/env node
// Aggregation and confidence intervals (M5-02).
//
// Usage:
//   node src/batch/aggregate.js <results.json> [--out=DIR]
//
// Reads a runExperiments.js JSON file, groups rows by experiment and config,
// and reports mean +/- 95% CI per metric. Because every config runs the same
// seed list, comparisons against a reference arm are PAIRED: the CI is on the
// per-seed difference, which is much tighter than comparing independent CIs.
//
// Writes <name>.summary.json, .summary.csv and prints a markdown report.

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, basename } from 'node:path';

// Two-sided 95% t critical values by degrees of freedom (df = n - 1).
// Normal approximation (1.96) is fine for df >= 30.
const T_CRIT = {
  1: 12.706, 2: 4.303, 3: 3.182, 4: 2.776, 5: 2.571, 6: 2.447, 7: 2.365,
  8: 2.306, 9: 2.262, 10: 2.228, 11: 2.201, 12: 2.179, 13: 2.16, 14: 2.145,
  15: 2.131, 16: 2.12, 17: 2.11, 18: 2.101, 19: 2.093, 20: 2.086,
  21: 2.08, 22: 2.074, 23: 2.069, 24: 2.064, 25: 2.06, 26: 2.056,
  27: 2.052, 28: 2.048, 29: 2.045, 30: 2.042,
};
function tCrit(df) {
  if (df <= 0) return NaN;
  if (df > 30) return 1.96;
  return T_CRIT[df] ?? 1.96;
}

const METRICS = [
  'throughputPerHour',
  'avgDelaySeconds',
  'avgTravelSeconds',
  'avgStopsPerVehicle',
  'idleShare',
  'signalViolations',
  'collisions',
  'ttcNearMisses',
  'petNearMisses',
  'emAvgDelaySeconds',
  'emCompleted',
  'co2Kg',
  'v2xDelivered',
  'v2xDropped',
];

// Config fields that identify an arm (everything except seed/results).
const CONFIG_FIELDS = [
  'policy', 'demand', 'penetrationRate', 'emergencyRate', 'pedRate',
  'platoon', 'channel', 'ticks',
];

function configKey(row) {
  return CONFIG_FIELDS.map((f) => `${f}=${row[f]}`).join('|');
}

function stats(values) {
  const n = values.length;
  if (n === 0) return { n: 0, mean: NaN, ci95: NaN };
  const mean = values.reduce((a, b) => a + b, 0) / n;
  if (n === 1) return { n, mean, ci95: 0 };
  const sd = Math.sqrt(values.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1));
  return { n, mean, ci95: tCrit(n - 1) * (sd / Math.sqrt(n)) };
}

function summarize(rows) {
  const out = {};
  for (const m of METRICS) {
    const vals = rows.map((r) => r[m]).filter((v) => typeof v === 'number' && Number.isFinite(v));
    const s = stats(vals);
    out[m] = { mean: s.mean, ci95: s.ci95, n: s.n };
  }
  return out;
}

function pairedDiff(a, b, metric) {
  // Per-seed differences b - a on shared seeds.
  const bySeedA = new Map(a.map((r) => [r.seed, r[metric]]));
  const diffs = [];
  for (const r of b) {
    const va = bySeedA.get(r.seed);
    const vb = r[metric];
    if (typeof va === 'number' && typeof vb === 'number') diffs.push(vb - va);
  }
  const s = stats(diffs);
  return { ...s, metric };
}

function fmt(x, digits = 2) {
  return Number.isFinite(x) ? x.toFixed(digits) : 'n/a';
}

export function aggregate(rows) {
  // Group by experiment then config.
  const experiments = new Map();
  for (const r of rows) {
    const exp = r.experimentId ?? 'unknown';
    if (!experiments.has(exp)) experiments.set(exp, new Map());
    const arms = experiments.get(exp);
    const key = configKey(r);
    if (!arms.has(key)) arms.set(key, { key, sample: r, rows: [] });
    arms.get(key).rows.push(r);
  }

  const report = {};
  for (const [expId, arms] of experiments) {
    const armList = [...arms.values()].map((a) => ({
      config: a.key,
      sample: {
        policy: a.sample.policy,
        demand: a.sample.demand,
        penetrationRate: a.sample.penetrationRate,
        channel: a.sample.channel,
        pedRate: a.sample.pedRate,
        emergencyRate: a.sample.emergencyRate,
        platoon: a.sample.platoon,
      },
      n: a.rows.length,
      metrics: summarize(a.rows),
      _rows: a.rows,
    }));

    // Reference arm: baseline policy if present, else the first config.
    const refIdx = armList.findIndex((a) => a.sample.policy === 'baseline');
    const ref = armList[refIdx === -1 ? 0 : refIdx];
    const comparisons = {};
    for (const arm of armList) {
      if (arm === ref) continue;
      comparisons[arm.config] = {};
      for (const m of METRICS) comparisons[arm.config][m] = pairedDiff(ref._rows, arm._rows, m);
    }
    for (const a of armList) delete a._rows;
    report[expId] = { reference: ref.config, arms: armList, pairedVsReference: comparisons };
  }
  return report;
}

function markdown(report) {
  const lines = [];
  for (const [expId, exp] of Object.entries(report)) {
    lines.push(`\n## ${expId} (reference: ${exp.reference})\n`);
    lines.push('| arm | n | delay s | throughput /h | stops/veh | TTC | PET | coll | em delay |');
    lines.push('|---|---|---|---|---|---|---|---|---|');
    for (const a of exp.arms) {
      const m = a.metrics;
      lines.push(
        `| ${a.sample.policy} pen=${a.sample.penetrationRate} dem=${a.sample.demand} ch=${a.sample.channel} | ${a.n} ` +
          `| ${fmt(m.avgDelaySeconds.mean)}±${fmt(m.avgDelaySeconds.ci95)} ` +
          `| ${fmt(m.throughputPerHour.mean, 0)}±${fmt(m.throughputPerHour.ci95, 0)} ` +
          `| ${fmt(m.avgStopsPerVehicle.mean)}±${fmt(m.avgStopsPerVehicle.ci95)} ` +
          `| ${fmt(m.ttcNearMisses.mean, 0)} ` +
          `| ${fmt(m.petNearMisses.mean, 0)} ` +
          `| ${fmt(m.collisions.mean, 1)} ` +
          `| ${fmt(m.emAvgDelaySeconds.mean)} |`,
      );
    }
    lines.push('\nPaired difference vs reference (mean ± 95% CI of per-seed diffs):\n');
    for (const [cfg, comps] of Object.entries(exp.pairedVsReference)) {
      const d = comps.avgDelaySeconds;
      const t = comps.ttcNearMisses;
      lines.push(
        `- ${cfg}: delay ${fmt(d.mean)}±${fmt(d.ci95)} s, TTC misses ${fmt(t.mean, 0)}±${fmt(t.ci95, 0)}`,
      );
    }
  }
  return lines.join('\n');
}

function toCsv(report) {
  const rows = [];
  for (const [expId, exp] of Object.entries(report)) {
    for (const a of exp.arms) {
      const base = {
        experiment: expId,
        reference: exp.reference === a.config,
        config: a.config,
        policy: a.sample.policy,
        demand: a.sample.demand,
        penetrationRate: a.sample.penetrationRate,
        channel: a.sample.channel,
        n: a.n,
      };
      for (const m of METRICS) {
        rows.push({
          ...base,
          metric: m,
          mean: a.metrics[m].mean,
          ci95: a.metrics[m].ci95,
        });
      }
    }
  }
  const columns = [...new Set(rows.flatMap((r) => Object.keys(r)))];
  const esc = (v) => {
    if (v === null || v === undefined) return '';
    const s = String(v);
    return /[",\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
  };
  return [columns.join(','), ...rows.map((r) => columns.map((c) => esc(r[c])).join(','))].join('\n') + '\n';
}

function main() {
  const [file, ...rest] = process.argv.slice(2);
  if (!file) {
    console.error('usage: node src/batch/aggregate.js <results.json> [--out=DIR]');
    process.exit(1);
  }
  const outIdx = rest.indexOf('--out');
  const outDir = outIdx >= 0 ? rest[outIdx + 1] : '.';
  const { results } = JSON.parse(readFileSync(file, 'utf8'));
  const report = aggregate(results);

  const stamp = basename(file).replace(/\.json$/, '');
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, `${stamp}.summary.json`), JSON.stringify(report, null, 2));
  writeFileSync(join(outDir, `${stamp}.summary.csv`), toCsv(report));
  console.log(markdown(report));
  console.log(`\nwrote ${join(outDir, stamp + '.summary.json')} and .summary.csv`);
}

if (process.argv[1] && import.meta.url === new URL(`file:///${process.argv[1].replaceAll('\\', '/')}`).href) {
  main();
}
