import { makeStreams } from './rng.js';
import { buildNetwork, computeMovementConflicts, computeConflictPoints } from './network.js';

/**
 * The single mutable state container for a run. Systems mutate it; the
 * renderer and UI only read it.
 * `time` is always derived as tick * DT so it never accumulates float drift.
 */
export function createWorld(seed, networkConfig = {}) {
  const network = buildNetwork(networkConfig);
  const conflicts = computeMovementConflicts(network);
  return {
    seed,
    tick: 0,
    time: 0,
    streams: makeStreams(seed),
    network,
    // movementId -> [conflicting movementIds], from geometric path sampling (M1-08)
    conflicts,
    // "idA|idB" -> closest-approach point + arc positions (M2-07 gap acceptance)
    conflictPoints: computeConflictPoints(network, conflicts),
    vehicles: [],
    vehicleSeq: 0,
    completed: [], // vehicles that finished their route, kept for flow metrics (M2-04)
    pedestrians: [], // crosswalk agents (M4-02)
    pedSeq: 0,
    // V2X (M3): per-tick inbox of delivered messages and cumulative stats.
    v2xInbox: {}, // receiverVehicleId -> [message]
    v2xStats: {
      sent: 0, // broadcasts transmitted
      receptions: 0, // receiver-link evaluations that passed range+occlusion
      delivered: 0, // messages actually delivered
      dropped: 0, // receptions lost to channel loss
      latencySum: 0,
      latencyCount: 0,
      bytesSent: 0, // serialized message bytes transmitted
    },
    signal: null, // set by signalSystem each tick
    spawnState: null, // per-approach arrival clocks, created by the spawn system
  };
}
