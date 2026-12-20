import { describe, it, expect } from 'vitest';
import { createPair } from '../session.js';
import { createTrace } from '../v2x/trace.js';
import {
  computeDeltas,
  deltaTone,
  formatDelta,
  formatValue,
  feedView,
  signalView,
  hudView,
  followView,
  MIN_TRIPS_FOR_DELTA,
} from './hudModel.js';

describe('HUD formatting (M6-03)', () => {
  it('formats signed deltas with a real minus sign and units', () => {
    expect(formatDelta('avgDelaySeconds', 1.54)).toBe('+1.5 s');
    expect(formatDelta('avgDelaySeconds', -0.04)).toBe('0.0 s');
    expect(formatDelta('collisions', -3)).toBe('−3');
    expect(formatDelta('throughputPerHour', 12.4)).toBe('+12 /h');
    expect(formatDelta('nearMisses', null)).toBe('—');
    expect(formatValue('avgStops', 1.234)).toBe('1.23');
  });

  it('tone follows which direction is better for V2X', () => {
    expect(deltaTone('avgDelaySeconds', -2)).toBe('good');
    expect(deltaTone('avgDelaySeconds', 2)).toBe('bad');
    expect(deltaTone('throughputPerHour', 5)).toBe('good');
    expect(deltaTone('throughputPerHour', -5)).toBe('bad');
    expect(deltaTone('collisions', 0)).toBe('neutral');
    expect(deltaTone('collisions', null)).toBe('neutral');
  });

  it('withholds flow deltas until both arms have enough trips', () => {
    const mk = (completed, avgDelaySeconds) => ({
      completed, throughputPerHour: 100, avgDelaySeconds, avgStops: 1, collisions: 2, nearMisses: 5,
    });
    expect(computeDeltas(mk(MIN_TRIPS_FOR_DELTA - 1, 5), mk(50, 4)).ready).toBe(false);
    const d = computeDeltas(mk(30, 5), mk(40, 4));
    expect(d.ready).toBe(true);
    expect(d.avgDelaySeconds).toBe(1);
  });
});

describe('HUD feed and signal views', () => {
  it('labels senders by message type', () => {
    const tr = createTrace();
    tr.push({ kind: 'ok', t: 1, type: 'SPaT', from: 'infra-0', to: 3, latency: 0.15 });
    tr.push({ kind: 'drop', t: 2, type: 'PSM', from: 7, to: 4 });
    const [drop, ok] = feedView(tr);
    expect(ok).toMatchObject({ from: 'SIGNAL', to: '#3', dropped: false, latencyMs: 150 });
    expect(drop).toMatchObject({ from: 'ped 7', to: '#4', dropped: true, latencyMs: null });
    expect(feedView(null)).toEqual([]);
  });
});

describe('HUD view from real runs', () => {
  // One short shared run: 90 sim seconds at 100% adoption.
  const pair = createPair({ seed: 3, penetrationRate: 1, demand: 300 });
  for (let i = 0; i < 20 * 90; i++) pair.step();
  const view = hudView(pair, { fps: 60 });

  it('both arms advance in lockstep on the same seed', () => {
    expect(pair.live.world.tick).toBe(pair.base.world.tick);
    expect(view.live.time).toBe(view.base.time);
    expect(view.seed).toBe(3);
  });

  it('shows real channel statistics for the V2X arm and none for the baseline', () => {
    expect(view.network.sent).toBeGreaterThan(0);
    expect(view.network.delivered + view.network.dropped).toBeGreaterThan(0);
    expect(view.network.dropRate).toBeGreaterThan(0);
    expect(view.network.dropRate).toBeLessThan(0.2);
    expect(pair.base.world.v2xStats.sent).toBe(0);
    expect(view.live.equipped).toBe(view.live.vehicles); // 100% adoption
    expect(view.base.equipped).toBe(0);
  });

  it('reports the live signal state and a countdown', () => {
    const s = signalView(pair.live.world);
    expect(['green', 'yellow', 'allRed']).toContain(s.stage);
    expect(s.countdown).toBeGreaterThanOrEqual(0);
    expect(Object.keys(s.approaches).sort()).toEqual(['E', 'N', 'S', 'W']);
    expect(view.feed.length).toBeGreaterThan(0);
  });

  it('delta is live minus baseline for the counters', () => {
    const d = computeDeltas(
      { ...view.live, completed: 99 },
      { ...view.base, completed: 99 },
    );
    expect(d.collisions).toBe(view.live.collisions - view.base.collisions);
    expect(d.nearMisses).toBe(view.live.nearMisses - view.base.nearMisses);
  });
});

describe('follow readout (M6-05)', () => {
  const pair = createPair({ seed: 3, penetrationRate: 1, demand: 300 });
  for (let i = 0; i < 20 * 60; i++) pair.step();

  it('reports real facts about the followed vehicle', () => {
    const v = pair.live.world.vehicles[0];
    const f = followView(pair.live.world, v.id);
    expect(f).toMatchObject({ id: v.id, type: v.type, approach: v.approach, equipped: true });
    expect(f.speed).toBe(v.v);
  });

  it('is null for no selection or a vehicle that has left', () => {
    expect(followView(pair.live.world, null)).toBeNull();
    expect(followView(pair.live.world, 987654)).toBeNull();
  });

  it('the same id can be looked up in the baseline world (side by side)', () => {
    const v = pair.base.world.vehicles[0];
    const f = followView(pair.base.world, v.id);
    expect(f.equipped).toBe(false); // baseline has no V2X radios
  });
});
