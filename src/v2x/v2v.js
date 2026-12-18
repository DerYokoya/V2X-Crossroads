// V2X vehicle-to-vehicle and vehicle-to-infrastructure (M3-04, SPaT in M3-05).
//
// createV2xSystem(channel) returns an engine system that each tick:
//   1. delivers due channel messages into world.v2xInbox
//   2. broadcasts BSMs at 10 Hz from every equipped vehicle
//   3. broadcasts SPaT at 1 Hz from the infrastructure
//   4. turns incoming BSMs into collision warnings: receivers compute
//      time-to-collision against the reported motion and raise v.v2xAlert,
//      which vehicle.js turns into automatic braking.
//
// Headless: all randomness flows through world.streams.network via channel.

import { DT, V2X } from '../sim/config.js';
import { vehiclePose } from '../agents/vehicle.js';
import { createBSM, createSPaT, messageSize } from './messages.js';
import { broadcast, deliverDue } from './channel.js';

/**
 * Time-to-collision between the receiver (vehicle) and a BSM payload.
 * Returns seconds > 0 on a collision course, Infinity otherwise.
 */
export function ttcAgainstBsm(world, v, payload) {
  const p = vehiclePose(world.network, v);
  const rvx = v.v * Math.cos(p.heading);
  const rvy = v.v * Math.sin(p.heading);
  const svx = payload.speed * Math.cos(payload.heading);
  const svy = payload.speed * Math.sin(payload.heading);
  const rx = payload.x - p.x;
  const ry = payload.y - p.y;
  const wx = svx - rvx;
  const wy = svy - rvy;
  const w2 = wx * wx + wy * wy;
  if (w2 < 1e-6) return Infinity;
  const ttc = -(rx * wx + ry * wy) / w2;
  if (ttc <= 0 || ttc >= V2X.ttcThreshold) return Infinity;
  // Require a genuinely close closest approach so distant parallels ignore.
  const cx = rx + wx * ttc;
  const cy = ry + wy * ttc;
  if (Math.hypot(cx, cy) > 15) return Infinity;
  return ttc;
}

function processAlerts(world) {
  const byId = new Map(world.vehicles.map((v) => [v.id, v]));
  for (const [rid, msgs] of Object.entries(world.v2xInbox)) {
    const v = byId.get(Number(rid));
    if (!v || !v.equipped) continue;
    let best = null;
    for (const msg of msgs) {
      if (msg.type !== 'BSM') continue;
      const ttc = ttcAgainstBsm(world, v, msg.payload);
      if (ttc !== Infinity && (!best || ttc < best.ttc)) {
        best = { ttc, until: world.time + V2X.alertDuration };
      }
    }
    if (best) v.v2xAlert = best;
  }
}

/**
 * Engine system factory. `channel` comes from createChannel(); beacon and
 * SPaT rates come from V2X config. `spa` can be disabled independently.
 */
export function createV2xSystem(channel, { bsm = true, spa = true } = {}) {
  let bsmT = 0;
  let spaT = 0;
  return (world, dt = DT) => {
    deliverDue(world, channel);

    bsmT += dt;
    if (bsm && bsmT >= V2X.bsmInterval - 1e-9) {
      bsmT = 0;
      for (const v of world.vehicles) {
        if (!v.equipped) continue;
        const msg = createBSM(world, v);
        world.v2xStats.bytesSent += messageSize(msg);
        broadcast(world, channel, msg, v);
      }
    }

    spaT += dt;
    if (spa && spaT >= V2X.spaInterval - 1e-9) {
      spaT = 0;
      const msg = createSPaT(world);
      world.v2xStats.bytesSent += messageSize(msg);
      broadcast(world, channel, msg, { x: 0, y: 0 }); // infrastructure at center
    }

    processAlerts(world);
    world.v2xInbox = {};
  };
}
