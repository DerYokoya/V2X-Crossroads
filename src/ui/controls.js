// Pointer and keyboard controls (M6-05, M6-06).
//
//   drag               orbit (follow: orbit around the car; free-look: look around)
//   right-drag / Shift+drag   pan
//   wheel              zoom
//   click a car        follow it (raycast on the instanced bodies)
//   Esc                release the follow lock; if not following, back to top-down
//   T                  top-down view
//   D                  cinematic drone camera (slow pan around the junction; any drag takes over)
//   F                  free-look fly camera (WASD to move, Q/E down/up, hold Shift to go faster)
//   L                  toggle message link arcs
//   V                  toggle side-by-side baseline vs V2X
//
// This file only translates events into rig and app calls; it holds no
// simulation state.

const CLICK_SLOP_PX = 4;

export function bindControls({ rig, actions }) {
  const cleanups = [];
  const held = new Set();

  function wheelDelta(e) {
    // Normalise line/page wheel modes to pixels.
    return e.deltaMode === 1 ? e.deltaY * 16 : e.deltaMode === 2 ? e.deltaY * 400 : e.deltaY;
  }

  /** Make a canvas interactive. `renderer` must offer pickVehicle(); `source` names its world. */
  function addTarget({ canvas, renderer, source }) {
    let drag = null;

    const down = (e) => {
      drag = { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, moved: false, button: e.button, shift: e.shiftKey };
      canvas.setPointerCapture?.(e.pointerId);
      canvas.style.cursor = 'grabbing';
    };
    const move = (e) => {
      if (!drag) return;
      const dx = e.clientX - drag.x;
      const dy = e.clientY - drag.y;
      drag.x = e.clientX;
      drag.y = e.clientY;
      if (!drag.moved && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) > CLICK_SLOP_PX) drag.moved = true;
      if (!drag.moved) return;
      if (drag.button === 2 || drag.button === 1 || drag.shift) rig.panBy(dx, dy);
      else rig.orbitBy(dx, dy);
    };
    const up = (e) => {
      if (!drag) return;
      const wasClick = !drag.moved && drag.button === 0;
      drag = null;
      canvas.style.cursor = 'grab';
      canvas.releasePointerCapture?.(e.pointerId);
      if (wasClick) {
        const id = renderer.pickVehicle(e.clientX, e.clientY);
        if (id !== null) rig.follow(id, source);
      }
    };
    const wheel = (e) => {
      e.preventDefault();
      rig.zoomBy(wheelDelta(e));
    };
    const menu = (e) => e.preventDefault(); // right-drag pans; no context menu

    canvas.style.cursor = 'grab';
    canvas.style.touchAction = 'none';
    canvas.addEventListener('pointerdown', down);
    canvas.addEventListener('pointermove', move);
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);
    canvas.addEventListener('wheel', wheel, { passive: false });
    canvas.addEventListener('contextmenu', menu);
    cleanups.push(() => {
      canvas.removeEventListener('pointerdown', down);
      canvas.removeEventListener('pointermove', move);
      canvas.removeEventListener('pointerup', up);
      canvas.removeEventListener('pointercancel', up);
      canvas.removeEventListener('wheel', wheel);
      canvas.removeEventListener('contextmenu', menu);
    });
  }

  const FLY_KEYS = new Set(['w', 'a', 's', 'd', 'q', 'e', 'shift']);
  const onKeyDown = (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key.toLowerCase();
    if (rig.mode === 'free' && FLY_KEYS.has(k)) {
      held.add(k);
      e.preventDefault();
      return;
    }
    if (e.repeat) return;
    if (k === 'escape') {
      if (!rig.release()) rig.setTop();
    } else if (k === 't') rig.setTop();
    else if (k === 'f') rig.toggleFree();
    else if (k === 'd') rig.toggleDrone();
    else if (k === 'l') actions.toggleLinks();
    else if (k === 'v') actions.toggleSplit();
  };
  const onKeyUp = (e) => held.delete(e.key.toLowerCase());
  const onBlur = () => held.clear();
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', onBlur);
  cleanups.push(() => {
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('keyup', onKeyUp);
    window.removeEventListener('blur', onBlur);
  });

  return {
    addTarget,
    /** Per-frame: apply held fly keys. */
    update(dt) {
      if (rig.mode !== 'free' || held.size === 0) return;
      const axis = (plus, minus) => (held.has(plus) ? 1 : 0) - (held.has(minus) ? 1 : 0);
      rig.fly(axis('w', 's'), axis('d', 'a'), axis('e', 'q'), dt, held.has('shift'));
    },
    dispose() {
      for (const c of cleanups) c();
    },
  };
}
