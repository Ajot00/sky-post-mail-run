// The THREE scene: sky dome, sun, sea, terrain, strips, PAPI, rings, trees, rocks,
// clouds, gulls, lighthouse. Chase + cockpit cameras, hand-written — no OrbitControls.
// Presentation only: no rules here, the world decides and this shows.
import THREE from './three-shim.js';
import { PALETTE, RING_RADIUS, STRIPS, RINGS, MAP, WAR } from './config.js';
import {
  buildTerrain, buildWater, buildStripMesh, buildPapi, scatterPlacements,
  heightAt, stripElevation,
} from './terrain.js';
import {
  buildCityData, parkTrees, streetSegments, facadeTextures, hash01,
} from './city.js';
import { buildAircraft, poseAircraft } from './aircraft.js';
import { clamp, lerp, streamFor, mulberry32 } from './random.js';

export const SCREEN_TITLE = 'title';
export const SCREEN_PLAY = 'play';
export const SCREEN_PAUSED = 'paused';
export const SCREEN_DEBRIEF = 'debrief';
export const SCREEN_CRASH = 'crash';
export const SCREEN_COMPLETE = 'complete';

function skyTexture() {
  const c = document.createElement('canvas');
  c.width = 4; c.height = 256;
  const g = c.getContext('2d');
  const grad = g.createLinearGradient(0, 0, 0, 256);
  // v3 war dusk: blood-orange horizon under a bruised violet sky — dramatic,
  // smoky, still warm gold at the sea line so the golden hour survives.
  grad.addColorStop(0, '#3d2a63'); // deep bruised-violet zenith
  grad.addColorStop(0.38, '#7a3f66'); // mauve-red mid-sky
  grad.addColorStop(0.6, '#c65a4a'); // burnt-red band
  grad.addColorStop(0.8, '#ff7a2e'); // fierce orange horizon
  grad.addColorStop(1, '#ffb347'); // gold at the sea line
  g.fillStyle = grad;
  g.fillRect(0, 0, 4, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Soft radial glow that hugs the sun disc — drawn by code, no image file. */
function sunGlowTexture() {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 256;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(128, 128, 0, 128, 128, 128);
  grad.addColorStop(0, 'rgba(255, 236, 180, 0.95)');
  grad.addColorStop(0.25, 'rgba(255, 178, 92, 0.55)');
  grad.addColorStop(0.6, 'rgba(255, 140, 70, 0.18)');
  grad.addColorStop(1, 'rgba(255, 140, 70, 0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** A gauge dial face: cream, dark rim, 9 ticks over the needle's 270° sweep,
 *  and the unit label at the bottom. Drawn by code, no image file. */
function gaugeFaceTexture(label) {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = '#f5f2e6';
  g.fillRect(0, 0, 128, 128);
  g.strokeStyle = '#20242e';
  g.lineWidth = 6;
  g.beginPath(); g.arc(64, 64, 60, 0, Math.PI * 2); g.stroke();
  // Ticks: 270° sweep from 7:30 (135°) to 4:30 (45°), matching the needle math.
  for (let i = 0; i <= 8; i += 1) {
    const a = ((135 + i * 33.75) * Math.PI) / 180;
    const major = i % 2 === 0;
    const r1 = 52, r0 = major ? 40 : 46;
    g.strokeStyle = '#20242e';
    g.lineWidth = major ? 4 : 2;
    g.beginPath();
    g.moveTo(64 + Math.cos(a) * r0, 64 + Math.sin(a) * r0);
    g.lineTo(64 + Math.cos(a) * r1, 64 + Math.sin(a) * r1);
    g.stroke();
  }
  g.fillStyle = '#20242e';
  g.font = 'bold 19px sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(label, 64, 92);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createRenderer(canvas, seed) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  // v3.2 realism: filmic grade — ACES compresses the blown-out dusk highlights
  // and lifts the shadows toward a photographic golden hour instead of flat game colours.
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;

  const scene = new THREE.Scene();
  // v3.3 realism (Gemini fix): exponential dusk fog, warm orange — distant islands
  // grade into haze instead of cutting off black. Density 0.0005, NOT the doc's
  // 0.0018: at 0.0018 everything past 1 km is 96% fog and the 2.4-3.2 km islands
  // vanish; 0.0005 gives ~22% at 1 km, ~89% at 3 km — the gradient the doc wants.
  // v3.4: density 0.0005 -> 0.00018 — 0.0005 still bleached the distant volcano
  // pale pink in the cockpit shot; 0.00018 gives ~3% at 1 km, ~25% at 3 km, so
  // the volcano keeps its dark cone while the sea horizon still hazes.
  scene.fog = new THREE.FogExp2(0xdfa07a, 0.00018);

  const camera = new THREE.PerspectiveCamera(62, 1, 0.5, 12000);
  camera.position.set(-1520, 60, 1030);

  // Sky dome: big sphere, gradient texture, always centred on the camera.
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(9000, 24, 16),
    new THREE.MeshBasicMaterial({ map: skyTexture(), side: THREE.BackSide, fog: false }),
  );
  scene.add(sky);

  // Sun: warm directional light + a visible disc that sinks with the clock.
  const sunLight = new THREE.DirectionalLight(0xff9a4d, 2.2);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(2048, 2048);
  sunLight.shadow.bias = -0.0005; // v3.3 (Gemini fix): kill acne on long dusk shadows
  sunLight.shadow.camera.left = -260; sunLight.shadow.camera.right = 260;
  sunLight.shadow.camera.top = 260; sunLight.shadow.camera.bottom = -260;
  sunLight.shadow.camera.far = 4000;
  scene.add(sunLight);
  scene.add(sunLight.target);
  // v3.3 (Gemini fix): dimmer purple-orange ambient fill (0x442233) so shadows
  // read rich mauve instead of flat grey; hemisphere trimmed to match.
  scene.add(new THREE.AmbientLight(0x442233, 0.5));
  // Hemisphere fill so the shadow side of the plane and the terrain never go black.
  // Kept at the v3.2 level: the doc only asks to cut the AMBIENT; trimming the
  // hemisphere too pushed the shadow side of the city to near-black (the known
  // v3 failure) in the first v3.3 renders.
  scene.add(new THREE.HemisphereLight(0xa88a9a, 0x55483e, 0.85));
  const sunDisc = new THREE.Mesh(
    new THREE.CircleGeometry(180, 32),
    new THREE.MeshBasicMaterial({ color: PALETTE.sunDisc, fog: false }),
  );
  scene.add(sunDisc);
  // Warm halo around the disc so the low sun feels like it is burning, not pasted on.
  const sunGlow = new THREE.Sprite(new THREE.SpriteMaterial({
    map: sunGlowTexture(), transparent: true, depthWrite: false,
    blending: THREE.AdditiveBlending, fog: false,
  }));
  sunGlow.scale.setScalar(1500);
  scene.add(sunGlow);

  const terrain = buildTerrain(seed);
  terrain.receiveShadow = true;
  scene.add(terrain);
  const sea = buildWater();
  scene.add(sea);

  // Ember Isle volcano: a glowing crater mouth and a smoke plume, so the cone reads
  // as a volcano from the air instead of a brown hill. All seeded, all deterministic.
  const emberSummit = heightAt(MAP.ember.x, MAP.ember.z, seed);
  const crater = new THREE.Mesh(
    new THREE.CircleGeometry(26, 24),
    new THREE.MeshBasicMaterial({ color: PALETTE.craterGlow, fog: false }),
  );
  crater.rotation.x = -Math.PI / 2;
  crater.position.set(MAP.ember.x, emberSummit + 1.5, MAP.ember.z);
  scene.add(crater);
  const craterRim = new THREE.Mesh(
    new THREE.RingGeometry(26, 44, 24),
    new THREE.MeshBasicMaterial({ color: PALETTE.basalt, side: THREE.DoubleSide }),
  );
  craterRim.rotation.x = -Math.PI / 2;
  craterRim.position.set(MAP.ember.x, emberSummit + 1, MAP.ember.z);
  scene.add(craterRim);
  const plume = new THREE.Group();
  plume.name = 'volcano-plume';
  const plumeRng = streamFor(seed, 'plume');
  const puffMat = new THREE.MeshBasicMaterial({ color: 0x8d8a86, transparent: true, opacity: 0.5 });
  for (let i = 0; i < 8; i += 1) {
    const puff = new THREE.Mesh(new THREE.IcosahedronGeometry(13 + plumeRng() * 9, 0), puffMat.clone());
    puff.userData.phase = i * 23;
    puff.userData.jx = (plumeRng() - 0.5) * 22;
    puff.userData.jz = (plumeRng() - 0.5) * 22;
    plume.add(puff);
  }
  plume.userData.summit = emberSummit;
  scene.add(plume);

  // Strips + PAPI.
  const papis = {};
  for (const key of Object.keys(STRIPS)) {
    scene.add(buildStripMesh(key, seed));
    const papi = buildPapi(key);
    papis[key] = papi;
    scene.add(papi);
  }

  // Trees (instanced pines) + rocks.
  const { trees, rocks } = scatterPlacements(seed);
  const trunkGeo = new THREE.CylinderGeometry(0.5, 0.8, 3, 6);
  const trunkMat = new THREE.MeshLambertMaterial({ color: PALETTE.pineTrunk, flatShading: true });
  const coneGeo = new THREE.ConeGeometry(2.6, 9, 7);
  const coneMat = new THREE.MeshLambertMaterial({ color: PALETTE.pine, flatShading: true });
  const trunkMesh = new THREE.InstancedMesh(trunkGeo, trunkMat, trees.length);
  const coneMesh = new THREE.InstancedMesh(coneGeo, coneMat, trees.length);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sv = new THREE.Vector3(), pv = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  trees.forEach((t, i) => {
    q.setFromAxisAngle(up, t.r);
    sv.setScalar(t.s);
    pv.set(t.x, t.y + 1.2 * t.s, t.z);
    m4.compose(pv, q, sv);
    trunkMesh.setMatrixAt(i, m4);
    pv.set(t.x, t.y + (3 + 4.5) * t.s, t.z);
    m4.compose(pv, q, sv);
    coneMesh.setMatrixAt(i, m4);
  });
  trunkMesh.castShadow = true; coneMesh.castShadow = true;
  scene.add(trunkMesh); scene.add(coneMesh);
  const rockGeo = new THREE.DodecahedronGeometry(1.6, 0);
  const rockMat = new THREE.MeshLambertMaterial({ color: PALETTE.rock, flatShading: true });
  const rockMesh = new THREE.InstancedMesh(rockGeo, rockMat, rocks.length);
  rocks.forEach((r, i) => {
    q.setFromAxisAngle(up, r.r);
    sv.setScalar(r.s);
    pv.set(r.x, r.y + 0.4 * r.s, r.z);
    m4.compose(pv, q, sv);
    rockMesh.setMatrixAt(i, m4);
  });
  scene.add(rockMesh);

  // --- Tern City + Gull Town (v3): the war-torn city below ------------------
  // Seeded street grids with lit-window facades, ruined blocks, burning
  // buildings, searchlights and AA guns. Buildings are VISUAL ONLY — crash
  // detection reads heightAt (terrain only), so a plane can pass through a
  // building visually; adding collision would be a gameplay change.
  const cityData = buildCityData(seed);
  const unitBox = new THREE.BoxGeometry(1, 1, 1);
  const byFacade = [[], [], []];
  for (const b of cityData.buildings) byFacade[b.facade].push(b);
  const roofCapMat = new THREE.MeshStandardMaterial({ color: PALETTE.roof, roughness: 0.9, metalness: 0.05, flatShading: true });
  for (let v = 0; v < 3; v += 1) {
    const list = byFacade[v];
    if (!list.length) continue;
    const tex = facadeTextures(v);
    // v3.4-audit: facades were MeshLambertMaterial — lit and shadowed, but with
    // zero specular, so the sun side stayed as flat as the shaded side and the
    // blocks read near-black at dusk. MeshStandardMaterial keeps the same map /
    // emissive windows / colours and adds the specular response to the
    // golden-hour DirectionalLight. (The sea was already Standard in v3.3.)
    const facadeMat = new THREE.MeshStandardMaterial({
      map: tex.map, emissive: 0xffffff, emissiveMap: tex.emissiveMap,
      emissiveIntensity: 0.85, roughness: 0.85, metalness: 0.05, flatShading: true,
    });
    const bodies = new THREE.InstancedMesh(unitBox, facadeMat, list.length);
    const caps = new THREE.InstancedMesh(unitBox, roofCapMat, list.length);
    list.forEach((b, i) => {
      q.setFromAxisAngle(up, 0);
      sv.set(b.w, b.h, b.d);
      pv.set(b.x, b.y + b.h / 2, b.z);
      m4.compose(pv, q, sv);
      bodies.setMatrixAt(i, m4);
      // Roof cap hides the window texture on the top face.
      sv.set(b.w + 0.6, 0.7, b.d + 0.6);
      pv.set(b.x, b.y + b.h + 0.35, b.z);
      m4.compose(pv, q, sv);
      caps.setMatrixAt(i, m4);
    });
    bodies.receiveShadow = true; caps.receiveShadow = true; // v3.3: buildings catch shadows
    scene.add(bodies); scene.add(caps);
  }
  // Rooftop clutter: AC boxes + water-tower tanks.
  const acList = cityData.roofProps.filter((r) => r.kind === 'ac');
  const towerList = cityData.roofProps.filter((r) => r.kind === 'tower');
  if (acList.length) {
    const acMesh = new THREE.InstancedMesh(unitBox,
      new THREE.MeshLambertMaterial({ color: 0x8a8580, flatShading: true }), acList.length);
    acList.forEach((r, i) => {
      q.setFromAxisAngle(up, 0);
      sv.set(2.4 * r.s, 1.1 * r.s, 1.8 * r.s);
      pv.set(r.x, r.y + 0.6 * r.s, r.z);
      m4.compose(pv, q, sv);
      acMesh.setMatrixAt(i, m4);
    });
    scene.add(acMesh);
  }
  if (towerList.length) {
    const tankGeo = new THREE.CylinderGeometry(1.6, 1.6, 2.6, 8);
    const towerMesh = new THREE.InstancedMesh(tankGeo,
      new THREE.MeshLambertMaterial({ color: 0x7a6a55, flatShading: true }), towerList.length);
    towerList.forEach((r, i) => {
      q.setFromAxisAngle(up, 0);
      sv.setScalar(r.s);
      pv.set(r.x, r.y + 2.2 * r.s, r.z);
      m4.compose(pv, q, sv);
      towerMesh.setMatrixAt(i, m4);
    });
    scene.add(towerMesh);
  }
  // Streets: dark instanced slabs along the grid lines, flat zone only.
  const segs = streetSegments(seed);
  if (segs.length) {
    const streetMesh = new THREE.InstancedMesh(unitBox,
      new THREE.MeshLambertMaterial({ color: PALETTE.street, flatShading: true }), segs.length);
    segs.forEach((s, i) => {
      q.setFromAxisAngle(up, s.rot);
      sv.set(14, 0.3, s.len);
      pv.set(s.x, s.y + 0.15, s.z);
      m4.compose(pv, q, sv);
      streetMesh.setMatrixAt(i, m4);
    });
    scene.add(streetMesh);
  }
  // Streetlights: poles + warm lamps.
  if (cityData.streetlights.length) {
    const poleGeo = new THREE.CylinderGeometry(0.12, 0.12, 6, 5);
    const poleMesh = new THREE.InstancedMesh(poleGeo,
      new THREE.MeshLambertMaterial({ color: 0x3a3a3a }), cityData.streetlights.length);
    const lampMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(0.5, 8, 6),
      new THREE.MeshBasicMaterial({ color: 0xffe9a8 }), cityData.streetlights.length);
    cityData.streetlights.forEach((l, i) => {
      q.setFromAxisAngle(up, 0);
      sv.setScalar(1);
      pv.set(l.x, l.y + 3, l.z);
      m4.compose(pv, q, sv);
      poleMesh.setMatrixAt(i, m4);
      pv.set(l.x, l.y + 6.2, l.z);
      m4.compose(pv, q, sv);
      lampMesh.setMatrixAt(i, m4);
    });
    scene.add(poleMesh); scene.add(lampMesh);
  }
  // Rubble cones at ruined buildings.
  if (cityData.rubble.length) {
    const rubbleMesh = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1, 0),
      new THREE.MeshLambertMaterial({ color: PALETTE.rubble, flatShading: true }), cityData.rubble.length);
    cityData.rubble.forEach((r, i) => {
      q.setFromAxisAngle(up, r.s);
      sv.set(r.s, r.s * 0.6, r.s);
      pv.set(r.x, r.y + 0.4 * r.s, r.z);
      m4.compose(pv, q, sv);
      rubbleMesh.setMatrixAt(i, m4);
    });
    scene.add(rubbleMesh);
  }
  // Park trees: the city's green, inside the park blocks.
  const parkTreeList = parkTrees(seed, cityData);
  if (parkTreeList.length) {
    const pTrunk = new THREE.InstancedMesh(trunkGeo, trunkMat, parkTreeList.length);
    const pCone = new THREE.InstancedMesh(coneGeo, coneMat, parkTreeList.length);
    parkTreeList.forEach((t, i) => {
      q.setFromAxisAngle(up, t.r);
      sv.setScalar(t.s);
      pv.set(t.x, t.y + 1.2 * t.s, t.z);
      m4.compose(pv, q, sv);
      pTrunk.setMatrixAt(i, m4);
      pv.set(t.x, t.y + (3 + 4.5) * t.s, t.z);
      m4.compose(pv, q, sv);
      pCone.setMatrixAt(i, m4);
    });
    scene.add(pTrunk); scene.add(pCone);
  }
  // Burning buildings: flickering glow sprites + rising smoke columns.
  const fireGlows = [];
  const fireSmoke = [];
  const smokeGeo = new THREE.IcosahedronGeometry(1, 0);
  // Smoke is backlit at dusk: mid-grey-brown, never near-black, or the columns
  // read as solid towers against the sky.
  const smokeMatBase = new THREE.MeshBasicMaterial({ color: 0x6a625a, transparent: true, opacity: 0.4 });
  for (const f of cityData.fires) {
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({
      map: sunGlowTexture(), color: PALETTE.fireGlow, transparent: true,
      depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
    }));
    glow.position.set(f.x, f.y + 4, f.z);
    scene.add(glow);
    fireGlows.push(glow);
    for (let i = 0; i < 6; i += 1) {
      const puff = new THREE.Mesh(smokeGeo, smokeMatBase.clone());
      puff.userData = { x: f.x, y: f.y, z: f.z, scale: 4.5 * f.scale, phase: f.phase + i * 17, i };
      scene.add(puff);
      fireSmoke.push(puff);
    }
  }
  // Searchlights: lamp + a long additive beam that sweeps the sky.
  const searchlightGroups = [];
  for (const sl of WAR.searchlights) {
    const baseY = heightAt(sl.x, sl.z, seed);
    const grp = new THREE.Group();
    grp.position.set(sl.x, baseY + 2, sl.z);
    const housing = new THREE.Mesh(new THREE.BoxGeometry(3, 2, 3),
      new THREE.MeshLambertMaterial({ color: 0x3a3a3a }));
    housing.position.y = 1;
    grp.add(housing);
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(1, 8, 6),
      new THREE.MeshBasicMaterial({ color: PALETTE.searchlight }));
    lamp.position.y = 2.5;
    grp.add(lamp);
    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(7, 1.5, 900, 8, 1, true),
      new THREE.MeshBasicMaterial({
        color: PALETTE.searchlight, transparent: true, opacity: 0.1,
        blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false,
      }),
    );
    beam.position.y = 450;
    grp.add(beam);
    scene.add(grp);
    searchlightGroups.push(grp);
  }
  // AA gun sites: concrete base + twin barrels, muzzles recorded for tracers.
  const aaSites = [];
  const aaRng = streamFor(seed, 'aa-yaw');
  for (const site of WAR.aaSites) {
    const baseY = heightAt(site.x, site.z, seed);
    const grp = new THREE.Group();
    grp.position.set(site.x, baseY, site.z);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(4, 5, 1.5, 10),
      new THREE.MeshLambertMaterial({ color: 0x6a655e, flatShading: true }));
    base.position.y = 0.75;
    grp.add(base);
    const mount = new THREE.Mesh(new THREE.BoxGeometry(2.4, 1.6, 2.4),
      new THREE.MeshLambertMaterial({ color: 0x4a4640, flatShading: true }));
    mount.position.y = 2.2;
    grp.add(mount);
    const yaw = aaRng() * Math.PI * 2;
    const el = (52 + aaRng() * 10) * (Math.PI / 180);
    const dir = new THREE.Vector3(
      Math.sin(yaw) * Math.cos(el), Math.sin(el), -Math.cos(yaw) * Math.cos(el),
    );
    const barrelGeo = new THREE.CylinderGeometry(0.16, 0.22, 7, 6);
    const barrelMat = new THREE.MeshLambertMaterial({ color: 0x2e2c2a });
    for (const side of [-0.7, 0.7]) {
      const barrel = new THREE.Mesh(barrelGeo, barrelMat);
      const off = new THREE.Vector3(Math.cos(yaw) * side, 0, Math.sin(yaw) * side);
      barrel.position.copy(off).addScaledVector(dir, 3.5).add(new THREE.Vector3(0, 3, 0));
      barrel.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
      grp.add(barrel);
    }
    scene.add(grp);
    const muzzle = new THREE.Vector3(site.x, baseY + 3, site.z).addScaledVector(dir, 7);
    aaSites.push({ x: site.x, y: baseY, z: site.z, muzzle });
  }
  // AA tracers: glowing streaks arcing from each gun toward a seeded aim point
  // near the plane; flak puffs burst there. COSMETIC ONLY — no damage, no rule.
  const aaTracers = [];
  const tracerGeo = new THREE.BoxGeometry(0.5, 0.5, 7);
  const tracerMat = new THREE.MeshBasicMaterial({
    color: PALETTE.tracer, transparent: true, opacity: 0.95,
    blending: THREE.AdditiveBlending, depthWrite: false,
  });
  aaSites.forEach((site, sIdx) => {
    for (let k = 0; k < 5; k += 1) {
      const mesh = new THREE.Mesh(tracerGeo, tracerMat);
      scene.add(mesh);
      aaTracers.push({ mesh, site: sIdx, muzzle: site.muzzle, k });
    }
  });
  const aaFlak = [];
  const flakGeo = new THREE.IcosahedronGeometry(1, 0);
  aaSites.forEach((site, sIdx) => {
    for (let j = 0; j < 2; j += 1) {
      // A burst is a bright flash plus a few small smoke puffs — never a big
      // dark ball, which read as a smudge on the sky in the first renders.
      const flash = new THREE.Sprite(new THREE.SpriteMaterial({
        map: sunGlowTexture(), color: PALETTE.flakFlash, transparent: true,
        depthWrite: false, blending: THREE.AdditiveBlending, fog: false, opacity: 0,
      }));
      flash.visible = false;
      scene.add(flash);
      const puffs = [];
      for (let k = 0; k < 3; k += 1) {
        // v3.4-final: warm light-grey smoke, never dark brown — three overlapping
        // puffs at 0x5a534b stacked into a solid dark ball that read as a floating
        // rock in the landing shot (a site-3 burst at screen ~580,110). The flash
        // stays the bright signal; the smoke now reads as dusk-lit smoke.
        const puff = new THREE.Mesh(flakGeo, new THREE.MeshBasicMaterial({
          color: 0x8f7d6b, transparent: true, opacity: 0,
        }));
        puff.visible = false;
        puff.userData.ox = (hash01(sIdx * 7 + j, k * 13) - 0.5) * 10;
        puff.userData.oz = (hash01(sIdx * 11 + j, k * 17) - 0.5) * 10;
        scene.add(puff);
        puffs.push(puff);
      }
      aaFlak.push({ flash, puffs, site: sIdx, j });
    }
  });
  // Distant blast glow on the horizon + its slow smoke column.
  const explosionGlow = new THREE.Sprite(new THREE.SpriteMaterial({
    map: sunGlowTexture(), color: PALETTE.explosionGlow, transparent: true,
    depthWrite: false, blending: THREE.AdditiveBlending, fog: false, opacity: 0.3,
  }));
  explosionGlow.position.set(WAR.explosionGlow.x, WAR.explosionGlow.y, WAR.explosionGlow.z);
  scene.add(explosionGlow);
  const explosionSmoke = [];
  for (let i = 0; i < 3; i += 1) {
    const puff = new THREE.Mesh(smokeGeo, smokeMatBase.clone());
    puff.userData = { x: WAR.explosionGlow.x, y: 20, z: WAR.explosionGlow.z, scale: 8, phase: i * 29, i };
    scene.add(puff);
    explosionSmoke.push(puff);
  }
  /** Seeded aim point near the plane: changes every 3 s of sim time, always
   *  reproducible from the clock alone — the flak feels aimed, never hits.
   *  Biased ahead of and above the plane, so bursts read in front of the nose
   *  instead of smudging the chase camera. */
  function aaAim(siteIdx, time, plane) {
    const idx = Math.floor(time / 3);
    const r = mulberry32((seed * 7919 + idx * 131 + siteIdx * 17 + 12345) >>> 0);
    const fx = Math.sin(plane.heading), fz = -Math.cos(plane.heading);
    return {
      x: plane.pos.x + fx * 60 + (r() - 0.5) * 160,
      y: plane.pos.y + 25 + r() * 45,
      z: plane.pos.z + fz * 60 + (r() - 0.5) * 160,
    };
  }

  // Home strip buildings: hangar, control hut, lighthouse on the point.
  const home = STRIPS.tern;
  const homeElev = stripElevation('tern');
  const hutMat = new THREE.MeshLambertMaterial({ color: 0xf5efe0, flatShading: true });
  const roofMat = new THREE.MeshLambertMaterial({ color: 0xc65a4a, flatShading: true });
  const hangar = new THREE.Group();
  const hangarBody = new THREE.Mesh(new THREE.BoxGeometry(26, 9, 16), hutMat);
  hangarBody.position.y = 4.5;
  hangar.add(hangarBody);
  const hangarRoof = new THREE.Mesh(new THREE.CylinderGeometry(8, 8, 26, 12, 1, false, 0, Math.PI), roofMat);
  hangarRoof.rotation.z = Math.PI / 2;
  hangarRoof.rotation.y = Math.PI / 2;
  hangarRoof.position.y = 9;
  hangar.add(hangarRoof);
  hangar.position.set(home.x + 40, homeElev, home.z + 34);
  scene.add(hangar);
  const hut = new THREE.Mesh(new THREE.BoxGeometry(7, 4, 6), hutMat);
  hut.position.set(home.x - 30, homeElev + 2, home.z - 30);
  scene.add(hut);
  const lightMat = new THREE.MeshLambertMaterial({ color: 0xf5f2e6, flatShading: true });
  const lightTower = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 3.2, 22, 10), lightMat);
  const lx = home.x - 420, lz = home.z - 260;
  lightTower.position.set(lx, heightAt(lx, lz, seed) + 11, lz);
  scene.add(lightTower);
  const lamp = new THREE.Mesh(
    new THREE.SphereGeometry(2.4, 10, 10),
    new THREE.MeshBasicMaterial({ color: 0xffe9a8 }),
  );
  lamp.position.set(lx, heightAt(lx, lz, seed) + 23, lz);
  scene.add(lamp);

  // Target gates: amber torus hoops with a beacon column on the next one.
  const ringGroup = new THREE.Group();
  ringGroup.name = 'rings';
  const ringMeshes = RINGS.map((r, i) => {
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(RING_RADIUS, 0.9, 10, 40),
      new THREE.MeshBasicMaterial({ color: PALETTE.ring }),
    );
    ring.position.set(r.x, r.y, r.z);
    // Halo: a fat, faint, additive torus around the hoop so the next ring glows
    // against the sky instead of reading as a thin wire.
    const halo = new THREE.Mesh(
      new THREE.TorusGeometry(RING_RADIUS, 2.6, 8, 40),
      new THREE.MeshBasicMaterial({
        color: PALETTE.ringGlow, transparent: true, opacity: 0.3,
        blending: THREE.AdditiveBlending, depthWrite: false,
      }),
    );
    ring.add(halo);
    // Face the ring toward the previous point of the course.
    const prev = i === 0 ? { x: home.x, z: home.z } : RINGS[i - 1];
    ring.lookAt(prev.x, r.y, prev.z);
    ring.userData.index = i;
    ringGroup.add(ring);
    return ring;
  });
  // v3.6: wider + brighter, so the next gate's beacon reads at thumbnail size
  // in the cover (280 m out) as well as in the rings shot — a 4.4 m column at
  // 0.22 was a hairline at cover distance.
  const beacon = new THREE.Mesh(
    new THREE.CylinderGeometry(3.2, 3.2, 260, 8, 1, true),
    new THREE.MeshBasicMaterial({ color: PALETTE.ring, transparent: true, opacity: 0.32, side: THREE.DoubleSide, depthWrite: false }),
  );
  ringGroup.add(beacon);
  scene.add(ringGroup);

  // Clouds: lit volumes, not flat cutouts — Lambert so the sun warms one side
  // and shades the other (v3.2 realism; MeshBasic read as painted cardboard).
  const clouds = [];
  const cloudRng = streamFor(seed, 'clouds');
  // v3.3 (Gemini fix): Standard material, orange-cream, so clouds catch the low
  // sun from below-side instead of glowing uniformly.
  // v3.4-polish: + dusk emissive — the Standard shading left the camera-facing
  // sides near-black, so clouds read as floating rocks against the pink sky.
  const cloudMat = new THREE.MeshStandardMaterial({ color: 0xf2cfb3, roughness: 0.9, transparent: true, opacity: 0.9, emissive: 0xff9a5e, emissiveIntensity: 0.45 });
  const cloudMatPink = new THREE.MeshStandardMaterial({ color: 0xe29b7a, roughness: 0.9, transparent: true, opacity: 0.85, emissive: 0xff7a55, emissiveIntensity: 0.45 });
  for (let i = 0; i < 10; i += 1) {
    const cloud = new THREE.Group();
    const blobs = 3 + Math.floor(cloudRng() * 3);
    for (let b = 0; b < blobs; b += 1) {
      const s = 18 + cloudRng() * 26;
      const blob = new THREE.Mesh(new THREE.IcosahedronGeometry(s, 0), i % 2 ? cloudMatPink : cloudMat);
      blob.position.set((cloudRng() - 0.5) * 70, (cloudRng() - 0.5) * 10, (cloudRng() - 0.5) * 30);
      blob.scale.y = 0.45;
      cloud.add(blob);
    }
    cloud.position.set((cloudRng() - 0.5) * 5600, 260 + cloudRng() * 160, (cloudRng() - 0.5) * 5600);
    cloud.userData.drift = 1.5 + cloudRng() * 2;
    clouds.push(cloud);
    scene.add(cloud);
  }

  // Gulls: six white "V" birds circling the home strip.
  const gulls = [];
  const gullMat = new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide });
  for (let i = 0; i < 6; i += 1) {
    const gull = new THREE.Group();
    for (const side of [-1, 1]) {
      const wing = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 0.7), gullMat);
      wing.position.x = side * 1.2;
      wing.rotation.z = side * 0.35;
      gull.add(wing);
    }
    gull.userData.phase = (i / 6) * Math.PI * 2;
    gulls.push(gull);
    scene.add(gull);
  }

  // Windsocks at each strip.
  const windsocks = [];
  for (const key of Object.keys(STRIPS)) {
    const s = STRIPS[key];
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 7, 6),
      new THREE.MeshLambertMaterial({ color: 0xdddddd }));
    const px = s.x + 22, pz = s.z + 22;
    pole.position.set(px, stripElevation(key) + 3.5, pz);
    scene.add(pole);
    const sock = new THREE.Mesh(new THREE.ConeGeometry(0.9, 3.2, 8),
      new THREE.MeshLambertMaterial({ color: 0xff8c42 }));
    sock.rotation.z = Math.PI / 2;
    sock.position.set(px + 1.8, stripElevation(key) + 6.6, pz);
    scene.add(sock);
    windsocks.push(sock);
  }

  const aircraft = buildAircraft();
  aircraft.group.castShadow = true;
  scene.add(aircraft.group);

  // Cockpit panel: three round gauges on a dark panel, needles as thin boxes.
  // The panel faces the pilot (its +z side points backward, toward the seat).
  // Arm's-length size: ~1.1 m wide, so it reads without swallowing the view.
  const panel = new THREE.Group();
  const panelBoard = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.45, 0.08),
    new THREE.MeshLambertMaterial({ color: 0x1c1f26 }));
  panel.add(panelBoard);
  const gaugeFaces = [];
  const needleMat = new THREE.MeshBasicMaterial({ color: 0xff5a4e });
  const gaugeLabels = ['KT', 'FT', 'HDG'];
  for (let i = 0; i < 3; i += 1) {
    const face = new THREE.Mesh(new THREE.CircleGeometry(0.15, 24),
      new THREE.MeshBasicMaterial({ map: gaugeFaceTexture(gaugeLabels[i]) }));
    face.position.set(-0.38 + i * 0.38, 0, 0.05);
    panel.add(face);
    const needle = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.12, 0.015), needleMat);
    needle.position.set(-0.38 + i * 0.38, 0.03, 0.06);
    needle.geometry.translate(0, 0.05, 0);
    panel.add(needle);
    gaugeFaces.push(needle);
  }
  panel.visible = false;
  // The panel rides with the aircraft (a child of the group): local (0, 0.35, -1.9)
  // is 0.9 m ahead of the pilot seat and 0.35 m below it. No rotation: as a child
  // its +z already faces the pilot.
  panel.position.set(0, 0.35, -1.9);
  aircraft.group.add(panel);

  // Chase camera state (spring-damped follow).
  const chase = {
    pos: new THREE.Vector3(-1520, 60, 1030),
    look: new THREE.Vector3(0, 30, 0),
    dist: 17, height: 4.5, lookDx: 0, lookDy: 0, fov: 62,
  };
  let cameraMode = 'chase';
  let fade = 0;

  function resize(w, h) {
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }

  function updateSun(sunDeg, time, planePos) {
    const rad = (sunDeg * Math.PI) / 180;
    const az = (285 * Math.PI) / 180; // sun low in the west
    const dir = new THREE.Vector3(Math.cos(rad) * Math.sin(az), Math.sin(rad), -Math.cos(rad) * Math.cos(az));
    // v3.2 realism: the shadow camera follows the plane, so real shadows exist
    // wherever the plane flies — in v3.1 the shadow box sat at the map origin
    // and the plane flew out of it within seconds of takeoff.
    const ax = planePos ? planePos.x : 0, ay = planePos ? planePos.y : 0, az2 = planePos ? planePos.z : 0;
    sunLight.position.set(ax + dir.x * 1200, ay + dir.y * 1200, az2 + dir.z * 1200);
    sunLight.target.position.set(ax, ay, az2);
    const warmth = clamp(1 - sunDeg / 14, 0, 1);
    sunLight.color.setHSL(0.08 - warmth * 0.03, 0.75, 0.62 - warmth * 0.08);
    sunLight.intensity = 2.4 - warmth * 0.9;
    sunDisc.position.copy(dir).multiplyScalar(8200);
    sunDisc.lookAt(camera.position);
    const scale = 1 + warmth * 0.25;
    sunDisc.scale.setScalar(scale);
    sunGlow.position.copy(dir).multiplyScalar(8100);
    sunGlow.scale.setScalar(1500 + warmth * 600);
    sunGlow.material.opacity = 0.85;
    // At dusk the whole dome reddens — the sky itself joins the sunset.
    // v3 war dusk: stronger, bloodier — the dome darkens as the sun dies.
    sky.material.color.setHSL(0.06, 0.5 * warmth, 1 - 0.2 * warmth);
    scene.fog.color.setHSL(0.05, 0.6, 0.62 - warmth * 0.16);
  }

  function updatePapi(papi, plane) {
    const th = papi.userData.threshold;
    const dx = plane.pos.x - th.x, dz = plane.pos.z - th.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 20 || dist > 3000) return;
    const elev = plane.pos.y - th.elev;
    const angle = Math.atan2(elev, dist); // glideslope angle
    // 3-degree glideslope: above it the outer lights go white, below it red.
    const above = angle > (3.0 * Math.PI) / 180;
    const farAbove = angle > (3.6 * Math.PI) / 180;
    const lights = papi.userData.lights;
    const states = farAbove ? [1, 1, 1, 1] : above ? [1, 1, 0, 0] : [0, 0, 0, 0];
    // 2 red / 2 white on slope; 3 white / 1 red slightly high; 4 white way high.
    const onSlope = !above && angle > (2.4 * Math.PI) / 180;
    const finalStates = onSlope ? [1, 1, 0, 0] : states;
    lights.forEach((light, i) => {
      light.material.color.setHex(finalStates[i] ? 0xffffff : 0xff2a1e);
    });
  }

  function draw(game, screen, opts = {}) {
    const p = game.plane;
    const { frac, sunDeg } = opts.daylightState;
    updateSun(sunDeg, game.time, p.pos);
    poseAircraft(aircraft, { ...p, damage: game.damage, cockpit: cameraMode === 'cockpit' }, game.time);
    // The aircraft stays visible in cockpit mode: the nose, prop and wing are the
    // cockpit view. (The fuselage is FrontSide, so the cabin walls are invisible
    // from the seat inside them.)

    // Rings: passed rings dim, the next one pulses, beacon marks it.
    ringMeshes.forEach((ring, i) => {
      const r = game.rings[i];
      if (!r) return;
      if (r.passed) {
        ring.material.color.setHex(0x7ee787);
        ring.scale.setScalar(1);
      } else if (i === game.nextRing && game.missionId === 1) {
        const pulse = 1 + 0.12 * Math.sin(game.time * 5);
        ring.scale.setScalar(pulse);
        ring.material.color.setHex(PALETTE.ring);
        beacon.position.set(r.x, r.y + 130, r.z);
        beacon.visible = true;
      } else {
        ring.material.color.setHex(0x8a6a3a);
        ring.scale.setScalar(1);
      }
      // The halo follows the hoop's colour (amber next, green passed, dim future).
      ring.children[0].material.color.copy(ring.material.color);
    });
    if (game.missionId !== 1 || game.nextRing >= game.rings.length) beacon.visible = false;

    // Clouds drift; gulls circle the home strip.
    clouds.forEach((cloud) => {
      cloud.position.x += cloud.userData.drift * 0.016;
      if (cloud.position.x > 3000) cloud.position.x = -3000;
    });
    gulls.forEach((gull) => {
      const a = game.time * 0.25 + gull.userData.phase;
      gull.position.set(home.x + Math.cos(a) * 90, homeElev + 55 + Math.sin(game.time * 0.8 + gull.userData.phase) * 4, home.z + Math.sin(a) * 90);
      gull.rotation.y = -a;
      gull.rotation.z = 0.15 * Math.sin(game.time * 2 + gull.userData.phase);
    });
    windsocks.forEach((sock, i) => {
      sock.rotation.y = -Math.atan2(game.windX, game.windZ) + i * 0.1;
    });

    // Volcano smoke: puffs rise, drift downwind and fade, looping on game.time —
    // deterministic, so the shot frames are reproducible.
    plume.children.forEach((puff) => {
      const rise = (game.time * 4 + puff.userData.phase) % 110;
      const fade = 1 - rise / 110;
      puff.position.set(
        MAP.ember.x + puff.userData.jx + rise * 0.35,
        plume.userData.summit + 10 + rise,
        MAP.ember.z + puff.userData.jz + rise * 0.12,
      );
      puff.scale.setScalar(1 + rise / 55);
      puff.material.opacity = 0.5 * fade;
    });

    // --- War city, all driven by game.time (deterministic, cosmetic only) ----
    // Burning buildings: smoke columns rise and fade; glows flicker.
    // Columns lean downwind and stay short, so they read as smoke, not towers.
    fireSmoke.forEach((puff) => {
      const rise = (game.time * 5 + puff.userData.phase) % 60;
      const fade = 1 - rise / 60;
      puff.position.set(
        puff.userData.x + rise * 0.45,
        puff.userData.y + rise,
        puff.userData.z + rise * 0.15,
      );
      puff.scale.setScalar(puff.userData.scale * (1 + rise / 40));
      puff.material.opacity = 0.4 * fade;
    });
    fireGlows.forEach((glow, i) => {
      const f = cityData.fires[i];
      const flick = 0.75 + 0.25 * Math.sin(game.time * 7 + f.phase);
      glow.material.opacity = 0.55 * flick;
      glow.scale.setScalar(26 * f.scale * flick);
    });
    // Searchlights sweep the sky.
    searchlightGroups.forEach((grp, i) => {
      const sl = WAR.searchlights[i];
      grp.rotation.z = 0.45 * Math.sin(game.time * 0.22 + sl.phase);
      grp.rotation.x = 0.35 * Math.cos(game.time * 0.17 + sl.phase * 1.3);
    });
    // AA fire: tracer streaks arc from each gun toward a seeded aim point near
    // the plane, and flak puffs burst there. Never damage, never a rule.
    aaTracers.forEach((tr) => {
      const cycle = 2.2;
      const u = ((game.time / cycle) + tr.k / 5) % 1;
      const aim = aaAim(tr.site, game.time, p);
      const px = tr.muzzle.x + (aim.x - tr.muzzle.x) * u;
      const py = tr.muzzle.y + (aim.y - tr.muzzle.y) * u + Math.sin(u * Math.PI) * 40;
      const pz = tr.muzzle.z + (aim.z - tr.muzzle.z) * u;
      tr.mesh.position.set(px, py, pz);
      tr.mesh.lookAt(aim.x, aim.y, aim.z);
      tr.mesh.visible = u < 0.96;
    });
    aaFlak.forEach((fl) => {
      const cycle = 3.4;
      const u = ((game.time / cycle) + fl.j / 2) % 1;
      const life = 1.6 / cycle; // fraction of the cycle the burst lives
      if (u < life) {
        const v = u / life;
        const aim = aaAim(fl.site, game.time, p);
        // Bright flash first, then small drifting smoke puffs.
        fl.flash.position.set(aim.x, aim.y, aim.z);
        fl.flash.scale.setScalar(40 + v * 30);
        fl.flash.material.opacity = v < 0.25 ? 0.9 * (1 - v / 0.25) : 0;
        fl.flash.visible = v < 0.25;
        fl.puffs.forEach((puff) => {
          puff.position.set(aim.x + puff.userData.ox, aim.y + v * 8, aim.z + puff.userData.oz);
          puff.scale.setScalar(2 + v * 4);
          puff.material.opacity = 0.3 * (1 - v);
          puff.visible = true;
        });
      } else {
        fl.flash.visible = false;
        fl.puffs.forEach((puff) => { puff.visible = false; });
      }
    });
    // Distant blast glow on the horizon, slow pulsing, with its smoke column.
    const blast = 0.3 + 0.25 * Math.max(0, Math.sin(game.time * 0.35)) ** 2;
    explosionGlow.material.opacity = blast;
    explosionGlow.scale.setScalar(420 + 80 * Math.sin(game.time * 0.35));
    explosionSmoke.forEach((puff) => {
      const rise = (game.time * 2 + puff.userData.phase) % 120;
      const fade = 1 - rise / 120;
      puff.position.set(
        puff.userData.x + rise * 0.2,
        puff.userData.y + rise,
        puff.userData.z + rise * 0.08,
      );
      puff.scale.setScalar(puff.userData.scale * (1 + rise / 60));
      puff.material.opacity = 0.35 * fade;
    });

    // PAPI for the strip being approached.
    for (const key of Object.keys(papis)) updatePapi(papis[key], p);

    // --- Cameras -----------------------------------------------------------
    const look = opts.look || { dx: 0, dy: 0, wheel: 0 };
    chase.lookDx = lerp(chase.lookDx, clamp(look.dx * 0.004, -0.6, 0.6), 0.2);
    chase.lookDy = lerp(chase.lookDy, clamp(-look.dy * 0.004, -0.3, 0.3), 0.2);
    if (look.wheel) chase.dist = clamp(chase.dist + look.wheel * 0.01, 10, 22);
    if (opts.cameraMode) cameraMode = opts.cameraMode;

    const fwd = new THREE.Vector3(Math.sin(p.heading) * Math.cos(p.pitch), Math.sin(p.pitch), -Math.cos(p.heading) * Math.cos(p.pitch));
    const right = new THREE.Vector3(Math.cos(p.heading), 0, Math.sin(p.heading));
    const upV = new THREE.Vector3(0, 1, 0);

    if (cameraMode === 'cockpit') {
      const seat = new THREE.Vector3(p.pos.x, p.pos.y, p.pos.z)
        .addScaledVector(fwd, 1.0).addScaledVector(upV, 0.7);
      camera.position.copy(seat);
      const target = new THREE.Vector3(p.pos.x, p.pos.y, p.pos.z)
        .addScaledVector(fwd, 60).addScaledVector(upV, 0.5);
      camera.up.set(0, 1, 0);
      camera.lookAt(target);
      camera.fov = 68;
      camera.updateProjectionMatrix();
      // Panel rides with the aircraft (a child of the group); just show it.
      panel.visible = true;
      const speedKt = p.speed / 0.514444;
      gaugeFaces[0].rotation.z = -((clamp(speedKt, 0, 160) / 160) * Math.PI * 1.5 - Math.PI * 0.75);
      gaugeFaces[1].rotation.z = -((clamp(p.pos.y / 0.3048, 0, 2000) / 2000) * Math.PI * 1.5 - Math.PI * 0.75);
      gaugeFaces[2].rotation.z = -p.heading;
    } else {
      panel.visible = false;
      const speedKt = p.speed / 0.514444;
      const wantDist = chase.dist;
      const want = new THREE.Vector3(p.pos.x, p.pos.y, p.pos.z)
        .addScaledVector(fwd, -wantDist).addScaledVector(upV, chase.height)
        .addScaledVector(right, chase.lookDx * 6);
      // Camera floor: never clip a hill.
      const floor = heightAt(want.x, want.z, game.seed) + 2;
      want.y = Math.max(want.y, floor);
      const lookTarget = new THREE.Vector3(p.pos.x, p.pos.y, p.pos.z)
        .addScaledVector(fwd, 30).addScaledVector(upV, 1 + chase.lookDy * 8);
      if (opts.snap) {
        // Screenshot staging: jump straight behind the plane, no spring travel.
        chase.pos.copy(want);
        chase.look.copy(lookTarget);
      } else {
        chase.pos.lerp(want, 1 - Math.pow(0.001, 0.016)); // spring-damped follow
        chase.look.lerp(lookTarget, 1 - Math.pow(0.0005, 0.016));
      }
      camera.position.copy(chase.pos);
      camera.up.set(Math.sin(p.roll * 0.35), Math.cos(p.roll * 0.35), 0);
      camera.lookAt(chase.look);
      const wantFov = 62 + clamp((speedKt - 60) / 90, 0, 1) * 12;
      camera.fov = lerp(camera.fov, wantFov, 0.05);
      camera.updateProjectionMatrix();
    }

    // Fade dip on screen changes (never a hard cut).
    if (opts.fade) fade = Math.min(1, fade + 0.05);
    else fade = Math.max(0, fade - 0.05);
    sky.position.copy(camera.position);
    renderer.render(scene, camera);
    return fade;
  }

  return {
    draw, resize, cameraMode: () => cameraMode,
    setCameraMode(m) { cameraMode = m; },
    renderer, scene, camera,
  };
}
