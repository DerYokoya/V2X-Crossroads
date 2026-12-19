// V2X message types (M3-01): BSM (vehicle status) and SPaT (signal phase).
//
// Every message is a plain JSON-safe object with sender, timestamp, and a
// typed payload. serializeMessage() produces the on-air representation and
// messageSize() reports its serialized size in bytes — both are tracked for
// the network-stats metrics (M3-08).
//
// Headless: no DOM, no RNG, no clock — `time` is always world.time.

import { vehiclePose } from '../agents/vehicle.js';

export const MESSAGE_TYPES = Object.freeze(['BSM', 'SPaT', 'PRM', 'PSM']);

/**
 * Basic Safety Message from a vehicle: position, motion, and body size.
 * Broadcast at the configured beacon rate by equipped vehicles only.
 */
export function createBSM(world, v) {
  const p = vehiclePose(world.network, v);
  return {
    type: 'BSM',
    sender: v.id,
    time: world.time,
    seq: (v.bsmSeq = (v.bsmSeq ?? -1) + 1),
    payload: {
      x: p.x,
      y: p.y,
      heading: p.heading,
      speed: v.v,
      accel: v.a,
      length: v.length,
      width: v.width,
      type: v.type,
      approach: v.approach,
      movementType: v.movementType,
      movementId: v.movementId,
      emergency: !!v.emergency,
    },
  };
}

/**
 * Signal Phase and Timing from the infrastructure: current phase/stage plus
 * the signal state of every approach, so equipped vehicles can plan speed.
 */
export function createSPaT(world) {
  const sig = world.signal;
  const state = sig?.getState?.() ?? null;
  const signals = {};
  const timing = {};
  if (sig) {
    for (const id of Object.keys(world.network.approaches)) {
      signals[id] = sig.signalFor(id);
      // M3-05: per-approach green forecast so equipped vehicles can plan speed.
      timing[id] = sig.timingFor ? sig.timingFor(id) : { greenIn: 0, greenLength: 0 };
    }
  }
  return {
    type: 'SPaT',
    sender: 'infra-0',
    time: world.time,
    seq: (world.spaSeq = (world.spaSeq ?? -1) + 1),
    payload: {
      phaseId: state?.phaseId ?? null,
      stage: state?.stage ?? null,
      stageRemaining: state?.stageRemaining ?? 0,
      cycleTime: state?.cycleTime ?? 0,
      signals,
      timing,
    },
  };
}

/**
 * Priority Request Message (M4-01): an emergency vehicle's request for
 * signal preemption and right-of-way. Carries the same motion fields as a
 * BSM plus the intended movement, so infrastructure and peers can predict
 * its path through the junction.
 */
export function createPRM(world, v) {
  const p = vehiclePose(world.network, v);
  return {
    type: 'PRM',
    sender: v.id,
    time: world.time,
    seq: (v.prmSeq = (v.prmSeq ?? -1) + 1),
    payload: {
      x: p.x,
      y: p.y,
      heading: p.heading,
      speed: v.v,
      approach: v.approach,
      movementId: v.movementId,
      movementType: v.movementType,
    },
  };
}

/**
 * Pedestrian Safety Message (M4-02): position and speed of a pedestrian
 * inside or approaching a crosswalk. Broadcast at PEDESTRIAN.psmInterval.
 */
export function createPSM(world, ped) {
  return {
    type: 'PSM',
    sender: ped.id,
    time: world.time,
    seq: (ped.psmSeq = (ped.psmSeq ?? -1) + 1),
    payload: {
      x: ped.x,
      y: ped.y,
      speed: ped.speed,
      approach: ped.approach,
    },
  };
}

/** Canonical on-air serialization (JSON, fixed key order by construction). */
export function serializeMessage(msg) {
  return JSON.stringify(msg);
}

/** Serialized size in bytes (UTF-8). */
export function messageSize(msg) {
  return new TextEncoder().encode(serializeMessage(msg)).length;
}
