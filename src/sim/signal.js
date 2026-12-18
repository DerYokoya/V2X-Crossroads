// Fixed-time traffic signal controller (M1-07).
//
// A plan is an ordered list of phases. Each phase gives green to a set of
// approach ids, then yellow, then all-red, then the next phase starts.
// Only one phase is ever active, so conflicting greens are impossible by
// construction; `conflicts` adds plan-level validation for approaches that
// must never share a phase.
//
// Headless: no DOM, no Three.js, no wall-clock, no Math.random.

export const SIGNAL_STATES = Object.freeze(['green', 'yellow', 'red']);

const DEFAULT_YELLOW = 3; // s
const DEFAULT_ALL_RED = 1; // s

/**
 * Default two-phase plan for a four-way intersection: one phase serves the
 * north/south approaches, the next serves east/west. Approach ids are plain
 * strings so M1-04 can map them onto lane geometry.
 */
export const DEFAULT_PLAN = Object.freeze({
  phases: Object.freeze([
    Object.freeze({ id: 'NS', green: 20, approaches: Object.freeze(['N', 'S']) }),
    Object.freeze({ id: 'EW', green: 20, approaches: Object.freeze(['E', 'W']) }),
  ]),
});

function validatePlan(plan) {
  if (!plan || !Array.isArray(plan.phases) || plan.phases.length === 0) {
    throw new Error('signal plan must have at least one phase');
  }
  const seen = new Set();
  for (const [i, p] of plan.phases.entries()) {
    if (!p || typeof p.id !== 'string' || p.id.length === 0) {
      throw new Error(`phase ${i} needs a non-empty string id`);
    }
    if (seen.has(p.id)) throw new Error(`duplicate phase id "${p.id}"`);
    seen.add(p.id);
    if (!(p.green > 0)) throw new Error(`phase "${p.id}" green must be > 0`);
    for (const key of ['yellow', 'allRed']) {
      if (p[key] !== undefined && !(p[key] >= 0)) {
        throw new Error(`phase "${p.id}" ${key} must be >= 0`);
      }
    }
    if (!Array.isArray(p.approaches) || p.approaches.length === 0) {
      throw new Error(`phase "${p.id}" needs a non-empty approaches list`);
    }
    for (const a of p.approaches) {
      if (typeof a !== 'string' || a.length === 0) {
        throw new Error(`phase "${p.id}" has a non-string approach id`);
      }
    }
  }

  // Conflicts: each entry is a group of approach ids that may not share a
  // phase (e.g. [['N-left', 'S']]). A phase may contain at most one member.
  for (const group of plan.conflicts ?? []) {
    const members = Array.isArray(group) ? group : [group];
    if (members.length < 2) throw new Error('conflict group needs at least two approaches');
    for (const p of plan.phases) {
      const hit = members.filter((m) => p.approaches.includes(m));
      if (hit.length > 1) {
        throw new Error(
          `conflicting approaches ${hit.map((h) => `"${h}"`).join(', ')} share phase "${p.id}"`,
        );
      }
    }
  }
}

/**
 * @param {object} [options]
 * @param {object} [options.plan] signal plan; defaults to DEFAULT_PLAN
 */
/** Validate a plan and return its normalized phase list. Shared by the
 * fixed-time and adaptive controllers so both see identical stage timing. */
export function compilePlan(plan) {
  validatePlan(plan);
  return plan.phases.map((p) => ({
    id: p.id,
    green: p.green,
    yellow: p.yellow ?? DEFAULT_YELLOW,
    allRed: p.allRed ?? DEFAULT_ALL_RED,
    approaches: Object.freeze([...p.approaches]),
  }));
}

export function createSignalController({ plan = DEFAULT_PLAN } = {}) {
  const phases = compilePlan(plan);

  let phaseIndex = 0;
  let stage = 'green'; // 'green' | 'yellow' | 'allRed'
  let stageElapsed = 0;
  let cycleTime = 0;

  const phase = () => phases[phaseIndex];

  function stageDuration() {
    return stage === 'green' ? phase().green : stage === 'yellow' ? phase().yellow : phase().allRed;
  }

  function advanceStage() {
    if (stage === 'green') stage = 'yellow';
    else if (stage === 'yellow') stage = 'allRed';
    else {
      stage = 'green';
      phaseIndex = (phaseIndex + 1) % phases.length;
    }
    stageElapsed = 0;
  }

  /**
   * Forecast the stage sequence for one approach over the next full cycle,
   * starting from the current position. Each segment is {dur, green} where
   * green means signalFor(approachId) === 'green' during that segment.
   */
  function forecastSegments(approachId) {
    const segs = [];
    let pi = phaseIndex;
    let st = stage;
    let el = stageElapsed;
    for (let k = 0; k < phases.length * 3 + 1; k++) {
      const ph = phases[pi];
      const full = st === 'green' ? ph.green : st === 'yellow' ? ph.yellow : ph.allRed;
      const dur = Math.max(0, full - (k === 0 ? el : 0));
      if (dur > 1e-9) {
        segs.push({ dur, green: st === 'green' && ph.approaches.includes(approachId) });
      }
      if (st === 'green') st = 'yellow';
      else if (st === 'yellow') st = 'allRed';
      else {
        st = 'green';
        pi = (pi + 1) % phases.length;
      }
    }
    return segs;
  }

  return {
    /** Advance the signal by dt seconds (always DT from the engine). */
    step(dt) {
      cycleTime += dt;
      stageElapsed += dt;
      // Zero-length stages (yellow/allRed = 0) are skipped automatically.
      // EPS absorbs float error so a stage ends on its exact tick boundary.
      const EPS = 1e-9;
      while (stageElapsed >= stageDuration() - EPS) {
        const remainder = Math.max(0, stageElapsed - stageDuration());
        advanceStage();
        stageElapsed = remainder;
      }
    },

    /** Current phase id. */
    phaseId() {
      return phase().id;
    },

    /** Full snapshot: safe to read from render/ui or hash for determinism. */
    getState() {
      return {
        phaseIndex,
        phaseId: phase().id,
        stage,
        stageElapsed,
        stageRemaining: Math.max(0, stageDuration() - stageElapsed),
        cycleTime,
      };
    },

    /**
     * Signal state for one approach: 'green', 'yellow', or 'red'.
     * Yellow is only shown to approaches that just had green; everyone is
     * red during all-red and for approaches not served by the active phase.
     */
    signalFor(approachId) {
      const p = phase();
      const served = p.approaches.includes(approachId);
      if (stage === 'green') return served ? 'green' : 'red';
      if (stage === 'yellow') return served ? 'yellow' : 'red';
      return 'red';
    },

    /** Seconds until this approach next sees green (0 if green now). */
    secondsUntilGreen(approachId) {
      let t = 0;
      for (const seg of forecastSegments(approachId)) {
        if (seg.green) return t;
        t += seg.dur;
      }
      return t;
    },

    /**
     * Timing advisory for one approach: seconds until green, and the length
     * of that upcoming green window. greenIn is 0 while green; greenLength
     * is the remaining green time now or the full next green duration.
     */
    timingFor(approachId) {
      const segs = forecastSegments(approachId);
      let t = 0;
      for (const seg of segs) {
        if (seg.green) {
          return { greenIn: t, greenLength: seg.dur };
        }
        t += seg.dur;
      }
      return { greenIn: t, greenLength: 0 };
    },
  };
}

/** Engine system adapter: steps the controller once per tick. `world` is
 * passed through so adaptive controllers (src/policy) can read traffic. */
export function signalSystem(controller) {
  return (world, dt) => {
    controller.step(dt, world);
    world.signal = controller;
  };
}
