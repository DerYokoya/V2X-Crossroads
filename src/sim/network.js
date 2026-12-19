// Road network and lane geometry for the single four-way junction (M1-04).
//
// Pure data and pure functions: no imports, no RNG, no clock, no DOM. The
// result of buildNetwork() is a tree of plain JSON-safe objects that refer to
// each other by string id, so it can be hashed, logged, and read by the renderer.
//
// Conventions
//   - Units are meters. x = east, y = north, junction center at (0, 0).
//   - Traffic drives on the right.
//   - Approaches are named by the side of the junction they sit on: N, E, S, W.
//     An "approach" is one leg of the junction: its inbound lanes (toward the
//     junction) and its outbound lanes (away from it).
//   - Lane index 0 is the curb lane (outermost). The highest index is the lane
//     next to the road centerline.
//   - Every path is a polyline of {x, y, s} where s is arc length from the path
//     start. Vehicles will travel: inbound lane -> movement path -> outbound lane.

export const APPROACH_IDS = ['N', 'E', 'S', 'W'];
export const MOVEMENT_TYPES = ['left', 'straight', 'right'];

export const DEFAULT_NETWORK_CONFIG = Object.freeze({
  lanesPerApproach: 2, // 1 to 3
  laneWidth: 3.5, // m
  medianWidth: 0, // m, gap between inbound and outbound lanes on each leg
  stopLineSetback: 3, // m between the junction box edge and the stop line (crosswalk room)
  approachLength: 150, // m from spawn point to stop line
  exitLength: 150, // m from junction exit to despawn point
  turnSegments: 16, // polyline segments used to sample each turning curve
});

// Unit vectors pointing from the junction center toward each leg.
const SIDES = {
  N: { x: 0, y: 1 },
  E: { x: 1, y: 0 },
  S: { x: 0, y: -1 },
  W: { x: -1, y: 0 },
};

// `+ 0` turns -0 into 0 so results compare and serialize identically.
const neg = (v) => ({ x: -v.x + 0, y: -v.y + 0 });
const rightOf = (h) => ({ x: h.y + 0, y: -h.x + 0 });
const leftOf = (h) => ({ x: -h.y + 0, y: h.x + 0 });
const dot = (a, b) => a.x * b.x + a.y * b.y;
const sideIdOf = (v) => APPROACH_IDS.find((id) => SIDES[id].x === v.x && SIDES[id].y === v.y);

function resolveConfig(overrides) {
  const cfg = { ...DEFAULT_NETWORK_CONFIG, ...overrides };
  const positive = ['laneWidth', 'approachLength', 'exitLength'];
  const nonNegative = ['medianWidth', 'stopLineSetback'];
  if (!Number.isInteger(cfg.lanesPerApproach) || cfg.lanesPerApproach < 1 || cfg.lanesPerApproach > 3) {
    throw new RangeError('lanesPerApproach must be an integer from 1 to 3');
  }
  if (!Number.isInteger(cfg.turnSegments) || cfg.turnSegments < 2) {
    throw new RangeError('turnSegments must be an integer >= 2');
  }
  for (const key of positive) {
    if (!Number.isFinite(cfg[key]) || cfg[key] <= 0) throw new RangeError(`${key} must be > 0`);
  }
  for (const key of nonNegative) {
    if (!Number.isFinite(cfg[key]) || cfg[key] < 0) throw new RangeError(`${key} must be >= 0`);
  }
  return cfg;
}

// Which movements a lane may use. A single lane is shared by everything.
// With several lanes: curb lane = straight + right, centerline lane = left only,
// any lane in between = straight only.
function laneMovements(index, lanesPerApproach) {
  if (lanesPerApproach === 1) return ['left', 'straight', 'right'];
  if (index === lanesPerApproach - 1) return ['left'];
  if (index === 0) return ['straight', 'right'];
  return ['straight'];
}

// Attach cumulative arc length s to each point.
function makePath(rawPoints) {
  const points = [];
  let s = 0;
  for (let i = 0; i < rawPoints.length; i++) {
    const p = rawPoints[i];
    if (i > 0) s += Math.hypot(p.x - rawPoints[i - 1].x, p.y - rawPoints[i - 1].y);
    points.push({ x: p.x, y: p.y, s });
  }
  return { points, length: s };
}

// Quadratic Bezier from p0 (heading h0) to p3. The control point is where the
// entry tangent meets the exit tangent, which makes a smooth turn for the
// perpendicular headings used here. Endpoints are copied exactly.
function turnPoints(p0, h0, p3, segments) {
  const t = dot({ x: p3.x - p0.x, y: p3.y - p0.y }, h0);
  const c = { x: p0.x + h0.x * t, y: p0.y + h0.y * t };
  const pts = [{ x: p0.x, y: p0.y }];
  for (let k = 1; k < segments; k++) {
    const u = k / segments;
    const a = (1 - u) * (1 - u);
    const b = 2 * (1 - u) * u;
    const d = u * u;
    pts.push({
      x: a * p0.x + b * c.x + d * p3.x + 0,
      y: a * p0.y + b * c.y + d * p3.y + 0,
    });
  }
  pts.push({ x: p3.x, y: p3.y });
  return pts;
}

export function buildNetwork(overrides = {}) {
  const cfg = resolveConfig(overrides);
  const n = cfg.lanesPerApproach;
  const halfSize = cfg.medianWidth / 2 + n * cfg.laneWidth; // half-width of the junction box
  const stopDistance = halfSize + cfg.stopLineSetback; // stop line distance from center
  const offsetOf = (index) => cfg.medianWidth / 2 + cfg.laneWidth * (n - index - 0.5);
  const at = (side, dist, right, off) => ({
    x: side.x * dist + right.x * off + 0,
    y: side.y * dist + right.y * off + 0,
  });

  const approaches = {};
  const lanes = {};
  const movements = {};

  // Pass 1: approaches and their lanes.
  for (const id of APPROACH_IDS) {
    const side = SIDES[id];
    const inHeading = neg(side);
    const inRight = rightOf(inHeading);
    const outRight = rightOf(side);
    const inboundLanes = [];
    const outboundLanes = [];

    for (let i = 0; i < n; i++) {
      const off = offsetOf(i);

      const inId = `${id}-in-${i}`;
      const inPath = makePath([
        at(side, stopDistance + cfg.approachLength, inRight, off),
        at(side, stopDistance, inRight, off),
      ]);
      lanes[inId] = {
        id: inId,
        kind: 'inbound',
        approach: id,
        index: i,
        width: cfg.laneWidth,
        offset: off,
        heading: { ...inHeading },
        angle: Math.atan2(inHeading.y, inHeading.x),
        points: inPath.points,
        length: inPath.length,
        stopS: inPath.length, // arc length of the stop line along this lane
        movements: laneMovements(i, n),
        movementIds: {},
      };
      inboundLanes.push(inId);

      const outId = `${id}-out-${i}`;
      const outPath = makePath([
        at(side, stopDistance, outRight, off),
        at(side, stopDistance + cfg.exitLength, outRight, off),
      ]);
      lanes[outId] = {
        id: outId,
        kind: 'outbound',
        approach: id,
        index: i,
        width: cfg.laneWidth,
        offset: off,
        heading: { ...side },
        angle: Math.atan2(side.y, side.x),
        points: outPath.points,
        length: outPath.length,
      };
      outboundLanes.push(outId);
    }

    const innerEdge = cfg.medianWidth / 2;
    const outerEdge = cfg.medianWidth / 2 + n * cfg.laneWidth;
    approaches[id] = {
      id,
      side: { ...side },
      heading: { ...inHeading }, // direction of inbound travel
      roadHalfWidth: outerEdge,
      inboundLanes,
      outboundLanes,
      // Segment across all inbound lanes, from the centerline side to the curb side.
      stopLine: {
        from: at(side, stopDistance, inRight, innerEdge),
        to: at(side, stopDistance, inRight, outerEdge),
      },
    };
  }

  // Pass 2: movement paths through the junction, from each inbound lane's stop
  // point to the start of the matching outbound lane.
  for (const id of APPROACH_IDS) {
    const inHeading = approaches[id].heading;
    for (let i = 0; i < n; i++) {
      const fromLane = lanes[`${id}-in-${i}`];
      for (const type of fromLane.movements) {
        const exitHeading =
          type === 'straight' ? inHeading : type === 'right' ? rightOf(inHeading) : leftOf(inHeading);
        const toApproach = sideIdOf(exitHeading);
        const toIndex = type === 'left' ? n - 1 : type === 'right' ? 0 : i;
        const toLane = lanes[`${toApproach}-out-${toIndex}`];

        const p0 = fromLane.points[fromLane.points.length - 1];
        const p3 = toLane.points[0];
        const raw =
          type === 'straight'
            ? [p0, p3]
            : turnPoints(p0, inHeading, p3, cfg.turnSegments);
        const path = makePath(raw);

        const mId = `${fromLane.id}:${type}`;
        movements[mId] = {
          id: mId,
          type,
          approach: id,
          fromLane: fromLane.id,
          toApproach,
          toLane: toLane.id,
          points: path.points,
          length: path.length,
        };
        fromLane.movementIds[type] = mId;
      }
    }
  }

  return {
    config: cfg,
    junction: { halfSize, stopDistance },
    extent: stopDistance + Math.max(cfg.approachLength, cfg.exitLength), // farthest distance from center
    approaches,
    lanes,
    movements,
  };
}

// Point and heading at arc length s along a path (clamped to the path ends).
// heading is the direction of the segment containing s, in radians.
export function samplePath(path, s) {
  const pts = path.points;
  const clamped = Math.min(Math.max(s, 0), path.length);
  let i = 0;
  while (i < pts.length - 2 && pts[i + 1].s < clamped) i++;
  const a = pts[i];
  const b = pts[i + 1];
  const segLen = b.s - a.s;
  const u = segLen > 0 ? (clamped - a.s) / segLen : 0;
  return {
    x: a.x + (b.x - a.x) * u,
    y: a.y + (b.y - a.y) * u,
    heading: Math.atan2(b.y - a.y, b.x - a.x),
    s: clamped,
  };
}

/**
 * Junction conflict zones (M1-08).
 *
 * Three zone kinds, all keyed by string id:
 *   - movement id        e.g. "N-in-0:right"  — the path through the junction
 *   - "tail:<laneId>"    last TAIL_LENGTH m of an inbound lane (queue area)
 *   - "head:<laneId>"    first HEAD_LENGTH m of an outbound lane (exit area)
 *
 * Two zones conflict when their sampled centerlines come within MIN_GAP
 * meters. Tails/heads matter because a turning vehicle's swept path can clip
 * a queued vehicle, and a backed-up exit lane can trap a vehicle inside the
 * junction. Pairs are only computed when at least one side is a movement,
 * and a movement never conflicts with the tail of its own fromLane or the
 * head of its own toLane.
 *
 * @returns {Map<string, string[]>} zoneId -> conflicting zoneIds
 */
export const ZONE = Object.freeze({
  TAIL_LENGTH: 8, // m of inbound lane treated as junction-adjacent queue
  HEAD_LENGTH: 15, // m of outbound lane treated as junction exit area
  FEEDER_TAIL: 10, // m of feeder movement path included in head zones
  // Required centerline clearance. Straight zones only need room for vehicle
  // widths; any pair involving a turning path needs extra room because a
  // turning vehicle's body sweeps well beyond its centerline (off-tracking).
  STRAIGHT_GAP: 2.6,
  TURN_GAP: 4.2,
  TURN_HEADING_CHANGE: 0.4, // rad of heading change that counts as a turn
  SAMPLE_STEP: 1.5, // m between conflict-check samples
});

function zoneSamples(path, s0, s1) {
  const pts = [];
  const n = Math.max(2, Math.ceil((s1 - s0) / ZONE.SAMPLE_STEP) + 1);
  for (let i = 0; i < n; i++) pts.push(samplePath(path, s0 + ((s1 - s0) * i) / (n - 1)));
  return pts;
}

export function computeMovementConflicts(network) {
  const zones = [];
  const addZone = (id, kind, path, s0, s1, extra = {}) => {
    const pts = zoneSamples(path, s0, s1);
    // Heading change along the zone decides which gap applies.
    const turn =
      pts.length > 1 &&
      Math.abs(Math.atan2(Math.sin(pts[pts.length - 1].heading - pts[0].heading), Math.cos(pts[pts.length - 1].heading - pts[0].heading))) >
        ZONE.TURN_HEADING_CHANGE;
    zones.push({ id, kind, pts, turn, ...extra });
  };
  for (const [id, m] of Object.entries(network.movements)) {
    addZone(id, 'movement', m, 0, m.length, {
      fromLane: m.fromLane,
      toLane: m.toLane,
      approach: m.approach,
      movType: m.type,
    });
  }
  for (const [id, lane] of Object.entries(network.lanes)) {
    if (lane.kind === 'inbound') {
      addZone(`tail:${id}`, 'tail', lane, Math.max(0, lane.length - ZONE.TAIL_LENGTH), lane.length, {
        laneId: id,
        approach: lane.approach,
      });
    } else {
      // Head zones also cover the tail ends of feeder movement paths: a
      // vehicle that just transitioned onto this lane still has its body in
      // the junction corner, and long vehicles reach ~9 m back. Without
      // these points a movement can enter while a truck's rear is still
      // clipping the corner (observed collision, junction.test seed 42).
      const headPts = zoneSamples(lane, 0, Math.min(ZONE.HEAD_LENGTH, lane.length));
      const turn =
        headPts.length > 1 &&
        Math.abs(
          Math.atan2(
            Math.sin(headPts[headPts.length - 1].heading - headPts[0].heading),
            Math.cos(headPts[headPts.length - 1].heading - headPts[0].heading),
          ),
        ) > ZONE.TURN_HEADING_CHANGE;
      for (const m of Object.values(network.movements)) {
        if (m.toLane !== id) continue;
        for (const p of zoneSamples(m, Math.max(0, m.length - ZONE.FEEDER_TAIL), m.length)) {
          headPts.push(p);
        }
      }
      zones.push({ id: `head:${id}`, kind: 'head', pts: headPts, turn, laneId: id });
    }
  }

  const conflicts = new Map(zones.map((z) => [z.id, []]));
  const skip = (a, b) => {
    // Only pairs involving a movement can block a junction entry.
    if (a.kind !== 'movement' && b.kind !== 'movement') return true;
    const mov = a.kind === 'movement' ? a : b;
    const other = a.kind === 'movement' ? b : a;
    // A movement never conflicts with the tail of its own fromLane or the
    // head of its own toLane: every vehicle using it passes through those.
    if (other.kind === 'tail' && other.laneId === mov.fromLane) return true;
    if (other.kind === 'head' && other.laneId === mov.toLane) return true;
    // Straight movements stay in their lane corridor and never sweep into an
    // adjacent approach's queue, so inbound tails cannot conflict with them.
    // Turning movements still yield to tails (their swept path can clip it,
    // including queues in the adjacent lane of the same approach).
    if (other.kind === 'tail' && mov.movType === 'straight') return true;
    // Vehicles on sibling movements of one lane are separated by car-following.
    if (other.kind === 'movement' && other.fromLane === mov.fromLane) return true;
    // NOTE: movements from the same approach but different lanes are NOT
    // exempt — a turning truck's swept path can clip a vehicle in the
    // adjacent lane's movement (verified by collision tests).
    return false;
  };

  for (let i = 0; i < zones.length; i++) {
    for (let j = i + 1; j < zones.length; j++) {
      const a = zones[i];
      const b = zones[j];
      if (skip(a, b)) continue;
      const required = a.turn || b.turn ? ZONE.TURN_GAP : ZONE.STRAIGHT_GAP;
      let min = Infinity;
      for (const pa of a.pts) {
        for (const pb of b.pts) {
          const d = Math.hypot(pa.x - pb.x, pa.y - pb.y);
          if (d < min) min = d;
        }
      }
      if (min < required) {
        conflicts.get(a.id).push(b.id);
        conflicts.get(b.id).push(a.id);
      }
    }
  }
  return conflicts;
}

/**
 * Conflict points for movement-vs-movement pairs (M2-07 gap acceptance).
 * For every conflicting pair of movement paths, finds the closest-approach
 * sample and records the junction-side point plus each path's arc position
 * there. Keyed by "<idA>|<idB>" with idA < idB; values are
 * { a, b, x, y, sA, sB } where sA/sB are arc lengths on a's/b's path.
 *
 * @returns {Map<string, {a:string,b:string,x:number,y:number,sA:number,sB:number,sClearA:number,sClearB:number}>}
 *   sClearA/sClearB are the arc positions where each path first reaches
 *   SAFE_SEPARATION from the other path after the conflict point
 *   (Infinity when the paths never separate — those pairs must fully clear).
 */
export const CONFLICT_POINT = Object.freeze({
  SAFE_SEPARATION: 5, // m of centerline separation considered "clear"
  SAMPLE_STEP: 1.0,
});

export function computeConflictPoints(network, conflicts = computeMovementConflicts(network)) {
  const points = new Map();
  const seen = new Set();
  const samplesOf = (path) => {
    const pts = [];
    for (let s = 0; s <= path.length; s += CONFLICT_POINT.SAMPLE_STEP) {
      pts.push({ s, ...samplePath(path, s) });
    }
    return pts;
  };
  for (const [aId, list] of conflicts) {
    const a = network.movements[aId];
    if (!a) continue;
    for (const bId of list) {
      const b = network.movements[bId];
      if (!b) continue;
      const key = [aId, bId].sort().join('|');
      if (seen.has(key)) continue;
      seen.add(key);
      const pa = samplesOf(a);
      const pb = samplesOf(b);
      let best = null;
      for (const qa of pa) {
        for (const qb of pb) {
          const d = Math.hypot(qa.x - qb.x, qa.y - qb.y);
          if (!best || d < best.d) {
            best = { d, x: (qa.x + qb.x) / 2, y: (qa.y + qb.y) / 2, sa: qa.s, sb: qb.s };
          }
        }
      }
      // First arc past the conflict point where separation exceeds SAFE_SEPARATION.
      const clearAfter = (fromS, own, other) => {
        for (const q of own) {
          if (q.s <= fromS) continue;
          let min = Infinity;
          for (const r of other) {
            const d = Math.hypot(q.x - r.x, q.y - r.y);
            if (d < min) min = d;
          }
          if (min > CONFLICT_POINT.SAFE_SEPARATION) return q.s;
        }
        return Infinity;
      };
      const [z1, z2] = aId < bId ? [aId, bId] : [bId, aId];
      // clearA/clearB are always the clear arcs on z1/z2's paths respectively:
      // whichever of a/b is z1 supplies the "own" samples for that side.
      const clearA = aId === z1 ? clearAfter(best.sa, pa, pb) : clearAfter(best.sb, pb, pa);
      const clearB = aId === z1 ? clearAfter(best.sb, pb, pa) : clearAfter(best.sa, pa, pb);
      points.set(key, {
        a: z1,
        b: z2,
        x: best.x,
        y: best.y,
        sA: aId === z1 ? best.sa : best.sb,
        sB: aId === z1 ? best.sb : best.sa,
        sClearA: clearA,
        sClearB: clearB,
      });
    }
  }
  return points;
}

// The ordered ids a vehicle follows for a given inbound lane and movement type:
// [inbound lane, movement path, outbound lane]. Returns null if the lane does
// not allow that movement.
export function getRoute(network, inboundLaneId, type) {
  const lane = network.lanes[inboundLaneId];
  if (!lane || lane.kind !== 'inbound') return null;
  const movementId = lane.movementIds[type];
  if (!movementId) return null;
  return [lane.id, movementId, network.movements[movementId].toLane];
}
