#!/usr/bin/env node
// Charts from raw results (M5-06).
//
// Usage:
//   node src/batch/charts.js <results.json> [--out=DIR]
//
// Reads a runExperiments.js JSON file and writes dependency-free SVG charts
// into <out>/charts/ (default results/charts/):
//   - headline-benefit.svg : paired delay difference vs penetration (E2)
//   - <experimentId>.svg   : mean delay per arm with 95% CI bands, x = the
//                            swept variable (penetration, demand, or arm order)
//
// SVG output opens in any browser and embeds directly in the write-up.

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { aggregate } from './aggregate.js';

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
    const yv = y1 - (i / 4) * (y1 - y0);
    parts.push(`<text x="${gx}" y="${H - PAD.b + 16}" text-anchor="middle" fill="#555">${xv.toFixed(2)}</text>`);
    parts.push(`<text x="${PAD.l - 8}" y="${gy + 4}" text-anchor="end" fill="#555">${yv.toFixed(1)}</text>`);
  }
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

function main() {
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

if (process.argv[1] && import.meta.url === new URL(`file:///${process.argv[1].replaceAll('\\', '/')}`).href) {
  main();
}
