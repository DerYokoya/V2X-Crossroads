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
