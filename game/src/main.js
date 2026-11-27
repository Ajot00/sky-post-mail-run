// Boot + the one loop + the screen state machine (title / play / pause / debrief /
// crash / complete). main.js owns nothing else: input, world, render and HUD do the work.
// ?seed=N fixes the world. ?shot=cover|rings|landing|cockpit (with &seed=N) stages that
// scene instead of running the loop, paints it twice and sets window.__shotReady.
import { BEST_KEY, STEP, DEFAULT_SEED } from './config.js';
import { createGame, startMission, stepGame, missionComplete, daylightState, EVENT_RING, EVENT_LANDED, EVENT_CRASH, EVENT_TARGET } from './world.js';
import { nextMissionInSortie } from './missions.js';
import { initStrips } from './terrain.js';
import { createInput, ACTION_CONFIRM, ACTION_PAUSE, ACTION_RESTART, ACTION_CAMERA, ACTION_GEAR, ACTION_FLAPS, ACTION_MUTE, ACTION_MISSION1, ACTION_MISSION2, ACTION_MISSION3, ACTION_MISSION4 } from './input.js';
import { createRenderer, SCREEN_TITLE, SCREEN_PLAY, SCREEN_PAUSED, SCREEN_DEBRIEF, SCREEN_CRASH, SCREEN_COMPLETE } from './render.js';
import { createHud } from './hud.js';
import { createAudio } from './audio.js';
import { stageShot } from './shots.js';

const MAX_FRAME = 0.25;

const params = new URLSearchParams(window.location.search);
const shot = params.get('shot');
const seedParam = Number.parseInt(params.get('seed') ?? '', 10);
const seed = Number.isInteger(seedParam) ? seedParam : DEFAULT_SEED;

initStrips(seed);
const game = createGame(seed);

const canvas = document.getElementById('game');
const hudCanvas = document.getElementById('hud');
const status = document.getElementById('status');
const renderer = createRenderer(canvas, seed);
const hud = createHud(hudCanvas);

function fit() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.resize(w, h);
  hud.resize(w, h);
}
window.addEventListener('resize', fit);
fit();

function readBest() {
  try { return Number.parseInt(window.localStorage.getItem(BEST_KEY) ?? '0', 10) || 0; }
  catch { return 0; }
}
function saveBest(value) {
  try { window.localStorage.setItem(BEST_KEY, String(value)); } catch { /* storage can be off */ }
}

function runShot(name) {
  const scene = stageShot(name, game);
  renderer.setCameraMode(scene.cameraMode);
  let painted = 0;
  function paint() {
    const dl = daylightState(game);
    renderer.draw(game, scene.screen, { daylightState: dl, cameraMode: scene.cameraMode, snap: painted === 0 });
    hud.draw(game, scene.screen, scene.best, scene.cameraMode, 0);
    painted += 1;
    if (painted < 2) requestAnimationFrame(paint);
    else window.__shotReady = true;
  }
  requestAnimationFrame(paint);
}

function runGame() {
  const input = createInput(canvas);
  const audio = createAudio();
  let screen = SCREEN_TITLE;
  let best = readBest();
  let sortie = false; // true: SPACE flies missions 1 -> 2 -> 3 in order
  let accumulator = 0;
  let last = performance.now();
  let muted = false;
  let prevScreen = SCREEN_TITLE;

  function announce(message) { status.textContent = message; }

  function beginMission(id, asSortie) {
    startMission(game, id);
    sortie = asSortie;
    screen = SCREEN_PLAY;
    accumulator = 0;
    announce(`Mission ${id}: ${game.mission.name}.`);
  }

  function handleActions() {
    const actions = input.takeActions();
    if (actions & ACTION_MUTE) {
      muted = !muted;
      audio.setMuted(muted);
    }
    if (actions & ACTION_CAMERA && (screen === SCREEN_PLAY || screen === SCREEN_PAUSED)) {
      renderer.setCameraMode(renderer.cameraMode() === 'cockpit' ? 'chase' : 'cockpit');
    }
    if (screen === SCREEN_TITLE) {
      if (actions & ACTION_MISSION1) beginMission(1, false);
      else if (actions & ACTION_MISSION2) beginMission(2, false);
      else if (actions & ACTION_MISSION3) beginMission(3, false);
      else if (actions & ACTION_MISSION4) beginMission(4, false);
      else if (actions & ACTION_CONFIRM) beginMission(1, true);
      return;
    }
    if (screen === SCREEN_PLAY) {
      if (actions & ACTION_PAUSE) { screen = SCREEN_PAUSED; announce('Paused.'); }
      else if (actions & ACTION_RESTART) beginMission(game.missionId, sortie);
      else if (actions & ACTION_GEAR) {
        game.plane.gearDown = !game.plane.gearDown;
        announce(game.plane.gearDown ? 'Gear down.' : 'Gear up.');
      } else if (actions & ACTION_FLAPS) {
        game.plane.flaps = (game.plane.flaps + 1) % 3;
        announce(['Flaps up.', 'Flaps takeoff.', 'Flaps landing.'][game.plane.flaps]);
      }
      return;
    }
    if (screen === SCREEN_PAUSED) {
      if (actions & (ACTION_PAUSE | ACTION_CONFIRM)) { screen = SCREEN_PLAY; announce('Playing.'); }
      else if (actions & ACTION_RESTART) beginMission(game.missionId, sortie);
      return;
    }
    if (screen === SCREEN_DEBRIEF) {
      if (actions & ACTION_CONFIRM) {
        const next = sortie ? nextMissionInSortie(game.missionId) : null;
        if (next) beginMission(next, true);
        else { screen = SCREEN_COMPLETE; }
      } else if (actions & ACTION_RESTART) beginMission(game.missionId, sortie);
      return;
    }
    if (screen === SCREEN_CRASH || screen === SCREEN_COMPLETE) {
      if (actions & ACTION_CONFIRM) beginMission(1, sortie && screen === SCREEN_COMPLETE);
      else if (actions & ACTION_MISSION1) beginMission(1, false);
      else if (actions & ACTION_MISSION2) beginMission(2, false);
      else if (actions & ACTION_MISSION3) beginMission(3, false);
      else if (actions & ACTION_MISSION4) beginMission(4, false);
      return;
    }
  }

  function step() {
    if (screen === SCREEN_TITLE) return;
    const ctl = input.flightControls();
    const events = stepGame(game, ctl, STEP);
    if (events & EVENT_RING) audio.ring();
    if (events & EVENT_TARGET) audio.targetCleared();
    if (events & EVENT_LANDED) {
      audio.thump();
      if (missionComplete(game)) {
        if (game.score > best) { best = game.score; saveBest(best); }
        if (sortie && nextMissionInSortie(game.missionId)) screen = SCREEN_DEBRIEF;
        else if (sortie) screen = SCREEN_COMPLETE;
        else screen = SCREEN_DEBRIEF;
      }
    }
    if (events & EVENT_CRASH) {
      audio.crash();
      if (game.score > best) { best = game.score; saveBest(best); }
      screen = SCREEN_CRASH;
    }
    audio.update(game.plane.throttle, game.plane.speed / 0.514444, game.plane.stalled);
  }

  function frame(now) {
    requestAnimationFrame(frame);
    accumulator += Math.min((now - last) / 1000, MAX_FRAME);
    last = now;
    handleActions();
    const look = input.takeLook();
    if (screen === SCREEN_PLAY) {
      while (accumulator >= STEP && screen === SCREEN_PLAY) {
        step();
        accumulator -= STEP;
      }
    } else {
      accumulator = 0;
    }
    const dl = daylightState(game);
    const fade = renderer.draw(game, screen, { daylightState: dl, look, cameraMode: renderer.cameraMode() });
    hud.draw(game, screen, best, renderer.cameraMode(), fade);
    if (screen !== prevScreen) {
      prevScreen = screen;
      if (screen === SCREEN_CRASH || screen === SCREEN_COMPLETE) audio.dusk();
    }
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden && screen === SCREEN_PLAY) {
      screen = SCREEN_PAUSED;
      announce('Paused.');
    }
  });
  window.addEventListener('keydown', () => audio.unlock(), { once: true });
  window.addEventListener('mousedown', () => audio.unlock(), { once: true });

  announce('Sky Ember. Press Space to start the intercept.');
  requestAnimationFrame(frame);
}

if (params.get('debug') === '1') window.__game = game;

if (shot) runShot(shot);
else runGame();
