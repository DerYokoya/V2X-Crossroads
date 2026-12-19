import { describe, it, expect } from 'vitest';
import { createEngine } from '../sim/engine.js';
import { vehicleSystem, createVehicle, vehicleRoute } from './vehicle.js';
import { createSpawnSystem } from './spawn.js';
import { signalSystem, createSignalController, DEFAULT_PLAN } from '../sim/signal.js';

const GREEN = { signalFor: () => 'green' };
const RED = { signalFor: () => 'red' };

function brakingOnset(reactionTime) {
  const e = createEngine({ seed: 1, systems: [vehicleSystem] });
  const laneId = 'N-in-0';
  const v = createVehicle({
    id: 0,
    approach: 'N',
    type: 'car',
    route: vehicleRoute(e.world.network, laneId, 'straight'),
    movementType: 'straight',
    reactionTime,
  });
  v.s = e.world.network.lanes[laneId].length - 60; // 60 m before the stop line
  v.v = 10;
  e.world.vehicles.push(v);
  e.world.signal = GREEN;
  e.run(60); // 3 s of green to fill the observation history
  e.world.signal = RED;
  const redTick = e.world.tick;
  while (e.world.tick - redTick < 600 && v.a >= -0.5) e.step();
  return e.world.tick - redTick; // ticks from red to braking onset
}

describe('driver reaction delay (M2-01)', () => {
  it('slower drivers brake measurably later', () => {
    const fast = brakingOnset(0.4);
    const slow = brakingOnset(1.6);
    // Expect roughly the 1.2 s difference, allow quantization slack.
    expect(slow - fast).toBeGreaterThan(15); // > 0.75 s at 20 Hz
    expect(slow - fast).toBeLessThan(45); // < 2.25 s
  });

  it('spawned drivers get reaction times from the behavior stream', () => {
    const signal = createSignalController({ plan: DEFAULT_PLAN });
    const e = createEngine({
      seed: 9,
      systems: [signalSystem(signal), createSpawnSystem(), vehicleSystem],
    });
    e.run(4000);
    expect(e.world.vehicles.length).toBeGreaterThan(0);
    for (const v of e.world.vehicles) {
      expect(v.reactionTime).toBeGreaterThanOrEqual(0.5);
      expect(v.reactionTime).toBeLessThanOrEqual(2.0);
    }
    // Deterministic: same seed -> same reaction times.
    const e2 = createEngine({
      seed: 9,
      systems: [signalSystem(createSignalController({ plan: DEFAULT_PLAN })), createSpawnSystem(), vehicleSystem],
    });
    e2.run(4000);
    expect(e2.world.vehicles.map((v) => v.reactionTime)).toEqual(
      e.world.vehicles.map((v) => v.reactionTime),
    );
  });
});

// Place a vehicle on N-in-0, 20 m before the stop line, and return the engine.
function vehicleNearLine({ signalViolation = null, distToLine = 20, speed = 8 } = {}) {
  const e = createEngine({ seed: 5, systems: [vehicleSystem] });
  const laneId = 'N-in-0';
  const v = createVehicle({
    id: 0,
    approach: 'N',
    type: 'car',
    route: vehicleRoute(e.world.network, laneId, 'straight'),
    movementType: 'straight',
    reactionTime: 0.5,
    signalViolation,
  });
  v.s = e.world.network.lanes[laneId].length - distToLine;
  v.v = speed;
  e.world.vehicles.push(v);
  return { e, v };
}

const ALWAYS = (state) => ({ signalFor: () => state });

describe('signal violations (M2-06)', () => {
  it('a compliant driver stops at red; a red-runner inside run distance crosses', () => {
    for (const [violation, shouldCross] of [
      [null, false],
      ['red', true],
    ]) {
      const { e, v } = vehicleNearLine({ signalViolation: violation });
      e.world.signal = ALWAYS('red');
      for (let i = 0; i < 1200 && v.seg === 0; i++) e.step(); // up to 60 s
      if (shouldCross) {
        expect(v.seg).toBeGreaterThan(0);
        expect(v.signalViolations).toBe(1);
      } else {
        expect(v.seg).toBe(0);
        expect(v.signalViolations).toBe(0);
        expect(v.v).toBeLessThan(0.1);
      }
    }
  });

  it('a red-runner far from the line only runs once inside run distance', () => {
    const { e, v } = vehicleNearLine({ signalViolation: 'red', distToLine: 60 });
    e.world.signal = ALWAYS('red');
    // It cannot be across the line early: 3 s of travel cannot cover the
    // 60 m approach, and the run decision only releases inside 25 m.
    for (let i = 0; i < 60; i++) e.step();
    expect(v.seg).toBe(0);
    // Eventually it reaches the line and runs the red.
    for (let i = 0; i < 2400 && v.seg === 0; i++) e.step();
    expect(v.seg).toBeGreaterThan(0);
    expect(v.signalViolations).toBe(1);
  });

  it('yellow runners proceed on yellow even when they could stop comfortably', () => {
    for (const [violation, shouldCross] of [
      [null, false],
      ['yellow', true],
    ]) {
      // Start already stopped well inside comfortable-stop range: the
      // compliant driver holds at the line, the violator pulls away.
      const { e, v } = vehicleNearLine({ signalViolation: violation, distToLine: 8, speed: 0 });
      e.world.signal = ALWAYS('yellow');
      for (let i = 0; i < 1200 && v.seg === 0; i++) e.step();
      if (shouldCross) {
        expect(v.seg).toBeGreaterThan(0);
        expect(v.signalViolations).toBe(1);
      } else {
        expect(v.seg).toBe(0);
        expect(v.signalViolations).toBe(0);
      }
    }
  });

  it('spawned drivers carry violation propensity from the behavior stream', { timeout: 30000 }, () => {
    const signal = createSignalController({ plan: DEFAULT_PLAN });
    const e = createEngine({
      seed: 21,
      systems: [signalSystem(signal), createSpawnSystem(), vehicleSystem],
    });
    e.run(40000); // 2000 s
    const all = e.world.vehicles.concat(e.world.completed);
    const violators = all.filter((v) => v.signalViolation !== null);
    // Expect ~8% (2% red + 6% yellow) of a few hundred vehicles.
    expect(all.length).toBeGreaterThan(100);
    const share = violators.length / all.length;
    expect(share).toBeGreaterThan(0.02);
    expect(share).toBeLessThan(0.2);
    expect(violators.some((v) => v.signalViolation === 'red')).toBe(true);
    expect(violators.some((v) => v.signalViolation === 'yellow')).toBe(true);
  });
});
