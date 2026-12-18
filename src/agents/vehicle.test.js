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
