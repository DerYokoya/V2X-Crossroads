// Vehicle agent: route following, IDM car-following, signal obedience, and
// junction conflict-zone reservation (M1-05 through M1-08).
//
// A vehicle's route is [inboundLaneId, movementId, outboundLaneId], produced
// by getRoute(network, laneId, movementType). `s` is the arc-length position
// of the front bumper on the current path; the vehicle occupies
// [s - length, s].
//
// Headless: no DOM, no Three.js, no wall-clock, no Math.random.

import { DT, EMERGENCY, IDM, PEDESTRIAN, SIGNAL, V2X } from '../sim/config.js';
import { getRoute, samplePath, ZONE } from '../sim/network.js';
import { crosswalkPath } from './pedestrian.js';

// Vehicle types. v0/aMax/b are the IDM parameters per type.
export const VEHICLE_TYPES = Object.freeze({
  car: Object.freeze({ length: 4.5, width: 1.8, v0: 12, aMax: 2.0, b: 2.5, share: 0.75 }),
  van: Object.freeze({ length: 5.5, width: 2.0, v0: 11, aMax: 1.8, b: 2.5, share: 0.15 }),
  truck: Object.freeze({ length: 9.0, width: 2.5, v0: 10, aMax: 1.2, b: 3.0, share: 0.1 }),
  // Emergency (M4-01): faster and longer; only spawned by the emergency
  // channel, never by the regular demand mix (share 0).
  emergency: Object.freeze({ length: 8.0, width: 2.4, v0: 15, aMax: 2.2, b: 3.0, share: 0 }),
});

export function pathOf(network, pathId) {
  return network.lanes[pathId] ?? network.movements[pathId];
}

/** Center-of-vehicle position and heading for rendering/metrics. */
export function vehiclePose(network, v) {
  const path = pathOf(network, v.route[v.seg]);
  return samplePath(path, Math.max(0, v.s - v.length / 2));
}

/**
 * vehiclePose memoized per world.tick. Vehicle poses only change inside
 * vehicleSystem, so every caller within a tick sees an identical snapshot.
 * V2X broadcast/alert code calls this O(vehicles^2) times per tick; caching
 * keeps results identical while making each pose cost O(1) amortized.
 */
export function vehiclePoseCached(world, v) {
  const c = (world._poseCache ??= { tick: -1, map: new Map() });
  if (c.tick !== world.tick) {
    c.tick = world.tick;
    c.map.clear();
  }
  let p = c.map.get(v.id);
  if (!p) {
    p = vehiclePose(world.network, v);
    c.map.set(v.id, p);
  }
  return p;
}

/**
 * Create a vehicle at the start of an inbound lane.
 * The caller (spawn system) resolves the route via getRoute() so this stays
 * pure. seg 0 with s = length puts the rear bumper at the path start.
 */
export function createVehicle({
  id,
  approach,
  type = 'car',
  route,
  movementType,
  reactionTime = 1.0,
  signalViolation = null,
  equipped = false,
  emergency = false,
}) {
  const t = VEHICLE_TYPES[type] ?? VEHICLE_TYPES.car;
  return {
    id,
    kind: 'vehicle',
    type,
    length: t.length,
    width: t.width,
    v0: t.v0,
    aMax: t.aMax,
    b: t.b,
    approach,
    movementType,
    movementId: route[1], // junction movement path id, for V2X conflict checks
    route,
    seg: 0,
    s: t.length,
    v: 0,
    a: 0,
    stopped: true, // counts stop-start events for the emissions proxy
    idleTime: 0,
    stops: 0,
    // Driver reaction delay in seconds (M2-01): IDM and stop decisions act on
    // world state observed this long ago. Physical gap clamps stay immediate.
    reactionTime,
    signalViolation, // 'red' | 'yellow' | null (M2-06)
    signalViolations: 0, // count of illegal crossings, for flow metrics
    equipped, // V2X radio fitted (M3-03)
    emergency, // priority vehicle (M4-01); always equipped
    v2xAlert: null, // active collision warning {ttc, until, emergency?}
    spatMsg: null, // freshest SPaT message for the speed advisory (M3-05)
    psmPeds: null, // latest PSM per pedestrian id for crosswalk yield (M4-02)
    peerBsm: null, // delivered BSM times per sender, for platooning (M4-03)
    obs: [], // ring of recent observations {t, gap, leadV, hold}
    // Filled in by later issues: equipped flag (M3-03), driver params (M2-01).
  };
}

// Resolve a vehicle's full route for a lane + movement choice.
export function vehicleRoute(network, laneId, movementType) {
  return getRoute(network, laneId, movementType);
}

// Can the driver stop before the stop line? Used for the yellow-light call.
function canStopComfortably(v, distToLine) {
  return distToLine >= v * SIGNAL.reactionSeconds + (v * v) / (2 * SIGNAL.comfortDecel);
}

// Junction zone ids a vehicle currently occupies, based on where it is:
// on a movement path -> the movement id; near the stop line on an inbound
// lane -> "tail:<laneId>"; near the start of an outbound lane -> "head:<laneId>".
function occupiedZones(network, v) {
  const pathId = v.route[v.seg];
  const path = pathOf(network, pathId);
  if (network.movements[pathId]) return [pathId];
  const lane = network.lanes[pathId];
  if (!lane) return [];
  const center = v.s - v.length / 2;
  if (lane.kind === 'inbound' && center > path.length - ZONE.TAIL_LENGTH) {
    return [`tail:${pathId}`];
  }
  if (lane.kind === 'outbound' && center < ZONE.HEAD_LENGTH) {
    return [`head:${pathId}`];
  }
  return [];
}

/**
 * May vehicle v enter movement `movementId` this tick? Blocked when any
 * conflicting zone is occupied or reserved. Tail zones (queued approach
 * traffic) do not block left-turn entrants: lefts must be able to commit so
 * that opposing straight/right traffic waiting behind them can follow —
 * otherwise two facing vehicles could wait on each other's tails forever.
 */
// Gap acceptance (M2-07): a conflicting movement zone does not have to be
// empty. For each occupant we compare the time intervals both vehicles spend
// inside the conflict region (approach margin before the conflict point to
// the arc where paths separate, or zone exit for never-separating pairs).
// Entry is allowed when the intervals cannot overlap within HEADWAY seconds.
// Tails and heads remain binary obstacles.
const GAP_ACCEPT = Object.freeze({
  headway: 1.2, // s of time separation required at the conflict region
  launchDelay: 1.0, // s assumed for a stopped vehicle to start moving
  cruise: 8, // m/s speed cap used for ETA (turning movements run slower)
  approach: 2, // m before the conflict point counted as "in the region"
});

/**
 * Seconds to cover `dist` meters starting at speed v0, accelerating at aMax
 * up to uMax then cruising. Closed-form kinematics; dist <= 0 -> 0.
 */
function travelTime(dist, v0, aMax, uMax) {
  if (dist <= 0) return 0;
  if (v0 >= uMax) return dist / v0;
  const dAcc = (uMax * uMax - v0 * v0) / (2 * aMax);
  if (dist <= dAcc) {
    // Still accelerating through the whole distance: v0 t + .5 a t^2 = dist
    return (-v0 + Math.sqrt(v0 * v0 + 2 * aMax * dist)) / aMax;
  }
  return (uMax - v0) / aMax + (dist - dAcc) / uMax;
}

function zoneClearForEntry(world, v, movementId, zoneId, occupants, distToEntry) {
  const key = [movementId, zoneId].sort().join('|');
  const pt = world.conflictPoints?.get(key);
  if (!pt) return false; // unknown geometry: stay conservative
  const sM = pt.a === movementId ? pt.sA : pt.sB;
  const sZ = pt.a === zoneId ? pt.sA : pt.sB;
  const sClearM = pt.a === movementId ? pt.sClearA : pt.sClearB;
  const sClearZ = pt.a === zoneId ? pt.sClearA : pt.sClearB;
  const mPath = pathOf(world.network, movementId);
  const zPath = pathOf(world.network, zoneId);
  const inM = Math.max(0, sM - GAP_ACCEPT.approach);
  const outM = Math.min(mPath.length, Number.isFinite(sClearM) ? sClearM : mPath.length);
  const inZ = Math.max(0, sZ - GAP_ACCEPT.approach);
  const outZ = Math.min(zPath.length, Number.isFinite(sClearZ) ? sClearZ : zPath.length);

  // Entrant's clock: seconds until its front bumper reaches arc a on M.
  // Front reaches outM when it has covered distToEntry + outM + length.
  const tV = (a) =>
    (v.v < 0.5 ? GAP_ACCEPT.launchDelay : 0) +
    travelTime(distToEntry + a, v.v, v.aMax, GAP_ACCEPT.cruise);
  const tVin = tV(inM);
  const tVout = tV(outM + v.length);

  for (const o of occupants.get(zoneId) ?? []) {
    const front = o.s;
    const rear = o.s - o.length;
    const launchO = o.v < 0.5 ? GAP_ACCEPT.launchDelay : 0;
    // o's front reaches inZ; o's rear reaches outZ.
    const tOin = inZ <= front ? 0 : launchO + travelTime(inZ - front, o.v, o.aMax, GAP_ACCEPT.cruise);
    const tOout = outZ <= rear ? 0 : launchO + travelTime(outZ - rear, o.v, o.aMax, GAP_ACCEPT.cruise);
    if (tOout <= 0) continue; // occupant already clear of the region
    // Intervals [t_in, t_out] must not overlap within the headway margin.
    if (!(tVin > tOout + GAP_ACCEPT.headway || tOin > tVout + GAP_ACCEPT.headway)) {
      return false;
    }
  }
  return true;
}

function entryBlocked(world, v, movementId, occupied, reserved, occupants, distToEntry) {
  const ignoreTails = v.movementType === 'left';
  for (const z of world.conflicts.get(movementId) ?? []) {
    if (!occupied.has(z) && !reserved.has(z)) continue;
    if (ignoreTails && z.startsWith('tail:')) continue;
    if (reserved.has(z)) return true; // committed this tick: always blocks
    if (world.network.movements[z]) {
      // Movement-vs-movement: spatiotemporal gap acceptance.
      if (!zoneClearForEntry(world, v, movementId, z, occupants, distToEntry)) return true;
    } else {
      // Tails and heads are stationary-ish obstacles: still binary.
      return true;
    }
  }
  return false;
}

/**
 * Advance every vehicle by dt. Vehicles are processed in world.vehicles order
 * (spawn order), which keeps conflict-zone reservation deterministic.
 */
export function vehicleSystem(world, dt = DT) {
  const { network } = world;

  // Index vehicles by the path they are currently on.
  const byPath = new Map();
  for (const v of world.vehicles) {
    const pid = v.route[v.seg];
    let list = byPath.get(pid);
    if (!list) byPath.set(pid, (list = []));
    list.push(v);
  }

  // Junction conflict zones: everything occupied right now + zones reserved
  // by vehicles that cross into a movement during this tick, plus a map of
  // which vehicles occupy each zone (for gap acceptance, M2-07).
  const occupied = new Set();
  const reserved = new Set();
  const occupants = new Map();
  for (const v of world.vehicles) {
    for (const z of occupiedZones(network, v)) {
      occupied.add(z);
      let list = occupants.get(z);
      if (!list) occupants.set(z, (list = []));
      list.push(v);
    }
  }

  const finished = [];
  for (const v of world.vehicles) {
    stepVehicle(world, v, byPath, occupied, reserved, occupants, dt);
    if (v.seg >= v.route.length) {
      v.exitTime = world.time;
      (world.completed ??= []).push(v);
      finished.push(v);
    }

    if (v.v < 0.1) {
      v.idleTime += dt;
      if (!v.stopped) {
        v.stopped = true;
        v.stops += 1;
      }
    } else {
      v.stopped = false;
    }
  }
  if (finished.length > 0) {
    world.vehicles = world.vehicles.filter((v) => v.seg < v.route.length);
  }

  // Vehicle poses changed this tick: drop the per-tick pose/blocker caches
  // so systems running after vehicleSystem (zone tracker, collision/TTC
  // samplers) see post-move geometry. The V2X systems run before
  // vehicleSystem and rebuild their own snapshot next tick.
  world._poseCache = null;
  world._losCache = null;
}

// Crosswalk geometry is static per network: cache it on the world.
function crosswalkFor(world, approachId) {
  const m = (world._crosswalks ??= new Map());
  let cw = m.get(approachId);
  if (!cw) m.set(approachId, (cw = crosswalkPath(world.network, approachId)));
  return cw;
}

// Road half-width spanned by a crosswalk, matching inCrosswalk()'s |lat| bound.
function crosswalkHalfWidth(world, approachId) {
  const a = world.network.approaches[approachId];
  return a.roadHalfWidth + world.network.config.laneWidth / 2;
}

/**
 * Seconds until a PSM-reported pedestrian occupies ([tIn, tOut]) the
 * crosswalk road region, relative to world.time. The pedestrian's position
 * is projected onto the crossing axis; direction of travel comes from the
 * last two fixes, and an unknown direction is treated conservatively.
 * Returns null when the pedestrian is already past the far curb.
 */
function pedRoadWindow(world, cw, approachId, p) {
  const R = crosswalkHalfWidth(world, approachId);
  const q = (p.x - cw.center.x) * cw.across.x + (p.y - cw.center.y) * cw.across.y;
  const speed = Math.max(p.speed || PEDESTRIAN.speed, 0.4);
  let dir = 0;
  if (p.px !== undefined && p.t - (p.pt ?? -Infinity) > 0.05 && p.t - p.pt < 3) {
    const qPrev = (p.px - cw.center.x) * cw.across.x + (p.py - cw.center.y) * cw.across.y;
    const dq = q - qPrev;
    if (Math.abs(dq) > 0.05) dir = Math.sign(dq);
  }
  if (dir !== 0) {
    const tExit = (dir * R - q) / speed; // time to reach the far curb
    if (tExit <= 0) return null; // past the far curb, walking away
    const tEnter = dir > 0 ? (-R - q) / speed : (q - R) / speed;
    return { tIn: Math.max(0, tEnter), tOut: tExit };
  }
  // Direction unknown: assume the pedestrian may be on the road now or enter it.
  const tIn = Math.max(0, (Math.abs(q) - R) / speed);
  const tOut =
    tIn + (Math.abs(q) <= R ? (R + Math.abs(q)) / speed : (2 * R) / speed);
  return { tIn, tOut };
}

/**
 * The vehicle's occupancy window on the crosswalk road region
 * (arc L-10 to L-6 on the inbound path, plus its own length to clear).
 * Entry uses the earliest plausible arrival (full acceleration); clearing
 * uses a sluggish profile so the window is never narrower than reality.
 */
function vehicleCrosswalkWindow(v, path) {
  const L = path.length;
  const nearArc = L - (PEDESTRIAN.crosswalkOffset + 2);
  const clearArc = L - (PEDESTRIAN.crosswalkOffset - 2) + v.length;
  const launch = v.v < 0.5 ? GAP_ACCEPT.launchDelay : 0;
  const distIn = Math.max(0, nearArc - v.s);
  const distOut = Math.max(0, clearArc - v.s);
  const tIn = distIn <= 0 ? 0 : launch + travelTime(distIn, v.v, v.aMax, v.v0);
  const tOut =
    launch +
    travelTime(distOut, Math.min(v.v, v.v0 * 0.7), v.aMax * 0.5, v.v0 * 0.7);
  return { tIn, tOut };
}

// M4-02: does a fresh PSM put a pedestrian on this vehicle's approach
// crosswalk during the vehicle's transit window? Predictive yield: a
// vehicle only holds when the pedestrian will actually occupy the road
// region while the vehicle is crossing it — peds already past the far curb
// or arriving after the vehicle clears no longer stop traffic.
function pedInCrosswalk(world, v, path) {
  if (!v.equipped || !v.psmPeds || v.psmPeds.size === 0) return false;
  if (v.s >= path.length - PEDESTRIAN.crosswalkOffset + 2) return false;
  const vehWin = vehicleCrosswalkWindow(v, path);
  for (const p of v.psmPeds.values()) {
    if (world.time - p.t > 1.5) continue;
    if ((p.approach ?? v.approach) !== v.approach) continue; // own crosswalk only
    const cw = crosswalkFor(world, v.approach);
    const win = pedRoadWindow(world, cw, v.approach, p);
    if (!win) continue;
    if (vehWin.tIn < win.tOut + 0.4 && win.tIn < vehWin.tOut + 0.4) return true;
  }
  return false;
}

function stepVehicle(world, v, byPath, occupied, reserved, occupants, dt) {
  const { network } = world;
  let pathId = v.route[v.seg];
  let path = pathOf(network, pathId);
  const lane = network.lanes[pathId];
  const onInbound = lane?.kind === 'inbound';
  const nextPathId = v.route[v.seg + 1];
  const nextIsMovement = nextPathId !== undefined && network.movements[nextPathId] !== undefined;

  // May this vehicle enter its movement path? Re-checked each tick; a vehicle
  // that crosses below reserves the zone for the rest of the tick.
  const zoneFree =
    nextIsMovement &&
    !entryBlocked(world, v, nextPathId, occupied, reserved, occupants, path.length - v.s);

  // Signal state for this approach (always green if no signal system is wired).
  const signalState = world.signal ? world.signal.signalFor(v.approach) : 'green';
  // Yellow: stop if we can stop comfortably, otherwise proceed through.
  // Violators (M2-06): 'yellow' drivers never stop for yellow; 'red' drivers
  // run a red only once inside violationRunDistance of the stop line.
  // Junction conflict zones are still enforced for everyone.
  const distToLine = path.length - v.s;
  let signalBlocks = false;
  if (onInbound) {
    if (signalState === 'red') {
      signalBlocks = !(v.signalViolation === 'red' && distToLine <= SIGNAL.violationRunDistance);
    } else if (signalState === 'yellow') {
      signalBlocks =
        v.signalViolation !== 'yellow' && canStopComfortably(v.v, distToLine);
    }
  }

  // V2I speed advisory (M3-05): an equipped vehicle with a fresh SPaT on red
  // skips the stop-line hold when it will arrive during the upcoming green
  // anyway at its current pace — no speed modulation, it just doesn't brake
  // for a red it would beat. If traffic or a skipped phase ruins the
  // estimate, advisoryGo drops next tick and the normal hold + stop-line
  // clamp applies, so the vehicle can never cross on red because of this.
  let advisoryGo = false;
  if (
    onInbound &&
    signalState === 'red' &&
    v.equipped &&
    !v.signalViolation &&
    v.v > 0.3 &&
    v.spatMsg &&
    world.time - v.spatMsg.time < 1.5
  ) {
    const timing = v.spatMsg.payload.timing?.[v.approach];
    if (timing && timing.greenIn > 0.5 && timing.greenLength > 2) {
      const tArr = distToLine / Math.max(v.v, 1);
      if (tArr > timing.greenIn + 0.5 && tArr < timing.greenIn + timing.greenLength - 1) {
        advisoryGo = true;
      }
    }
  }

  // --- Leader search: same path ahead, then vehicles on upcoming route paths.
  // physGap/physLeadV describe the physical world NOW and feed only the hard
  // overlap clamp. The driver's decisions use observations delayed by
  // reactionTime (M2-01).
  let physGap = Infinity;
  let physLeadV = 0;
  let physLeadId = null;
  const consider = (g, lv, id = null) => {
    if (g < physGap) {
      physGap = g;
      physLeadV = lv;
      physLeadId = id;
    }
  };
  for (const o of byPath.get(pathId) ?? []) {
    if (o !== v && o.s > v.s) consider(o.s - o.length - v.s, o.v, o.id);
  }
  // Vehicles on sibling movement paths from the same inbound lane are still
  // ahead of us in the same corridor until the paths diverge.
  if (onInbound) {
    for (const mid of Object.values(lane.movementIds)) {
      for (const o of byPath.get(mid) ?? []) {
        consider(path.length - v.s + o.s - o.length, o.v, o.id);
      }
    }
  }
  let distToNextPath = path.length - v.s;
  for (let k = v.seg + 1; k < v.route.length; k++) {
    for (const o of byPath.get(v.route[k]) ?? []) {
      consider(distToNextPath + o.s - o.length, o.v, o.id);
    }
    if (k + 1 < v.route.length) distToNextPath += pathOf(network, v.route[k]).length;
  }

  // Decision inputs for THIS tick (what the driver would see instantly).
  // advisoryGo (M3-05) suppresses the signal hold while the vehicle is
  // committed to arriving after green; zone holds always apply.
  // pedHold (M4-02) is a separate constraint: stop before the crosswalk
  // while a PSM-reported pedestrian is inside it.
  const lineHold = onInbound && ((signalBlocks && !advisoryGo) || !zoneFree);
  const pedHoldNow = onInbound && pedInCrosswalk(world, v, path);
  const COMMIT_TOL = 0.3;

  // Don't-block-the-box (V2X): an equipped vehicle with a fresh SPaT knows
  // the crosswalk location and must not come to rest with its body inside
  // the crossing region. When the current stop target — a red/held signal
  // or a stopped queue — would leave the vehicle straddling the region,
  // hold at the region's near edge instead. Vehicles already past the
  // yield point are committed and keep their normal behavior.
  const yieldArc = path.length - PEDESTRIAN.crosswalkOffset - 2.5;
  let boxHoldNow = false;
  if (
    onInbound &&
    v.equipped &&
    v.spatMsg &&
    world.time - v.spatMsg.time < 1.5 &&
    v.s <= yieldArc + COMMIT_TOL
  ) {
    const nearArc = path.length - (PEDESTRIAN.crosswalkOffset + 2);
    const farArc = path.length - (PEDESTRIAN.crosswalkOffset - 2);
    let stopFront = Infinity;
    if (lineHold) stopFront = Math.min(path.length - SIGNAL.stopMargin, v.s + physGap);
    else if (physLeadV < 0.5 && physGap !== Infinity) stopFront = v.s + physGap;
    if (stopFront !== Infinity && stopFront - v.length < farArc && stopFront > nearArc) {
      boxHoldNow = true;
    }
  }
  const crossHoldNow = pedHoldNow || boxHoldNow;

  let decGap = physGap;
  let decLeadV = physLeadV;
  let decLeadId = physLeadId;
  if (lineHold) {
    const stopGap = path.length - SIGNAL.stopMargin - v.s;
    if (stopGap < decGap) {
      decGap = stopGap;
      decLeadV = 0;
      decLeadId = null;
    }
  }
  if (crossHoldNow) {
    const yieldGap = yieldArc - v.s;
    if (yieldGap > 0 && yieldGap < decGap) {
      decGap = yieldGap;
      decLeadV = 0;
      decLeadId = null;
    }
  }

  // Record the observation and fetch the one from reactionTime ago.
  v.obs.push({ t: world.time, gap: decGap, leadV: decLeadV, leadId: decLeadId, hold: lineHold, pedHold: pedHoldNow });
  const obsCutoff = world.time - 3; // covers max reactionTime (2 s) + margin
  while (v.obs.length > 1 && v.obs[0].t < obsCutoff) v.obs.shift();
  const target = world.time - v.reactionTime;
  let seen = v.obs[0];
  for (let i = v.obs.length - 1; i >= 0; i--) {
    if (v.obs[i].t <= target) {
      seen = v.obs[i];
      break;
    }
  }

  // --- IDM acceleration on the DELAYED observation.
  const gap = seen.gap;
  const leadV = seen.leadV;
  let a;
  if (gap === Infinity) {
    a = v.aMax * (1 - Math.pow(v.v / v.v0, IDM.delta));
  } else {
    const dv = v.v - leadV;
    // Platooning (M4-03): an equipped follower with a fresh DELIVERED BSM
    // from its leader halves the desired gap. peerBsm only contains messages
    // that survived the channel, so loss/staleness falls back to normal
    // car-following — safe on message loss.
    const leaderBsm = seen.leadId != null ? v.peerBsm?.get(seen.leadId) : undefined;
    // world.platoon === false disables platooning for ablation/tests (M5).
    const platoon =
      world.platoon !== false &&
      v.equipped &&
      leaderBsm !== undefined &&
      world.time - leaderBsm < 0.3;
    const headway = platoon ? IDM.headway * 0.5 : IDM.headway;
    const minGap = platoon ? IDM.minGap * 0.5 : IDM.minGap;
    const sStar =
      minGap + Math.max(0, v.v * headway + (v.v * dv) / (2 * Math.sqrt(v.aMax * v.b)));
    a = v.aMax * (1 - Math.pow(v.v / v.v0, IDM.delta) - (sStar * sStar) / (gap * gap));
    if (gap < 0.5) a = Math.min(a, -v.b);
  }
  a = Math.min(v.aMax, Math.max(-v.b, a));
  // V2X collision warning (M3-04): brake only on a persistent imminent
  // collision (TTC < 0.6 s held for 0.4 s). Constant-velocity TTC is
  // pessimistic in stop-and-go junction traffic, so routine warnings are
  // advisory-only — braking on every alert gridlocks discharge.
  // Emergency alerts (M4-01) yield earlier: TTC < 1.2 s held for 0.2 s.
  const alertActive =
    !v.emergency && v.v2xAlert && v.v2xAlert.until > world.time; // priority vehicles don't yield-brake (M4-01)
  const alertAge = alertActive ? world.time - v.v2xAlert.since : 0;
  const shouldBrake =
    alertActive &&
    (v.v2xAlert.emergency
      ? v.v2xAlert.ttc < EMERGENCY.yieldTtc && alertAge > 0.2
      : v.v2xAlert.ttc < 0.6 && alertAge > 0.4);
  if (shouldBrake) {
    a = Math.min(a, -V2X.brakeDecel);
  }
  v.a = a;

  // --- Integrate. The hard gap clamp uses the CURRENT physical gap so two
  // vehicles can never overlap even if a driver's reactions are slow.
  v.v = Math.max(0, v.v + a * dt);
  let maxTravel = physGap === Infinity ? Infinity : Math.max(0, physGap - 0.3);
  // Stop-line / crosswalk clamps bound forward travel BEFORE integrating.
  // The old post-hoc `v.s = clamp` yank could teleport a vehicle backward
  // several meters into queued followers when delayed perception flipped
  // hold mid-creep (observed queue-overlap collisions). Bounding travel
  // instead makes overshoot impossible; a vehicle already past the clamp
  // point (committed in the dilemma zone) is left alone.
  const stopClamp = path.length - SIGNAL.stopMargin;
  // Yield point: half a meter before the crosswalk's near edge (arc
  // L-(offset+2)), so a yielded vehicle never blocks the crossing itself.
  const cwClamp = yieldArc;
  if (seen.hold && v.s <= stopClamp + COMMIT_TOL) {
    maxTravel = Math.min(maxTravel, Math.max(0, stopClamp - v.s));
  }
  // Crosswalk yield / don't-block-the-box has no dilemma zone: a vehicle
  // short of the yield point must not enter it. The warnings are
  // machine-to-machine (PSM, SPaT), so the clamp uses the CURRENT hold,
  // not the delayed observation; a vehicle already past the yield point is
  // committed and keeps going rather than stopping inside the crossing.
  if (crossHoldNow && v.s <= cwClamp + COMMIT_TOL) {
    maxTravel = Math.min(maxTravel, Math.max(0, cwClamp - v.s));
  }
  if (v.v * dt > maxTravel) v.v = maxTravel / dt;
  v.s += v.v * dt;

  // --- Advance along the route.
  while (v.s >= path.length && v.seg < v.route.length) {
    const overshoot = v.s - path.length;
    const entering = v.seg + 1 < v.route.length ? v.route[v.seg + 1] : null;
    if (entering && network.movements[entering]) {
      if (entryBlocked(world, v, entering, occupied, reserved, occupants, Math.max(0, path.length - v.s))) {
        // Zone got busy this tick: wait at the line.
        v.s = path.length - SIGNAL.stopMargin;
        v.v = 0;
        break;
      }
      // Crossing against the signal counts as a violation (M2-06). Only
      // configured violators can reach this on red; yellow runners are
      // counted when they had room to stop comfortably.
      if (signalState === 'red' || (signalState === 'yellow' && v.signalViolation === 'yellow')) {
        v.signalViolations += 1;
      }
      reserved.add(entering);
    }
    v.seg += 1;
    v.s = overshoot;
    if (v.seg >= v.route.length) break;
    pathId = v.route[v.seg];
    path = pathOf(network, pathId);
  }
}
