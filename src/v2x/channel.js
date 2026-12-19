// V2X channel model (M3-02).
//
// broadcast() sends a message from a sender agent to every equipped vehicle
// within range and radio line-of-sight (canSee — buildings and large vehicles
// occlude radio just like sight). Each eligible receiver independently draws
// loss, latency, and jitter from the `network` RNG stream, so V2X randomness
// can never perturb demand or driver behavior.
//
// Messages are queued with a delivery time; deliverDue() releases them into
// world.v2xInbox each tick. All randomness comes from world.streams.network.
//
// Headless: no DOM, no wall-clock, no Math.random.

import { canSee } from '../sim/occlusion.js';
import { vehiclePoseCached } from '../agents/vehicle.js';

export const DEFAULT_CHANNEL = Object.freeze({
  latency: 0.1, // s, base one-way delay
  jitter: 0.05, // s, uniform extra delay in [0, jitter]
  lossRate: 0.05, // fraction of receptions dropped
  range: 300, // m, max transmission distance
});

export function createChannel(overrides = {}) {
  return { ...DEFAULT_CHANNEL, ...overrides, pending: [] };
}

function posOf(world, agent) {
  if (agent && agent.route) return vehiclePoseCached(world, agent);
  return agent;
}

/**
 * Transmit `msg` from `fromAgent` ({x,y} or vehicle). Returns the number of
 * receptions scheduled. Loss/draws come from world.streams.network.
 */
export function broadcast(world, channel, msg, fromAgent) {
  const stats = world.v2xStats;
  stats.sent += 1;
  // Infrastructure overhears every BSM/PRM: the adaptive signal (M3-06) and
  // emergency preemption (M4-01) read world.v2xReports for demand. Only
  // equipped vehicles broadcast, so this is genuinely V2I-reported demand.
  if (msg.type === 'BSM' || msg.type === 'PRM') {
    (world.v2xReports ??= {})[msg.sender] = msg;
  }
  const from = posOf(world, fromAgent);
  let scheduled = 0;
  for (const v of world.vehicles) {
    if (!v.equipped || v.id === msg.sender) continue;
    const to = posOf(world, v);
    const d = Math.hypot(to.x - from.x, to.y - from.y);
    if (d > channel.range) continue;
    // Radio occlusion: same blockers as vision for this model. The
    // `occlusion` channel flag disables it for the E5 ablation sweep.
    if (channel.occlusion !== false && !canSee(world, fromAgent, v)) continue;
    stats.receptions += 1;
    if (world.streams.network.chance(channel.lossRate)) {
      stats.dropped += 1;
      // Opt-in HUD trace (M6-03): read-only, no RNG, absent in batch runs.
      const tr = world.v2xTrace;
      if (tr && tr.take('drop', world.time)) {
        tr.push({ kind: 'drop', t: world.time, type: msg.type, from: msg.sender, to: v.id });
      }
      continue;
    }
    const delay =
      channel.latency + world.streams.network.uniform(0, channel.jitter);
    channel.pending.push({ deliverAt: world.time + delay, msg, to: v.id });
    scheduled += 1;
  }
  return scheduled;
}

/**
 * Release all messages whose delivery time has arrived into
 * world.v2xInbox[receiverId]. Records realized latency in world.v2xStats.
 */
export function deliverDue(world, channel) {
  const due = [];
  const rest = [];
  for (const p of channel.pending) {
    if (p.deliverAt <= world.time) due.push(p);
    else rest.push(p);
  }
  channel.pending = rest;
  const inbox = world.v2xInbox;
  for (const p of due) {
    const latency = world.time - p.msg.time;
    world.v2xStats.delivered += 1;
    world.v2xStats.latencySum += latency;
    world.v2xStats.latencyCount += 1;
    const tr = world.v2xTrace;
    if (tr && tr.take('ok', world.time)) {
      tr.push({ kind: 'ok', t: world.time, type: p.msg.type, from: p.msg.sender, to: p.to, latency });
    }
    let list = inbox[p.to];
    if (!list) inbox[p.to] = list = [];
    list.push(p.msg);
  }
  return due.length;
}
