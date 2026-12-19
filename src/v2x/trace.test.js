import { describe, it, expect } from 'vitest';
import { createTrace } from './trace.js';
import { createEngine } from '../sim/engine.js';
import { buildNetwork } from '../sim/network.js';
import { buildSystems } from '../policy/buildSystems.js';

describe('v2x trace (M6-03)', () => {
  it('keeps at most `capacity` events, newest first from recent()', () => {
    const tr = createTrace({ capacity: 4 });
    for (let i = 0; i < 10; i++) tr.push({ kind: 'ok', t: i });
    const r = tr.recent(10);
    expect(r.length).toBe(4);
    expect(r.map((e) => e.t)).toEqual([9, 8, 7, 6]);
    expect(tr.since(tr.lastSeq - 1).map((e) => e.t)).toEqual([9]);
  });

  it('retunes its stride so a busy second yields about targetPerSecond events', () => {
    const tr = createTrace({ targetPerSecond: 10 });
    const kept = [];
    for (let sec = 0; sec < 4; sec++) {
      let k = 0;
      for (let i = 0; i < 1000; i++) if (tr.take('ok', sec + i / 1000)) k++;
      kept.push(k);
    }
    expect(kept[0]).toBe(1000); // first second: stride 1, nothing learned yet
    expect(kept[2]).toBeGreaterThanOrEqual(8);
    expect(kept[2]).toBeLessThanOrEqual(12);
  });

  it('samples drops independently of delivered messages', () => {
    const tr = createTrace({ targetPerSecond: 10 });
    for (let sec = 0; sec < 3; sec++) {
      for (let i = 0; i < 1000; i++) tr.take('ok', sec + i / 1000);
      for (let i = 0; i < 20; i++) tr.take('drop', sec + i / 20);
    }
    let drops = 0;
    for (let i = 0; i < 20; i++) if (tr.take('drop', 3 + i / 20)) drops++;
    expect(drops).toBeGreaterThan(5); // 20 drops/s is below target, so most are kept
  });

  it('attaching a trace does not change the simulation (same seed, same outcome)', () => {
    const run = (withTrace) => {
      const { systems } = buildSystems({ policy: 'v2x', penetrationRate: 1, demand: 300, pedRate: 0 });
      const e = createEngine({ seed: 5, systems, network: buildNetwork() });
      if (withTrace) e.world.v2xTrace = createTrace();
      e.run(1200);
      const w = e.world;
      return JSON.stringify({
        s: w.v2xStats,
        v: w.vehicles.map((v) => [v.id, v.s, v.v, v.seg]),
        r: ['demand', 'behavior', 'network'].map((k) => w.streams[k].getState()),
      });
    };
    expect(run(true)).toBe(run(false));
  });

  it('records real delivered and dropped messages when attached', () => {
    const { systems } = buildSystems({ policy: 'v2x', penetrationRate: 1, demand: 300, pedRate: 0 });
    const e = createEngine({ seed: 5, systems, network: buildNetwork() });
    e.world.v2xTrace = createTrace();
    e.run(1200);
    const ev = e.world.v2xTrace.recent(64);
    expect(ev.some((x) => x.kind === 'ok' && x.latency > 0)).toBe(true);
    expect(ev.some((x) => x.kind === 'drop')).toBe(true);
  });
});
