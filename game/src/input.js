// Keyboard + mouse + wheel state, reduced to named actions. The game reads actions,
// never raw keys — input.js is the only file that knows key codes.
export const ACTION_CONFIRM = 1 << 0;
export const ACTION_PAUSE = 1 << 1;
export const ACTION_RESTART = 1 << 2;
export const ACTION_CAMERA = 1 << 3;
export const ACTION_GEAR = 1 << 4;
export const ACTION_FLAPS = 1 << 5;
export const ACTION_MUTE = 1 << 6;
export const ACTION_MISSION1 = 1 << 7;
export const ACTION_MISSION2 = 1 << 8;
export const ACTION_MISSION3 = 1 << 9;
export const ACTION_MISSION4 = 1 << 10;

const KEY_ACTIONS = {
  Space: ACTION_CONFIRM, Enter: ACTION_CONFIRM,
  KeyP: ACTION_PAUSE, Escape: ACTION_PAUSE,
  KeyR: ACTION_RESTART, KeyC: ACTION_CAMERA,
  KeyG: ACTION_GEAR, KeyF: ACTION_FLAPS, KeyM: ACTION_MUTE,
  Digit1: ACTION_MISSION1, Digit2: ACTION_MISSION2,
  Digit3: ACTION_MISSION3, Digit4: ACTION_MISSION4,
};

export function createInput(canvas) {
  const keys = new Set();
  const queue = [];
  const look = { dx: 0, dy: 0, wheel: 0 };

  function onKeyDown(e) {
    if (e.repeat) return;
    keys.add(e.code);
    const action = KEY_ACTIONS[e.code];
    if (action !== undefined) queue.push(action);
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
  }
  function onKeyUp(e) { keys.delete(e.code); }
  function onBlur() { keys.clear(); }

  let dragging = false, lastX = 0, lastY = 0;
  function onMouseDown(e) { dragging = true; lastX = e.clientX; lastY = e.clientY; }
  function onMouseMove(e) {
    if (!dragging) return;
    look.dx += e.clientX - lastX;
    look.dy += e.clientY - lastY;
    lastX = e.clientX; lastY = e.clientY;
  }
  function onMouseUp() { dragging = false; }
  function onWheel(e) { look.wheel += e.deltaY; e.preventDefault(); }

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', onBlur);
  canvas.addEventListener('mousedown', onMouseDown);
  window.addEventListener('mousemove', onMouseMove);
  window.addEventListener('mouseup', onMouseUp);
  canvas.addEventListener('wheel', onWheel, { passive: false });

  const down = (code) => keys.has(code);

  return {
    /** Analog flight controls for this frame: pitch/roll/yaw in [-1, 1]. */
    flightControls() {
      const pitch = (down('KeyS') || down('ArrowDown') ? 1 : 0) + (down('KeyW') || down('ArrowUp') ? -1 : 0);
      const roll = (down('KeyD') || down('ArrowRight') ? 1 : 0) + (down('KeyA') || down('ArrowLeft') ? -1 : 0);
      const yaw = (down('KeyE') ? 1 : 0) + (down('KeyQ') ? -1 : 0);
      // W/S pitch: W (stick forward) = nose down. S = nose up.
      const throttleDelta = (down('ShiftLeft') || down('ShiftRight') || down('Equal') ? 0.55 : 0)
        + (down('ControlLeft') || down('ControlRight') || down('Minus') ? -0.55 : 0);
      return {
        pitch, roll, yaw,
        throttleDelta,
        brake: down('Space'),
      };
    },
    /** One-shot actions since the last call (edge-triggered). */
    takeActions() {
      let flags = 0;
      while (queue.length) flags |= queue.shift();
      return flags;
    },
    /** Mouse look delta since the last call; wheel steps for chase distance. */
    takeLook() {
      const out = { dx: look.dx, dy: look.dy, wheel: look.wheel };
      look.dx = 0; look.dy = 0; look.wheel = 0;
      return out;
    },
    /** Any key held — used to dismiss the title screen on any press. */
    anyKey() { return keys.size > 0; },
  };
}
