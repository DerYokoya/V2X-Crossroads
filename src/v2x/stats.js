// V2X network statistics (M3-08).
//
// v2xNetworkStats(world) summarizes world.v2xStats — accumulated by
// channel.js broadcast/deliverDue — into the per-run record the batch
// harness and experiments report. Counters are cumulative for the run.

export function v2xNetworkStats(world) {
  const s = world.v2xStats ?? {};
  const latencyCount = s.latencyCount ?? 0;
  return {
    v2xMessagesSent: s.sent ?? 0,
    v2xReceptions: s.receptions ?? 0,
    v2xDelivered: s.delivered ?? 0,
    v2xDropped: s.dropped ?? 0,
    v2xMeanLatencyMs: latencyCount > 0 ? (s.latencySum / latencyCount) * 1000 : 0,
    v2xBytesSent: s.bytesSent ?? 0,
  };
}
