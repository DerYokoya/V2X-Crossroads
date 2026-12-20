import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { load } from './findings.js';
import { buildResultsData } from './resultsData.js';

describe('results data for the in-app panel (M6-09)', () => {
  it('findings load() uses the final merged run, not an early partial run', () => {
    // results/final/e1 and e2 hold a 30-seed run next to the 100-seed run.
    const seeds = (rows) => new Set(rows.map((r) => r.seed)).size;
    expect(seeds(load('results/final', 'e1'))).toBe(100);
    expect(seeds(load('results/final', 'e2'))).toBe(100);
    expect(seeds(load('results/final', 'e4'))).toBe(30);
  });

  it('the committed resultsData.json is exactly what results/final produces (no drift)', () => {
    const committed = JSON.parse(readFileSync('src/ui/resultsData.json', 'utf8'));
    expect(committed).toEqual(JSON.parse(JSON.stringify(buildResultsData('results/final'))));
  });

  it('headline numbers match docs/results.md', () => {
    const d = buildResultsData('results/final');
    const e2 = Object.fromEntries(d.experiments.e2.rows.map((r) => [r.x, r.effects]));
    const delay = (x) => [e2[x].avgDelaySeconds.mean, e2[x].avgDelaySeconds.ci95].map((v) => Number(v.toFixed(2)));
    expect(delay(0.25)).toEqual([-0.44, 0.52]);
    expect(delay(0.5)).toEqual([-0.76, 0.61]);
    expect(delay(0.75)).toEqual([-1.05, 0.67]);
    expect(delay(1)).toEqual([-1.88, 0.71]);
    expect(Number(e2[1].petNearMisses.mean.toFixed(1))).toBe(-10.4);
    expect(Math.round(e2[1].ttcNearMisses.mean)).toBe(3);
    const em = Object.fromEntries(d.experiments.e6.rows.map((r) => [r.arm, r.effects.emAvgDelaySeconds.mean]));
    expect(em['adaptive + preemption']).toBeCloseTo(-1.8, 1);
  });

  it('every row reports its seed count', () => {
    const d = buildResultsData('results/final');
    expect(d.experiments.e2.rows.every((r) => r.seeds === 100)).toBe(true);
    expect(d.experiments.e4.rows.every((r) => r.seeds === 30)).toBe(true);
  });
});
