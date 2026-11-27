// Screenshot staging: plays the real rules forward from seed 7 with a deterministic
// autopilot (the same fixed-step sim a player flies), then returns the scene to paint.
// A shot is what a short real game looks like — no teleporting, no hand-placed state.
import { STEP, KT, STRIPS } from './config.js';
import { steerToward, bearingTo, distanceTo } from './flight.js';
import { createGame, startMission, stepGame, stripStart, EVENT_CRASH, EVENT_LANDED } from './world.js';
import { stripElevation } from './terrain.js';
import { SCREEN_PLAY } from './render.js';
import { clamp, angleDiff } from './random.js';

const CRUISE_KT = 95;

/** Line-following autopilot: steer along the horizontal line from `from` to `to`,
 *  with altitude chasing `to.y`. Pure point-pursuit orbits a 12 m hoop forever at
 *  95 kt (turn radius ~200 m, bearing rate beats the turn rate up close); a line
 *  through the hoop, joined with a look-ahead carrot, is stable and flies through it.
 *  `lookahead` (m) sets how hard the plane pulls back onto the line. */
function lineCtl(game, from, to, cruiseKt, lookahead, runwayHeading) {
  const p = game.plane;
  const cruiseMs = cruiseKt * KT;
  if (p.onGround) {
    // Takeoff roll: full throttle, hold the runway heading, rotate at speed.
    const yaw = clamp(angleDiff(p.heading, (runwayHeading * Math.PI) / 180) * 1.5, -0.6, 0.6);
    return {
      pitch: p.speed > 33 ? 1 : 0, roll: 0, yaw,
      throttleDelta: 0.55, brake: false,
    };
  }
  const dx = to.x - from.x, dz = to.z - from.z;
  const len = Math.hypot(dx, dz) || 1;
  const ux = dx / len, uz = dz / len;
  const lineHeading = Math.atan2(ux, -uz);
  // Signed cross-track error: positive = the plane is right of the line.
  const rx = p.pos.x - from.x, rz = p.pos.z - from.z;
  const cross = rx * Math.cos(lineHeading) + rz * Math.sin(lineHeading);
  // Wind feedforward: crab into the crosswind, or a steady crosswind leaves a
  // permanent cross-track error (proportional-only control cannot cancel it).
  const windCross = game.windX * Math.cos(lineHeading) + game.windZ * Math.sin(lineHeading);
  const crab = Math.asin(clamp(windCross / Math.max(p.speed, 10), -0.5, 0.5));
  const desiredHeading = lineHeading - Math.atan2(cross, lookahead) - crab;
  const headingErr = angleDiff(p.heading, desiredHeading);
  const wantRoll = clamp(headingErr * 1.4, -0.85, 0.85);
  const roll = clamp((wantRoll - p.roll) * 2.2, -1, 1);
  const dist = Math.hypot(to.x - p.pos.x, to.z - p.pos.z);
  const altErr = to.y - p.pos.y;
  const wantPitch = clamp((altErr / Math.max(dist, 60)) * 1.6, -0.22, 0.3);
  const pitch = clamp((wantPitch - p.pitch) * 2.0, -1, 1);
  const speedErr = cruiseMs - p.speed;
  return {
    pitch, roll, yaw: clamp(headingErr * 0.4, -0.5, 0.5),
    throttleDelta: clamp(speedErr * 0.03, -0.55, 0.55),
    brake: false,
  };
}

function thresholdPoint(strip, backoff) {
  const hd = (strip.heading * Math.PI) / 180;
  const dx = Math.sin(hd), dz = -Math.cos(hd);
  return {
    x: strip.x - dx * (strip.length / 2 - backoff),
    z: strip.z - dz * (strip.length / 2 - backoff),
  };
}

function dist3(p, t) {
  return Math.hypot(p.pos.x - t.x, p.pos.y - t.y, p.pos.z - t.z);
}

/** Run the sim forward until stopWhen(game) is true (or the time cap), then return. */
function runForward(game, maxSeconds, stopWhen, tick) {
  const steps = Math.floor(maxSeconds / STEP);
  for (let i = 0; i < steps; i += 1) {
    const ctl = tick(game);
    const events = stepGame(game, ctl, STEP);
    if (events & EVENT_CRASH) break;
    if (stopWhen(game)) break;
  }
  return game;
}

function stageCover(game) {
  startMission(game, 1);
  const homeHeading = STRIPS.tern.heading;
  // v2 staging (kept): level flight toward ring 3, ring dead ahead. The v3
  // takeoff-over-the-city experiment FAILED — during the climb-out the chase
  // camera looks along the plane's pitch and the plane drops out of the bottom
  // of the frame, leaving a dark sky. Do not re-stage the cover to the climb.
  return runForward(game, 120, (g) => {
    if (g.nextRing !== 2) return false;
    const r = g.rings[2];
    return dist3(g.plane, r) < 210;
  }, (g) => {
    const target = g.nextRing < g.rings.length
      ? g.rings[g.nextRing]
      : { x: STRIPS.tern.x, y: stripElevation('tern') + 40, z: STRIPS.tern.z };
    // First leg starts at the takeoff point itself: the plane is ON the line from
    // liftoff, so it joins the course before ring 1 instead of after it.
    const takeoff = stripStart('tern');
    const from = g.nextRing === 0
      ? { x: takeoff.x, y: target.y, z: takeoff.z }
      : g.rings[g.nextRing - 1];
    return lineCtl(g, from, target, CRUISE_KT, 150, homeHeading);
  });
}

function stageRings(game) {
  startMission(game, 1);
  const homeHeading = STRIPS.tern.heading;
  // v3: capture at the LAST ring (ring 8) instead of ring 6 — the plane threads
  // the hoop with Gull Town on the island ahead, so the city joins the slalom.
  return runForward(game, 180, (g) => {
    if (g.nextRing !== 7) return false;
    const r = g.rings[7];
    return dist3(g.plane, r) < 250;
  }, (g) => {
    const target = g.nextRing < g.rings.length
      ? g.rings[g.nextRing]
      : { x: STRIPS.tern.x, y: stripElevation('tern') + 40, z: STRIPS.tern.z };
    const takeoff = stripStart('tern');
    const from = g.nextRing === 0
      ? { x: takeoff.x, y: target.y, z: takeoff.z }
      : g.rings[g.nextRing - 1];
    return lineCtl(g, from, target, CRUISE_KT, 150, homeHeading);
  });
}

function stageLanding(game) {
  startMission(game, 2);
  const strip = STRIPS.gull;
  const elev = stripElevation('gull');
  // Gate: 2500 m out on the extended centreline. The plane turns onto final at the
  // gate and has the whole centreline to settle — arriving from Tern means the
  // enroute leg meets the centreline at ~100°, so the turn must happen far out.
  const gate = thresholdPoint(strip, -2500);
  const thr = thresholdPoint(strip, 10);
  const gatePoint = { x: gate.x, y: elev + 200, z: gate.z };
  const thrPoint = { x: thr.x, y: elev + 3, z: thr.z };
  const takeoff = stripStart('tern');
  const ternPoint = { x: takeoff.x, y: elev + 200, z: takeoff.z };
  let onFinal = false; // LATCHED: once final engages it never flips back to enroute,
  // or the turn onto final (which carries the plane >400 m past the gate) re-arms
  // enroute and the plane orbits the gate forever.
  return runForward(game, 300, (g) => {
    const d = distanceTo(g.plane.pos.x, g.plane.pos.z, thr.x, thr.z);
    return d < 280;
  }, (g) => {
    const p = g.plane;
    const dGate = distanceTo(p.pos.x, p.pos.z, gate.x, gate.z);
    const dThr = distanceTo(p.pos.x, p.pos.z, thr.x, thr.z);
    if (!onFinal && (dGate < 400 || dThr < 1500)) onFinal = true;
    if (onFinal) {
      // Final: gear down, landing flap, 70 kt down the runway centreline.
      p.gearDown = true;
      p.flaps = 2;
      return lineCtl(g, gatePoint, thrPoint, 70, 120, strip.heading);
    }
    if (dThr < 2600) p.gearDown = true;
    return lineCtl(g, ternPoint, gatePoint, CRUISE_KT, 250, STRIPS.tern.heading);
  });
}

function stageCockpit(game) {
  startMission(game, 3);
  game.daylight = 270; // dusk: the sun is nearly down
  game.fuel = 58; // burns to ~41% by the time the shot is taken
  const strip = STRIPS.ember;
  const elev = stripElevation('ember');
  const from = { x: STRIPS.tern.x, y: elev + 150, z: STRIPS.tern.z };
  const to = { x: strip.x, y: elev + 150, z: strip.z };
  return runForward(game, 200, (g) => {
    const d = distanceTo(g.plane.pos.x, g.plane.pos.z, strip.x, strip.z);
    return d < 900;
  }, (g) => lineCtl(g, from, to, 110, 300, STRIPS.tern.heading));
}

/**
 * Set `game` to the named scene (cover, rings, landing, cockpit; any other name is
 * cover) and return the screen to draw, the camera mode and the best score to show.
 */
export function stageShot(name, game) {
  if (name === 'rings') stageRings(game);
  else if (name === 'landing') stageLanding(game);
  else if (name === 'cockpit') stageCockpit(game);
  else stageCover(game);
  return {
    screen: SCREEN_PLAY,
    cameraMode: name === 'cockpit' ? 'cockpit' : 'chase',
    best: game.score,
  };
}

export function createShotGame(seed) {
  return createGame(seed);
}
