// Adaptive signal controller (M3-06).
//
// Same interface as the fixed-time controller (step/signalFor/phaseId/
// getState/timingFor) so it drops into signalSystem unchanged — the engine
// code path is identical, only the policy differs (M3-07).
//
// Demand comes exclusively from V2I reports: world.v2xReports holds the
// latest BSM each equipped vehicle broadcast (recorded in channel.js).
// Unequipped vehicles are invisible to this controller — that is the point
// of the penetration experiment.
//
// Rules, all confined to the green stage:
//   - SKIP: once minGreen has elapsed, if no reported vehicle is approaching
//     or queued for the served approaches but demand exists elsewhere,
//     end green early. Yellow and all-red still run their full durations.
//   - EXTEND: at the nominal green end, keep green up to maxGreen while
//     reported demand for the served approaches persists.
// Phase exclusivity is preserved by construction (one phase at a time), so
// the adaptive logic cannot create a safety violation by itself.
//
// Headless: reads world state only; all randomness stays in the sim streams.

import { compilePlan, DEFAULT_PLAN } from '../sim/signal.js';
import { EMERGENCY } from '../sim/config.js';

const DEFAULTS = Object.freeze({
  minGreen: 8, // s of green guaranteed before a skip is allowed
  maxGreen: 45, // s hard cap on green extension
  approachRange: 160, // m from stop line that counts as "approaching" (>= spawn distance)
  queueRange: 15, // m from stop line that counts as "queued"
  reportFreshness: 2.0, // s; older BSMs are ignored
  preemption: true, // M4-01 emergency preemption; false is the E6 ablation
});

function servedDemand(world, approachIds) {
  const reports = world.v2xReports;
  if (!reports) return 0;
  let n = 0;
  for (const msg of Object.values(reports)) {
    if (world.time - msg.time > DEFAULTS.reportFreshness) continue;
    const p = msg.payload;
    if (!approachIds.includes(p.approach)) continue;
    const stop = world.network.approaches[p.approach]?.stopLine?.from;
    if (!stop) continue;
    const d = Math.hypot(p.x - stop.x, p.y - stop.y);
    // Approaching (moving) vehicles within range, or anything queued at the line.
    if ((p.speed > 0.5 && d < DEFAULTS.approachRange) || d < DEFAULTS.queueRange) n++;
  }
  return n;
}

export function createAdaptiveSignal({ plan = DEFAULT_PLAN, ...overrides } = {}) {
  const opts = { ...DEFAULTS, ...overrides };
  const phases = compilePlan(plan);

  let phaseIndex = 0;
  let stage = 'green';
  let stageElapsed = 0;
  let cycleTime = 0;

  const phase = () => phases[phaseIndex];
  const stageDuration = () =>
    stage === 'green' ? phase().green : stage === 'yellow' ? phase().yellow : phase().allRed;

  function advanceStage() {
    if (stage === 'green') stage = 'yellow';
    else if (stage === 'yellow') stage = 'allRed';
    else {
      stage = 'green';
      phaseIndex = (phaseIndex + 1) % phases.length;
    }
    stageElapsed = 0;
  }

  function signalForNow(approachId) {
    const p = phase();
    const served = p.approaches.includes(approachId);
    if (stage === 'green') return served ? 'green' : 'red';
    if (stage === 'yellow') return served ? 'yellow' : 'red';
    return 'red';
  }

  function forecastSegments(approachId) {
    const segs = [];
    let pi = phaseIndex;
    let st = stage;
    let el = stageElapsed;
    for (let k = 0; k < phases.length * 3 + 1; k++) {
      const ph = phases[pi];
      // Green segments use the nominal duration — extensions are not
      // predictable, which is exactly why vehicles need fresh SPaT.
      const full = st === 'green' ? ph.green : st === 'yellow' ? ph.yellow : ph.allRed;
      const dur = Math.max(0, full - (k === 0 ? el : 0));
      if (dur > 1e-9) segs.push({ dur, green: st === 'green' && ph.approaches.includes(approachId) });
      if (st === 'green') st = 'yellow';
      else if (st === 'yellow') st = 'allRed';
      else {
        st = 'green';
        pi = (pi + 1) % phases.length;
      }
    }
    return segs;
  }

  function demandForCurrentPhase(world) {
    return servedDemand(world, phase().approaches);
  }

  // M4-01: approaches with a fresh emergency report (PRM or emergency BSM)
  // closing on the junction. Only V2I-reported vehicles count.
  function emergencyApproaches(world) {
    const out = new Set();
    const reports = world.v2xReports;
    if (!reports) return out;
    for (const msg of Object.values(reports)) {
      const isPrm = msg.type === 'PRM';
      const p = msg.payload;
      if (!isPrm && !p.emergency) continue;
      if (world.time - msg.time > DEFAULTS.reportFreshness) continue;
      if ((p.speed ?? 0) < 1) continue;
      const stop = world.network.approaches[p.approach]?.stopLine?.from;
      if (!stop) continue;
      if (Math.hypot(p.x - stop.x, p.y - stop.y) < EMERGENCY.preemptRange) {
        out.add(p.approach);
      }
    }
    return out;
  }
  function demandElsewhere(world) {
    const served = new Set(phase().approaches);
    const others = [];
    for (const p of phases) {
      if (p === phase()) continue;
      for (const a of p.approaches) if (!served.has(a)) others.push(a);
    }
    return servedDemand(world, [...new Set(others)]);
  }

  return {
    /** Advance by dt; `world` supplies V2I demand on engine ticks. */
    step(dt, world) {
      cycleTime += dt;
      stageElapsed += dt;
      const EPS = 1e-9;

      if (stage === 'green' && world) {
        const served = demandForCurrentPhase(world);
        const elsewhere = demandElsewhere(world);
        // PREEMPT (M4-01): an emergency report for an unserved approach ends
        // this green early — after preemptMinGreen so the phase change
        // still clears through yellow + all-red before the emergency goes.
        const em = opts.preemption ? emergencyApproaches(world) : new Set();
        const emWaiting = [...em].some((a) => !phase().approaches.includes(a));
        if (emWaiting && stageElapsed >= EMERGENCY.preemptMinGreen - EPS) {
          advanceStage();
        } else if (stageElapsed >= opts.minGreen - EPS && served === 0 && elsewhere > 0) {
          advanceStage();
        } else if (stageElapsed >= phase().green - EPS) {
          // EXTEND: keep green past nominal only while this phase still has
          // demand AND no other phase is reporting demand — otherwise the
          // extension just shifts delay onto the starved approaches.
          const canExtend = stageElapsed < opts.maxGreen - EPS && served > 0 && elsewhere === 0;
          if (!canExtend) advanceStage();
        }
      } else {
        while (stageElapsed >= stageDuration() - EPS) {
          const remainder = Math.max(0, stageElapsed - stageDuration());
          advanceStage();
          stageElapsed = remainder;
        }
      }
    },

    phaseId() {
      return phase().id;
    },

    getState() {
      return {
        phaseIndex,
        phaseId: phase().id,
        stage,
        stageElapsed,
        stageRemaining: Math.max(0, stageDuration() - stageElapsed),
        cycleTime,
        adaptive: true,
      };
    },

    signalFor: signalForNow,

    secondsUntilGreen(approachId) {
      let t = 0;
      for (const seg of forecastSegments(approachId)) {
        if (seg.green) return t;
        t += seg.dur;
      }
      return t;
    },

    timingFor(approachId) {
      const segs = forecastSegments(approachId);
      let t = 0;
      for (const seg of segs) {
        if (seg.green) return { greenIn: t, greenLength: seg.dur };
        t += seg.dur;
      }
      return { greenIn: t, greenLength: 0 };
    },
  };
}
