import { describe, it, expect } from 'vitest';
import {
  RESULTS,
  METRICS,
  chartSeries,
  effectTone,
  formatEffect,
  linearScale,
  metricInfo,
  niceTicks,
  overviewRows,
  takeaway,
  yDomain,
} from './resultsModel.js';

const delay = metricInfo('avgDelaySeconds');
const thr = metricInfo('throughputPerHour');

describe('effect tone (M6-09)', () => {
  it('needs the CI to exclude zero, in the right direction for the metric', () => {
    expect(effectTone(delay, { mean: -2, ci95: 0.5, n: 100 })).toBe('good'); // less delay
    expect(effectTone(delay, { mean: 2, ci95: 0.5, n: 100 })).toBe('bad');
    expect(effectTone(delay, { mean: 0.4, ci95: 0.5, n: 100 })).toBe('neutral');
    expect(effectTone(thr, { mean: 20, ci95: 5, n: 100 })).toBe('good'); // more throughput
    expect(effectTone(thr, { mean: -20, ci95: 5, n: 100 })).toBe('bad');
    expect(effectTone(delay, { mean: 5, ci95: 1, n: 1 })).toBe('neutral'); // too few seeds
    expect(effectTone(delay, null)).toBe('neutral');
  });

  it('formats signed effects with the CI and unit', () => {
    expect(formatEffect(delay, { mean: 2.838, ci95: 0.9 })).toBe('+2.84 ± 0.90 s');
    expect(formatEffect(delay, { mean: -0.5, ci95: 0.1 })).toBe('−0.50 ± 0.10 s');
    expect(formatEffect(metricInfo('ttcNearMisses'), { mean: 191.8, ci95: 37.8 })).toBe('+192 ± 38');
  });
});

describe('chart series (M6-09)', () => {
  it('adoption chart has a 0% baseline point and the four sweep points, in order', () => {
    const s = chartSeries('e2', 'avgDelaySeconds');
    expect(s.points.map((p) => p.label)).toEqual(['0%', '25%', '50%', '75%', '100%']);
    expect(s.points[0]).toMatchObject({ mean: 0, ci95: 0, reference: true });
    expect(s.seeds).toBe(100);
  });

  it('shows the real finding: V2X delay falls with adoption and is clearly better at high penetration', () => {
    const s = chartSeries('e2', 'avgDelaySeconds');
    const real = s.points.filter((p) => !p.reference);
    for (let i = 1; i < real.length; i++) expect(real[i].mean).toBeLessThan(real[i - 1].mean);
    expect(real.map((p) => p.tone)).toEqual(['neutral', 'good', 'good', 'good']);
    expect(takeaway(s)).toContain('better');
  });

  it('safety improves with adoption, and the takeaway reflects it', () => {
    const pet = chartSeries('e2', 'petNearMisses');
    expect(pet.points.at(-1).tone).toBe('good'); // PET falls at 100%
    const ttc = chartSeries('e2', 'ttcNearMisses');
    expect(ttc.points.at(-1).tone).toBe('neutral'); // TTC is flat at 100%
    expect(takeaway(pet)).toMatch(/PET near-misses/);
  });

  it('demand chart uses demand as x and has no synthetic baseline point', () => {
    const s = chartSeries('e4', 'avgDelaySeconds');
    expect(s.points.map((p) => p.label)).toEqual(['50', '100', '150', '200', '250']);
    expect(s.points.some((p) => p.reference)).toBe(false);
    expect(s.points.at(-1).tone).toBe('good'); // 250: largest benefit, CI excludes zero
  });

  it('every menu metric has data for every row', () => {
    for (const [id, e] of Object.entries(RESULTS.experiments)) {
      for (const r of e.rows) for (const m of METRICS) expect(Number.isFinite(r.effects[m.key].mean), `${id} ${m.key}`).toBe(true);
    }
  });
});

describe('chart maths', () => {
  it('y-domain always contains zero and every whisker', () => {
    const pts = [{ mean: 1, ci95: 0.5 }, { mean: 3, ci95: 2 }, { mean: 0, ci95: 0 }];
    const { lo, hi } = yDomain(pts);
    expect(lo).toBeLessThanOrEqual(0);
    expect(hi).toBeGreaterThanOrEqual(5);
    expect(yDomain([{ mean: 0, ci95: 0 }]).hi).toBeGreaterThan(yDomain([{ mean: 0, ci95: 0 }]).lo);
  });

  it('ticks are nice, ascending, inside the range, and include zero when spanned', () => {
    const t = niceTicks(-1.3, 6.2, 5);
    expect(t).toContain(0);
    expect(t).toEqual([...t].sort((a, b) => a - b));
    expect(Math.min(...t)).toBeGreaterThanOrEqual(-1.3);
    expect(Math.max(...t)).toBeLessThanOrEqual(6.2);
  });

  it('linear scale maps domain ends to pixel ends (and tolerates a degenerate domain)', () => {
    const f = linearScale(0, 10, 100, 300);
    expect(f(0)).toBe(100);
    expect(f(10)).toBe(300);
    expect(f(5)).toBe(200);
    expect(linearScale(3, 3, 0, 10)(3)).toBe(0);
  });
});

describe('overview table', () => {
  it('has a row per experiment condition and uses the same tone rule', () => {
    const rows = overviewRows();
    const total = Object.values(RESULTS.experiments).reduce((n, e) => n + e.rows.length, 0);
    expect(rows.length).toBe(total);
    const e5 = rows.filter((r) => r.experiment === 'E5');
    expect(e5.every((r) => r.delay.tone === 'good')).toBe(true);
  });
});
