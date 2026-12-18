import { describe, it, expect } from 'vitest';
import { createSignalController, signalSystem, DEFAULT_PLAN } from './signal.js';
import { createEngine } from './engine.js';
import { DT } from './config.js';

// Fast plan: 4 s green, 2 s yellow, 1 s all-red per phase, two phases.
const PLAN = {
  phases: [
    { id: 'NS', green: 4, yellow: 2, allRed: 1, approaches: ['N', 'S'] },
    { id: 'EW', green: 4, yellow: 2, allRed: 1, approaches: ['E', 'W'] },
  ],
};
const CYCLE = 14; // 7 s per phase x 2

function run(controller, seconds) {
  const ticks = Math.round(seconds / DT);
  for (let i = 0; i < ticks; i++) controller.step(DT);
}

describe('signal controller (M1-07)', () => {
  it('cycles green -> yellow -> allRed -> next phase', () => {
    const sig = createSignalController({ plan: PLAN });
    expect(sig.phaseId()).toBe('NS');
    expect(sig.getState().stage).toBe('green');

    run(sig, 4);
    expect(sig.getState().stage).toBe('yellow');
    expect(sig.signalFor('N')).toBe('yellow');
    expect(sig.signalFor('E')).toBe('red');

    run(sig, 2);
    expect(sig.getState().stage).toBe('allRed');
    expect(sig.signalFor('N')).toBe('red');

    run(sig, 1);
    expect(sig.phaseId()).toBe('EW');
    expect(sig.getState().stage).toBe('green');
    expect(sig.signalFor('E')).toBe('green');
    expect(sig.signalFor('N')).toBe('red');
  });

  it('wraps around after the last phase', () => {
    const sig = createSignalController({ plan: PLAN });
    run(sig, CYCLE);
    expect(sig.phaseId()).toBe('NS');
    expect(sig.getState().cycleTime).toBeCloseTo(CYCLE, 9);
  });

  it('signalFor reports green only to served approaches', () => {
    const sig = createSignalController({ plan: PLAN });
    expect(sig.signalFor('N')).toBe('green');
    expect(sig.signalFor('S')).toBe('green');
    expect(sig.signalFor('E')).toBe('red');
    expect(sig.signalFor('W')).toBe('red');
    expect(sig.signalFor('nowhere')).toBe('red');
  });

  it('stage timing is exact at tick granularity', () => {
    const sig = createSignalController({ plan: PLAN });
    // 4 s green = 80 ticks of 0.05 s.
    for (let i = 0; i < 79; i++) sig.step(DT);
    expect(sig.getState().stage).toBe('green');
    sig.step(DT);
    expect(sig.getState().stage).toBe('yellow');
    expect(sig.getState().stageRemaining).toBeCloseTo(2, 9);
  });

  it('plan is configurable, including skipping clearance stages', () => {
    const sig = createSignalController({
      plan: {
        phases: [
          { id: 'A', green: 1, yellow: 0, allRed: 0, approaches: ['X'] },
          { id: 'B', green: 1, approaches: ['Y'] }, // defaults: yellow 3, allRed 1
        ],
      },
    });
    run(sig, 1);
    // Zero-length stages are skipped: straight to phase B green.
    expect(sig.phaseId()).toBe('B');
    expect(sig.getState().stage).toBe('green');
    expect(sig.signalFor('Y')).toBe('green');
  });

  it('rejects conflicting approaches sharing a phase', () => {
    expect(() =>
      createSignalController({
        plan: {
          phases: [{ id: 'P', green: 5, approaches: ['N-left', 'S-through'] }],
          conflicts: [['N-left', 'S-through']],
        },
      }),
    ).toThrow(/conflicting/);
  });

  it('accepts a plan where conflicting approaches are in separate phases', () => {
    const sig = createSignalController({
      plan: {
        phases: [
          { id: 'P1', green: 5, approaches: ['N-left'] },
          { id: 'P2', green: 5, approaches: ['S-through'] },
        ],
        conflicts: [['N-left', 'S-through']],
      },
    });
    expect(sig.signalFor('N-left')).toBe('green');
    expect(sig.signalFor('S-through')).toBe('red');
  });

  it('validates malformed plans', () => {
    expect(() => createSignalController({ plan: { phases: [] } })).toThrow();
    expect(() =>
      createSignalController({ plan: { phases: [{ id: 'X', green: 0, approaches: ['A'] }] } }),
    ).toThrow();
    expect(() =>
      createSignalController({ plan: { phases: [{ id: 'X', green: 5, approaches: [] }] } }),
    ).toThrow();
  });

  it('runs as an engine system and is deterministic', () => {
    const make = () => {
      const sig = createSignalController({ plan: PLAN });
      return createEngine({ seed: 1, systems: [signalSystem(sig)] });
    };
    const a = make();
    const b = make();
    a.run(500);
    b.run(500);
    expect(a.world.signal.getState()).toEqual(b.world.signal.getState());
    expect(a.world.signal.phaseId()).toBe('EW'); // 35 s in -> second phase
  });

  it('default plan cycles through NS and EW', () => {
    const sig = createSignalController(); // DEFAULT_PLAN
    expect(DEFAULT_PLAN.phases).toHaveLength(2);
    run(sig, 20 + 3 + 1); // end of NS phase
    expect(sig.phaseId()).toBe('EW');
  });
});
