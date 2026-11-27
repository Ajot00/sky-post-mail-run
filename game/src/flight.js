// Arcade flight model: fixed 1/60 s, pure math, no THREE, no DOM.
// Attitude is heading / pitch / roll (radians, heading 0 = north, clockwise).
// Speed is along the nose. Bank-to-turn, stall, ground effect, wind — tuned for feel,
// not certification, and the autopilot in shots.js flies this exact model.
import { PLANE, KT, G } from './config.js';
import { clamp, angleDiff } from './random.js';

export function createPlane(x, y, z, headingDeg) {
  return {
    pos: { x, y, z },
    heading: (headingDeg * Math.PI) / 180,
    pitch: 0, roll: 0,
    speed: 0, // m/s along the nose
    throttle: 0,
    gearDown: true, flaps: 0, // 0 UP, 1 TAKEOFF, 2 LANDING
    brake: false,
    onGround: true, verticalSpeed: 0, groundSpeed: 0,
    stalled: false, overspeed: false,
  };
}

/** Control input for one step: pitch/roll/yaw in [-1, 1], throttleDelta per second, brake. */
export function stepPlane(p, ctl, dt, env) {
  const stallMs = PLANE.stallKt * KT;
  const vneMs = PLANE.neverExceedKt * KT;
  const ground = env.groundAt(p.pos.x, p.pos.z);
  const gearBottom = p.pos.y - PLANE.gearHeight;

  // --- Throttle (smooth, not stepped) -------------------------------------
  p.throttle = clamp(p.throttle + ctl.throttleDelta * dt, 0, 1);
  p.brake = !!ctl.brake;

  // --- Pitch authority fades below 70 kt; a slow plane cannot be yanked. ---
  const authority = clamp((p.speed - 18) / (36 - 18), 0.15, 1);
  const pitchRate = ctl.pitch * 0.55 * authority;
  p.pitch = clamp(p.pitch + pitchRate * dt, -0.5, 0.55);

  // --- Roll: hold the bank, release eases level (arcade assist). -----------
  const rollRate = ctl.roll * 1.5;
  p.roll = clamp(p.roll + rollRate * dt, -1.1, 1.1);
  if (Math.abs(ctl.roll) < 0.05) p.roll *= Math.max(0, 1 - 0.9 * dt);

  // --- Bank-to-turn: heading rate = g * tan(bank) / speed. ------------------
  if (p.speed > 8 && !p.onGround) {
    p.heading += (G * Math.tan(p.roll) / Math.max(p.speed, 12)) * dt;
  }
  // Rudder: fine yaw, mainly for lining up a strip.
  p.heading += ctl.yaw * 0.22 * dt * clamp(p.speed / 30, 0.2, 1);

  // --- Thrust / drag / gravity along the nose. ------------------------------
  const dragK = PLANE.dragK
    + (p.gearDown ? PLANE.gearDrag : 0)
    + PLANE.flapDrag[p.flaps]
    + (p.brake ? PLANE.brakeDrag : 0);
  const thrust = p.throttle * PLANE.maxThrust * (p.speed > 5 ? 1 : 1.15);
  const drag = dragK * p.speed * p.speed;
  // On the ground the wheels hold the plane level: no gravity pull along the nose.
  // (Without this, holding S from the start pitches the nose up on the runway and
  // gravity decelerates the roll, so the plane can never reach rotation speed.)
  const gravityAlong = p.onGround ? 0 : -G * Math.sin(p.pitch);
  let accel = (thrust - drag) / PLANE.mass + gravityAlong;
  if (p.onGround) {
    // Rolling resistance + no lift yet; brakes bite hard on the ground.
    accel -= (p.brake ? 6 : 0.4);
    if (p.speed < 0.2 && accel < 0) accel = 0;
  }
  p.speed = Math.max(0, p.speed + accel * dt);

  // --- Stall: below 55 kt the nose drops and the controls go mushy. ---------
  p.stalled = p.speed < stallMs && !p.onGround;
  if (p.stalled) p.pitch = Math.max(p.pitch - 0.35 * dt, -0.35);

  // --- Ground effect: +10% lift within 5 m of the strip. -------------------
  const agl = gearBottom - ground;
  const groundEffect = agl < 5 && agl > 0 ? 1.1 : 1;
  void groundEffect;

  // --- Velocity: nose * speed, plus the airmass wind. -----------------------
  const cp = Math.cos(p.pitch), sp = Math.sin(p.pitch);
  const fx = Math.sin(p.heading) * cp, fy = sp, fz = -Math.cos(p.heading) * cp;
  let vx = fx * p.speed + env.windX;
  let vy = fy * p.speed;
  let vz = fz * p.speed + env.windZ;
  if (p.stalled) vy -= 3.5; // sinking fast while stalled
  p.verticalSpeed = vy;

  if (p.onGround) {
    // Stay glued to the strip while rolling; lift off when fast and pulling up.
    const takeoffMs = PLANE.takeoffKt * KT;
    if (p.speed > takeoffMs && ctl.pitch > 0.25) {
      p.onGround = false;
      p.pitch = 0.1;
    } else {
      p.pos.y = ground + PLANE.gearHeight;
      // Rolling follows heading only (no sideways slide on the ground), and the
      // nose stays level until rotation speed.
      p.pitch = 0;
      vx = Math.sin(p.heading) * p.speed + env.windX * 0.2;
      vz = -Math.cos(p.heading) * p.speed + env.windZ * 0.2;
      vy = 0;
      p.verticalSpeed = 0;
    }
  }

  p.pos.x += vx * dt;
  p.pos.y += vy * dt;
  p.pos.z += vz * dt;
  p.groundSpeed = Math.hypot(vx, vz);
  p.overspeed = p.speed > vneMs;

  // Re-ground if the nose drops back onto the strip.
  if (!p.onGround && p.pos.y - PLANE.gearHeight <= ground) {
    p.pos.y = ground + PLANE.gearHeight;
    p.onGround = true;
  }
  return p;
}

/** Bearing (rad, 0 = north) from (x, z) to (tx, tz). */
export function bearingTo(x, z, tx, tz) {
  return Math.atan2(tx - x, -(tz - z));
}

export function distanceTo(x, z, tx, tz) {
  return Math.hypot(tx - x, tz - z);
}

/** Steer toward a target point: returns {pitch, roll, yaw} in [-1, 1] for the autopilot. */
export function steerToward(p, tx, ty, tz, cruiseMs) {
  const dist = distanceTo(p.pos.x, p.pos.z, tx, tz);
  const wantHeading = bearingTo(p.pos.x, p.pos.z, tx, tz);
  const headingErr = angleDiff(p.heading, wantHeading);
  const wantRoll = clamp(headingErr * 1.4, -0.85, 0.85);
  const roll = clamp((wantRoll - p.roll) * 2.2, -1, 1);
  const altErr = ty - p.pos.y;
  const wantPitch = clamp(altErr / Math.max(dist, 60) * 1.6, -0.22, 0.3);
  // Climb gently when far below the target altitude; never yank.
  const pitch = clamp((wantPitch - p.pitch) * 2.0, -1, 1);
  const speedErr = cruiseMs - p.speed;
  return { pitch, roll, yaw: clamp(headingErr * 0.4, -0.5, 0.5), speedErr, dist };
}
