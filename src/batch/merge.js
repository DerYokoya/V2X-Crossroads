#!/usr/bin/env node
// Merge chunked batch outputs (M5-01/M5-03).
//
// Usage:
//   node src/batch/merge.js <out.json> <chunk1.json> [chunk2.json ...]
//
// Concatenates the `results` rows of several runExperiments.js JSON files
// (typically different --seed-start chunks of one experiment), refuses
// duplicate (experiment, config, seed) rows, and writes <out>.json plus a
// matching <out>.csv.

import { pathToFileURL } from 'node:url';
import { readFileSync, writeFileSync } from 'node:fs';

const CONFIG_FIELDS = [
  'experimentId', 'policy', 'demand', 'penetrationRate', 'emergencyRate',
  'pedRate', 'platoon', 'channel', 'signalOptions', 'ticks', 'seed',
];

function csvEscape(value) {
  if (value === null || value === undefined) return '';
  const s = typeof value === 'object' ? JSON.stringify(value) : String(value);
  return /[",\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
}

export function mergeRows(files) {
  const seen = new Set();
  const rows = [];
  for (const f of files) {
    for (const r of JSON.parse(readFileSync(f, 'utf8')).results) {
      r.signalOptions ??= '{}'; // rows written before the signalOptions column existed
      const key = CONFIG_FIELDS.map((c) => `${r[c]}`).join('|');
      if (seen.has(key)) throw new Error(`duplicate row while merging: ${key}`);
      seen.add(key);
      rows.push(r);
    }
  }
  return rows;
}

function main() {
  const [out, ...files] = process.argv.slice(2);
  if (!out || files.length === 0) {
    console.error('usage: node src/batch/merge.js <out.json> <chunk.json> [...]');
    process.exit(1);
  }
  const rows = mergeRows(files);
  const base = out.replace(/\.json$/, '');
  writeFileSync(`${base}.json`, JSON.stringify({ generatedAt: new Date().toISOString(), merged: files.length, results: rows }, null, 2));
  const columns = [...new Set(rows.flatMap((r) => Object.keys(r)))];
  const csv = [columns.join(','), ...rows.map((r) => columns.map((c) => csvEscape(r[c])).join(','))].join('\n') + '\n';
  writeFileSync(`${base}.csv`, csv);
  console.log(`merged ${files.length} files -> ${base}.json/.csv (${rows.length} rows)`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}
