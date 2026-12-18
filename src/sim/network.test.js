import { describe, it, expect } from 'vitest';
import {
  APPROACH_IDS,
  MOVEMENT_TYPES,
  buildNetwork,
  getRoute,
  samplePath,
} from './network.js';

const EPS = 1e-9;
const last = (arr) => arr[arr.length - 1];
const rot90 = (p) => ({ x: -p.y, y: p.x }); // CCW: S -> E -> N -> W -> S
const NEXT_CCW = { S: 'E', E: 'N', N: 'W', W: 'S' };

function isPlain(value) {
  if (value === null || typeof value !== 'object') {
    return typeof value !== 'function' && typeof value !== 'undefined';
  }
  const proto = Object.getPrototypeOf(value);
  if (Array.isArray(value)) return value.every(isPlain);
  return proto === Object.prototype && Object.values(value).every(isPlain);
}

describe('buildNetwork: structure', () => {
  const net = buildNetwork();

  it('has four approaches with inbound and outbound lanes', () => {
    expect(Object.keys(net.approaches)).toEqual(APPROACH_IDS);
    for (const a of Object.values(net.approaches)) {
      expect(a.inboundLanes).toHaveLength(2);
      expect(a.outboundLanes).toHaveLength(2);
      for (const id of [...a.inboundLanes, ...a.outboundLanes]) {
        expect(net.lanes[id].approach).toBe(a.id);
      }
    }
  });

  it('exposes lane data as plain, JSON-safe objects', () => {
    expect(isPlain(net)).toBe(true);
    expect(JSON.parse(JSON.stringify(net))).toEqual(net);
  });

  it('is deterministic: same config gives identical networks', () => {
    expect(buildNetwork()).toEqual(buildNetwork());
    expect(JSON.stringify(buildNetwork({ lanesPerApproach: 3 }))).toBe(
      JSON.stringify(buildNetwork({ lanesPerApproach: 3 })),
    );
  });

  it('rejects invalid config', () => {
    expect(() => buildNetwork({ lanesPerApproach: 0 })).toThrow(RangeError);
    expect(() => buildNetwork({ lanesPerApproach: 4 })).toThrow(RangeError);
    expect(() => buildNetwork({ lanesPerApproach: 1.5 })).toThrow(RangeError);
    expect(() => buildNetwork({ laneWidth: 0 })).toThrow(RangeError);
    expect(() => buildNetwork({ turnSegments: 1 })).toThrow(RangeError);
    expect(() => buildNetwork({ stopLineSetback: -1 })).toThrow(RangeError);
  });
});

describe('lanes and stop lines', () => {
  const net = buildNetwork(); // 2 lanes, width 3.5, setback 3 -> box half-size 7, stop line at 10
  const { stopDistance, halfSize } = net.junction;

  it('computes junction box and stop line distance', () => {
    expect(halfSize).toBeCloseTo(7, 9);
    expect(stopDistance).toBeCloseTo(10, 9);
  });

  it('drives on the right: southern inbound lanes are east of the centerline', () => {
    expect(net.lanes['S-in-0'].points[0].x).toBeCloseTo(5.25, 9);
    expect(net.lanes['S-in-1'].points[0].x).toBeCloseTo(1.75, 9);
    expect(net.lanes['S-in-0'].heading).toEqual({ x: 0, y: 1 });
    // northbound outbound traffic on the north leg is also east of the centerline
    expect(net.lanes['N-out-0'].points[0].x).toBeCloseTo(5.25, 9);
  });

  it('ends each inbound lane at its stop line', () => {
    for (const lane of Object.values(net.lanes).filter((l) => l.kind === 'inbound')) {
      expect(lane.stopS).toBeCloseTo(lane.length, 9);
      const end = last(lane.points);
      expect(Math.hypot(end.x, end.y) >= stopDistance - EPS).toBe(true);
      expect(Math.max(Math.abs(end.x), Math.abs(end.y))).toBeCloseTo(stopDistance, 9);
    }
  });

  it('places the stop line segment across all inbound lanes', () => {
    const s = net.approaches.S.stopLine;
    expect(s.from).toEqual({ x: 0, y: -10 });
    expect(s.to.x).toBeCloseTo(7, 9);
    expect(s.to.y).toBeCloseTo(-10, 9);
  });

  it('spaces adjacent lanes by exactly the lane width', () => {
    const a = net.lanes['S-in-0'].points[0].x;
    const b = net.lanes['S-in-1'].points[0].x;
    expect(a - b).toBeCloseTo(net.config.laneWidth, 9);
  });

  it('respects medianWidth', () => {
    const wide = buildNetwork({ medianWidth: 4 });
    expect(wide.lanes['S-in-1'].points[0].x).toBeCloseTo(2 + 1.75, 9);
    expect(wide.junction.halfSize).toBeCloseTo(2 + 7, 9);
  });
});

describe('movement paths', () => {
  const net = buildNetwork();
  const { stopDistance } = net.junction;

  it('gives each approach left, straight, and right movements (2 lanes)', () => {
    expect(Object.keys(net.movements)).toHaveLength(12);
    for (const id of APPROACH_IDS) {
      const types = Object.values(net.movements)
        .filter((m) => m.approach === id)
        .map((m) => m.type)
        .sort();
      expect(types).toEqual(['left', 'right', 'straight']);
    }
  });

  it('assigns movements to lanes: curb = straight+right, inner = left only', () => {
    expect(net.lanes['S-in-0'].movements).toEqual(['straight', 'right']);
    expect(net.lanes['S-in-1'].movements).toEqual(['left']);
  });

  it('supports 1 shared lane and 3 lanes', () => {
    const one = buildNetwork({ lanesPerApproach: 1 });
    expect(one.lanes['S-in-0'].movements).toEqual(['left', 'straight', 'right']);
    expect(Object.keys(one.movements)).toHaveLength(12);

    const three = buildNetwork({ lanesPerApproach: 3 });
    expect(three.lanes['S-in-1'].movements).toEqual(['straight']);
    expect(three.lanes['S-in-2'].movements).toEqual(['left']);
    expect(Object.keys(three.movements)).toHaveLength(16);
    for (const m of Object.values(three.movements)) {
      const fromLane = three.lanes[m.fromLane];
      expect(fromLane.movementIds[m.type]).toBe(m.id);
    }
  });

  it('connects to the correct exit approach', () => {
    const expected = {
      S: { left: 'W', straight: 'N', right: 'E' },
      W: { left: 'N', straight: 'E', right: 'S' },
      N: { left: 'E', straight: 'S', right: 'W' },
      E: { left: 'S', straight: 'W', right: 'N' },
    };
    for (const m of Object.values(net.movements)) {
      expect(m.toApproach).toBe(expected[m.approach][m.type]);
      expect(net.lanes[m.toLane].approach).toBe(m.toApproach);
      expect(net.lanes[m.toLane].kind).toBe('outbound');
    }
  });

  it('starts at the inbound stop point and ends at the outbound lane start', () => {
    for (const m of Object.values(net.movements)) {
      const from = net.lanes[m.fromLane];
      const to = net.lanes[m.toLane];
      const start = m.points[0];
      const end = last(m.points);
      expect(start.x).toBe(last(from.points).x);
      expect(start.y).toBe(last(from.points).y);
      expect(end.x).toBe(to.points[0].x);
      expect(end.y).toBe(to.points[0].y);
      expect(m.points[0].s).toBe(0);
      expect(last(m.points).s).toBeCloseTo(m.length, 9);
    }
  });

  it('straight paths are straight lines of the expected length', () => {
    const m = net.movements['S-in-0:straight'];
    expect(m.points).toHaveLength(2);
    expect(m.points[0].x).toBeCloseTo(m.points[1].x, 9);
    expect(m.length).toBeCloseTo(2 * stopDistance, 9);
    expect(net.lanes[m.toLane].offset).toBe(net.lanes[m.fromLane].offset);
  });

  it('right turns use the curb lanes and left turns the centerline lanes', () => {
    const n = net.config.lanesPerApproach;
    expect(net.movements['S-in-0:right'].toLane).toBe('E-out-0');
    expect(net.movements['S-in-1:left'].toLane).toBe(`W-out-${n - 1}`);
  });

  it('turning paths curve the right way and stay inside the junction box', () => {
    const right = net.movements['S-in-0:right'];
    const left = net.movements['S-in-1:left'];
    expect(right.points.length).toBeGreaterThan(2);
    // Southern approach heading north: right turn ends east, left turn ends west.
    expect(last(right.points).x).toBeGreaterThan(0);
    expect(last(left.points).x).toBeLessThan(0);
    for (const m of [right, left]) {
      for (const p of m.points) {
        expect(Math.abs(p.x)).toBeLessThanOrEqual(stopDistance + EPS);
        expect(Math.abs(p.y)).toBeLessThanOrEqual(stopDistance + EPS);
      }
    }
    expect(left.length).toBeGreaterThan(right.length);
  });

  it('has continuous headings at the joins (turn tangents match lane headings)', () => {
    const angleDiff = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
    for (const m of Object.values(net.movements)) {
      const from = net.lanes[m.fromLane];
      const to = net.lanes[m.toLane];
      const startAngle = samplePath(m, 0).heading;
      const endAngle = samplePath(m, m.length).heading;
      expect(angleDiff(startAngle, from.angle)).toBeLessThan(0.2);
      expect(angleDiff(endAngle, to.angle)).toBeLessThan(0.2);
    }
  });

  it('is four-fold rotationally symmetric', () => {
    const near = (a, b) => {
      expect(a.x).toBeCloseTo(b.x, 9);
      expect(a.y).toBeCloseTo(b.y, 9);
    };
    for (const m of Object.values(net.movements)) {
      const nextApproach = NEXT_CCW[m.approach];
      const twin = net.movements[m.id.replace(`${m.approach}-in`, `${nextApproach}-in`)];
      expect(twin).toBeDefined();
      expect(twin.type).toBe(m.type);
      expect(twin.points).toHaveLength(m.points.length);
      m.points.forEach((p, i) => near(rot90(p), twin.points[i]));
    }
  });
});

describe('helpers', () => {
  const net = buildNetwork();

  it('samplePath interpolates and clamps', () => {
    const lane = net.lanes['S-in-0'];
    const mid = samplePath(lane, lane.length / 2);
    expect(mid.x).toBeCloseTo(5.25, 9);
    expect(mid.y).toBeCloseTo(-10 - 75, 9);
    expect(mid.heading).toBeCloseTo(Math.PI / 2, 9);

    expect(samplePath(lane, -5).s).toBe(0);
    const over = samplePath(lane, lane.length + 50);
    expect(over.s).toBeCloseTo(lane.length, 9);
    expect(over.y).toBeCloseTo(-10, 9);
  });

  it('samplePath follows a multi-segment turn', () => {
    const m = net.movements['S-in-0:right'];
    const mid = samplePath(m, m.length / 2);
    expect(mid.x).toBeGreaterThan(m.points[0].x);
    expect(mid.y).toBeGreaterThan(m.points[0].y);
    expect(mid.y).toBeLessThan(last(m.points).y + 20);
  });

  it('getRoute returns inbound lane, movement, outbound lane', () => {
    expect(getRoute(net, 'S-in-0', 'right')).toEqual(['S-in-0', 'S-in-0:right', 'E-out-0']);
    expect(getRoute(net, 'S-in-1', 'left')).toEqual(['S-in-1', 'S-in-1:left', 'W-out-1']);
  });

  it('getRoute returns null for disallowed or unknown requests', () => {
    expect(getRoute(net, 'S-in-1', 'straight')).toBeNull();
    expect(getRoute(net, 'S-out-0', 'straight')).toBeNull();
    expect(getRoute(net, 'nope', 'left')).toBeNull();
  });

  it('every lane allows only known movement types', () => {
    for (const lane of Object.values(net.lanes).filter((l) => l.kind === 'inbound')) {
      for (const t of lane.movements) expect(MOVEMENT_TYPES).toContain(t);
    }
  });
});
