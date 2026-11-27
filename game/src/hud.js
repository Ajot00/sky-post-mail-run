// Canvas 2D HUD overlay: speed / altitude tapes, heading tape, artificial horizon,
// flight-path marker, throttle / fuel / damage bars, mission banner, target arrow,
// score, and every screen (title, pause, debrief, crash, complete). White text with a
// dark outline, 28 px minimum numerals — it must read at 320 px wide.
import { KT, FT, PALETTE, MISSIONS, STRIPS } from './config.js';
import { clamp, rad2deg } from './random.js';
import { currentObjective, daylightState, missionComplete } from './world.js';
import { heightAt } from './terrain.js';
import { SCREEN_TITLE, SCREEN_PLAY, SCREEN_PAUSED, SCREEN_DEBRIEF, SCREEN_CRASH, SCREEN_COMPLETE } from './render.js';

const WHITE = PALETTE.hudWhite, AMBER = PALETTE.hudAmber, RED = PALETTE.hudRed, GREEN = PALETTE.hudGreen;

export function createHud(canvas) {
  const ctx = canvas.getContext('2d');
  let w = 1280, h = 720;

  function resize(width, height) {
    w = width; h = height;
    canvas.width = width; canvas.height = height;
  }

  function text(str, x, y, size, color = WHITE, align = 'left', bold = true) {
    ctx.font = `${bold ? '700' : '400'} ${size}px system-ui, sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.lineWidth = Math.max(3, size / 8);
    ctx.strokeStyle = 'rgba(10, 12, 18, 0.85)';
    ctx.strokeText(str, x, y);
    ctx.fillStyle = color;
    ctx.fillText(str, x, y);
  }

  function bar(x, y, bw, bh, frac, color, label) {
    ctx.fillStyle = 'rgba(10, 12, 18, 0.6)';
    ctx.fillRect(x, y, bw, bh);
    ctx.fillStyle = color;
    ctx.fillRect(x, y, bw * clamp(frac, 0, 1), bh);
    ctx.strokeStyle = 'rgba(255,255,255,0.7)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(x, y, bw, bh);
    text(label, x + bw + 10, y + bh / 2, 20);
  }

  function tape(x, y, th, value, step, unit, label, range, danger) {
    // Rolling tape: centre value big, neighbours fading above and below.
    // v3.4-final: a scale number is drawn whole or not at all. Any number
    // whose glyph box would touch the centre readout box or the unit label
    // below it is skipped entirely — so no scale number ever bleeds through
    // behind the main number, collides with the unit label, or shows as a
    // sliced sliver/cap at a box edge (the first attempt's rect clip left a
    // 4 px cap of "70" above the box and a 7 px slice of "80" under it).
    const boxTop = y - 26, boxBottom = y + 26;
    const unitTop = y + 33, unitBottom = y + 55;
    const halfGlyph = 12;
    const perPx = th / range;
    for (let v = Math.floor(value / step) * step - range; v <= value + range; v += step) {
      const dy = (value - v) * perPx;
      const alpha = 1 - Math.abs(dy) / (th / 2);
      if (alpha <= 0) continue;
      const cy = y - dy;
      if (cy + halfGlyph > boxTop && cy - halfGlyph < boxBottom) continue;
      if (cy + halfGlyph > unitTop && cy - halfGlyph < unitBottom) continue;
      ctx.globalAlpha = alpha;
      text(String(Math.round(v)), x, cy, 22, WHITE, 'center', false);
    }
    ctx.globalAlpha = 1;
    // Centre readout — solid dark background so nothing shows through.
    ctx.fillStyle = 'rgba(15, 18, 25, 0.92)';
    ctx.fillRect(x - 74, y - 26, 148, 52);
    ctx.strokeStyle = danger ? RED : 'rgba(255,255,255,0.8)';
    ctx.lineWidth = 2;
    ctx.strokeRect(x - 74, y - 26, 148, 52);
    text(String(Math.round(value)), x, y, 34, danger ? RED : WHITE, 'center');
    // Unit label on its own thin dark chip, clear of the passing tape numbers.
    ctx.fillStyle = 'rgba(10, 12, 18, 0.75)';
    ctx.fillRect(x - 24, y + 33, 48, 22);
    text(unit, x, y + 44, 16, WHITE, 'center', false);
    text(label, x, y - th / 2 - 18, 18, WHITE, 'center');
  }

  function horizon(game) {
    const p = game.plane;
    const cx = w / 2, cy = h * 0.42, r = 80;
    ctx.save();
    ctx.globalAlpha = 0.85;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.clip();
    const pitchPx = clamp(p.pitch, -0.5, 0.5) * 260;
    const roll = -p.roll;
    ctx.translate(cx, cy);
    ctx.rotate(roll);
    ctx.translate(0, pitchPx);
    // Sky half / ground half.
    ctx.fillStyle = 'rgba(122, 158, 205, 0.42)';
    ctx.fillRect(-r, -r - pitchPx, r * 2, r + pitchPx);
    ctx.fillStyle = 'rgba(122, 92, 58, 0.48)';
    ctx.fillRect(-r, 0, r * 2, r + pitchPx);
    ctx.strokeStyle = WHITE;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-r, 0); ctx.lineTo(r, 0);
    ctx.stroke();
    // Pitch ladder rungs.
    ctx.font = '400 15px system-ui, sans-serif';
    ctx.textAlign = 'center';
    for (const deg of [-20, -10, 10, 20]) {
      const y = -Math.tan((deg * Math.PI) / 180) * 260;
      ctx.beginPath();
      ctx.moveTo(-42, y); ctx.lineTo(42, y);
      ctx.stroke();
      ctx.fillStyle = WHITE;
      ctx.fillText(String(Math.abs(deg)), 54, y);
    }
    ctx.restore();
    // Fixed wings + flight-path marker.
    ctx.strokeStyle = AMBER;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(cx - 46, cy); ctx.lineTo(cx - 14, cy);
    ctx.moveTo(cx + 14, cy); ctx.lineTo(cx + 46, cy);
    ctx.stroke();
    const fpmY = cy + clamp(p.verticalSpeed, -12, 12) * 3;
    ctx.beginPath();
    ctx.arc(cx, fpmY, 10, 0, Math.PI * 2);
    ctx.moveTo(cx - 18, fpmY); ctx.lineTo(cx - 10, fpmY);
    ctx.moveTo(cx + 10, fpmY); ctx.lineTo(cx + 18, fpmY);
    ctx.moveTo(cx, fpmY - 18); ctx.lineTo(cx, fpmY - 10);
    ctx.stroke();
  }

  function headingTape(game, objective) {
    const p = game.plane;
    const cx = w / 2, y = 34, halfW = 300;
    ctx.fillStyle = 'rgba(10, 12, 18, 0.55)';
    ctx.fillRect(cx - halfW - 10, 8, halfW * 2 + 20, 52);
    const heading = ((rad2deg(p.heading) % 360) + 360) % 360;
    const pxPerDeg = (halfW * 2) / 90;
    ctx.save();
    ctx.beginPath();
    ctx.rect(cx - halfW, 8, halfW * 2, 52);
    ctx.clip();
    for (let d = Math.floor(heading - 45); d <= heading + 45; d += 5) {
      const dd = ((d % 360) + 360) % 360;
      const x = cx + (dd - heading) * pxPerDeg;
      const major = dd % 30 === 0;
      ctx.strokeStyle = WHITE;
      ctx.lineWidth = major ? 2.5 : 1;
      ctx.beginPath();
      ctx.moveTo(x, 18); ctx.lineTo(x, major ? 34 : 28);
      ctx.stroke();
      if (major) {
        const label = dd === 0 ? 'N' : dd === 90 ? 'E' : dd === 180 ? 'S' : dd === 270 ? 'W' : String(dd / 10);
        text(label, x, 46, 16, WHITE, 'center', false);
      }
    }
    ctx.restore();
    // Target diamond on the tape.
    if (objective) {
      const tb = ((rad2deg(Math.atan2(objective.x - p.pos.x, -(objective.z - p.pos.z))) % 360) + 360) % 360;
      let diff = tb - heading;
      if (diff > 180) diff -= 360;
      if (diff < -180) diff += 360;
      const tx = cx + clamp(diff, -45, 45) * pxPerDeg;
      ctx.fillStyle = AMBER;
      ctx.beginPath();
      ctx.moveTo(tx, 12); ctx.lineTo(tx + 7, 20); ctx.lineTo(tx, 28); ctx.lineTo(tx - 7, 20);
      ctx.closePath(); ctx.fill();
    }
    // Centre caret + readout.
    ctx.fillStyle = WHITE;
    ctx.beginPath();
    ctx.moveTo(cx - 8, 60); ctx.lineTo(cx + 8, 60); ctx.lineTo(cx, 70);
    ctx.closePath(); ctx.fill();
    text(String(Math.round(heading)).padStart(3, '0') + '°', cx, 84, 22, WHITE, 'center');
  }

  function targetArrow(game, objective, cameraHeading) {
    if (!objective) return;
    const p = game.plane;
    const dx = objective.x - p.pos.x, dz = objective.z - p.pos.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 60) return;
    const bearing = Math.atan2(dx, -dz);
    let rel = bearing - cameraHeading;
    // Only show when the target is off-screen (more than ~35 deg off centre).
    if (Math.abs(rel) < 0.6) return;
    const ang = rel;
    const cx = w / 2, cy = h / 2;
    const rx = cx + Math.sin(ang) * (w / 2 - 70);
    const ry = cy - Math.cos(ang) * (h / 2 - 90);
    ctx.save();
    ctx.translate(clamp(rx, 60, w - 60), clamp(ry, 100, h - 100));
    ctx.rotate(ang);
    ctx.fillStyle = AMBER;
    ctx.beginPath();
    ctx.moveTo(0, -26); ctx.lineTo(18, 12); ctx.lineTo(0, 4); ctx.lineTo(-18, 12);
    ctx.closePath(); ctx.fill();
    ctx.restore();
    text(`${objective.label} · ${(dist / 1000).toFixed(1)} km`, clamp(rx, 120, w - 120), clamp(ry, 130, h - 130) + 40, 20, AMBER, 'center');
  }

  function missionBanner(game, objective) {
    const m = game.mission;
    const dl = daylightState(game);
    const mm = Math.floor(game.daylight / 60), ss = Math.floor(game.daylight % 60);
    const daylightText = game.missionId === 4 ? 'FREE FLIGHT' : `DAYLIGHT ${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
    // Below the heading tape (which spans the top centre), so nothing overlaps it.
    text(`TARGET ${game.targets}/3  ·  ${m.name.toUpperCase()}`, 24, 96, 26, WHITE);
    if (objective) text(`${objective.label}`, 24, 124, 20, AMBER);
    // Daylight bar.
    const bw = 220, bx = 24, by = 142;
    ctx.fillStyle = 'rgba(10, 12, 18, 0.6)';
    ctx.fillRect(bx, by, bw, 12);
    const grad = ctx.createLinearGradient(bx, 0, bx + bw, 0);
    grad.addColorStop(0, '#ff9e6b'); grad.addColorStop(1, '#ffd27a');
    ctx.fillStyle = grad;
    ctx.fillRect(bx, by, bw * dl.frac, 12);
    ctx.strokeStyle = 'rgba(255,255,255,0.7)';
    ctx.lineWidth = 1;
    ctx.strokeRect(bx, by, bw, 12);
    text(daylightText, bx + bw + 12, by + 6, 20, dl.frac < 0.25 ? RED : WHITE);
    if (game.message && game.time < game.messageUntil) {
      text(game.message, w / 2, h - 130, 26, AMBER, 'center');
    }
  }

  function drawPlay(game, best, cameraMode) {
    const p = game.plane;
    const speedKt = p.speed / KT;
    const altFt = p.pos.y / FT;
    const aglFt = (p.pos.y - 1.2 - heightAt(p.pos.x, p.pos.z, game.seed)) / FT;
    const objective = currentObjective(game);
    ctx.clearRect(0, 0, w, h);
    horizon(game);
    headingTape(game, objective);
    tape(86, h * 0.46, 300, speedKt, 10, 'KT', 'AIRSPEED', 60, speedKt < 55 || speedKt > 150);
    tape(w - 86, h * 0.46, 300, altFt, 100, 'FT', 'ALTITUDE', 500, aglFt < 100 && !p.onGround);
    text(`AGL ${Math.max(0, Math.round(aglFt))} ft`, w - 86, h * 0.46 + 190, 20, WHITE, 'center', false);
    if (speedKt < 55 && !p.onGround) text('STALL', 86, h * 0.46 - 190, 30, RED, 'center');
    if (p.overspeed) text('OVERSPEED', w / 2, 120, 30, RED, 'center');
    missionBanner(game, objective);
    // Bottom-left bars.
    const bx = 24, by = h - 118;
    bar(bx, by, 180, 16, p.throttle, WHITE, `THR ${Math.round(p.throttle * 100)}%`);
    bar(bx, by + 26, 180, 16, game.fuel / 100, game.fuel < 20 ? RED : AMBER, `FUEL ${Math.round(game.fuel)}%${game.fuel < 20 ? ' LOW' : ''}`);
    bar(bx, by + 52, 180, 16, 1 - game.damage / 100, game.damage > 60 ? RED : GREEN, `DMG ${Math.round(game.damage)}%`);
    if (cameraMode === 'cockpit') text('COCKPIT · C to change', w - 24, h - 24, 16, WHITE, 'right', false);
    // Top-right score.
    text(`◆ ${game.targets}   ${game.score} PTS`, w - 24, 30, 26, WHITE, 'right');
    text(`BEST ${best}`, w - 24, 60, 18, WHITE, 'right', false);
    if (game.missionId === 1) text(`GATES ${game.ringsHit}/8`, w - 24, 88, 20, AMBER, 'right');
    targetArrow(game, objective, p.heading);
    if (game.lastLanding && p.onGround && p.speed < 3) {
      const L = game.lastLanding;
      text(`TOUCHDOWN ${L.speedKt} kt · SINK ${L.sink} m/s · CENTRE ${L.centre} m · SCORE ${L.score}`, w / 2, h - 170, 22, GREEN, 'center');
    }
  }

  function dim(alpha = 0.55) {
    ctx.fillStyle = `rgba(8, 10, 16, ${alpha})`;
    ctx.fillRect(0, 0, w, h);
  }

  function drawTitle(game, best) {
    ctx.clearRect(0, 0, w, h);
    dim(0.35);
    text('SKY EMBER', w / 2, h * 0.22, 84, WHITE, 'center');
    text('— DUSK INTERCEPT —', w / 2, h * 0.22 + 62, 26, AMBER, 'center');
    text('Fly the dusk intercept over a sinking-sun archipelago:', w / 2, h * 0.36, 22, WHITE, 'center', false);
    text('three targets, three short grass strips, one tank of fuel.', w / 2, h * 0.36 + 30, 22, WHITE, 'center', false);
    text('1  Target Slalom      2  Short-Strip Landing      3  Ember Intercept      4  Free Flight', w / 2, h * 0.52, 22, WHITE, 'center');
    text('SPACE — fly the full sortie (all three, in order)      1/2/3/4 — pick one mission', w / 2, h * 0.58, 20, AMBER, 'center', false);
    text('W/S pitch · A/D bank · Q/E rudder · SHIFT/CTRL throttle · SPACE airbrake', w / 2, h * 0.68, 20, WHITE, 'center', false);
    text('G gear · F flaps · C camera · P pause · R restart · M mute', w / 2, h * 0.68 + 28, 20, WHITE, 'center', false);
    text('Best with keyboard + mouse. Land soft, mind the fuel, beat the sun.', w / 2, h * 0.76, 18, WHITE, 'center', false);
    if (best > 0) text(`BEST SORTIE  ${best} PTS`, w / 2, h * 0.84, 24, GREEN, 'center');
    text('Press SPACE to start', w / 2, h * 0.92, 26, AMBER, 'center');
  }

  function drawPaused(game) {
    dim(0.6);
    text('PAUSED', w / 2, h * 0.42, 64, WHITE, 'center');
    text('P / ESC to resume · R to restart the mission', w / 2, h * 0.42 + 56, 22, WHITE, 'center', false);
  }

  function drawDebrief(game, best) {
    dim(0.6);
    const L = game.lastLanding;
    text('TARGET CLEARED', w / 2, h * 0.3, 56, GREEN, 'center');
    if (L) {
      text(`Touchdown ${L.speedKt} kt · sink ${L.sink} m/s · centreline ${L.centre} m`, w / 2, h * 0.3 + 56, 24, WHITE, 'center', false);
      text(`Landing score ${L.score} / 500`, w / 2, h * 0.3 + 92, 24, WHITE, 'center', false);
    }
    text(`Score ${game.score} · Targets ${game.targets}/3 · Fuel ${Math.round(game.fuel)}% left`, w / 2, h * 0.48, 24, WHITE, 'center', false);
    text('SPACE — next target · R — fly it again', w / 2, h * 0.62, 22, AMBER, 'center', false);
    if (best > 0) text(`BEST ${best}`, w / 2, h * 0.7, 20, WHITE, 'center', false);
  }

  function drawCrash(game) {
    dim(0.6);
    text('EMBER-07 IS DOWN', w / 2, h * 0.34, 44, RED, 'center');
    if (game.crash) text(game.crash.text, w / 2, h * 0.34 + 56, 24, WHITE, 'center', false);
    text(`Score ${game.score} · Targets ${game.targets}/3`, w / 2, h * 0.5, 24, WHITE, 'center', false);
    text('SPACE — try the mission again · 1/2/3 — pick another', w / 2, h * 0.62, 22, AMBER, 'center', false);
  }

  function drawComplete(game, best) {
    dim(0.6);
    text('SORTIE COMPLETE', w / 2, h * 0.3, 60, GREEN, 'center');
    text('All targets cleared. The sun is down, the sky is ours.', w / 2, h * 0.3 + 56, 24, WHITE, 'center', false);
    text(`Score ${game.score} · Targets ${game.targets}/3 · Fuel ${Math.round(game.fuel)}% left`, w / 2, h * 0.48, 26, WHITE, 'center', false);
    text(`BEST ${best}`, w / 2, h * 0.58, 22, WHITE, 'center', false);
    text('SPACE — fly another sortie', w / 2, h * 0.68, 22, AMBER, 'center', false);
  }

  return {
    resize,
    draw(game, screen, best, cameraMode, fade) {
      if (screen === SCREEN_TITLE) { drawTitle(game, best); return; }
      drawPlay(game, best, cameraMode);
      if (screen === SCREEN_PAUSED) drawPaused(game);
      else if (screen === SCREEN_DEBRIEF) drawDebrief(game, best);
      else if (screen === SCREEN_CRASH) drawCrash(game);
      else if (screen === SCREEN_COMPLETE) drawComplete(game, best);
      if (fade > 0) {
        ctx.fillStyle = `rgba(0, 0, 0, ${fade * 0.5})`;
        ctx.fillRect(0, 0, w, h);
      }
    },
  };
}
