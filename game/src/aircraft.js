// EMBER-7, the fighter jet: built from three.js primitives only — white
// fuselage, swept low wing, twin canted fins, afterburner glow, one coral
// accent on the wingtips (a nod to the old mail livery). No model files, no
// textures except one tiny canvas texture for the tail registration, drawn by code.
// Same scale / pivot / bounding as the old WREN-7, so flight physics, collisions,
// camera framing and all four shot stagings stay valid.
import THREE from './three-shim.js';
import { PALETTE } from './config.js';

function registrationTexture() {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = '#23272e';
  g.fillRect(0, 0, 256, 64);
  g.fillStyle = '#f3e6c8';
  g.font = 'bold 40px sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText('EMBER-07', 128, 34);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Returns { group, prop, disc, gear, smoke, shell, flame } — presentation only, no rules.
 *  prop is kept as an empty group (no propeller on a jet) so poseAircraft's
 *  signature stays intact; disc is the afterburner glow, flame the burner cone. */
export function buildAircraft() {
  const group = new THREE.Group();
  group.name = 'ember-7';
  // v3.4-white: white livery (0xf2f4f6 — reads white, a touch off pure so the
  // flat-shaded facets still shade). Standard material, roughness 0.4 /
  // metalness 0.2 — the fuselage catches warm edge highlights from the low
  // sun (rim light), same as v3.3.
  const white = new THREE.MeshStandardMaterial({ color: 0xf2f4f6, roughness: 0.4, metalness: 0.2, flatShading: true });
  const dark = new THREE.MeshStandardMaterial({ color: 0x23272e, roughness: 0.4, metalness: 0.2, flatShading: true });
  const coral = new THREE.MeshStandardMaterial({ color: PALETTE.planeCoral, roughness: 0.4, metalness: 0.2, flatShading: true });
  const glass = new THREE.MeshStandardMaterial({ color: 0x10151c, roughness: 0.15, metalness: 0.6, flatShading: true });

  // Fuselage: slim cylinder + long sharp nose. Nose points -Z (the flight forward).
  // These parts form the cabin shell: in cockpit mode the camera sits inside
  // them, so they are hidden there (their inner faces would block the view).
  const shell = new THREE.Group();
  const fus = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.45, 5.6, 10), white);
  fus.rotation.x = Math.PI / 2;
  fus.position.z = 0.4;
  shell.add(fus);
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.62, 2.3, 10, 1, true), white);
  nose.rotation.x = -Math.PI / 2;
  nose.position.z = -3.35;
  shell.add(nose);
  // Canopy bubble: dark glass, kept clear of the cockpit panel at z -1.9.
  const canopy = new THREE.Mesh(new THREE.SphereGeometry(0.55, 10, 8), glass);
  canopy.scale.set(1, 0.75, 1.4);
  canopy.position.set(0, 0.55, -1.0);
  shell.add(canopy);
  group.add(shell);

  // Swept low wing: one panel per side, tips swept aft. Span ~9.8, same class
  // as the old 11 m high wing, so the silhouette and the shot framing hold.
  for (const sx of [-1, 1]) {
    const wing = new THREE.Mesh(new THREE.BoxGeometry(5.0, 0.22, 1.7), white);
    wing.position.set(sx * 2.7, -0.15, 0.35);
    wing.rotation.y = -sx * 0.5;
    group.add(wing);
    // Coral wingtip cap: the wing's outline reads at a glance, even at thumbnail
    // size — the single coral accent kept from the mail livery.
    const cap = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.24, 1.5), coral);
    cap.position.set(sx * 4.9, -0.15, 1.45);
    cap.rotation.y = -sx * 0.5;
    group.add(cap);
  }
  // Navigation lights: red port, green starboard, white tail — they glow at dusk.
  const navLights = new THREE.Group();
  const navMat = (color) => new THREE.MeshBasicMaterial({ color });
  const port = new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 8), navMat(0xff2a1e));
  port.position.set(-4.9, -0.15, 1.55);
  const starboard = new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 8), navMat(0x2aff66));
  starboard.position.set(4.9, -0.15, 1.55);
  const tail = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 8), navMat(0xfff2c8));
  tail.position.set(0, 0.55, 3.65);
  navLights.add(port, starboard, tail);
  group.add(navLights);
  // Twin tail: canted vertical fins + swept horizontal stabilators.
  for (const sx of [-1, 1]) {
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.8, 1.3), white);
    fin.position.set(sx * 0.55, 1.05, 3.0);
    fin.rotation.z = -sx * 0.12;
    group.add(fin);
    const stab = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.16, 1.0), white);
    stab.position.set(sx * 1.35, 0.35, 3.1);
    stab.rotation.y = -sx * 0.45;
    group.add(stab);
  }
  const reg = new THREE.Mesh(
    new THREE.PlaneGeometry(1.5, 0.38),
    new THREE.MeshBasicMaterial({ map: registrationTexture() }),
  );
  reg.position.set(0.64, 1.1, 3.0);
  reg.rotation.y = Math.PI / 2;
  group.add(reg);

  // Afterburner: nozzle + flame cone + glow disc at the tail (z +3.6..+5.0).
  const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.5, 0.7, 10), dark);
  nozzle.rotation.x = Math.PI / 2;
  nozzle.position.set(0, 0, 3.6);
  group.add(nozzle);
  const flameMat = new THREE.MeshBasicMaterial({
    color: 0xff9a2a, transparent: true, opacity: 0.85,
    blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
  });
  const flame = new THREE.Mesh(new THREE.ConeGeometry(0.42, 1.4, 10, 1, true), flameMat);
  flame.rotation.x = Math.PI / 2;
  flame.position.set(0, 0, 4.3);
  group.add(flame);
  const discMat = new THREE.MeshBasicMaterial({
    color: 0xffb347, transparent: true, opacity: 0.5,
    blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
  });
  const disc = new THREE.Mesh(new THREE.CircleGeometry(0.55, 24), discMat);
  disc.position.set(0, 0, 3.95);
  group.add(disc);

  // No propeller on a jet: keep an empty group so poseAircraft's spin line
  // still has a target and the return shape is unchanged.
  const prop = new THREE.Group();
  group.add(prop);

  // Fixed tricycle gear.
  const gear = new THREE.Group();
  const legMat = new THREE.MeshLambertMaterial({ color: 0x3a3f4a });
  const wheelMat = new THREE.MeshLambertMaterial({ color: 0x16181d });
  for (const sx of [-1, 1]) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 1.1, 6), legMat);
    leg.position.set(sx * 0.8, -0.9, -0.4);
    gear.add(leg);
    const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.18, 8, 14), wheelMat);
    wheel.position.set(sx * 0.8, -1.45, -0.4);
    gear.add(wheel);
  }
  const noseLeg = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 1.0, 6), legMat);
  noseLeg.position.set(0, -0.85, -2.4);
  gear.add(noseLeg);
  const noseWheel = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.15, 8, 14), wheelMat);
  noseWheel.position.set(0, -1.35, -2.4);
  gear.add(noseWheel);
  group.add(gear);

  // Damage smoke puffs (a few grey spheres, shown when damaged).
  const smoke = new THREE.Group();
  const smokeMat = new THREE.MeshBasicMaterial({ color: 0x555555, transparent: true, opacity: 0.35 });
  for (let i = 0; i < 5; i += 1) {
    const puff = new THREE.Mesh(new THREE.SphereGeometry(0.5 + i * 0.12, 6, 6), smokeMat);
    puff.position.set(0.3, 0.4 + i * 0.2, -1.5 - i * 0.3);
    smoke.add(puff);
  }
  smoke.visible = false;
  group.add(smoke);

  return { group, prop, disc, gear, smoke, shell, flame };
}

/** Pose the aircraft from the flight state; afterburner by throttle; smoke when hurt. */
export function poseAircraft(parts, plane, time) {
  const { group, prop, disc, gear, smoke, shell, flame } = parts;
  group.position.set(plane.pos.x, plane.pos.y, plane.pos.z);
  group.rotation.order = 'YXZ';
  // NOTE: rotation.y is MINUS heading. THREE's Ry maps local -z to (-sin, -cos)
  // while the flight model flies forward (sin, -cos); +heading would mirror the
  // nose east/west (the plane would fly sideways to its own nose).
  group.rotation.y = -plane.heading;
  group.rotation.x = plane.pitch;
  group.rotation.z = -plane.roll;
  shell.visible = !plane.cockpit;
  // No propeller to spin; the empty prop group just rides along.
  const rpm = 4 + plane.throttle * 26 + plane.speed * 0.12;
  prop.rotation.z += rpm * 0.016;
  prop.visible = false;
  // Afterburner: glow + flame grow with throttle, hidden in cockpit (tail is
  // behind the camera there) and off at idle on the ground.
  const burner = plane.throttle > 0.05 && plane.speed > 5;
  disc.material.opacity = 0.15 + plane.throttle * 0.6;
  disc.visible = burner && !plane.cockpit;
  flame.material.opacity = 0.25 + plane.throttle * 0.6;
  flame.visible = burner && !plane.cockpit;
  gear.visible = plane.gearDown;
  smoke.visible = plane.damage > 60;
  if (smoke.visible) {
    smoke.children.forEach((puff, i) => {
      puff.scale.setScalar(1 + 0.3 * Math.sin(time * 5 + i * 1.7));
    });
  }
}
