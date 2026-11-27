// One height function, one truth: the terrain mesh, crash detection, the camera floor
// and every placement (trees, rocks, strips, rings, windsock) all read heightAt(x, z).
// Never raycast for ground height; never hard-code a terrain height elsewhere.
import THREE from './three-shim.js';
import { MAP, STRIPS, WORLD_SIZE, PALETTE, CITY } from './config.js';
import { fbm, ridged, clamp, smoothstep, streamFor, mulberry32 } from './random.js';

const SEED = 7;
let stripElev = {}; // filled by initStrips() before heightAt is used with flattening

function islandHeight(x, z, isl, seed, volcano) {
  const dx = x - isl.x, dz = z - isl.z;
  const d = Math.sqrt(dx * dx + dz * dz);
  if (d >= isl.radius) return -Infinity;
  const t = 1 - d / isl.radius; // 1 centre -> 0 edge
  const fall = Math.pow(t, 1.6);
  const detail = fbm(x, z, seed, 4) * 0.22 + 0.78;
  if (volcano) {
    const ridge = ridged(x * 1.6, z * 1.6, seed + 77);
    return isl.peak * fall * (0.45 + 0.55 * ridge) * detail;
  }
  return isl.peak * fall * detail;
}

/** Raw terrain height (sea floor -14 m) before runway flattening. */
export function heightAtRaw(x, z, seed = SEED) {
  let h = -14 + fbm(x, z, seed + 31, 2) * 2;
  const all = [MAP.tern, MAP.gull, MAP.ember, ...MAP.islets];
  for (let i = 0; i < all.length; i += 1) {
    const isl = all[i];
    const v = islandHeight(x, z, isl, seed, isl === MAP.ember);
    if (v > h) h = v;
  }
  return h;
}

/** Distance from (x, z) to a strip's centreline segment, and along-track position. */
export function stripDistance(strip, x, z) {
  const hd = (strip.heading * Math.PI) / 180;
  const dx = Math.sin(hd), dz = -Math.cos(hd); // runway direction (heading 0 = -z)
  const rx = x - strip.x, rz = z - strip.z;
  const along = rx * dx + rz * dz;
  const across = Math.abs(rx * dz - rz * dx);
  const clamped = clamp(along, -strip.length / 2, strip.length / 2);
  const cx = strip.x + dx * clamped, cz = strip.z + dz * clamped;
  return { dist: Math.hypot(x - cx, z - cz), along, across, onStrip: Math.abs(along) <= strip.length / 2 && across <= strip.width / 2 };
}

export function initStrips(seed = SEED) {
  stripElev = {};
  for (const key of Object.keys(STRIPS)) {
    const s = STRIPS[key];
    stripElev[key] = Math.max(3, heightAtRaw(s.x, s.z, seed));
  }
  return stripElev;
}
export function stripElevation(key) { return stripElev[key] ?? 3; }

/** The one contract: ground height at (x, z), runway corridors flattened. */
export function heightAt(x, z, seed = SEED) {
  let h = heightAtRaw(x, z, seed);
  for (const key of Object.keys(STRIPS)) {
    const s = STRIPS[key];
    const d = stripDistance(s, x, z);
    if (d.dist < 70) {
      const blend = 1 - smoothstep(30, 70, d.dist);
      h = h + (stripElevation(key) - h) * blend;
    }
  }
  // City plateau: inside a district the ground flattens toward that district's
  // strip elevation (dead flat within flatRadius, smoothstep out to radius), so
  // streets and buildings sit cleanly instead of floating on a hillside.
  const cb = cityBlendAt(x, z);
  if (cb > 0) {
    const key = cityDistrictAt(x, z);
    const elev = stripElevation(CITY[key].strip);
    h = h + (elev - h) * cb;
  }
  return h;
}

/** City flattening factor at (x, z): 1 deep inside a district, 0 outside. */
export function cityBlendAt(x, z) {
  let b = 0;
  for (const key of Object.keys(CITY)) {
    const d = CITY[key];
    const dist = Math.hypot(x - d.cx, z - d.cz);
    if (dist < d.flatRadius) b = Math.max(b, 1);
    else if (dist < d.radius) b = Math.max(b, 1 - smoothstep(d.flatRadius, d.radius, dist));
  }
  return b;
}

/** District key containing (x, z), or null. */
export function cityDistrictAt(x, z) {
  for (const key of Object.keys(CITY)) {
    const d = CITY[key];
    if (Math.hypot(x - d.cx, z - d.cz) < d.radius) return key;
  }
  return null;
}

/** Approximate slope (0 flat .. 1 vertical) from finite differences. */
export function slopeAt(x, z, seed = SEED) {
  const e = 6;
  const dx = (heightAt(x + e, z, seed) - heightAt(x - e, z, seed)) / (2 * e);
  const dz = (heightAt(x, z + e, seed) - heightAt(x, z - e, seed)) / (2 * e);
  return Math.min(1, Math.hypot(dx, dz));
}

function colourFor(h, slope, x, z, seed = SEED) {
  const c = new THREE.Color();
  // City ground: urban grey with a seeded tonal patchwork, so the districts read
  // as built-up land from the air instead of meadow. The tone also varies per
  // street-grid block, so the grid reads from the air even where no building
  // stands on a block.
  const cb = cityBlendAt(x, z);
  if (cb > 0.3) {
    const n = fbm(x * 0.05 + 11, z * 0.05, seed + 9, 2) * 0.5 + 0.5;
    c.setHex(PALETTE.cityGround);
    c.lerp(new THREE.Color(PALETTE.cityGroundDark), n * 0.7);
    const key = cityDistrictAt(x, z);
    if (key) {
      const d = CITY[key];
      const cell = d.block + d.street;
      const ix = Math.floor((x - (d.cx - d.radius)) / cell);
      const iz = Math.floor((z - (d.cz - d.radius)) / cell);
      const bh = mulberry32(((ix * 73856093) ^ (iz * 19349663) ^ (seed * 83492791)) >>> 0)();
      c.lerp(new THREE.Color(PALETTE.cityGroundDark), bh * 0.35);
    }
    const v = 0.94 + ((h * 13.7) % 1) * 0.12;
    c.multiplyScalar(v);
    return c;
  }
  if (h < 2) c.setHex(PALETTE.sand);
  else if (h < 60 && slope < 0.55) {
    // Grass patchwork: low-frequency noise blends three greens so fields read as
    // meadow, not a flat billiard table — visible from the air at thumbnail size.
    const patch = fbm(x * 0.012 + 40, z * 0.012, seed + 5, 2) * 0.5 + 0.5;
    if (patch < 0.33) c.setHex(PALETTE.grassLight);
    else if (patch < 0.66) c.setHex(PALETTE.grass);
    else c.setHex(PALETTE.grassDark);
    // Low meadow stays bright; higher ground darkens into the treeline.
    if (h >= 18) c.lerp(new THREE.Color(PALETTE.grassDark), 0.55);
  } else if (h >= 140) c.setHex(PALETTE.snow);
  else if (h > 85 && Math.hypot(x - MAP.ember.x, z - MAP.ember.z) < MAP.ember.radius) {
    // Ember Isle cone: dark basalt, so the volcano reads as a volcano at a glance.
    c.setHex(PALETTE.basalt);
  } else c.setHex(PALETTE.rock);
  // Slight variation so the low-poly facets read.
  const v = 0.94 + ((h * 13.7) % 1) * 0.12;
  c.multiplyScalar(v);
  return c;
}

export function buildTerrain(seed = SEED) {
  const seg = 170;
  const geo = new THREE.PlaneGeometry(WORLD_SIZE, WORLD_SIZE, seg, seg);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const colours = new Float32Array(pos.count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i += 1) {
    const x = pos.getX(i), z = pos.getZ(i);
    const h = heightAt(x, z, seed);
    pos.setY(i, h);
    const sl = slopeAt(x, z, seed);
    c.copy(colourFor(h, sl, x, z, seed));
    colours[i * 3] = c.r; colours[i * 3 + 1] = c.g; colours[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colours, 3));
  geo.computeVertexNormals();
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'terrain';
  return mesh;
}

export function buildWater(seed = SEED) {
  // Segmented so the sea is coloured by real depth: pale foam where the water is
  // ankle-deep over sand, turquoise shallows near the shore, deep blue out at sea.
  // The colours follow heightAt, so the shoreline gradient hugs the real coast.
  const seg = 160;
  const size = WORLD_SIZE * 1.4;
  const geo = new THREE.PlaneGeometry(size, size, seg, seg);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const colours = new Float32Array(pos.count * 3);
  const c = new THREE.Color();
  const shallow = new THREE.Color(PALETTE.seaShallow);
  const mid = new THREE.Color(PALETTE.sea);
  const deep = new THREE.Color(PALETTE.seaDeep);
  const foam = new THREE.Color(PALETTE.foam);
  for (let i = 0; i < pos.count; i += 1) {
    const x = pos.getX(i), z = pos.getZ(i);
    const ground = heightAt(x, z, seed); // sea floor / island height under this vertex
    // Gentle ramp on purpose: a hard foam-to-deep step across one grid triangle
    // shows as a visible wedge from the chase camera, so every band is blended.
    if (ground > -0.8) c.copy(foam).lerp(shallow, 0.45);
    else if (ground > -4) c.copy(shallow).lerp(foam, 0.25);
    else if (ground > -10) c.copy(mid).lerp(shallow, 0.5);
    else c.copy(deep).lerp(mid, 0.35);
    colours[i * 3] = c.r; colours[i * 3 + 1] = c.g; colours[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colours, 3));
  geo.computeVertexNormals();
  // v3.3 realism (Gemini fix): Standard material, low roughness — the low sun
  // throws a sharp specular glitter path. Vertex colours KEPT (the depth bands
  // foam/shallow/mid/deep are the shoreline gradient); the doc's flat 0x111c24
  // would paint the whole sea one colour and kill them. metalness 0.1 per doc.
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, transparent: true, opacity: 0.92, roughness: 0.15, metalness: 0.1 });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.y = 0.4;
  mesh.name = 'sea';
  return mesh;
}

/** A strip's flat surface, centreline dashes, piano keys and threshold cones. */
export function buildStripMesh(key, seed = SEED) {
  const s = STRIPS[key];
  const elev = stripElevation(key);
  const group = new THREE.Group();
  group.name = `strip-${key}`;
  const surface = new THREE.Mesh(
    new THREE.PlaneGeometry(s.length, s.width),
    new THREE.MeshLambertMaterial({ color: PALETTE.strip }),
  );
  surface.rotation.x = -Math.PI / 2;
  surface.position.y = 0.25;
  group.add(surface);
  const dashMat = new THREE.MeshBasicMaterial({ color: PALETTE.stripLine });
  for (let d = -s.length / 2 + 14; d < s.length / 2 - 10; d += 24) {
    const dash = new THREE.Mesh(new THREE.PlaneGeometry(12, 1.2), dashMat);
    dash.rotation.x = -Math.PI / 2;
    dash.position.set(d, 0.35, 0);
    group.add(dash);
  }
  // Piano-key threshold bars at both ends.
  for (const end of [-1, 1]) {
    for (let k = -2; k <= 2; k += 1) {
      const bar = new THREE.Mesh(new THREE.PlaneGeometry(6, 1.6), dashMat);
      bar.rotation.x = -Math.PI / 2;
      bar.position.set(end * (s.length / 2 - 6), 0.35, k * 3.4);
      group.add(bar);
    }
  }
  // Edge cones.
  const coneMat = new THREE.MeshLambertMaterial({ color: 0xff8c42 });
  for (let d = -s.length / 2 + 10; d <= s.length / 2 - 10; d += 40) {
    for (const side of [-1, 1]) {
      const cone = new THREE.Mesh(new THREE.ConeGeometry(0.9, 2.2, 6), coneMat);
      cone.position.set(d, 1.1, side * (s.width / 2 + 2));
      group.add(cone);
    }
  }
  group.position.set(s.x, elev, s.z);
  group.rotation.y = (s.heading * Math.PI) / 180;
  return group;
}

/** PAPI: 4 emissive boxes beside the threshold; red/white by real glideslope. */
export function buildPapi(key) {
  const s = STRIPS[key];
  const group = new THREE.Group();
  group.name = `papi-${key}`;
  const hd = (s.heading * Math.PI) / 180;
  const dx = Math.sin(hd), dz = -Math.cos(hd);
  // PAPI sits beside the threshold at the approach end (the end the plane lands toward).
  const tx = s.x - dx * (s.length / 2 - 12), tz = s.z - dz * (s.length / 2 - 12);
  const px = -dz, pz = dx; // perpendicular
  group.userData.lights = [];
  for (let i = 0; i < 4; i += 1) {
    const box = new THREE.Mesh(
      new THREE.BoxGeometry(1.4, 1.1, 1.4),
      new THREE.MeshBasicMaterial({ color: 0xffffff }),
    );
    box.position.set(tx + px * (s.width / 2 + 6 + i * 3.2), stripElevation(key) + 1.2, tz + pz * (s.width / 2 + 6 + i * 3.2));
    group.add(box);
    group.userData.lights.push(box);
  }
  group.userData.threshold = { x: tx, z: tz, elev: stripElevation(key) };
  return group;
}

/** Tree + rock placements, all read from heightAt (never on a strip, never in the sea). */
export function scatterPlacements(seed = SEED) {
  const rng = streamFor(seed, 'trees');
  const trees = [], rocks = [];
  let guard = 0;
  while (trees.length < 300 && guard < 6000) {
    guard += 1;
    const x = (rng() - 0.5) * WORLD_SIZE, z = (rng() - 0.5) * WORLD_SIZE;
    const h = heightAt(x, z, seed);
    if (h < 2.5 || h > 58) continue;
    if (slopeAt(x, z, seed) > 0.4) continue;
    if (cityBlendAt(x, z) > 0.3) continue; // city district: park trees come from city.js
    let nearStrip = false;
    for (const key of Object.keys(STRIPS)) if (stripDistance(STRIPS[key], x, z).dist < 70) nearStrip = true;
    if (nearStrip) continue;
    trees.push({ x, z, y: h, s: 0.8 + rng() * 0.9, r: rng() * Math.PI * 2 });
  }
  guard = 0;
  while (rocks.length < 42 && guard < 3000) {
    guard += 1;
    const x = (rng() - 0.5) * WORLD_SIZE, z = (rng() - 0.5) * WORLD_SIZE;
    const h = heightAt(x, z, seed);
    if (h < 1 || h > 150) continue;
    if (cityBlendAt(x, z) > 0.5) continue; // no boulders in the streets
    rocks.push({ x, z, y: h, s: 1 + rng() * 2.4, r: rng() * Math.PI * 2 });
  }
  return { trees, rocks };
}
