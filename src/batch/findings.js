#!/usr/bin/env node
// Findings table across E1-E6 (M5-04/M5-05).
//
// Usage: node src/batch/findings.js [--dir=results/final]
//
// Prints one markdown table per experiment of PAIRED effects (V2X minus its
// matched baseline, same seeds): delay, throughput, stops, TTC near-misses,
// PET near-misses, collisions, with 95% CIs, and labels each row
// helps / neutral / hurts by whether the delay CI excludes zero.
// Negative delay/stops/TTC = V2X is better.

import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { matchedComparisons } from './aggregate.js';

export function load(dir, id) {
  const d = join(dir, id.split('-')[0]);
  const files = readdirSync(d).filter((n) => n.startsWith('experiments-') && n.endsWith('.json') && !n.includes('summary'));
  // A directory can hold an early partial run (timestamped name) next to the
  // final merged run (e.g. 30 seeds and 100 seeds in e1/e2). Always use the
  // one with the most runs, never just the first file alphabetically.
  let best = null;
  for (const f of files) {
    const results = JSON.parse(readFileSync(join(d, f), 'utf8')).results;
    if (!best || results.length > best.length) best = results;
  }
  return best;
}

export function verdict(d) {
  if (!Number.isFinite(d.mean) || d.n < 2) return 'n/a';
  if (Math.abs(d.mean) <= d.ci95) return 'neutral';
  return d.mean < 0 ? 'helps' : 'hurts';
}

const f = (x, k = 2) => (Number.isFinite(x) ? x.toFixed(k) : 'n/a');
const pm = (d, k = 2) => `${f(d.mean, k)}±${f(d.ci95, k)}`;

function table(title, comps) {
  const L = [`\n### ${title}\n`, '| condition | arm | delay s | throughput /h | stops/veh | TTC | PET | coll | ped | verdict (delay) |', '|---|---|---|---|---|---|---|---|---|---|'];
  for (const c of comps) {
    const d = c.diffs;
    L.push(`| ${c.label} | ${c.arm} | ${pm(d.avgDelaySeconds)} | ${pm(d.throughputPerHour, 0)} | ${pm(d.avgStopsPerVehicle)} | ${pm(d.ttcNearMisses, 0)} | ${pm(d.petNearMisses, 1)} | ${pm(d.collisions, 2)} | ${pm(d.pedStrikes, 1)} | ${verdict(d.avgDelaySeconds)} |`);
  }
  return L.join('\n');
}

export function buildFindings(dir) {
  const e1 = load(dir, 'e1');
  // E3 arms run with pedestrians on (pedRate 30), so pair them only with the
  // pedestrians-on baseline. E1 also holds a no-pedestrian ablation baseline
  // (0 strikes by construction); mixing it in corrupted the E3 ped column.
  const base200 = e1.filter((r) => r.policy === 'baseline' && r.pedRate === 30);
  const out = {};

  out.e1 = matchedComparisons(e1).map((c) => ({
    ...c,
    label: `dem ${c.sample.demand}${c.sample.pedRate === 0 ? ', no peds' : ''}`,
    arm: `${c.sample.policy} pen=${c.sample.penetrationRate}`,
  }));
  out.e2 = matchedComparisons(load(dir, 'e2')).map((c) => ({ ...c, label: 'dem 200', arm: `pen=${c.sample.penetrationRate}`, x: c.sample.penetrationRate }));
  out.e3 = matchedComparisons(load(dir, 'e3'), base200).map((c) => ({ ...c, label: `ch ${c.sample.channel}`, arm: 'v2x pen=1 vs baseline' }));
  out.e4 = matchedComparisons(load(dir, 'e4')).map((c) => ({ ...c, label: `dem ${c.sample.demand}`, arm: 'v2x pen=1', x: c.sample.demand }));
  out.e5 = matchedComparisons(load(dir, 'e5')).map((c) => ({ ...c, label: `ch ${c.sample.channel}`, arm: `pen=${c.sample.penetrationRate} vs pen=0` }));
  const e6 = load(dir, 'e6');
  out.e6 = matchedComparisons(e6).map((c) => ({ ...c, label: 'em 20/h/approach', arm: c.sample.policy === 'v2x' ? 'v2x (yield only)' : /"preemption":false/.test(c.sample.signalOptions) ? 'adaptive, no preemption' : 'adaptive + preemption' }));
  return out;
}

function main() {
  const dirArg = process.argv.find((a) => a.startsWith('--dir='));
  const dir = dirArg ? dirArg.slice(6) : 'results/final';
  const out = buildFindings(dir);
  for (const [id, comps] of Object.entries(out)) console.log(table(id.toUpperCase(), comps));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
