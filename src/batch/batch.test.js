import { describe, it, expect } from 'vitest';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { matchedComparisons } from './aggregate.js';
import { mergeRows } from './merge.js';
import { runSimulation } from './harness.js';

const row = (policy, pen, seed, delay, extra = {}) => ({
  experimentId: 't', policy, penetrationRate: pen, demand: 100, emergencyRate: 3, pedRate: 30,
  platoon: true, channel: '{}', signalOptions: '{}', ticks: 1, seed, avgDelaySeconds: delay, ...extra,
});

describe('M5 batch helpers', () => {
  it('matchedComparisons pairs each arm with the baseline of the same demand, per seed', () => {
    const rows = [];
    for (const demand of [100, 200]) {
      for (let seed = 1; seed <= 3; seed++) {
        rows.push({ ...row('baseline', 0, seed, 10 + seed), demand });
        rows.push({ ...row('v2x', 1, seed, 10 + seed + demand / 100), demand });
      }
    }
    const comps = matchedComparisons(rows);
    expect(comps).toHaveLength(2);
    const byDemand = Object.fromEntries(comps.map((c) => [c.sample.demand, c.diffs.avgDelaySeconds.mean]));
    expect(byDemand[100]).toBeCloseTo(1);
    expect(byDemand[200]).toBeCloseTo(2);
  });

  it('mergeRows concatenates chunks and rejects duplicate seeds', () => {
    const dir = mkdtempSync(join(tmpdir(), 'merge-'));
    const w = (n, rows) => { const f = join(dir, n); writeFileSync(f, JSON.stringify({ results: rows })); return f; };
    const a = w('a.json', [row('baseline', 0, 1, 1), row('baseline', 0, 2, 1)]);
    const b = w('b.json', [row('baseline', 0, 3, 1)]);
    expect(mergeRows([a, b])).toHaveLength(3);
    expect(() => mergeRows([a, a])).toThrow(/duplicate/);
  });

  it('preemption option: default equals explicit on, and off is deterministic', { timeout: 60000 }, () => {
    const cfg = { seed: 5, ticks: 6000, demand: 150, emergencyRate: 60, policy: 'v2x-adaptive', penetrationRate: 1 };
    const def = runSimulation(cfg);
    const explicitOn = runSimulation({ ...cfg, signalOptions: { preemption: true } });
    expect(explicitOn.avgDelaySeconds).toBe(def.avgDelaySeconds);
    expect(explicitOn.emAvgDelaySeconds).toBe(def.emAvgDelaySeconds);
    const off = runSimulation({ ...cfg, signalOptions: { preemption: false } });
    expect(runSimulation({ ...cfg, signalOptions: { preemption: false } }).emAvgDelaySeconds).toBe(off.emAvgDelaySeconds);
  });
});
