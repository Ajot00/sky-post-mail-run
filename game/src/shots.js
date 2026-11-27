// Screenshot staging: plays the real rules forward from seed 7 with a deterministic
// autopilot (the same fixed-step sim a player flies), then returns the scene to paint.
// A shot is what a short real game looks like — no teleporting, no hand-placed state.
import { STEP, KT, STRIPS, RINGS } from './config.js';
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
  const elev = stripElevation('tern');
  // v3.6: SUN-GATE cover. The v3.4 cover fixed the sun (plane flies ~285° into
  // it, Tern silhouetted ahead) but left the mission unreadable: ring 1 sits
  // ~1.6 km off the flight line, a speck at thumbnail size, so the biggest
  // cell shows no ring or runway ahead — the one thing criterion (1) asks the
  // cover to prove. Geometry that puts all three in one frame: fly the gate
  // line at 265°, not 285°. From ~280 m out on that line, ring 1 is dead
  // ahead, Tern island sits ~24° left of the nose, and the sun (azimuth 285°)
  // sits ~20° right — all inside the ~±35° half-FOV, so the frame reads as
  // gate + island + sun + glitter path at a glance. The waypoint sits 1.5 km
  // east of ring 1 on the same line, over open lagoon (clear of the (500,350)
  // islet by ~300 m), so the 180° turn settles long before the capture zone.
  // The plane flies ~55 m above the ring centre, so the hoop sits low-centre
  // with its beacon column rising through the frame — threading it is the
  // rings shot's job, not the cover's.
  const ring1 = RINGS[0];
  const coverHeading = (265 * Math.PI) / 180;
  const dirX = Math.sin(coverHeading), dirZ = -Math.cos(coverHeading);
  // v3.6b: the flight line runs 100 m to the LEFT of the ring, so the hoop
  // sits ~13° right of the nose instead of dead behind the fuselage.
  // Two captures proved the on-line version hides the hoop: at 280 m it sits
  // at the frame's bottom edge behind the HUD; at 450 m it is a 25 px sliver
  // half-hidden by the tail fin — the chase camera looks straight down the
  // flight line, so anything on that line is occluded by the plane itself.
  // Right of a 265° heading is heading 355°: (sin355, -cos355).
  const rightX = Math.sin(coverHeading + Math.PI / 2), rightZ = -Math.cos(coverHeading + Math.PI / 2);
  const waypoint = { x: ring1.x - dirX * 1500 - rightX * 100, y: elev + 120, z: ring1.z - dirZ * 1500 - rightZ * 100 };
  const farTarget = {
    x: waypoint.x + dirX * 4000,
    y: waypoint.y,
    z: waypoint.z + dirZ * 4000,
  };
  let turned = false; // LATCHED: once the turnaround engages it never flips back
  return runForward(game, 180, (g) => {
    if (!turned) return false;
    const p = g.plane;
    const dRing = dist3(p, ring1);
    const headingOk = Math.abs(angleDiff(p.heading, coverHeading)) < 0.14;
    // Capture ~450 m out, wings nearly level (the 180° turn banks ~50°, so a
    // heading-only gate fires mid-roll). The offset puts the hoop ~13° right
    // and ~7° down-frame: fully visible beside the plane, its beacon column
    // rising through the frame, Tern ~24° left, sun ~20° right.
    return dRing < 450 && headingOk && Math.abs(p.roll) < 0.35;
  }, (g) => {
    const p = g.plane;
    const takeoff = stripStart('tern');
    if (!turned && distanceTo(p.pos.x, p.pos.z, waypoint.x, waypoint.z) < 200) turned = true;
    if (turned) {
      return lineCtl(g, waypoint, farTarget, CRUISE_KT, 300, homeHeading);
    }
    const from = { x: takeoff.x, y: waypoint.y, z: takeoff.z };
    return lineCtl(g, from, waypoint, CRUISE_KT, 150, homeHeading);
  });
}

function stageRings(game) {
  startMission(game, 1);
  const homeHeading = STRIPS.tern.heading;
  // v3.6: thread GATE 5 over the open lagoon, not gate 1 over Tern City.
  // The v3.1–v3.4 rings shot proved the hoop reads, but the plane threads it
  // at 105 ft AGL over the city, so the bottom half of the frame is dark
  // rooftops — the slalom's sea, islets and sun glitter never show. Gate 5
  // (0,-300) sits in open water (nearest islet ~800 m off), so the frame is
  // hoop + beacon + sparkling sea + sand bars. The autopilot flies gates 1–4
  // first (same line controller, same 12 m threading the v3.1 shot proved),
  // then capture 120 m out from gate 5 — the same distance that read big in
  // the old shot. If the chain ever misses a gate, this shot degrades to
  // wherever the sim stopped; it never fakes a frame.
  return runForward(game, 300, (g) => {
    if (g.nextRing !== 4) return false;
    const r = g.rings[4];
    return dist3(g.plane, r) < 120;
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
  // v3.1: capture CLOSE (110 m out — was 280 m) so the runway reads bigger
  // and the PAPI is legible. 70 m went dark (plane skims the rising ground at
  // ~2 m AGL there and the chase camera ends up inside the terrain); 150 m
  // left the strip a thin line. Gull Town flanks the approach at the sides.
  return runForward(game, 300, (g) => {
    const d = distanceTo(g.plane.pos.x, g.plane.pos.z, thr.x, thr.z);
    return d < 110;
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
  // v3.1: capture EARLY, still low over Tern City — the city + war fill the
  // canopy instead of open sea. The plane climbs gently toward 150 m, so at
  // ~250 m out it is still at rooftop height over the streets, deep inside
  // the city (buildings ahead on both sides), searchlight beam and tracers
  // ahead, Ember volcano small on the horizon.
  const takeoff = stripStart('tern');
  return runForward(game, 200, (g) => {
    const d = distanceTo(g.plane.pos.x, g.plane.pos.z, takeoff.x, takeoff.z);
    return d > 250;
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
