// Seeded randomness only: mulberry32 plus value-noise fBm. No Math.random, no Date.now
// anywhere in the sim, so one seed always builds one archipelago and one flight.
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A fresh stream derived from the seed and a purpose string, so tuning one concern
 *  (say, tree count) never moves another (say, the mountains). */
export function streamFor(seed, purpose) {
  let h = seed >>> 0;
  for (let i = 0; i < purpose.length; i += 1) h = Math.imul(h ^ purpose.charCodeAt(i), 2654435761) >>> 0;
  return mulberry32(h);
}

function hash2(ix, iz, seed) {
  let h = (Math.imul(ix, 374761393) ^ Math.imul(iz, 668265263) ^ Math.imul(seed, 974634239)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function smooth(t) { return t * t * (3 - 2 * t); }

/** Value noise in [-1, 1] at (x, z), cell size `scale` metres. */
export function valueNoise(x, z, scale, seed) {
  const gx = x / scale, gz = z / scale;
  const ix = Math.floor(gx), iz = Math.floor(gz);
  const fx = smooth(gx - ix), fz = smooth(gz - iz);
  const a = hash2(ix, iz, seed), b = hash2(ix + 1, iz, seed);
  const c = hash2(ix, iz + 1, seed), d = hash2(ix + 1, iz + 1, seed);
  const top = a + (b - a) * fx, bot = c + (d - c) * fx;
  return (top + (bot - top) * fz) * 2 - 1;
}

/** Fractal Brownian motion: 4 octaves, lacunarity 2, gain 0.5. */
export function fbm(x, z, seed, octaves = 4) {
  let sum = 0, amp = 0.5, scale = 420, norm = 0;
  for (let o = 0; o < octaves; o += 1) {
    sum += amp * valueNoise(x, z, scale, seed + o * 101);
    norm += amp; amp *= 0.5; scale *= 0.5;
  }
  return sum / norm;
}

/** Ridged noise in [0, 1]: sharp peaks, for the volcano cone only. */
export function ridged(x, z, seed) {
  const n = fbm(x, z, seed, 4);
  return 1 - Math.abs(n);
}

export function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
export function lerp(a, b, t) { return a + (b - a) * t; }
export function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}
/** Smallest signed angle from a to b, in (-PI, PI]. */
export function angleDiff(a, b) {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d <= -Math.PI) d += Math.PI * 2;
  return d;
}
export const deg2rad = (d) => (d * Math.PI) / 180;
export const rad2deg = (r) => (r * 180) / Math.PI;
