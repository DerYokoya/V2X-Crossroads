// Sampled V2X message trace (M6-03).
//
// The HUD message feed needs real channel events (who sent what to whom, how
// long it took, what was lost), but a busy junction produces tens of
// thousands of receptions per second. The trace keeps a small ring of
// *sampled* events: it measures the event rate over the previous sim second
// and keeps roughly `targetPerSecond` of them, with delivered messages and
// drops sampled separately so drops stay visible at a 5% loss rate.
//
// Strictly opt-in and read-only with respect to the sim: nothing here draws
// from an RNG or changes world state, and channel.js only calls it when
// `world.v2xTrace` has been set (the browser does that; batch runs never do).
// Sampling is a deterministic stride counter, so a seed replays the same feed.
//
// Headless: no DOM, no clock; time is whatever the caller passes (world.time).

const KINDS = ['ok', 'drop'];

export function createTrace({ capacity = 64, targetPerSecond = 10 } = {}) {
  const ring = new Array(capacity);
  let head = 0; // next write slot
  let size = 0;
  let seq = 0; // monotonically increasing id of the last stored event

  // Per-kind sampling state.
  const st = {};
  for (const k of KINDS) st[k] = { second: -1, seen: 0, stride: 1, counter: 0 };

  return {
    /**
     * Should the caller build and push an event of `kind` seen at sim time `t`?
     * Cheap: integer arithmetic only, no allocation. Call once per candidate.
     */
    take(kind, t) {
      const s = st[kind];
      const sec = Math.floor(t + 1e-9);
      if (sec !== s.second) {
        // New sim second: retune the stride from the previous second's rate.
        // After a gap (e.g. the trace was just attached) restart at stride 1.
        s.stride =
          s.second >= 0 && sec === s.second + 1
            ? Math.max(1, Math.round(s.seen / targetPerSecond))
            : 1;
        s.second = sec;
        s.seen = 0;
      }
      s.seen += 1;
      s.counter += 1;
      if (s.counter >= s.stride) {
        s.counter = 0;
        return true;
      }
      return false;
    },

    /** Store an event (call only after take() returned true). */
    push(event) {
      seq += 1;
      ring[head] = { seq, ...event };
      head = (head + 1) % capacity;
      if (size < capacity) size += 1;
    },

    /** Events with seq greater than `afterSeq`, oldest first. */
    since(afterSeq = 0) {
      const out = [];
      for (let i = 0; i < size; i++) {
        const e = ring[(head - size + i + capacity) % capacity];
        if (e.seq > afterSeq) out.push(e);
      }
      return out;
    },

    /** The newest `n` events, newest first. */
    recent(n = 12) {
      const out = [];
      for (let i = 0; i < Math.min(n, size); i++) {
        out.push(ring[(head - 1 - i + capacity * 2) % capacity]);
      }
      return out;
    },

    get lastSeq() {
      return seq;
    },
  };
}
