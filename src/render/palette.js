// Visual palette (M6-01), from plan section 9.
//
// ~90% of the frame is dark matte charcoal. Four accents carry all meaning:
//   cyan    V2X-equipped vehicles and message links
//   amber   signals and warnings (collision alerts, emergency vehicles)
//   crimson near-misses and collisions
//   gray    vehicles with no V2X radio, so mixed adoption reads at a glance
//
// This file is pure data and pure functions (no Three.js, no DOM) so the
// colour rules can be unit-tested in Node. Hex values are sRGB.
//
// `glow` is a linear HDR multiplier applied to accent colours so they sit
// above the bloom threshold while the charcoal environment and gray cars do
// not (M6-02). It is a rendering constant, not simulation state.

export const PALETTE = Object.freeze({
  // Environment: matte charcoal, darkest at the edge so fog melts into it.
  background: 0x0e1115,
  ground: 0x171b21,
  road: 0x20252d,
  laneMark: 0x343b47,
  stopLine: 0x555e6c,
  building: 0x1e232b,
    pedestrian: 0x9aa3b0,
  select: 0xe6f1ff, // ring under the followed vehicle

  // Vehicles.
  carGray: 0x626872, // no V2X radio
  carCyanBody: 0x0b6e84, // V2X-equipped hull (dark so the accent plate pops)
  carCrimsonBody: 0x7a1530, // body of a vehicle in a conflict

  // Accents.
  cyan: 0x22d3ee,
  amber: 0xfbbf24,
  crimson: 0xf43f5e,

  // Signal lamps. Amber doubles as the yellow stage; green and red keep their
  // conventional meaning so the signal state stays legible at a glance.
  signalGreen: 0x34d399,
  signalRed: 0xef4444,
});

/** Linear HDR multiplier per accent (bloom feeds on values above 1). */
export const GLOW = Object.freeze({
  cyan: 2.2,
  amber: 2.0,
  crimson: 2.6,
  signal: 1.8,
  select: 1.6,
});

/**
 * How a vehicle is drawn, as a function of its state. Priority, highest first:
 *   conflict (crimson) > collision alert / emergency (amber) > V2X (cyan) > none
 *
 * @param {object} v vehicle ({equipped, emergency, v2xAlert})
 * @param {number} time world.time, to test whether an alert is still active
 * @param {boolean} inConflict true while the vehicle is flagged in a collision
 *        or near-miss (the renderer is told by the UI layer)
 * @returns {{body: number, accent: number|null, glow: number, role: string}}
 */
export function vehicleStyle(v, time, inConflict = false) {
  if (inConflict) {
    return { body: PALETTE.carCrimsonBody, accent: PALETTE.crimson, glow: GLOW.crimson, role: 'conflict' };
  }
  const alerting = !!v.v2xAlert && v.v2xAlert.until > time;
  if (alerting || v.emergency) {
    return {
      body: v.equipped ? PALETTE.carCyanBody : PALETTE.carGray,
      accent: PALETTE.amber,
      glow: GLOW.amber,
      role: v.emergency ? 'emergency' : 'alert',
    };
  }
  if (v.equipped) {
    return { body: PALETTE.carCyanBody, accent: PALETTE.cyan, glow: GLOW.cyan, role: 'v2x' };
  }
  return { body: PALETTE.carGray, accent: null, glow: 0, role: 'plain' };
}

/** Lamp colour and whether it glows for a signal state. */
export function signalLamp(state) {
  if (state === 'green') return { color: PALETTE.signalGreen, glow: GLOW.signal };
  if (state === 'yellow') return { color: PALETTE.amber, glow: GLOW.signal };
  return { color: PALETTE.signalRed, glow: GLOW.signal * 0.8 };
}

/** Relative luminance of an sRGB hex (for tests and contrast sanity checks). */
export function luminance(hex) {
  const lin = (c) => {
    const x = c / 255;
    return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  };
  const r = lin((hex >> 16) & 255);
  const g = lin((hex >> 8) & 255);
  const b = lin(hex & 255);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
