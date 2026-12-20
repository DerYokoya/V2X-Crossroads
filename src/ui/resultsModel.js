// Results panel view-model (M6-09). Pure functions over the precomputed data in
// resultsData.json (built from results/final by src/batch/resultsData.js).
// No DOM, no clock: unit-tested in Node.
//
// Every effect is a PAIRED per-seed difference, V2X minus its matched baseline
// (same seeds), mean +/- 95% CI. Nothing is estimated or adjusted here.

import data from './resultsData.json';

export const RESULTS = data;
export const METRICS = data.metrics;

export function metricInfo(key) {
  return METRICS.find((m) => m.key === key);
}

/**
 * Is an effect clearly better, clearly worse, or indistinguishable from zero?
 * "Clear" means the 95% CI excludes zero, the same rule findings.js uses for
 * its delay verdicts, applied in the right direction for each metric.
 */
export function effectTone(metric, d) {
  if (!d || !Number.isFinite(d.mean) || !(d.n >= 2)) return 'neutral';
  if (Math.abs(d.mean) <= d.ci95) return 'neutral';
  const better = metric.lowerIsBetter ? d.mean < 0 : d.mean > 0;
  return better ? 'good' : 'bad';
}

const sign = (v, rounded) => (rounded > 0 ? '+' : rounded < 0 ? '−' : '');

/** "+2.84 ± 0.90 s" */
export function formatEffect(metric, d) {
  if (!d || !Number.isFinite(d.mean)) return '—';
  const r = Number(d.mean.toFixed(metric.digits));
  const unit = metric.unit && metric.unit !== 'per run' ? ` ${metric.unit}` : '';
  return `${sign(d.mean, r)}${Math.abs(r).toFixed(metric.digits)} ± ${d.ci95.toFixed(metric.digits)}${unit}`;
}

/** Axis label for a sweep x value. */
export function formatX(experimentId, x) {
  if (x === null || x === undefined) return '';
  return experimentId === 'e2' ? `${Math.round(x * 100)}%` : String(x);
}

/**
 * Chart series for one experiment and metric.
 * For the adoption sweep a 0% point is added: at 0% adoption V2X is the
 * baseline by construction (tested in the sim), so the effect there is exactly 0.
 */
export function chartSeries(experimentId, metricKey) {
  const exp = RESULTS.experiments[experimentId];
  const metric = metricInfo(metricKey);
  const points = exp.rows
    .filter((r) => r.x !== null)
    .map((r) => ({
      x: r.x,
      label: formatX(experimentId, r.x),
      mean: r.effects[metricKey].mean,
      ci95: r.effects[metricKey].ci95,
      n: r.effects[metricKey].n,
      tone: effectTone(metric, r.effects[metricKey]),
      text: formatEffect(metric, r.effects[metricKey]),
      reference: false,
    }));
  if (experimentId === 'e2') {
    points.unshift({ x: 0, label: '0%', mean: 0, ci95: 0, n: exp.seeds, tone: 'neutral', text: '0 (is the baseline)', reference: true });
  }
  points.sort((a, b) => a.x - b.x);
  return { experimentId, metric, title: exp.title, xLabel: exp.xLabel, seeds: exp.seeds, points };
}

/** y-range that always includes zero and every CI whisker, with a little padding. */
export function yDomain(points) {
  let lo = 0;
  let hi = 0;
  for (const p of points) {
    lo = Math.min(lo, p.mean - p.ci95);
    hi = Math.max(hi, p.mean + p.ci95);
  }
  if (lo === hi) hi = lo + 1;
  const pad = (hi - lo) * 0.08;
  return { lo: lo - pad, hi: hi + pad };
}

/** "Nice" axis ticks covering [lo, hi]. */
export function niceTicks(lo, hi, count = 5) {
  const span = hi - lo;
  const raw = span / Math.max(1, count);
  const mag = 10 ** Math.floor(Math.log10(raw));
  const norm = raw / mag;
  const step = (norm < 1.5 ? 1 : norm < 3.5 ? 2 : norm < 7.5 ? 5 : 10) * mag;
  const ticks = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + step * 1e-9; v += step) {
    ticks.push(Number(v.toPrecision(12)));
  }
  return ticks;
}

/** Linear map from domain [d0, d1] to pixel range [p0, p1]. */
export function linearScale(d0, d1, p0, p1) {
  const k = d1 === d0 ? 0 : (p1 - p0) / (d1 - d0);
  return (v) => p0 + (v - d0) * k;
}

/**
 * One-line takeaway for a chart, generated from the data (never hand-written):
 * what the effect is across the sweep and whether any point is clearly better.
 */
export function takeaway(series) {
  const real = series.points.filter((p) => !p.reference);
  if (!real.length) return '';
  const { metric } = series;
  const good = real.filter((p) => p.tone === 'good').length;
  const bad = real.filter((p) => p.tone === 'bad').length;
  const first = real[0];
  const last = real[real.length - 1];
  const range = `${first.text} at ${first.label} → ${last.text} at ${last.label}`;
  let verdict;
  if (good === real.length) verdict = 'V2X is clearly better at every point shown.';
  else if (bad === real.length) verdict = 'V2X is clearly worse at every point shown.';
  else if (good === 0 && bad === 0) verdict = 'No point is distinguishable from zero.';
  else verdict = `Clearly better at ${good} point(s), clearly worse at ${bad}, indistinguishable from zero at ${real.length - good - bad}.`;
  return `${metric.label}: ${range}. ${verdict}`;
}

/** Rows for the cross-experiment table. */
export function overviewRows() {
  const delay = metricInfo('avgDelaySeconds');
  const pet = metricInfo('petNearMisses');
  const ttc = metricInfo('ttcNearMisses');
  const thr = metricInfo('throughputPerHour');
  const out = [];
  for (const [id, exp] of Object.entries(RESULTS.experiments)) {
    for (const r of exp.rows) {
      out.push({
        experiment: id.toUpperCase(),
        condition: r.condition,
        arm: r.arm,
        seeds: r.seeds,
        delay: { text: formatEffect(delay, r.effects.avgDelaySeconds), tone: effectTone(delay, r.effects.avgDelaySeconds) },
        throughput: { text: formatEffect(thr, r.effects.throughputPerHour), tone: effectTone(thr, r.effects.throughputPerHour) },
        pet: { text: formatEffect(pet, r.effects.petNearMisses), tone: effectTone(pet, r.effects.petNearMisses) },
        ttc: { text: formatEffect(ttc, r.effects.ttcNearMisses), tone: effectTone(ttc, r.effects.ttcNearMisses) },
      });
    }
  }
  return out;
}
