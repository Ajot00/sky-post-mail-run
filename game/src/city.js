// Tern City + Gull Town: seeded street grids, lit-window facades, ruined blocks,
// burning buildings, AA gun sites, searchlights, parks. Presentation only:
// no rules here — the city is scenery the plane flies over, never a collider.
// Buildings are visual-only: crash detection reads heightAt (terrain only).
import THREE from './three-shim.js';
import { CITY, WAR, STRIPS, RINGS, PALETTE } from './config.js';
import { stripDistance, stripElevation, heightAt, cityBlendAt } from './terrain.js';
import { streamFor, mulberry32, clamp } from './random.js';

/** Clear of every strip's centreline corridor (110 m) and approach funnel
 *  (|across| < 150 m, ±500 m beyond each runway end)? */
export function isClearOfStrips(x, z) {
  for (const key of Object.keys(STRIPS)) {
    const s = STRIPS[key];
    const d = stripDistance(s, x, z);
    if (d.dist < 110) return false;
    if (d.across < 150 && Math.abs(d.along) > s.length / 2 && Math.abs(d.along) < s.length / 2 + 500) return false;
  }
  return true;
}

/** Same clearance test for a whole building footprint (centre + 4 corners). */
function footprintClear(x, z, w, d) {
  if (!isClearOfStrips(x, z)) return false;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    if (!isClearOfStrips(x + (sx * w) / 2, z + (sz * d) / 2)) return false;
  }
  return true;
}

/** Deterministic 0..1 hash of (a, b) — for offsets that must change with time
 *  (AA aim points) while staying reproducible from the sim clock alone. */
export function hash01(a, b) {
  return mulberry32((Math.floor(a) * 131 + Math.floor(b) * 17 + 12345) >>> 0)();
}

/** Facade texture: code-drawn window grid, seeded per variant so every building
 *  of one variant shares a texture. Returns { map, emissiveMap } — the emissive
 *  map is black except for the lit windows, so only they glow at dusk. */
export function facadeTextures(variant) {
  const bases = [PALETTE.facadeA, PALETTE.facadeB, PALETTE.facadeC];
  const litRatio = [0.55, 0.35, 0.7][variant];
  const rng = streamFor(7, `facade-${variant}`);
  const c = document.createElement('canvas');
  c.width = 128; c.height = 256;
  const g = c.getContext('2d');
  const e = document.createElement('canvas');
  e.width = 128; e.height = 256;
  const eg = e.getContext('2d');
  g.fillStyle = `#${bases[variant].toString(16).padStart(6, '0')}`;
  g.fillRect(0, 0, 128, 256);
  eg.fillStyle = '#000000';
  eg.fillRect(0, 0, 128, 256);
  // Ground floor: darker band with a door.
  g.fillStyle = 'rgba(0,0,0,0.35)';
  g.fillRect(0, 232, 128, 24);
  // v3.3 (Gemini fix): windows as seeded RANDOM DOTS, not uniform rows — each
  // cell jitters in position/size, lit ones glow warm orange/yellow (varied
  // 0xff9900 / 0xffaa44 / #ffbe5a), unlit ones are dark charcoal #2b2b2e, never
  // dead black. Same seeded rng, so the texture stays deterministic.
  const litEmissive = ['#ff9900', '#ffaa44', '#ffbe5a'];
  for (let r = 0; r < 12; r += 1) {
    for (let col = 0; col < 6; col += 1) {
      const x = 8 + col * 20 + (rng() - 0.5) * 7;
      const y = 8 + r * 19 + (rng() - 0.5) * 6;
      const w = 5 + rng() * 5, h = 5 + rng() * 5;
      const lit = rng() < litRatio;
      if (lit) {
        const warm = litEmissive[Math.floor(rng() * litEmissive.length)];
        g.fillStyle = '#ffd27a';
        g.fillRect(x, y, w, h);
        eg.fillStyle = warm;
        eg.fillRect(x, y, w, h);
      } else {
        g.fillStyle = '#2b2b2e';
        g.fillRect(x, y, w, h);
      }
    }
  }
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  const emissiveMap = new THREE.CanvasTexture(e);
  emissiveMap.colorSpace = THREE.SRGBColorSpace;
  return { map, emissiveMap };
}

/** Distance from (px, pz) to the segment (ax, az)-(bx, bz). */
function distToSegment(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az;
  const len2 = dx * dx + dz * dz || 1;
  const t = clamp(((px - ax) * dx + (pz - az) * dz) / len2, 0, 1);
  return Math.hypot(px - (ax + dx * t), pz - (az + dz * t));
}

/** Seeded city data for one seed: buildings, parks, streetlights, roof props,
 *  rubble, fires. Call once per renderer; everything downstream is pure placement. */
export function buildCityData(seed = 7) {
  const buildings = []; // {x, z, y, w, d, h, facade, ruined, burning}
  const parks = []; // {x, z, r}
  const streetlights = []; // {x, z, y}
  const roofProps = []; // {x, z, y, kind: 'ac' | 'tower', s}
  const rubble = []; // {x, z, y, s}
  const fires = []; // {x, z, y, scale, phase} — smoke columns + glow at burning tops

  for (const key of Object.keys(CITY)) {
    const dist = CITY[key];
    const rng = streamFor(seed, `city-${key}`);
    const elev = stripElevation(dist.strip);
    const cell = dist.block + dist.street;
    const half = dist.radius;
    const n = Math.ceil((half * 2) / cell);
    for (let i = 0; i < n; i += 1) {
      for (let j = 0; j < n; j += 1) {
        const cx = dist.cx - half + (i + 0.5) * cell;
        const cz = dist.cz - half + (j + 0.5) * cell;
        if (Math.hypot(cx - dist.cx, cz - dist.cz) > dist.radius - 40) continue;
        const ground = heightAt(cx, cz, seed);
        if (ground < 2) continue; // shore / sea: no city here
        const roll = rng();
        // v3.4-audit: 0.08 -> 0.30 — nearly a third of blocks become parks
        // (green gaps) instead of buildings, so the district reads as a small
        // island harbour, not a wall of black blocks. Same rng draw per cell,
        // so the layout stays deterministic from the seed.
        if (roll < 0.30) {
          parks.push({ x: cx, z: cz, r: dist.block * 0.42 });
          continue;
        }
        const w = dist.block * (0.55 + rng() * 0.25);
        const d = dist.block * (0.55 + rng() * 0.25);
        let h = dist.hMin + rng() * (dist.hMax - dist.hMin);
        const facade = Math.floor(rng() * 3);
        // Departure corridor: the takeoff line from the Tern strip toward ring 1
        // stays low-rise, so the climbing plane (and the cover camera) never
        // threads a tall building — the war city flanks the departure, it
        // doesn't ambush it.
        if (key === 'tern') {
          const dep = distToSegment(cx, cz, STRIPS.tern.x, STRIPS.tern.z, RINGS[0].x, RINGS[0].z);
          if (dep < 250) h = Math.min(h, 12);
        }
        const ruined = !dist.town && rng() < WAR.ruinedFrac;
        if (!footprintClear(cx, cz, w, d)) continue;
        const bh = ruined ? h * (0.35 + rng() * 0.25) : h;
        buildings.push({ x: cx, z: cz, y: ground, w, d, h: bh, facade, ruined, burning: false });
        if (ruined) {
          rubble.push({ x: cx + (rng() - 0.5) * w, z: cz + (rng() - 0.5) * d, y: ground, s: 4 + rng() * 5 });
        } else if (rng() < 0.4) {
          // Rooftop clutter: AC box or water tower, seeded.
          const kind = rng() < 0.6 ? 'ac' : 'tower';
          roofProps.push({
            x: cx + (rng() - 0.5) * w * 0.5, z: cz + (rng() - 0.5) * d * 0.5,
            y: ground + bh, kind, s: 0.8 + rng() * 0.8,
          });
        }
      }
    }
    // Burning buildings: seeded picks among this district's buildings.
    const burnCount = dist.town ? WAR.burningGull : WAR.burningTern;
    const brng = streamFor(seed, `fire-${key}`);
    let placed = 0, guard = 0;
    while (placed < burnCount && guard < 40) {
      guard += 1;
      const b = buildings[Math.floor(brng() * buildings.length)];
      if (!b || b.burning || b.ruined) continue;
      b.burning = true;
      fires.push({ x: b.x, z: b.z, y: b.y + b.h, scale: 0.8 + brng() * 0.7, phase: brng() * 100 });
      placed += 1;
    }
    // Streetlights along the grid lines, inside the flat zone, clear of strips.
    const lrng = streamFor(seed, `lights-${key}`);
    const flat = dist.flatRadius - 20;
    for (let i = 0; i <= n; i += 1) {
      const line = dist.cx - half + i * cell;
      for (let t = -flat; t <= flat; t += 95) {
        for (const [lx, lz] of [[line, dist.cz + t], [dist.cx + t, line]]) {
          if (Math.hypot(lx - dist.cx, lz - dist.cz) > flat) continue;
          if (cityBlendAt(lx, lz) < 0.99) continue;
          if (!isClearOfStrips(lx, lz)) continue;
          if (lrng() < 0.45) continue;
          streetlights.push({ x: lx, z: lz, y: heightAt(lx, lz, seed) });
        }
      }
    }
  }
  return { buildings, parks, streetlights, roofProps, rubble, fires };
}

/** Park trees: seeded clusters inside the park blocks (terrain.js keeps its own
 *  trees out of the whole city district; these are the city's green). */
export function parkTrees(seed, cityData) {
  const rng = streamFor(seed, 'park-trees');
  const trees = [];
  for (const park of cityData.parks) {
    const count = 6 + Math.floor(rng() * 5);
    for (let i = 0; i < count; i += 1) {
      const a = rng() * Math.PI * 2, r = rng() * park.r * 0.8;
      const x = park.x + Math.cos(a) * r, z = park.z + Math.sin(a) * r;
      trees.push({ x, z, y: heightAt(x, z, seed), s: 0.8 + rng() * 0.9, r: rng() * Math.PI * 2 });
    }
  }
  return trees;
}

/** Street segments: dark instanced boxes along the grid lines, flat zone only,
 *  clear of strips. Returns {x, z, y, len, rot} per segment. */
export function streetSegments(seed = 7) {
  const segs = [];
  for (const key of Object.keys(CITY)) {
    const dist = CITY[key];
    const cell = dist.block + dist.street;
    const half = dist.radius;
    const n = Math.ceil((half * 2) / cell);
    const flat = dist.flatRadius - 20;
    const elev = stripElevation(dist.strip);
    for (let i = 0; i <= n; i += 1) {
      const line = dist.cx - half + i * cell;
      for (let t = -flat; t < flat; t += cell) {
        // North-south segment (along z) centred at (line, cz + t + cell/2).
        const ns = { x: line, z: dist.cz + t + cell / 2, len: cell, rot: 0 };
        const ew = { x: dist.cx + t + cell / 2, z: line, len: cell, rot: Math.PI / 2 };
        for (const s of [ns, ew]) {
          if (Math.hypot(s.x - dist.cx, s.z - dist.cz) > flat) continue;
          if (!isClearOfStrips(s.x, s.z)) continue;
          // Skip segments whose ends poke into the strip corridor.
          const ex = s.x + (s.rot === 0 ? 0 : s.len / 2), ez = s.z + (s.rot === 0 ? s.len / 2 : 0);
          if (!isClearOfStrips(ex, ez)) continue;
          segs.push({ x: s.x, z: s.z, y: elev, len: s.len, rot: s.rot });
        }
      }
    }
  }
  return segs;
}
