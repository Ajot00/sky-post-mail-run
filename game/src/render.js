// The THREE scene: sky dome, sun, sea, terrain, strips, PAPI, rings, trees, rocks,
// clouds, gulls, lighthouse. Chase + cockpit cameras, hand-written — no OrbitControls.
// Presentation only: no rules here, the world decides and this shows.
import THREE from './three-shim.js';
import { PALETTE, RING_RADIUS, STRIPS, RINGS, MAP } from './config.js';
import {
  buildTerrain, buildWater, buildStripMesh, buildPapi, scatterPlacements,
  heightAt, stripElevation,
} from './terrain.js';
import { buildAircraft, poseAircraft } from './aircraft.js';
import { clamp, lerp, streamFor } from './random.js';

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
  grad.addColorStop(0, '#4f6aa8'); // deep blue-violet zenith
  grad.addColorStop(0.42, '#8d7ba6'); // mauve mid-sky
  grad.addColorStop(0.62, '#e08a7a'); // rose band
  grad.addColorStop(0.8, '#ff9e5e'); // orange horizon
  grad.addColorStop(1, '#ffd27a'); // gold at the sea line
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

  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0xf2b98a, 1000, 6000);

  const camera = new THREE.PerspectiveCamera(62, 1, 0.5, 12000);
  camera.position.set(-1520, 60, 1030);

  // Sky dome: big sphere, gradient texture, always centred on the camera.
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(9000, 24, 16),
    new THREE.MeshBasicMaterial({ map: skyTexture(), side: THREE.BackSide, fog: false }),
  );
  scene.add(sky);

  // Sun: warm directional light + a visible disc that sinks with the clock.
  const sunLight = new THREE.DirectionalLight(0xffc07a, 2.4);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(2048, 2048);
  sunLight.shadow.camera.left = -260; sunLight.shadow.camera.right = 260;
  sunLight.shadow.camera.top = 260; sunLight.shadow.camera.bottom = -260;
  sunLight.shadow.camera.far = 4000;
  scene.add(sunLight);
  scene.add(sunLight.target);
  scene.add(new THREE.AmbientLight(0x8fa3c7, 0.55));
  // Hemisphere fill so the shadow side of the plane and the terrain never go black.
  scene.add(new THREE.HemisphereLight(0xbcd0ea, 0x5a7a4a, 0.85));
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

  // Mail rings: amber torus hoops with a beacon column on the next one.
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
  const beacon = new THREE.Mesh(
    new THREE.CylinderGeometry(2.2, 2.2, 260, 8, 1, true),
    new THREE.MeshBasicMaterial({ color: PALETTE.ring, transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false }),
  );
  ringGroup.add(beacon);
  scene.add(ringGroup);

  // Clouds: flat-shaded icosahedron blobs drifting slowly.
  const clouds = [];
  const cloudRng = streamFor(seed, 'clouds');
  const cloudMat = new THREE.MeshBasicMaterial({ color: 0xffe9d6, transparent: true, opacity: 0.9 });
  const cloudMatPink = new THREE.MeshBasicMaterial({ color: PALETTE.cloudPink, transparent: true, opacity: 0.85 });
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

  function updateSun(sunDeg, time) {
    const rad = (sunDeg * Math.PI) / 180;
    const az = (285 * Math.PI) / 180; // sun low in the west
    const dir = new THREE.Vector3(Math.cos(rad) * Math.sin(az), Math.sin(rad), -Math.cos(rad) * Math.cos(az));
    sunLight.position.copy(dir).multiplyScalar(1200);
    sunLight.target.position.set(0, 0, 0);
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
    sky.material.color.setHSL(0.08, 0.35 * warmth, 1 - 0.12 * warmth);
    scene.fog.color.setHSL(0.07, 0.55, 0.72 - warmth * 0.12);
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
    updateSun(sunDeg, game.time);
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
