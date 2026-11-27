// Mission defs, objective sequencing, ring-pass scoring and landing judgement.
// Missions.js decides what a target is worth; world.js decides when it happens.
import { MISSIONS, SCORE, STRIPS, RING_RADIUS, DAMAGE } from './config.js';
import { stripElevation } from './terrain.js';
import { clamp } from './random.js';

export const MISSION_LIST = MISSIONS;

/** Points for flying through a ring: 100 + up to 50 for threading the centre. */
export function ringScore(offsetFromCentre) {
  const centreBonus = Math.round(SCORE.ringCentre * clamp(1 - offsetFromCentre / RING_RADIUS, 0, 1));
  return { points: SCORE.ring + centreBonus, centreBonus };
}

/** Landing score 0–500: touchdown 62–75 kt, sink under 2 m/s, centreline under 5 m. */
export function landingScore(speedKt, sink, centreErr) {
  const speedScore = speedKt >= 62 && speedKt <= 75 ? 1 : clamp(1 - Math.abs(speedKt - 68) / 40, 0, 1);
  const sinkScore = clamp(1 - sink / DAMAGE.hardSink, 0, 1);
  const centreScore = clamp(1 - centreErr / 12, 0, 1);
  return Math.round(500 * (speedScore * 0.4 + sinkScore * 0.35 + centreScore * 0.25));
}

/** Points a landing is worth in each mission: M1/M3 pay flat, M2 pays the judgement. */
export function landingPoints(missionId, judgedScore, deadStick) {
  const base = missionId === 1 ? SCORE.landing : missionId === 3 ? SCORE.intercept : judgedScore;
  return base + (deadStick ? SCORE.deadStick : 0);
}

/** Which strip a mission ends on. */
export function targetStripKey(missionId) {
  if (missionId === 2) return 'gull';
  if (missionId === 3) return 'ember';
  return 'tern';
}

/** The next objective: position + label, for the target arrow and the HUD banner. */
export function objectiveFor(game) {
  if (game.missionId === 1) {
    if (game.nextRing < game.rings.length) {
      const r = game.rings[game.nextRing];
      return { x: r.x, y: r.y, z: r.z, label: `GATE ${game.nextRing + 1}/8` };
    }
    const s = STRIPS.tern;
    return { x: s.x, y: stripElevation('tern') + 5, z: s.z, label: 'LAND HOME · TERN' };
  }
  const key = targetStripKey(game.missionId);
  const s = STRIPS[key];
  return { x: s.x, y: stripElevation(key) + 5, z: s.z, label: `${s.name} · ${s.label}` };
}

/** A mission is done when its target is cleared at its target strip. */
export function missionComplete(game) {
  if (game.missionId === 1) return game.nextRing >= game.rings.length && game.lastLanding && game.lastLanding.strip === 'tern';
  if (game.missionId === 2) return game.lastLanding && game.lastLanding.strip === 'gull';
  if (game.missionId === 3) return game.intercepted;
  return false;
}

/** The full sortie flies 1 -> 2 -> 3; after 3 the sortie is complete. */
export function nextMissionInSortie(missionId) {
  if (missionId === 1) return 2;
  if (missionId === 2) return 3;
  return null;
}
