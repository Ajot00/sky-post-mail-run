// WREN-7, the mail plane: built from three.js primitives only — cream fuselage, coral
// stripe, high wing, spinning prop. No model files, no textures except one tiny canvas
// texture for the tail registration, drawn by code.
import THREE from './three-shim.js';
import { PALETTE } from './config.js';

function registrationTexture() {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = '#f3e6c8';
  g.fillRect(0, 0, 256, 64);
  g.fillStyle = '#20242e';
  g.font = 'bold 40px sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText('SKY-07', 128, 34);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Returns { group, prop, propDisc, gear, smoke } — presentation only, no rules. */
export function buildAircraft() {
  const group = new THREE.Group();
  group.name = 'wren-7';
  // v3.3 (Gemini fix): Standard material, roughness 0.4 / metalness 0.2 — the
  // fuselage catches warm edge highlights from the low sun (rim light).
  const cream = new THREE.MeshStandardMaterial({ color: PALETTE.planeCream, roughness: 0.4, metalness: 0.2, flatShading: true });
  const coral = new THREE.MeshStandardMaterial({ color: PALETTE.planeCoral, roughness: 0.4, metalness: 0.2, flatShading: true });
  const dark = new THREE.MeshStandardMaterial({ color: 0x20242e, roughness: 0.4, metalness: 0.2, flatShading: true });

  // Fuselage: stretched cylinder + cone nose. Nose points -Z (the flight forward).
  // These four parts form the cabin shell: in cockpit mode the camera sits inside
  // them, so they are hidden there (their inner faces would block the view).
  const shell = new THREE.Group();
  const fus = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 0.55, 5.6, 10), cream);
  fus.rotation.x = Math.PI / 2;
  fus.position.z = 0.4;
  shell.add(fus);
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.85, 1.6, 10, 1, true), cream);
  nose.rotation.x = -Math.PI / 2;
  nose.position.z = -2.9;
  shell.add(nose);
  // Coral stripe along the fuselage.
  const stripe = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.28, 4.6), coral);
  stripe.position.set(0, 0.12, 0.5);
  shell.add(stripe);
  // Cockpit windows.
  const glass = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.55, 1.5), dark);
  glass.position.set(0, 0.62, -1.1);
  shell.add(glass);
  group.add(shell);

  // High wing, coral underside.
  const wing = new THREE.Mesh(new THREE.BoxGeometry(11, 0.28, 1.9), cream);
  wing.position.set(0, 0.85, -0.2);
  group.add(wing);
  const wingUnder = new THREE.Mesh(new THREE.BoxGeometry(11, 0.06, 1.9), coral);
  wingUnder.position.set(0, 0.68, -0.2);
  group.add(wingUnder);
  // Coral wingtip caps: the wing's outline reads at a glance, even at thumbnail size.
  for (const sx of [-1, 1]) {
    const cap = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.3, 1.9), coral);
    cap.position.set(sx * 5.2, 0.85, -0.2);
    group.add(cap);
  }
  // Dark belly stripe under the fuselage.
  const belly = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.12, 4.2), dark);
  belly.position.set(0, -0.78, 0.5);
  group.add(belly);
  // Navigation lights: red port, green starboard, white tail — they glow at dusk.
  const navLights = new THREE.Group();
  const navMat = (color) => new THREE.MeshBasicMaterial({ color });
  const port = new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 8), navMat(0xff2a1e));
  port.position.set(-5.55, 0.85, -0.2);
  const starboard = new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 8), navMat(0x2aff66));
  starboard.position.set(5.55, 0.85, -0.2);
  const tail = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 8), navMat(0xfff2c8));
  tail.position.set(0, 0.55, 3.65);
  navLights.add(port, starboard, tail);
  group.add(navLights);
  // Tail: vertical fin + horizontal stabilisers.
  const fin = new THREE.Mesh(new THREE.BoxGeometry(0.18, 2.0, 1.4), cream);
  fin.position.set(0, 1.15, 3.0);
  group.add(fin);
  const reg = new THREE.Mesh(
    new THREE.PlaneGeometry(1.5, 0.38),
    new THREE.MeshBasicMaterial({ map: registrationTexture() }),
  );
  reg.position.set(0.11, 1.3, 3.0);
  reg.rotation.y = Math.PI / 2;
  group.add(reg);
  const stab = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.16, 1.1), cream);
  stab.position.set(0, 0.55, 3.1);
  group.add(stab);

  // Prop: two blades + a translucent spinning disc.
  const prop = new THREE.Group();
  prop.position.set(0, 0, -3.85);
  const bladeMat = new THREE.MeshStandardMaterial({ color: 0x2b2f38, roughness: 0.4, metalness: 0.2, flatShading: true });
  for (const a of [0, Math.PI]) {
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.28, 2.6, 0.1), bladeMat);
    blade.rotation.z = a;
    prop.add(blade);
  }
  const hub = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.8, 8), coral);
  hub.rotation.x = -Math.PI / 2;
  prop.add(hub);
  group.add(prop);
  const disc = new THREE.Mesh(
    new THREE.CircleGeometry(1.35, 24),
    new THREE.MeshBasicMaterial({ color: 0xcccccc, transparent: true, opacity: 0.16, side: THREE.DoubleSide }),
  );
  disc.position.set(0, 0, -3.85);
  group.add(disc);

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

  return { group, prop, disc, gear, smoke, shell };
}

/** Pose the aircraft from the flight state; spin the prop by RPM; smoke when hurt. */
export function poseAircraft(parts, plane, time) {
  const { group, prop, disc, gear, smoke, shell } = parts;
  group.position.set(plane.pos.x, plane.pos.y, plane.pos.z);
  group.rotation.order = 'YXZ';
  // NOTE: rotation.y is MINUS heading. THREE's Ry maps local -z to (-sin, -cos)
  // while the flight model flies forward (sin, -cos); +heading would mirror the
  // nose east/west (the plane would fly sideways to its own nose).
  group.rotation.y = -plane.heading;
  group.rotation.x = plane.pitch;
  group.rotation.z = -plane.roll;
  shell.visible = !plane.cockpit;
  const rpm = 4 + plane.throttle * 26 + plane.speed * 0.12;
  prop.rotation.z += rpm * 0.016;
  // In cockpit mode the blades are a solid slab across the view; the translucent
  // disc alone reads as the spinning prop.
  prop.visible = !plane.cockpit;
  disc.material.opacity = plane.speed > 5 ? 0.16 : 0.05;
  disc.visible = plane.speed > 5;
  gear.visible = plane.gearDown;
  smoke.visible = plane.damage > 60;
  if (smoke.visible) {
    smoke.children.forEach((puff, i) => {
      puff.scale.setScalar(1 + 0.3 * Math.sin(time * 5 + i * 1.7));
    });
  }
}
