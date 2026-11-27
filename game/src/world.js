// Game state and rules: fuel, damage, daylight, crash / landing detection, refuel and
// repair. No drawing, no browser in here — world.js decides, render.js and hud.js show.
import { createPlane, stepPlane } from './flight.js';
import { heightAt, stripDistance, stripElevation } from './terrain.js';
import { RINGS, RING_RADIUS, STRIPS, FUEL, DAMAGE, SORTIE, MISSIONS, WIND, KT } from './config.js';
import { ringScore, landingScore, landingPoints, targetStripKey } from './missions.js';
export { objectiveFor as currentObjective, missionComplete } from './missions.js';
import { streamFor, clamp } from './random.js';

export const EVENT_NONE = 0;
export const EVENT_RING = 1 << 0;
export const EVENT_LANDED = 1 << 1;
export const EVENT_CRASH = 1 << 2;
export const EVENT_INTERCEPTED = 1 << 3;
export const EVENT_LOW_FUEL = 1 << 4;
export const EVENT_TARGET = 1 << 5;

export function stripStart(key) {
  const s = STRIPS[key];
  const hd = (s.heading * Math.PI) / 180;
  const dx = Math.sin(hd), dz = -Math.cos(hd);
  // Start near the threshold, facing down the runway.
  return { x: s.x - dx * (s.length / 2 - 25), z: s.z - dz * (s.length / 2 - 25), heading: s.heading };
}

export function createGame(seed) {
  const gust = streamFor(seed, 'gusts');
  const game = {
    seed,
    time: 0,
    plane: null,
    fuel: FUEL.start,
    damage: 0,
    daylight: SORTIE.daylight,
    score: 0,
    targets: 0,
    missionId: 1,
    mission: null,
    rings: [],
    nextRing: 0,
    ringsHit: 0,
    ringsMissed: 0,
    lastLanding: null,
    crash: null,
    intercepted: false,
    events: EVENT_NONE,
    gustPhase: 0,
    gustStream: gust,
    windX: 0, windZ: 0,
    message: '',
    messageUntil: 0,
    deadStick: false,
    refuelTimer: 0,
  };
  startMission(game, 1);
  return game;
}

export function startMission(game, missionId) {
  game.missionId = missionId;
  game.mission = MISSIONS[missionId];
  game.daylight = SORTIE.missionDaylight[missionId];
  game.fuel = FUEL.start;
  game.damage = 0;
  game.score = 0;
  game.targets = 0;
  game.crash = null;
  game.intercepted = false;
  game.deadStick = false;
  game.nextRing = 0;
  game.ringsHit = 0;
  game.ringsMissed = 0;
  game.lastLanding = null;
  game.rings = RINGS.map((r) => ({ ...r, passed: false, bonus: 0 }));
  const start = stripStart('tern');
  const y = heightAt(start.x, start.z, game.seed) + 1.2;
  game.plane = createPlane(start.x, y, start.z, start.heading);
  game.plane.gearDown = true;
  game.plane.flaps = 0;
  game.time = 0;
}

function updateWind(game, dt) {
  game.gustPhase += dt;
  const base = WIND.speedKt * KT;
  const gust = Math.sin(game.gustPhase * 0.7) * WIND.gustKt * KT * 0.5
    + Math.sin(game.gustPhase * 1.7) * WIND.gustKt * KT * 0.3;
  const from = (WIND.fromDeg * Math.PI) / 180;
  // Wind blows FROM the NW, so the airmass moves toward the SE.
  const wx = -Math.sin(from) * (base + gust);
  const wz = Math.cos(from) * (base + gust);
  game.windX = wx; game.windZ = wz;
}

function nearestStrip(game, x, z) {
  let best = null, bestD = Infinity;
  for (const key of Object.keys(STRIPS)) {
    const d = stripDistance(STRIPS[key], x, z);
    if (d.dist < bestD) { bestD = d.dist; best = { key, ...d }; }
  }
  return best;
}

/** One fixed step. `ctl` is the input snapshot; returns the event flags of this step. */
export function stepGame(game, ctl, dt) {
  game.events = EVENT_NONE;
  const p = game.plane;
  if (game.crash) return game.events;
  game.time += dt;
  game.daylight = Math.max(0, game.daylight - dt);
  updateWind(game, dt);

  // Fuel burn: throttle cubed — full throttle costs ~3x cruise burn. Empty tank = glide.
  const burn = (FUEL.baseBurn + FUEL.fullBurn * Math.pow(p.throttle, 3)) * dt;
  const hadFuel = game.fuel > 0;
  game.fuel = Math.max(0, game.fuel - burn);
  if (hadFuel && game.fuel <= 0) {
    game.events |= EVENT_LOW_FUEL;
    game.message = 'OUT OF FUEL — glide her in!';
    game.messageUntil = game.time + 4;
  }
  if (game.fuel <= 0 && p.throttle > 0) p.throttle = 0;

  // Damage over 60%: controls get mushy.
  const mush = game.damage > 60 ? 0.55 : 1;
  const ctl2 = { ...ctl, pitch: ctl.pitch * mush, roll: ctl.roll * mush };

  const ground = heightAt(p.pos.x, p.pos.z, game.seed);
  const wasAirborne = !p.onGround;
  stepPlane(p, ctl2, dt, {
    groundAt: (x, z) => heightAt(x, z, game.seed),
    windX: game.windX, windZ: game.windZ,
  });

  const agl = p.pos.y - 1.2 - ground;
  const strip = nearestStrip(game, p.pos.x, p.pos.z);

  // --- Ground contact: landing, hard landing, or crash. --------------------
  if (p.onGround && wasAirborne) {
    const sink = -p.verticalSpeed;
    const speedKt = p.groundSpeed / KT;
    const onStrip = strip && strip.onStrip;
    if (ground <= 0.5 && !onStrip) {
      game.crash = { cause: 'water', text: `You ditched in the bay at ${Math.round(speedKt)} kt — EMBER-07 is down.` };
      game.events |= EVENT_CRASH;
    } else if (sink > DAMAGE.crashSink || (!onStrip && sink > DAMAGE.hardSink)) {
      const place = onStrip ? 'the strip' : 'the ridge';
      game.crash = { cause: 'terrain', text: `You hit ${place} at ${Math.round(speedKt)} kt, sinking ${sink.toFixed(1)} m/s.` };
      game.events |= EVENT_CRASH;
    } else if (sink > DAMAGE.hardSink) {
      // Hard touchdown on a strip: bent, not dead.
      const add = 15 + Math.min(25, (sink - DAMAGE.hardSink) * 12);
      game.damage = Math.min(100, game.damage + add);
      game.message = `Hard touchdown! +${Math.round(add)}% damage.`;
      game.messageUntil = game.time + 3;
    } else {
      landPlane(game, strip, speedKt, sink);
    }
  }

  // --- Overspeed shakes the airframe apart. ---------------------------------
  if (p.overspeed) {
    game.damage = Math.min(100, game.damage + 4 * dt);
    if (game.damage >= 100 && !game.crash) {
      game.crash = { cause: 'overspeed', text: 'You pushed past never-exceed speed and the wings folded.' };
      game.events |= EVENT_CRASH;
    }
  }

  // --- Rings (mission 1): pass through the hoop. ----------------------------
  if (game.missionId === 1 && game.nextRing < game.rings.length) {
    const ring = game.rings[game.nextRing];
    const d = Math.hypot(p.pos.x - ring.x, p.pos.y - ring.y, p.pos.z - ring.z);
    if (d < RING_RADIUS) {
      ring.passed = true;
      const offset = Math.hypot(p.pos.x - ring.x, p.pos.y - ring.y, p.pos.z - ring.z);
      const scored = ringScore(offset);
      ring.bonus = scored.centreBonus;
      game.score += scored.points;
      game.ringsHit += 1;
      game.nextRing += 1;
      game.events |= EVENT_RING;
      game.message = scored.centreBonus > 30 ? `GATE ${game.ringsHit}/8 — +${scored.points} CENTRE!` : `GATE ${game.ringsHit}/8 — +${scored.points}`;
      game.messageUntil = game.time + 2.5;
    }
  }

  // --- Refuel + repair while parked on a strip. ------------------------------
  if (p.onGround && p.speed < 2 && strip && strip.onStrip) {
    game.refuelTimer += dt;
    if (game.refuelTimer > 1) {
      game.fuel = Math.min(100, game.fuel + (100 / FUEL.refuelSeconds) * dt);
      if (game.damage > DAMAGE.repairTo) {
        game.damage = Math.max(DAMAGE.repairTo, game.damage - (60 / DAMAGE.repairSeconds) * dt);
      }
    }
  } else {
    game.refuelTimer = 0;
  }

  // --- Daylight gone: the sortie is over. ------------------------------------
  if (game.daylight <= 0 && !game.crash && game.missionId !== 4) {
    game.crash = { cause: 'dusk', text: 'The sun is gone — the intercept ends in the dark.' };
    game.events |= EVENT_CRASH;
  }
  return game.events;
}

function landPlane(game, strip, speedKt, sink) {
  const p = game.plane;
  const key = strip ? strip.key : null;
  const target = targetStripKey(game.missionId);
  const onTarget = key === target;
  const centreErr = strip ? strip.across : 99;
  const judged = landingScore(speedKt, sink, centreErr);
  game.lastLanding = {
    strip: key, speedKt: Math.round(speedKt), sink: +sink.toFixed(1),
    centre: +centreErr.toFixed(1), score: judged, onTarget,
  };
  game.events |= EVENT_LANDED;
  if (onTarget) {
    const deadStickBonus = game.fuel <= 0;
    const pts = landingPoints(game.missionId, judged, deadStickBonus);
    game.score += pts;
    game.targets += 1;
    game.events |= EVENT_TARGET;
    if (game.missionId === 3) game.intercepted = true;
    game.message = deadStickBonus
      ? `DEAD-STICK HERO! Landed with dry tanks — +${pts}`
      : `Target cleared! ${STRIPS[key].name} — +${pts}`;
    game.messageUntil = game.time + 4;
  } else if (key) {
    game.message = `Landed at ${STRIPS[key].name} — not the target strip. Refuel here, then go.`;
    game.messageUntil = game.time + 4;
  }
  void p;
}

/** Daylight fraction left (1 = just started, 0 = sun gone) and sun elevation. */
export function daylightState(game) {
  const total = SORTIE.missionDaylight[game.missionId];
  const frac = total === 9999 ? 0.75 : clamp(game.daylight / total, 0, 1);
  return { frac, sunDeg: -1 + frac * 15 };
}
