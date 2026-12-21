#!/usr/bin/env node
// Charts from raw results (M5-06).
//
// Usage:
//   node src/batch/charts.js <results.json> [--out=DIR]
//   node src/batch/charts.js --findings=results/final   (E1-E6 paired charts)
//
// Reads a runExperiments.js JSON file and writes dependency-free SVG charts
// into <out>/charts/ (default results/charts/):
//   - headline-benefit.svg : paired delay difference vs penetration (E2)
//   - <experimentId>.svg   : mean delay per arm with 95% CI bands, x = the
//                            swept variable (penetration, demand, or arm order)
//
// SVG output opens in any browser and embeds directly in the write-up.

import { pathToFileURL } from 'node:url';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { aggregate } from './aggregate.js';
import { buildFindings } from './findings.js';

const W = 900;
const H = 460;
const PAD = { l: 70, r: 30, t: 30, b: 60 };

function esc(s) {
  return String(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

// series: [{ name, color, points: [{x, y, lo, hi}] }]
function lineChart({ title, xLabel, yLabel, series, yDomain }) {
  const xs = series.flatMap((s) => s.points.map((p) => p.x));
  const ys = series.flatMap((s) => s.points.flatMap((p) => [p.y - (p.hi ?? 0), p.y + (p.hi ?? 0)]));
  let [x0, x1] = [Math.min(...xs), Math.max(...xs)];
  let [y0, y1] = yDomain ?? [Math.min(...ys), Math.max(...ys)];
  if (x0 === x1) x1 = x0 + 1;
  if (y0 === y1) { y0 -= 1; y1 += 1; }
  const pad = (y1 - y0) * 0.08;
  y0 -= pad; y1 += pad;
  const px = (x) => PAD.l + ((x - x0) / (x1 - x0)) * (W - PAD.l - PAD.r);
  const py = (y) => H - PAD.b - ((y - y0) / (y1 - y0)) * (H - PAD.t - PAD.b);

  const parts = [];
  parts.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" font-family="monospace" font-size="12">`);
  parts.push(`<rect width="${W}" height="${H}" fill="#ffffff"/>`);
  parts.push(`<text x="${W / 2}" y="18" text-anchor="middle" font-size="15" font-weight="bold">${esc(title)}</text>`);

  // gridlines + axis labels (5 ticks each)
  for (let i = 0; i <= 4; i++) {
    const gx = PAD.l + (i / 4) * (W - PAD.l - PAD.r);
    const gy = H - PAD.b - (i / 4) * (H - PAD.t - PAD.b);
    parts.push(`<line x1="${gx}" y1="${PAD.t}" x2="${gx}" y2="${H - PAD.b}" stroke="#ddd"/>`);
    parts.push(`<line x1="${PAD.l}" y1="${gy}" x2="${W - PAD.r}" y2="${gy}" stroke="#eee"/>`);
    const xv = x0 + (i / 4) * (x1 - x0);
    const yv = y0 + (i / 4) * (y1 - y0);
    parts.push(`<text x="${gx}" y="${H - PAD.b + 16}" text-anchor="middle" fill="#555">${xv.toFixed(2)}</text>`);
    parts.push(`<text x="${PAD.l - 8}" y="${gy + 4}" text-anchor="end" fill="#555">${yv.toFixed(1)}</text>`);
  }
  // zero line: the sign of the effect is the point of every chart here
  if (y0 < 0 && y1 > 0) parts.push(`<line x1="${PAD.l}" y1="${py(0)}" x2="${W - PAD.r}" y2="${py(0)}" stroke="#888" stroke-dasharray="4 3"/>`);
  parts.push(`<text x="${W / 2}" y="${H - 12}" text-anchor="middle" fill="#333">${esc(xLabel)}</text>`);
  parts.push(`<text x="14" y="${H / 2}" text-anchor="middle" fill="#333" transform="rotate(-90 14 ${H / 2})">${esc(yLabel)}</text>`);

  for (const s of series) {
    // CI band as a polygon
    if (s.points.some((p) => p.hi != null)) {
      const up = s.points.map((p) => `${px(p.x)},${py(p.y + p.hi)}`).join(' ');
      const dn = [...s.points].reverse().map((p) => `${px(p.x)},${py(p.y - p.hi)}`).join(' ');
      parts.push(`<polygon points="${up} ${dn}" fill="${s.color}" fill-opacity="0.15"/>`);
    }
    const line = s.points.map((p, i) => `${i ? 'L' : 'M'}${px(p.x)},${py(p.y)}`).join(' ');
    parts.push(`<path d="${line}" fill="none" stroke="${s.color}" stroke-width="2"/>`);
    for (const p of s.points) {
      parts.push(`<circle cx="${px(p.x)}" cy="${py(p.y)}" r="3.5" fill="${s.color}"/>`);
    }
    // legend
    const li = series.indexOf(s);
    parts.push(`<rect x="${PAD.l + 10 + li * 160}" y="${PAD.t + 4}" width="10" height="10" fill="${s.color}"/>`);
    parts.push(`<text x="${PAD.l + 24 + li * 160}" y="${PAD.t + 13}" fill="#333">${esc(s.name)}</text>`);
  }
  parts.push('</svg>');
  return parts.join('\n');
}

function xValue(arm) {
  return arm.sample.penetrationRate ?? arm.sample.demand ?? arm.config;
}

function armSeries(exp, metric) {
  // Group arms into one series per policy.
  const byPolicy = new Map();
  const colors = { baseline: '#888', v2x: '#1f77b4', 'v2x-adaptive': '#d62728' };
  for (const arm of exp.arms) {
    const m = arm.metrics[metric];
    if (!m || !Number.isFinite(m.mean)) continue;
    const pol = arm.sample.policy;
    if (!byPolicy.has(pol)) byPolicy.set(pol, { name: pol, color: colors[pol] ?? '#333', points: [] });
    byPolicy.get(pol).points.push({
      x: xValue(arm),
      y: m.mean,
      hi: Number.isFinite(m.ci95) ? m.ci95 : null,
    });
  }
  for (const s of byPolicy.values()) s.points.sort((a, b) => a.x - b.x);
  return [...byPolicy.values()];
}

function writeChart(dir, name, svg) {
  writeFileSync(join(dir, `${name}.svg`), svg);
  console.log(`wrote ${join(dir, name + '.svg')}`);
}

// Categorical dot-and-whisker chart: one row per condition, x = paired effect.
function dotChart({ title, xLabel, rows }) {
  const w = 900;
  const rowH = 34;
  const h = 90 + rows.length * rowH;
  const left = 300;
  const lo = Math.min(0, ...rows.map((r) => r.y - r.hi));
  const hi = Math.max(0, ...rows.map((r) => r.y + r.hi));
  const pad = (hi - lo) * 0.1 || 1;
  const px = (v) => left + ((v - (lo - pad)) / (hi - lo + 2 * pad)) * (w - left - 30);
  const p = [`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" font-family="monospace" font-size="12">`,
    `<rect width="${w}" height="${h}" fill="#fff"/>`,
    `<text x="${w / 2}" y="20" text-anchor="middle" font-size="15" font-weight="bold">${esc(title)}</text>`,
    `<line x1="${px(0)}" y1="36" x2="${px(0)}" y2="${h - 40}" stroke="#999" stroke-dasharray="4"/>`,
    `<text x="${px(0)}" y="${h - 24}" text-anchor="middle" fill="#555">0 = no effect (negative = V2X better)</text>`,
    `<text x="${w / 2}" y="${h - 6}" text-anchor="middle" fill="#333">${esc(xLabel)}</text>`];
  rows.forEach((r, i) => {
    const y = 56 + i * rowH;
    const col = r.y + r.hi < 0 ? '#2ca02c' : r.y - r.hi > 0 ? '#d62728' : '#888';
    p.push(`<text x="${left - 10}" y="${y + 4}" text-anchor="end" fill="#333">${esc(r.label)}</text>`);
    p.push(`<line x1="${px(r.y - r.hi)}" y1="${y}" x2="${px(r.y + r.hi)}" y2="${y}" stroke="${col}" stroke-width="2"/>`);
    p.push(`<circle cx="${px(r.y)}" cy="${y}" r="4.5" fill="${col}"/>`);
  });
  p.push('</svg>');
  return p.join('\n');
}

// Charts for E1-E6 from paired, matched comparisons (M5-06).
export function findingsCharts(dir, outDir) {
  mkdirSync(outDir, { recursive: true });
  const F = buildFindings(dir);
  const pts = (arr, key, metric) => arr
    .map((c) => ({ x: c[key], y: c.diffs[metric].mean, hi: c.diffs[metric].ci95 }))
    .sort((a, b) => a.x - b.x);
  const line = (name, color, points) => ({ name, color, points });

  // y-range comes from the data (CI bands included, zero always visible), so the
  // chart stays readable whichever direction the effect goes.
  const headline = [{ x: 0, y: 0, hi: 0 }, ...pts(F.e2, 'x', 'avgDelaySeconds')];
  writeChart(outDir, 'headline-benefit', lineChart({
    title: 'Headline: V2X effect on delay vs penetration (paired, + = V2X worse)',
    xLabel: 'V2X penetration rate', yLabel: 'delay difference (s)',
    series: [line('delay', '#1f77b4', headline)],
    yDomain: [Math.min(0, ...headline.map((p) => p.y - p.hi)), Math.max(0, ...headline.map((p) => p.y + p.hi))],
  }));
  writeChart(outDir, 'e2-ped-strikes', lineChart({
    title: 'E2: pedestrian strikes vs penetration (paired, + = V2X worse)',
    xLabel: 'V2X penetration rate', yLabel: 'strikes per run',
    series: [line('ped strikes', '#d62728', [{ x: 0, y: 0, hi: 0 }, ...pts(F.e2, 'x', 'pedStrikes')])],
  }));
  writeChart(outDir, 'e2-safety-vs-penetration', lineChart({
    title: 'E2: TTC near-miss count difference vs penetration (+ = V2X worse)',
    xLabel: 'V2X penetration rate', yLabel: 'TTC events per run',
    series: [line('TTC', '#d62728', [{ x: 0, y: 0, hi: 0 }, ...pts(F.e2, 'x', 'ttcNearMisses')]),
      line('PET x10', '#2ca02c', [{ x: 0, y: 0, hi: 0 }, ...F.e2.map((c) => ({ x: c.x, y: c.diffs.petNearMisses.mean * 10, hi: c.diffs.petNearMisses.ci95 * 10 })).sort((a, b) => a.x - b.x)])],
  }));
  writeChart(outDir, 'e4-demand-delay', lineChart({
    title: 'E4: V2X delay effect vs demand (paired, + = V2X worse)',
    xLabel: 'demand (veh/h/approach)', yLabel: 'delay difference (s)',
    series: [line('v2x - baseline', '#1f77b4', pts(F.e4, 'x', 'avgDelaySeconds'))],
  }));
  writeChart(outDir, 'e4-demand-safety', lineChart({
    title: 'E4: V2X TTC near-miss effect vs demand (paired, + = V2X worse)',
    xLabel: 'demand (veh/h/approach)', yLabel: 'TTC events per run',
    series: [line('v2x - baseline', '#d62728', pts(F.e4, 'x', 'ttcNearMisses'))],
  }));
  const dots = (arr, metric) => arr.map((c) => ({ label: (c.label.startsWith('em ') ? c.arm : c.label.replace(/^ch /, '').replace(/"/g, '')).slice(0, 44), y: c.diffs[metric].mean, hi: c.diffs[metric].ci95 }));
  writeChart(outDir, 'e3-network-delay', dotChart({ title: 'E3: delay effect by channel condition (V2X pen=1 minus baseline)', xLabel: 'delay difference (s)', rows: dots(F.e3, 'avgDelaySeconds') }));
  writeChart(outDir, 'e5-occlusion-delay', dotChart({ title: 'E5: delay effect, radio occlusion on vs off (pen=1 minus pen=0)', xLabel: 'delay difference (s)', rows: dots(F.e5, 'avgDelaySeconds') }));
  writeChart(outDir, 'e6-emergency-delay', dotChart({ title: 'E6: emergency-vehicle delay effect vs baseline', xLabel: 'emergency delay difference (s)', rows: dots(F.e6, 'emAvgDelaySeconds') }));
  writeChart(outDir, 'e6-civilian-delay', dotChart({ title: 'E6: overall delay effect vs baseline (civilian side effects)', xLabel: 'delay difference (s)', rows: dots(F.e6, 'avgDelaySeconds') }));
}

function main() {
  const fi = process.argv.find((a) => a.startsWith('--findings='));
  if (fi) {
    findingsCharts(fi.slice(11), join(fi.slice(11), 'charts'));
    return;
  }
  const [file, ...rest] = process.argv.slice(2);
  if (!file) {
    console.error('usage: node src/batch/charts.js <results.json> [--out=DIR]');
    process.exit(1);
  }
  const outIdx = rest.indexOf('--out');
  const outDir = join(outIdx >= 0 ? rest[outIdx + 1] : 'results', 'charts');
  mkdirSync(outDir, { recursive: true });

  const { results } = JSON.parse(readFileSync(file, 'utf8'));
  const report = aggregate(results);

  for (const [expId, exp] of Object.entries(report)) {
    const series = armSeries(exp, 'avgDelaySeconds');
    if (!series.length) continue;
    const xIsNumeric = series.every((s) => s.points.every((p) => typeof p.x === 'number'));
    const xLabel = expId.includes('penetration') || expId === 'e2-adoption-sweep'
      ? 'V2X penetration rate'
      : expId.includes('demand') || expId === 'e4-demand-sweep'
        ? 'demand (veh/h/approach)'
        : xIsNumeric ? 'x' : 'condition';
    const title = `${expId}: mean delay (s) with 95% CI`;
    writeChart(outDir, expId, lineChart({ title, xLabel, yLabel: 'delay (s)', series }));
  }

  // Headline chart: paired delay difference vs penetration for the adoption sweep.
  const e2 = report['e2-adoption-sweep'];
  if (e2) {
    const pts = [];
    for (const [cfg, comps] of Object.entries(e2.pairedVsReference)) {
      const pen = Number(cfg.match(/penetrationRate=([\d.]+)/)?.[1]);
      const d = comps.avgDelaySeconds;
      if (Number.isFinite(pen) && d && Number.isFinite(d.mean)) {
        pts.push({ x: pen, y: d.mean, hi: Number.isFinite(d.ci95) ? d.ci95 : null });
      }
    }
    pts.sort((a, b) => a.x - b.x);
    if (pts.length) {
      writeChart(outDir, 'headline-benefit', lineChart({
        title: 'Headline: V2X delay effect vs penetration (paired per-seed diff vs pen=0)',
        xLabel: 'V2X penetration rate',
        yLabel: 'delay difference (s)',
        series: [{ name: 'v2x - pen0', color: '#1f77b4', points: pts }],
        yDomain: [Math.min(0, ...pts.map((p) => p.y - (p.hi ?? 0))), Math.max(0, ...pts.map((p) => p.y + (p.hi ?? 0)))],
      }));
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}
