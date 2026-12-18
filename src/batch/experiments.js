// Experiment grid definitions (M5-01 machinery).
//
// Each experiment is a set of configs crossed with N seeds. The real
// experiments E1-E6 (adoption sweep, network/demand/occlusion sweeps,
// emergency priority) are defined in M5-03/M5-04 once the V2X policy and
// metrics exist. `engine-smoke` stays as a permanent cheap sanity check.

export const EXPERIMENTS = [
  {
    id: 'engine-smoke',
    description: 'Headless engine + signal sanity run (no vehicle metrics yet).',
    seeds: 8,
    configs: [{ ticks: 2000 }, { ticks: 4000 }],
  },
];
