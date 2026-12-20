// HUD view-model (M6-03). Pure functions: world state in, plain display data
// out. No DOM, no Three.js, no clock, so every number the HUD shows can be
// unit-tested against the simulation.
//
// "Real data only" (plan section 9): every figure here is read straight from
// the running worlds. Nothing is estimated, smoothed or pre-baked.

import { computeFlowMetrics } from '../metrics/flow.js';
import { v2xNetworkStats } from '../v2x/stats.js';
import { APPROACH_IDS } from '../sim/network.js';

/**
 * Live flow metrics ignore trips that started before this many sim seconds,
 * like the experiments' warm-up (which is 300 s). The live HUD uses a shorter
 * warm-up so numbers appear within a couple of minutes of watching; the
 * experiment tables in docs/results.md remain the authoritative figures.
 */
export const LIVE_WARMUP_SECONDS = 120;

/** Both arms need at least this many counted trips before a delta is shown. */
export const MIN_TRIPS_FOR_DELTA = 20;

/** For each delta: is a lower value better for the V2X arm? */
const LOWER_IS_BETTER = Object.freeze({
  throughputPerHour: false,
  avgDelaySeconds: true,
  avgStops: true,
  collisions: true,
  nearMisses: true,
  pedStrikes: true,
});

export const DELTA_KEYS = Object.freeze(Object.keys(LOWER_IS_BETTER));

/** Metrics for one run at its current sim time. */
export function sessionMetrics(session, warmupSeconds = LIVE_WARMUP_SECONDS) {
  const world = session.world;
  const flow = computeFlowMetrics(world, { warmupSeconds });
  let equipped = 0;
  for (const v of world.vehicles) if (v.equipped) equipped += 1;
  return {
    time: world.time,
    vehicles: world.vehicles.length,
    equipped,
    completed: flow.completed,
    throughputPerHour: flow.throughputPerHour,
    avgDelaySeconds: flow.avgDelaySeconds,
    avgStops: flow.avgStopsPerVehicle,
    collisions: world.collisionCount ?? 0,
    nearMisses: world.ttcCount ?? 0,
    pedStrikes: (world.pedStrikeEvents ?? []).length,
    v2x: v2xNetworkStats(world),
  };
}

/**
 * V2X minus baseline for each metric. `ready` is false until both arms have
 * enough completed trips for the comparison to mean anything.
 */
export function computeDeltas(live, base) {
  const ready = live.completed >= MIN_TRIPS_FOR_DELTA && base.completed >= MIN_TRIPS_FOR_DELTA;
  const deltas = { ready };
  for (const key of DELTA_KEYS) deltas[key] = ready ? live[key] - base[key] : null;
  return deltas;
}

/**
 * Display tone of a delta: 'good' (V2X better), 'bad' (V2X worse) or
 * 'neutral'. Direction only: it carries no statistical significance, which is
 * why the HUD labels the table as a single run.
 */
export function deltaTone(key, value) {
  if (value === null || value === undefined || value === 0) return 'neutral';
  const better = LOWER_IS_BETTER[key] ? value < 0 : value > 0;
  return better ? 'good' : 'bad';
}

const DELTA_FORMAT = {
  throughputPerHour: { digits: 0, unit: ' /h' },
  avgDelaySeconds: { digits: 1, unit: ' s' },
  avgStops: { digits: 2, unit: '' },
  collisions: { digits: 0, unit: '' },
  nearMisses: { digits: 0, unit: '' },
  pedStrikes: { digits: 0, unit: '' },
};

/** Signed delta text, e.g. "+1.5 s", "-3", "0.0 s". "—" while not ready. */
export function formatDelta(key, value) {
  if (value === null || value === undefined || Number.isNaN(value)) return '—';
  const { digits, unit } = DELTA_FORMAT[key];
  const rounded = Number(value.toFixed(digits));
  const sign = rounded > 0 ? '+' : rounded < 0 ? '−' : '';
  return `${sign}${Math.abs(rounded).toFixed(digits)}${unit}`;
}

/** Plain value text for a metric column. */
export function formatValue(key, value) {
  if (value === null || value === undefined || Number.isNaN(value)) return '—';
  if (key === 'completed') return String(Math.round(value));
  const f = DELTA_FORMAT[key];
  return f ? value.toFixed(f.digits) : String(value);
}

const STAGE_LABEL = { green: 'GREEN', yellow: 'YELLOW', allRed: 'ALL RED' };

/** Signal panel data from the live world. */
export function signalView(world) {
  const sig = world.signal;
  if (!sig) return { ready: false, approaches: {} };
  const st = sig.getState();
  const approaches = {};
  for (const id of APPROACH_IDS) approaches[id] = sig.signalFor(id);
  return {
    ready: true,
    phaseId: st.phaseId,
    stage: st.stage,
    stageLabel: STAGE_LABEL[st.stage] ?? String(st.stage).toUpperCase(),
    countdown: st.stageRemaining,
    approaches,
  };
}

function endpoint(type, id, role) {
  if (type === 'SPaT' && role === 'from') return 'SIGNAL';
  if (type === 'PSM' && role === 'from') return `ped ${id}`;
  return `#${id}`;
}

/** Message feed rows (newest first) from the sampled trace. */
export function feedView(trace, n = 12) {
  if (!trace) return [];
  return trace.recent(n).map((e) => ({
    seq: e.seq,
    t: e.t,
    type: e.type,
    from: endpoint(e.type, e.from, 'from'),
    to: endpoint(e.type, e.to, 'to'),
    dropped: e.kind === 'drop',
    latencyMs: e.kind === 'drop' ? null : e.latency * 1000,
  }));
}

/**
 * Facts about the vehicle the camera is following (M6-05), read from the world
 * it belongs to. Returns null if the vehicle is no longer in the world.
 */
export function followView(world, id) {
  if (id === null || id === undefined) return null;
  const v = world.vehicles.find((x) => x.id === id);
  if (!v) return null;
  return {
    id: v.id,
    type: v.type,
    equipped: !!v.equipped,
    emergency: !!v.emergency,
    approach: v.approach,
    movementType: v.movementType,
    speed: v.v,
    alert: !!v.v2xAlert && v.v2xAlert.until > world.time,
  };
}

/**
 * Everything the HUD renders, for one frame.
 * @param {object} pair  {live, base} sessions from createPair()
 * @param {object} [extra] {fps, drawCalls, speed, cameraMode, split, follow} from the app shell
 */
export function hudView(pair, extra = {}) {
  const live = sessionMetrics(pair.live);
  const base = sessionMetrics(pair.base);
  const net = live.v2x;
  const receptions = net.v2xDelivered + net.v2xDropped;
  return {
    seed: pair.live.seed,
    time: live.time,
    penetrationRate: pair.live.penetrationRate,
    policy: pair.live.policy,
    live,
    base,
    deltas: computeDeltas(live, base),
    network: {
      sent: net.v2xMessagesSent,
      delivered: net.v2xDelivered,
      dropped: net.v2xDropped,
      dropRate: receptions > 0 ? net.v2xDropped / receptions : 0,
      meanLatencyMs: net.v2xMeanLatencyMs,
    },
    signal: signalView(pair.live.world),
    feed: feedView(pair.live.world.v2xTrace),
    warmupSeconds: LIVE_WARMUP_SECONDS,
    ...extra,
  };
}
