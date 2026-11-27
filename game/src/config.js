// SKY EMBER: Dusk Intercept — every tuning number, colour and mission fact in one place.
// Units inside the sim are SI (metres, m/s, radians). The HUD converts to knots / feet.
// Numbers are tuned for feel, not certification: a fighter jet should feel eager, not exact.
export const STEP = 1 / 60;
export const BEST_KEY = 'skyember.best';
export const DEFAULT_SEED = 7;

// --- World ---------------------------------------------------------------
export const WORLD_SIZE = 6000; // metres, square sea centred on (0, 0)
export const SEA_LEVEL = 0;
export const MAP = {
  tern: { x: -1500, z: 1000, radius: 1150, peak: 55 },
  gull: { x: 1600, z: -1500, radius: 780, peak: 72 },
  ember: { x: 2400, z: 600, radius: 980, peak: 195 },
  islets: [
    { x: -800, z: -600, radius: 180, peak: 11 },
    { x: -200, z: 650, radius: 150, peak: 8 },
    { x: 500, z: 350, radius: 210, peak: 13 },
    { x: 1000, z: -350, radius: 160, peak: 9 },
    { x: -450, z: -1250, radius: 220, peak: 15 },
    { x: 1450, z: 350, radius: 140, peak: 8 },
  ],
};

// --- Strips (heading in degrees, 0 = north, clockwise) -------------------
export const STRIPS = {
  tern: { name: 'TERN ATOLL', x: -1500, z: 1000, heading: 90, length: 350, width: 26, label: '09/27 · 350 m' },
  gull: { name: 'GULL ISLE', x: 1600, z: -1500, heading: 140, length: 220, width: 20, label: '14/32 · 220 m' },
  ember: { name: 'EMBER ISLE', x: 1950, z: 900, heading: 50, length: 300, width: 22, label: '05/23 · 300 m' },
};

// --- Target gates, mission 1 (y = metres above sea) ----------------------
export const RINGS = [
  { x: -1200, z: 700, y: 80 }, { x: -900, z: 400, y: 100 }, { x: -600, z: 150, y: 110 },
  { x: -300, z: -100, y: 90 }, { x: 0, z: -300, y: 120 }, { x: 300, z: -500, y: 100 },
  { x: 600, z: -750, y: 90 }, { x: 900, z: -1000, y: 110 },
];
export const RING_RADIUS = 12;

// --- Aircraft (EMBER-7) ---------------------------------------------------
export const PLANE = {
  mass: 1200, maxThrust: 5400, dragK: 1.02, gearDrag: 0.38, flapDrag: [0, 0.28, 0.55],
  flapLift: [1, 1.12, 1.25], brakeDrag: 1.35,
  stallKt: 55, takeoffKt: 65, cruiseKt: 110, neverExceedKt: 160,
  climbPitch: 0.14, gearHeight: 1.2,
};
export const KT = 0.514444; // m/s per knot
export const FT = 0.3048; // metres per foot
export const G = 9.81;

// --- Resources -------------------------------------------------------------
export const FUEL = { start: 100, baseBurn: 0.02, fullBurn: 0.30, refuelSeconds: 20 };
export const DAMAGE = { hardSink: 3.5, crashSink: 6, repairTo: 40, repairSeconds: 60 };
export const SORTIE = { daylight: 1440, missionDaylight: { 1: 480, 2: 600, 3: 900, 4: 9999 } };
export const SUN = { startDeg: 14, endDeg: -1 };

// --- Wind ------------------------------------------------------------------
export const WIND = { fromDeg: 315, speedKt: 8, gustKt: 4 };

// --- City districts (v3: the war-torn city below) -------------------------
// Each district flattens the terrain toward its strip's elevation (see terrain.js
// cityBlendAt) and hosts a seeded street grid. Cities flank the airfields:
// no building within 110 m of a strip centreline, none inside the approach
// funnels (|across| < 150 m, ±500 m beyond each runway end).
export const CITY = {
  tern: { cx: -1500, cz: 1000, radius: 520, flatRadius: 400, block: 99, street: 14, hMin: 12, hMax: 55, strip: 'tern', town: false },
  gull: { cx: 1600, cz: -1500, radius: 450, flatRadius: 330, block: 84, street: 14, hMin: 8, hMax: 22, strip: 'gull', town: true },
};
// --- War dressing (v3, Battlefield reference, dramatic dusk) ---------------
// AA sites flank the cities (outside all clearances) and fire COSMETIC tracer
// streams + flak bursts at the plane's area: they never damage, never change a
// rule — the sky, the fuel gauge and the sun are still the only antagonists.
export const WAR = {
  aaSites: [
    { x: -1950, z: 650 }, { x: -1050, z: 1450 }, { x: -1900, z: 1500 }, // Tern
    { x: 1250, z: -1150 }, { x: 1950, z: -1850 }, // Gull Town
  ],
  searchlights: [
    { x: -1300, z: 800, phase: 0.0 }, { x: -1750, z: 1250, phase: 2.1 },
    { x: 1791, z: -1661, phase: 4.2 }, // 250 m off the Gull centreline, clear of the funnel
  ],
  ruinedFrac: 0.16, // fraction of Tern buildings left ruined (collapsed tops, rubble)
  burningTern: 6, burningGull: 2, // buildings on fire, with smoke columns
  explosionGlow: { x: 2600, z: -800, y: 60 }, // distant blast glow on the horizon
};

// --- Palette (golden hour, one style) --------------------------------------
// v2 polish: deeper sunset sky, dark basalt volcano, shallow-water foam band,
// glowing rings and a warmer sea gradient. All presentation — no sim numbers.
// v3 war: dramatic blood-orange dusk, urban grey city ground, lit windows,
// fire glow, smoke, searchlights, AA tracers.
export const PALETTE = {
  skyTop: 0x4f6aa8, skyHorizon: 0xff9e5e, sun: 0xffb347, sunDisc: 0xffdf8a,
  sea: 0x2e7f86, seaDeep: 0x1e5a68, seaShallow: 0x55b8ac, foam: 0xeef7f2,
  sand: 0xe8d29a, grass: 0x6fae5a, grassDark: 0x4f8f46, grassLight: 0x86c06a,
  rock: 0x8a7f74, basalt: 0x463b34, craterGlow: 0xff6a1e, snow: 0xf2f4f6,
  pine: 0x2f6b3a, pineTrunk: 0x6b4a2f,
  strip: 0x3d3d3a, stripLine: 0xf5f2e6, planeCream: 0xf3e6c8, planeCoral: 0xe86a5a,
  ring: 0xffb454, ringGlow: 0xffc46b, cloudPink: 0xf7c0b8, sunGlow: 0xff9a3d,
  hudWhite: '#ffffff', hudAmber: '#ffb454', hudRed: '#ff5a4e', hudGreen: '#7ee787',
  // v3 war city: urban ground, facades, lit windows, fire, smoke, beams, tracers.
  // Ground greys are kept light: at dusk the shaded side of the city goes
  // near-black if the base colour is dark (first v3 landing shot proved it).
  cityGround: 0x8d867a, cityGroundDark: 0x6f6a5e, street: 0x4a463f,
  facadeA: 0x9a7f66, facadeB: 0x6e6258, facadeC: 0x4c4a55,
  roof: 0x8a6b52, windowLit: 0xffd27a, rubble: 0x55504a,
  fireGlow: 0xff7a1e, fireCore: 0xffc46b, smoke: 0x35322e,
  searchlight: 0xfff2c0, tracer: 0xffc46b, flakFlash: 0xff8a3d, explosionGlow: 0xff5a1e,
};

// --- Missions ---------------------------------------------------------------
export const MISSIONS = {
  1: { name: "Target Slalom", brief: 'Thread 8 target gates over the lagoon, then land home.', rings: true },
  2: { name: 'Short-Strip Landing', brief: 'Land on Gull Isle — 220 m of grass, crosswind.', strip: 'gull' },
  3: { name: 'Ember Intercept', brief: 'Intercept the Ember target before the sun is gone.', strip: 'ember' },
  4: { name: 'Free Flight', brief: 'No targets, no clock. Just fly.', free: true },
};
export const SCORE = { ring: 100, ringCentre: 50, missedRing: -25, landing: 200, intercept: 500, deadStick: 300 };
