// Experiment grid definitions (M5-01 machinery, M5-03/M5-04 grids).
//
// Each experiment is a set of configs crossed with N seeds. Configs are
// passed verbatim to runSimulation() in harness.js — see its header for the
// full field list. Paired comparisons come for free: every config runs the
// same seed list, so seed i of arm A pairs with seed i of arm B (M5-02).
//
// `seeds` is the default count; --seeds=N overrides for headline runs
// (M5-03 wants >= 30, 100 for the headline number).

const BASE = { ticks: 36000, demand: 200 }; // 30 sim-min, free-flow-ish demand

export const EXPERIMENTS = [
  {
    id: 'engine-smoke',
    description: 'Cheap sanity run of the full harness (small grid).',
    seeds: 4,
    configs: [
      { ...BASE, ticks: 4000, policy: 'baseline' },
      { ...BASE, ticks: 4000, policy: 'v2x', penetrationRate: 1.0 },
    ],
  },
  {
    id: 'e1-baseline-vs-v2x',
    description:
      'E1: fixed-time baseline vs full-penetration V2X (and adaptive signal). ' +
      'The pedRate=0 pair isolates vehicle-V2X effects from pedestrian yields.',
    seeds: 30,
    configs: [
      { ...BASE, policy: 'baseline' },
      { ...BASE, policy: 'v2x', penetrationRate: 1.0 },
      { ...BASE, policy: 'v2x-adaptive', penetrationRate: 1.0 },
      { ...BASE, policy: 'baseline', pedRate: 0 },
      { ...BASE, policy: 'v2x', penetrationRate: 1.0, pedRate: 0 },
    ],
  },
  {
    id: 'e2-adoption-sweep',
    description: 'E2: benefit vs V2X penetration rate (fixed-time signal).',
    seeds: 30,
    configs: [0, 0.25, 0.5, 0.75, 1.0].map((penetrationRate) => ({
      ...BASE,
      policy: 'v2x',
      penetrationRate,
    })),
  },
  {
    id: 'e3-network-sweep',
    description: 'E3: V2X benefit under degraded channels (latency, loss, range).',
    seeds: 30,
    configs: [
      { ...BASE, policy: 'v2x', penetrationRate: 1.0, channel: { latency: 0, jitter: 0, lossRate: 0 } },
      { ...BASE, policy: 'v2x', penetrationRate: 1.0 }, // default channel
      { ...BASE, policy: 'v2x', penetrationRate: 1.0, channel: { lossRate: 0.3 } },
      { ...BASE, policy: 'v2x', penetrationRate: 1.0, channel: { latency: 0.5, jitter: 0.2 } },
      { ...BASE, policy: 'v2x', penetrationRate: 1.0, channel: { range: 80 } },
    ],
  },
  {
    id: 'e4-demand-sweep',
    description:
      'E4: baseline vs V2X across demand levels. The baseline junction saturates near ' +
      '195 veh/h/approach (docs/baseline.md), so 250 is already oversaturated; ' +
      'higher demands are excluded because queues grow without bound and the ' +
      'O(n^2) V2X broadcast makes a run take minutes.',
    seeds: 30,
    configs: [50, 100, 150, 200, 250].flatMap((demand) => [
      { ticks: 36000, demand, policy: 'baseline' },
      { ticks: 36000, demand, policy: 'v2x', penetrationRate: 1.0 },
    ]),
  },
  {
    id: 'e5-occlusion-sweep',
    description: 'E5: V2X benefit with radio occlusion on vs off (hidden-vehicle story).',
    seeds: 30,
    configs: [0, 1.0].flatMap((penetrationRate) => [
      { ...BASE, policy: 'v2x', penetrationRate, channel: { occlusion: true } },
      { ...BASE, policy: 'v2x', penetrationRate, channel: { occlusion: false } },
    ]),
  },
  {
    id: 'e6-emergency-priority',
    description:
      'E6: emergency vehicles with and without signal preemption. Emergency rate is raised ' +
      'to 20/h/approach (default 3) so each run sees ~40 emergency trips. Arms: baseline ' +
      '(no V2X), v2x (yield only), v2x-adaptive with preemption off (adaptive demand only), ' +
      'v2x-adaptive with preemption on. The last two differ ONLY in preemption.',
    seeds: 30,
    configs: [
      { ...BASE, emergencyRate: 20, policy: 'baseline' },
      { ...BASE, emergencyRate: 20, policy: 'v2x', penetrationRate: 1.0 },
      { ...BASE, emergencyRate: 20, policy: 'v2x-adaptive', penetrationRate: 1.0, signalOptions: { preemption: false } },
      { ...BASE, emergencyRate: 20, policy: 'v2x-adaptive', penetrationRate: 1.0 },
    ],
  },
];
