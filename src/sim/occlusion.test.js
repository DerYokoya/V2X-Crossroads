import { describe, it, expect } from 'vitest';
import { createWorld } from './world.js';
import { canSee, buildingFootprints, LARGE_VEHICLE_LENGTH } from './occlusion.js';
import { createVehicle, vehicleRoute, vehiclePose } from '../agents/vehicle.js';

function makeWorld() {
  return createWorld(1);
}

function addVehicle(world, { laneId = 'N-in-0', type = 'car', s = 40 } = {}) {
  const v = createVehicle({
    id: world.vehicleSeq,
    approach: 'N',
    type,
    route: vehicleRoute(world.network, laneId, 'straight'),
    movementType: 'straight',
  });
  v.s = s;
  world.vehicleSeq += 1;
  world.vehicles.push(v);
  return v;
}

describe('line-of-sight occlusion (M2-02)', () => {
  it('corner buildings exist on all four corners', () => {
    const boxes = buildingFootprints(makeWorld().network);
    expect(boxes).toHaveLength(4);
    for (const b of boxes) {
      expect(b.maxX - b.minX).toBe(16);
      expect(b.maxY - b.minY).toBe(16);
    }
  });

  it('clear sightlines are visible', () => {
    const w = makeWorld();
    expect(canSee(w, { x: -60, y: 40 }, { x: 60, y: 40 })).toBe(true);
    expect(canSee(w, { x: -60, y: 0 }, { x: 60, y: 0 })).toBe(true);
  });

  it('sightlines through corner buildings are blocked', () => {
    const w = makeWorld();
    // NE building occupies roughly x,y in [11, 27].
    expect(canSee(w, { x: 5, y: 25 }, { x: 25, y: 5 })).toBe(false);
    expect(canSee(w, { x: 0, y: 20 }, { x: 20, y: 20 })).toBe(false);
    // Same endpoints shifted to miss the building stay visible.
    expect(canSee(w, { x: 5, y: 8 }, { x: 25, y: 8 })).toBe(true);
  });

  it('large vehicles block sightlines between other agents', () => {
    const w = makeWorld();
    // Truck parked mid-block on the N approach; sightline crosses it.
    const truck = addVehicle(w, { type: 'truck', s: 75 });
    const p = vehiclePose(w.network, truck);
    const ahead = { x: p.x, y: p.y + 20 };
    const behind = { x: p.x, y: p.y - 20 };
    expect(canSee(w, ahead, behind)).toBe(false);
    // Excluding the truck (e.g. it is one of the agents) restores visibility.
    expect(canSee(w, ahead, behind, [truck.id])).toBe(true);
  });

  it('small vehicles do not block sightlines', () => {
    const w = makeWorld();
    const car = addVehicle(w, { type: 'car', s: 75 });
    const p = vehiclePose(w.network, car);
    expect(car.length).toBeLessThan(LARGE_VEHICLE_LENGTH);
    expect(canSee(w, { x: p.x, y: p.y + 20 }, { x: p.x, y: p.y - 20 })).toBe(true);
  });

  it('vehicle agents resolve their own pose', () => {
    const w = makeWorld();
    const truck = addVehicle(w, { type: 'truck', s: 75 });
    const car = addVehicle(w, { laneId: 'E-in-0', type: 'car', s: 75 });
    // Truck sees the car only if no building is between them; either way the
    // call must not throw and must return a boolean.
    expect(typeof canSee(w, truck, car)).toBe('boolean');
  });
});

