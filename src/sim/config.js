// Simulation constants. The timestep is fixed by project rule: 0.05 s (20 Hz).
// The render loop may run at any frame rate but never changes this value.
export const DT = 0.05;
export const TICKS_PER_SECOND = 20;

// Demand (M1-05): Poisson arrivals per approach.
export const DEMAND = Object.freeze({
  ratePerApproachPerHour: 200, // mean vehicles/hour/approach (~800/h total, medium demand)
  // movement mix probabilities: left, straight, right
  left: 0.15,
  straight: 0.7,
  right: 0.15,
});

// Car following (M1-06): IDM parameters.
export const IDM = Object.freeze({
  headway: 1.2, // s, desired time gap
  minGap: 2.0, // m, standstill gap s0
  delta: 4, // acceleration exponent
});

// Signal obedience (M1-08) and violation behavior (M2-06).
export const SIGNAL = Object.freeze({
  reactionSeconds: 1.0, // assumed perception-reaction for yellow decisions
  comfortDecel: 3.0, // m/s^2, comfortable braking for the stop/go call
  stopMargin: 0.3, // m, how far before the stop line a held vehicle waits
  // Baseline violation shares (M2-06), sampled per driver from the behavior
  // stream. Violators still respect junction conflict zones, so they create
  // near-miss/PET events rather than guaranteed collisions.
  violationRedShare: 0.02, // fraction that run a red when close to the line
  violationYellowShare: 0.06, // fraction that always proceed on yellow
  violationRunDistance: 25, // m before the stop line where a red-runner commits
});

// Pedestrians (M4-02): crosswalk crossings on each approach.
export const PEDESTRIAN = Object.freeze({
  ratePerApproachPerHour: 30, // ~120/h across four crosswalks
  speed: 1.4, // m/s walking speed
  crosswalkOffset: 8, // m before the stop line where the crosswalk sits
  psmInterval: 0.5, // s between PSM broadcasts = 2 Hz
  yieldDistance: 12, // m ahead of the crosswalk where vehicles must be able to stop
});

// Emergency vehicles (M4-01): rare priority spawns per approach.
export const EMERGENCY = Object.freeze({
  ratePerApproachPerHour: 3, // ~12/h across the junction
  preemptMinGreen: 4, // s of green a phase keeps before preemption
  preemptRange: 150, // m; emergency reports inside this range trigger preemption
  yieldTtc: 1.2, // s; equipped vehicles brake earlier for emergency BSMs
});

// V2X (M3): penetration, beaconing, channel, and warning thresholds.
export const V2X = Object.freeze({
  penetrationRate: 0.5, // fraction of vehicles equipped at spawn
  bsmInterval: 0.1, // s between BSM broadcasts = 10 Hz
  spaInterval: 1.0, // s between SPaT broadcasts
  channel: Object.freeze({
    latency: 0.1,
    jitter: 0.05,
    lossRate: 0.05,
    range: 300,
  }),
  ttcThreshold: 1.5, // s, collision-warning trigger
  brakeDecel: 3.0, // m/s^2 auto-brake deceleration
  alertDuration: 0.6, // s an alert stays active without refresh
});
