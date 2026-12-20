// Camera rig (M6-05): top-down (default), orbit with pan and zoom, free-look
// fly camera, and follow (chase a vehicle).
//
// DOM-free: ui/controls.js turns pointer and key events into the calls below,
// and the app calls update() once per frame. Read-only with respect to the
// sim: the rig only needs a `resolve(id, source)` that reports where a vehicle
// is, and it releases itself when that vehicle is gone.
//
// Conventions: three.js world (x east, y up, -z north). `yaw` turns around Y,
// `pitch` is the elevation angle above the horizon. The camera sits at
//   target + dist * (cos(pitch) sin(yaw), sin(pitch), cos(pitch) cos(yaw))
// so yaw 0 puts it south of the target looking north, which is exactly how
// the top-down view is oriented (north at the top of the screen).

import * as THREE from 'three';

export const MODES = Object.freeze(['top', 'orbit', 'free', 'follow', 'drone']);

const PITCH_MIN = THREE.MathUtils.degToRad(6);
const PITCH_MAX = THREE.MathUtils.degToRad(88.5); // never exactly 90: lookAt would degenerate
const DIST_MIN = 6;
const DIST_MAX = 700;
const FOLLOW_DEFAULT_DIST = 38;
const FOLLOW_DEFAULT_PITCH = THREE.MathUtils.degToRad(32);
const FREE_SPEED = 40; // m/s, doubled while the fast key is held
const NEAR = 0.5;
const FAR = 2500;

const DRONE_BLEND_SECONDS = 2.5; // glide from wherever the camera was onto the drone path

/**
 * The cinematic drone path (M6-07): an analytic function of time, so it is
 * smooth by construction (every term is a slow sinusoid; no keyframes, no
 * corners). The drone laps the junction about once every 2 minutes, drifting in
 * radius and altitude at different slow rates so the shot never repeats
 * exactly, while the look-at point wanders gently around the junction centre.
 * Top speed is about 6 m/s.
 * @param {number} t seconds on the drone clock
 * @returns {{position: THREE.Vector3, target: THREE.Vector3}}
 */
export function dronePose(t) {
  const yaw = 0.045 * t + 0.35 * Math.sin(0.021 * t);
  const radius = 85 + 28 * Math.sin(0.083 * t + 0.6);
  const altitude = 38 + 16 * Math.sin(0.061 * t + 2.0);
  return {
    position: new THREE.Vector3(radius * Math.sin(yaw), altitude, radius * Math.cos(yaw)),
    target: new THREE.Vector3(10 * Math.sin(0.037 * t), 4, 10 * Math.cos(0.029 * t)),
  };
}

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

function wrapAngle(a) {
  while (a > Math.PI) a -= 2 * Math.PI;
  while (a < -Math.PI) a += 2 * Math.PI;
  return a;
}

/**
 * @param {object} o
 * @param {THREE.PerspectiveCamera} o.camera
 * @param {() => void} o.applyTop      puts the camera back in the default top-down framing
 * @param {(manual: boolean) => void} [o.onManual] called when the rig takes/gives up the camera
 * @param {(mode: string) => void} [o.onMode]
 */
export function createCameraRig({ camera, applyTop, onManual = () => {}, onMode = () => {} }) {
  let mode = 'top';
  let previous = 'top'; // where Escape returns to after follow

  const orbit = { target: new THREE.Vector3(), yaw: 0, pitch: PITCH_MAX, dist: 300 };
  const free = { pos: new THREE.Vector3(), yaw: 0, pitch: 0 }; // yaw/pitch of the view direction
  const chase = {
    id: null,
    source: 'live',
    target: new THREE.Vector3(),
    heading: 0, // smoothed car heading, three-space angle
    yawRel: 0, // orbit offset relative to "directly behind the car"
    pitch: FOLLOW_DEFAULT_PITCH,
    dist: FOLLOW_DEFAULT_DIST,
    primed: false,
  };

  // Drone: `clock` runs on real time; `blend` eases the camera onto the path.
  const drone = { clock: 0, blend: 1, fromPos: new THREE.Vector3(), fromQuat: new THREE.Quaternion(), target: new THREE.Vector3() };
  const _qTo = new THREE.Quaternion();

  const _offset = new THREE.Vector3();
  const _fwd = new THREE.Vector3();
  const _right = new THREE.Vector3();
  const _euler = new THREE.Euler(0, 0, 0, 'YXZ');

  function setMode(next) {
    if (next === mode) return;
    mode = next;
    onMode(mode);
  }

  function takeCamera() {
    camera.up.set(0, 1, 0);
    camera.near = NEAR;
    camera.far = FAR;
    camera.updateProjectionMatrix();
    onManual(true);
  }

  function sphericalOffset(yaw, pitch, dist, out = _offset) {
    return out.set(
      dist * Math.cos(pitch) * Math.sin(yaw),
      dist * Math.sin(pitch),
      dist * Math.cos(pitch) * Math.cos(yaw),
    );
  }

  /** Orbit state that reproduces the current camera pose (used when leaving top/free/follow). */
  function captureOrbit(target) {
    const rel = camera.position.clone().sub(target);
    orbit.target.copy(target);
    orbit.dist = clamp(rel.length(), DIST_MIN, DIST_MAX);
    orbit.pitch = clamp(Math.asin(clamp(rel.y / Math.max(rel.length(), 1e-6), -1, 1)), PITCH_MIN, PITCH_MAX);
    orbit.yaw = Math.atan2(rel.x, rel.z);
  }

  function applyOrbit() {
    camera.position.copy(orbit.target).add(sphericalOffset(orbit.yaw, orbit.pitch, orbit.dist));
    camera.lookAt(orbit.target);
  }

  function applyFree() {
    camera.position.copy(free.pos);
    _euler.set(free.pitch, free.yaw, 0);
    camera.quaternion.setFromEuler(_euler);
  }

  const rig = {
    get mode() {
      return mode;
    },
    get followId() {
      return mode === 'follow' ? chase.id : null;
    },
    get followSource() {
      return chase.source;
    },
    /** Read-only copies for tests and the HUD. */
    get orbitState() {
      return { ...orbit, target: orbit.target.clone() };
    },

    /** Back to the default top-down view. */
    setTop() {
      if (mode === 'top') return;
      chase.id = null;
      setMode('top');
      onManual(false);
      applyTop();
    },

    /** Leave top-down for the orbit camera at the same viewpoint. */
    beginOrbit() {
      if (mode === 'orbit') return;
      if (mode === 'top') {
        // Start exactly where the top-down camera is: straight above the centre.
        orbit.target.set(0, 0, 0);
        orbit.dist = camera.position.length();
        orbit.pitch = PITCH_MAX;
        orbit.yaw = 0;
        takeCamera();
      } else if (mode === 'drone') {
        // Take over from the drone exactly where it is, orbiting its look-at point.
        captureOrbit(drone.target);
      } else if (mode === 'free') {
        // Orbit around the point the free camera is looking at, on the ground.
        const dir = camera.getWorldDirection(new THREE.Vector3());
        const t = dir.y < -0.02 ? camera.position.y / -dir.y : 60;
        const target = camera.position.clone().addScaledVector(dir, clamp(t, DIST_MIN, DIST_MAX));
        captureOrbit(target);
      }
      setMode('orbit');
      applyOrbit();
    },

    /** Drag to rotate around the target. dx, dy in pixels. */
    orbitBy(dx, dy) {
      if (mode === 'follow') {
        chase.yawRel -= dx * 0.005;
        chase.pitch = clamp(chase.pitch + dy * 0.005, PITCH_MIN, PITCH_MAX);
        return;
      }
      if (mode === 'free') {
        free.yaw -= dx * 0.004;
        free.pitch = clamp(free.pitch - dy * 0.004, -1.5, 1.5);
        return;
      }
      rig.beginOrbit();
      orbit.yaw -= dx * 0.005;
      orbit.pitch = clamp(orbit.pitch + dy * 0.005, PITCH_MIN, PITCH_MAX);
      applyOrbit();
    },

    /** Pan the orbit target along the ground. dx, dy in pixels. */
    panBy(dx, dy) {
      if (mode === 'follow' || mode === 'free') return;
      rig.beginOrbit();
      const scale = orbit.dist * 0.0012;
      _right.set(Math.cos(orbit.yaw), 0, -Math.sin(orbit.yaw));
      _fwd.set(-Math.sin(orbit.yaw), 0, -Math.cos(orbit.yaw)); // ground direction the camera faces
      orbit.target.addScaledVector(_right, -dx * scale).addScaledVector(_fwd, dy * scale);
      applyOrbit();
    },

    /** Mouse wheel / pinch. Positive delta zooms out. */
    zoomBy(delta) {
      const f = Math.exp(delta * 0.001);
      if (mode === 'follow') {
        chase.dist = clamp(chase.dist * f, DIST_MIN, DIST_MAX);
        return;
      }
      if (mode === 'free') {
        camera.getWorldDirection(_fwd);
        free.pos.addScaledVector(_fwd, -delta * 0.05);
        return;
      }
      rig.beginOrbit();
      orbit.dist = clamp(orbit.dist * f, DIST_MIN, DIST_MAX);
      applyOrbit();
    },

    /** Toggle the free-look fly camera. */
    toggleFree() {
      if (mode === 'free') {
        rig.beginOrbit();
        return;
      }
      if (mode === 'top') takeCamera();
      else if (mode === 'follow') chase.id = null;
      free.pos.copy(camera.position);
      camera.getWorldDirection(_fwd);
      free.yaw = Math.atan2(-_fwd.x, -_fwd.z);
      free.pitch = Math.asin(clamp(_fwd.y, -1, 1));
      if (mode === 'top') {
        // Looking straight down would make WASD feel odd; tilt toward the horizon.
        free.pitch = -1.0;
      }
      setMode('free');
      applyFree();
    },

    /** Fly: forward/right/up in -1..1, dt in seconds. Only acts in free mode. */
    fly(forward, right, up, dt, fast = false) {
      if (mode !== 'free') return;
      const s = FREE_SPEED * (fast ? 2.5 : 1) * dt;
      camera.getWorldDirection(_fwd);
      _right.crossVectors(_fwd, camera.up).normalize();
      free.pos.addScaledVector(_fwd, forward * s).addScaledVector(_right, right * s);
      free.pos.y = Math.max(0.8, free.pos.y + up * s);
      applyFree();
    },

    /** Toggle the cinematic drone path (M6-07). Leaving it keeps the camera where it is. */
    toggleDrone() {
      if (mode === 'drone') {
        rig.beginOrbit();
        return;
      }
      if (mode === 'top') takeCamera();
      else if (mode === 'follow') chase.id = null;
      drone.fromPos.copy(camera.position);
      drone.fromQuat.copy(camera.quaternion);
      drone.blend = 0;
      setMode('drone');
    },

    /** Lock onto a vehicle. `source` says which world's vehicle it is. */
    follow(id, source = 'live') {
      if (id === null || id === undefined) return;
      if (mode !== 'follow') previous = mode;
      if (mode === 'top') takeCamera();
      chase.id = id;
      chase.source = source;
      chase.yawRel = 0;
      chase.pitch = FOLLOW_DEFAULT_PITCH;
      chase.dist = FOLLOW_DEFAULT_DIST;
      chase.primed = false; // snap to the car on the next update instead of gliding from afar
      setMode('follow');
    },

    /** Escape: release the lock and return to the view the person came from. */
    release() {
      if (mode !== 'follow') return false;
      chase.id = null;
      if (previous === 'top') {
        mode = 'top';
        onMode(mode);
        onManual(false);
        applyTop();
      } else {
        // Keep the camera exactly where the chase left it and carry on orbiting.
        captureOrbit(chase.target);
        mode = 'orbit';
        onMode(mode);
        applyOrbit();
      }
      return true;
    },

    /**
     * Per-frame update.
     * @param {number} dt seconds of real time since the last frame
     * @param {(id: number, source: string) => ({x: number, y: number, heading: number}|null)} resolve
     *        sim-space pose of a vehicle (x east, y north, heading in radians), or null if it is gone
     */
    update(dt, resolve) {
      if (mode === 'drone') {
        drone.clock += dt;
        drone.blend = Math.min(1, drone.blend + dt / DRONE_BLEND_SECONDS);
        const pose = dronePose(drone.clock);
        drone.target.copy(pose.target);
        const k = drone.blend * drone.blend * (3 - 2 * drone.blend); // smoothstep
        camera.position.copy(pose.position);
        camera.lookAt(pose.target);
        _qTo.copy(camera.quaternion);
        camera.position.lerpVectors(drone.fromPos, pose.position, k);
        camera.quaternion.slerpQuaternions(drone.fromQuat, _qTo, k);
        return;
      }
      if (mode !== 'follow') return;
      const pose = resolve(chase.id, chase.source);
      if (!pose) {
        rig.release(); // the vehicle left the junction
        return;
      }
      const wanted = new THREE.Vector3(pose.x, 1.2, -pose.y);
      // Sim heading h (x = cos, y = sin) is three-space angle atan2(-sin h, cos h) = -h.
      const wantedHeading = -pose.heading;
      if (!chase.primed) {
        chase.target.copy(wanted);
        chase.heading = wantedHeading;
        chase.primed = true;
      } else {
        const kPos = 1 - Math.exp(-dt * 12);
        const kRot = 1 - Math.exp(-dt * 3);
        chase.target.lerp(wanted, kPos);
        chase.heading += wrapAngle(wantedHeading - chase.heading) * kRot;
      }
      // "Directly behind" in three-space: opposite the travel direction.
      // Travel direction is (cos(heading), 0, sin(heading)) here.
      const behind = Math.atan2(-Math.cos(chase.heading), -Math.sin(chase.heading));
      const yaw = behind + chase.yawRel;
      camera.position.copy(chase.target).add(sphericalOffset(yaw, chase.pitch, chase.dist));
      camera.lookAt(chase.target);
    },
  };
  return rig;
}
