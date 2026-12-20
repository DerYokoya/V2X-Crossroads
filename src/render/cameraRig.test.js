import { describe, it, expect, vi } from 'vitest';
import * as THREE from 'three';
import { createCameraRig } from './cameraRig.js';

const HEIGHT = 270;

function setup() {
  const camera = new THREE.PerspectiveCamera(40, 16 / 9, 1, 1000);
  const topDown = () => {
    camera.up.set(0, 0, -1);
    camera.position.set(0, HEIGHT, 0);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld(true);
  };
  topDown();
  const applyTop = vi.fn(topDown);
  const onManual = vi.fn();
  const rig = createCameraRig({ camera, applyTop, onManual });
  return { camera, rig, applyTop, onManual };
}

const settle = (rig, resolve, frames = 120) => {
  for (let i = 0; i < frames; i++) rig.update(1 / 60, resolve);
};
const deg = (r) => (r * 180) / Math.PI;

describe('camera rig: orbit (M6-05)', () => {
  it('starts top-down and takes the camera on the first orbit', () => {
    const { rig, camera, onManual } = setup();
    expect(rig.mode).toBe('top');
    rig.orbitBy(0, 0);
    expect(rig.mode).toBe('orbit');
    expect(onManual).toHaveBeenCalledWith(true);
    // Same viewpoint: still straight above the junction at the same height.
    expect(camera.position.length()).toBeCloseTo(HEIGHT, 0);
    expect(Math.hypot(camera.position.x, camera.position.z)).toBeLessThan(10);
  });

  it('dragging changes yaw and clamps pitch away from the poles', () => {
    const { rig } = setup();
    rig.orbitBy(100, 0);
    expect(rig.orbitState.yaw).not.toBe(0);
    rig.orbitBy(0, -100000);
    expect(deg(rig.orbitState.pitch)).toBeCloseTo(6, 1);
    rig.orbitBy(0, 100000);
    expect(deg(rig.orbitState.pitch)).toBeCloseTo(88.5, 1);
  });

  it('always looks at the orbit target at the orbit distance', () => {
    const { rig, camera } = setup();
    rig.orbitBy(40, -30);
    const st = rig.orbitState;
    expect(camera.position.distanceTo(st.target)).toBeCloseTo(st.dist, 3);
    const dir = camera.getWorldDirection(new THREE.Vector3());
    const toTarget = st.target.clone().sub(camera.position).normalize();
    expect(dir.dot(toTarget)).toBeGreaterThan(0.9999);
  });

  it('zoom is clamped and pan moves the target without changing distance', () => {
    const { rig, camera } = setup();
    rig.zoomBy(-1e6);
    expect(rig.orbitState.dist).toBeGreaterThanOrEqual(6);
    rig.zoomBy(1e7);
    expect(rig.orbitState.dist).toBeLessThanOrEqual(700);
    const before = rig.orbitState;
    rig.panBy(120, 60);
    const after = rig.orbitState;
    expect(after.target.distanceTo(before.target)).toBeGreaterThan(0.5);
    expect(after.target.y).toBe(0); // pans along the ground
    expect(camera.position.distanceTo(after.target)).toBeCloseTo(after.dist, 3);
  });

  it('setTop restores the default framing and hands the camera back', () => {
    const { rig, applyTop, onManual } = setup();
    rig.orbitBy(30, 30);
    rig.setTop();
    expect(rig.mode).toBe('top');
    expect(applyTop).toHaveBeenCalled();
    expect(onManual).toHaveBeenLastCalledWith(false);
  });
});

describe('camera rig: follow (M6-05)', () => {
  // A car at sim (10, 20) heading east (sim heading 0).
  const car = (heading) => () => ({ x: 10, y: 20, heading });

  it('locks onto the vehicle and sits behind it', () => {
    const { rig, camera } = setup();
    rig.follow(7, 'live');
    expect(rig.mode).toBe('follow');
    expect(rig.followId).toBe(7);
    settle(rig, car(0));
    const target = new THREE.Vector3(10, 1.2, -20);
    expect(camera.position.distanceTo(target)).toBeCloseTo(38, 0);
    expect(camera.position.x).toBeLessThan(10); // heading east: the camera is west of the car
    expect(camera.position.y).toBeGreaterThan(5);
  });

  it('"behind" turns with the car: heading north puts the camera south of it', () => {
    const { rig, camera } = setup();
    rig.follow(7);
    settle(rig, car(Math.PI / 2));
    expect(camera.position.z).toBeGreaterThan(-20); // sim north is -z; south is larger z
    expect(Math.abs(camera.position.x - 10)).toBeLessThan(1);
  });

  it('tracks a moving vehicle', () => {
    const { rig, camera } = setup();
    rig.follow(1);
    let x = 0;
    for (let i = 0; i < 300; i++) {
      x += 0.2;
      rig.update(1 / 60, () => ({ x, y: 0, heading: 0 }));
    }
    expect(Math.abs(camera.position.x - x)).toBeLessThan(60);
    const dir = camera.getWorldDirection(new THREE.Vector3());
    expect(dir.x).toBeGreaterThan(0.5); // looking along the direction of travel
  });

  it('dragging orbits around the car and the wheel zooms, without leaving follow', () => {
    const { rig, camera } = setup();
    rig.follow(7);
    settle(rig, car(0));
    const before = camera.position.clone();
    rig.orbitBy(200, 0);
    rig.zoomBy(-500);
    settle(rig, car(0));
    expect(rig.mode).toBe('follow');
    expect(camera.position.distanceTo(before)).toBeGreaterThan(5);
  });

  it('Escape releases back to top-down if that is where it started', () => {
    const { rig, applyTop } = setup();
    rig.follow(7);
    settle(rig, car(0), 10);
    expect(rig.release()).toBe(true);
    expect(rig.mode).toBe('top');
    expect(applyTop).toHaveBeenCalled();
    expect(rig.release()).toBe(false); // nothing left to release
  });

  it('Escape from an orbit view keeps the camera where it is and continues orbiting', () => {
    const { rig, camera } = setup();
    rig.orbitBy(60, -40);
    rig.follow(7);
    settle(rig, car(0));
    const here = camera.position.clone();
    rig.release();
    expect(rig.mode).toBe('orbit');
    expect(camera.position.distanceTo(here)).toBeLessThan(0.5);
  });

  it('releases by itself when the vehicle leaves', () => {
    const { rig } = setup();
    rig.follow(7);
    settle(rig, car(0), 5);
    rig.update(1 / 60, () => null);
    expect(rig.mode).toBe('top');
    expect(rig.followId).toBeNull();
  });
});

describe('camera rig: free-look (M6-05)', () => {
  it('flies forward along the view direction, never below the ground', () => {
    const { rig, camera } = setup();
    rig.toggleFree();
    expect(rig.mode).toBe('free');
    const start = camera.position.clone();
    rig.fly(1, 0, 0, 1);
    expect(camera.position.distanceTo(start)).toBeGreaterThan(10);
    for (let i = 0; i < 100; i++) rig.fly(0, 0, -1, 1);
    expect(camera.position.y).toBeGreaterThanOrEqual(0.8);
  });

  it('looking around turns the view without moving the camera', () => {
    const { rig, camera } = setup();
    rig.toggleFree();
    rig.fly(0, 0, 0, 0.016); // apply once
    const pos = camera.position.clone();
    const d0 = camera.getWorldDirection(new THREE.Vector3());
    rig.orbitBy(150, 40);
    rig.fly(0, 0, 0, 0.016);
    expect(camera.position.distanceTo(pos)).toBeLessThan(1e-6);
    expect(camera.getWorldDirection(new THREE.Vector3()).dot(d0)).toBeLessThan(0.99);
  });

  it('F again returns to orbit', () => {
    const { rig } = setup();
    rig.toggleFree();
    rig.toggleFree();
    expect(rig.mode).toBe('orbit');
  });
});
