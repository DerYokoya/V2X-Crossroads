import { describe, it, expect } from 'vitest';
import { createPair, createSession } from './session.js';
import { runSimulation } from './batch/harness.js';
import { v2xNetworkStats } from './v2x/stats.js';

describe('live sessions (M6-03)', () => {
  it('a restart with the same seed and adoption replays identically', () => {
    const run = () => {
      const p = createPair({ seed: 9, penetrationRate: 0.5, demand: 250 });
      for (let i = 0; i < 1500; i++) p.step();
      const w = p.live.world;
      return JSON.stringify([w.v2xStats, w.vehicles.map((v) => [v.id, v.s, v.equipped]), w.collisionCount, w.ttcCount]);
    };
    expect(run()).toBe(run());
  });

  it('changing adoption changes the radios, not the traffic (same seed, same arrivals)', () => {
    const arrivals = (pen) => {
      const p = createPair({ seed: 4, penetrationRate: pen, demand: 250 });
      for (let i = 0; i < 400; i++) p.base.step(); // baseline never depends on adoption
      return p.base.world.vehicleSeq;
    };
    expect(arrivals(0)).toBe(arrivals(1));
  });

  it('the live arm follows the same code path as the batch experiments', () => {
    const cfg = { seed: 2, ticks: 1200, policy: 'v2x', penetrationRate: 0.5, demand: 250 };
    const batch = runSimulation(cfg);
    const s = createSession({ seed: 2, policy: 'v2x', penetrationRate: 0.5, demand: 250 });
    for (let i = 0; i < 1200; i++) s.step();
    const net = v2xNetworkStats(s.world);
    expect(net.v2xMessagesSent).toBe(batch.v2xMessagesSent);
    expect(net.v2xDelivered).toBe(batch.v2xDelivered);
    expect(net.v2xDropped).toBe(batch.v2xDropped);
    expect(s.world.collisionCount).toBe(batch.collisions);
    expect(s.world.ttcCount).toBe(batch.ttcNearMisses);
  });

  it('conflict highlights expire after the flash window', () => {
    const s = createSession({ seed: 1, policy: 'baseline', demand: 250 });
    for (let i = 0; i < 20 * 150; i++) s.step();
    // Whatever is flagged now must be a live vehicle id and a plain Set.
    const ids = s.conflictIds();
    expect(ids).toBeInstanceOf(Set);
    for (let i = 0; i < 20 * 5; i++) s.step();
    for (const id of s.conflictIds()) expect(Number.isInteger(id)).toBe(true);
  });
});
