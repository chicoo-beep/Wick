import * as THREE from 'three';
import { raycastWorld } from './physics.js';
import { sound } from './audio.js';

// ---------------------------------------------------------------------------
// Helicopter gunship boss. It lives in the enemy list (so every weapon, splash,
// score and wave rule just works); this module holds its model, flight AI,
// machine gun and missiles.
// ---------------------------------------------------------------------------
export const HELI = {
  hp: 1500, hpPerAppearance: 500,          // more HP each time it comes back
  radius: 2.6, height: 2.4, score: 3000, color: 0x3b4234,
  orbitRadius: 21, altitude: 16, speed: 11, accel: 8,
  gun: { burst: 12, interval: 0.08, cooldown: 2.8, spread: 0.06, damage: 3, range: 70 },
  missile: { cooldown: 6, speed: 20, damage: 24, radius: 4.5 },
  entry: [[-60, 26, -60], [60, 26, -60], [60, 26, 60], [-60, 26, 60]],
};

// Model factory: the ONE place to swap in a Kenney helicopter model.
// Origin at the skids, nose facing +z.
export function createHeliMesh() {
  const g = new THREE.Group();
  g.rotation.order = 'YXZ';
  const bodyMat = new THREE.MeshLambertMaterial({ color: HELI.color });
  const dark = new THREE.MeshLambertMaterial({ color: 0x23272b });
  const glass = new THREE.MeshLambertMaterial({ color: 0x1d2b38, emissive: 0x0a1218 });
  const box = (m, sx, sy, sz, x, y, z, parent = g) => {
    const b = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), m);
    b.position.set(x, y, z); b.castShadow = true; parent.add(b); return b;
  };
  box(bodyMat, 2.1, 1.7, 4.6, 0, 1.35, 0);                 // cabin
  box(bodyMat, 1.6, 1.2, 1.4, 0, 1.15, 2.9);               // nose
  box(glass, 1.5, 0.8, 1.2, 0, 1.75, 2.4);                 // cockpit glass
  box(bodyMat, 1.3, 0.6, 1.6, 0, 2.4, -0.3);               // engine hump
  box(bodyMat, 0.5, 0.5, 5.2, 0, 1.7, -4.9);               // tail boom
  box(bodyMat, 0.12, 1.6, 0.9, 0, 2.35, -7.3);             // tail fin
  box(dark, 2.4, 0.08, 0.5, 0, 1.6, -6.6);                 // stabiliser
  for (const x of [-1.05, 1.05]) {                         // skids + struts
    box(dark, 0.12, 0.12, 4.2, x, 0.06, 0.2);
    box(dark, 0.1, 0.55, 0.1, x * 0.9, 0.35, 1.2);
    box(dark, 0.1, 0.55, 0.1, x * 0.9, 0.35, -0.9);
  }
  // Weapon pods
  const pods = [];
  for (const x of [-1.45, 1.45]) {
    const pod = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 1.4, 10).rotateX(Math.PI / 2), dark);
    pod.position.set(x, 0.95, 0.9); pod.castShadow = true; g.add(pod);
    box(dark, 0.9, 0.1, 0.3, x * 0.7, 1.0, 0.9);
    pods.push(pod);
  }
  // Main rotor: 4 blades + translucent blur disc
  const rotor = new THREE.Group();
  rotor.position.set(0, 2.95, -0.2);
  box(dark, 0.2, 0.4, 0.2, 0, -0.2, 0, rotor);
  for (let i = 0; i < 4; i++) {
    const b = box(dark, 7.4, 0.05, 0.32, 0, 0, 0, rotor);
    b.rotation.y = (i * Math.PI) / 4;
    b.castShadow = true;
  }
  const blur = new THREE.Mesh(new THREE.CircleGeometry(3.7, 32).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0x222222, transparent: true, opacity: 0.12, depthWrite: false, side: THREE.DoubleSide }));
  rotor.add(blur);
  g.add(rotor);
  // Tail rotor
  const tail = new THREE.Group();
  tail.position.set(0.18, 2.35, -7.3);
  box(dark, 0.04, 1.5, 0.16, 0, 0, 0, tail);
  box(dark, 0.04, 0.16, 1.5, 0, 0, 0, tail);
  g.add(tail);
  // Blinking red beacon
  const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.1, 6, 4), new THREE.MeshBasicMaterial({ color: 0xff2020 }));
  beacon.position.set(0, 3.2, -7.6);
  g.add(beacon);
  g.userData = { bodyMat, rotor, tail, beacon, pods };
  return g;
}

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _d = new THREE.Vector3();
const _chest = new THREE.Vector3();

function angleLerp(a, b, k) {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * k;
}

// Missiles + helpers shared by all gunships.
export class HeliSystem {
  constructor(scene, effects) {
    this.effects = effects;
    const geo = new THREE.CylinderGeometry(0.1, 0.1, 0.8, 8).rotateX(Math.PI / 2);
    const mat = new THREE.MeshLambertMaterial({ color: 0xd8d4c8 });
    const glow = new THREE.MeshBasicMaterial({ color: 0xffa040 });
    const glowGeo = new THREE.SphereGeometry(0.14, 8, 6);
    this.missiles = [];
    for (let i = 0; i < 10; i++) {
      const m = new THREE.Mesh(geo, mat);
      const g = new THREE.Mesh(glowGeo, glow);
      g.position.z = -0.45;
      m.add(g);
      m.visible = false;
      scene.add(m);
      this.missiles.push({ mesh: m, pos: m.position, vel: new THREE.Vector3(), life: 0, trailT: 0, active: false });
    }
  }

  clear() { for (const m of this.missiles) { m.active = false; m.mesh.visible = false; } }

  fireMissile(from, target) {
    const m = this.missiles.find((x) => !x.active);
    if (!m) return;
    m.pos.copy(from);
    m.vel.subVectors(target, from).normalize().multiplyScalar(HELI.missile.speed);
    m.mesh.lookAt(_a.copy(m.pos).sub(m.vel));   // nose (glow) points along velocity
    m.life = 5;
    m.active = true;
    sound.missile(from);
    m.mesh.visible = true;
  }

  explodeMissile(m, at, player) {
    m.active = false;
    m.mesh.visible = false;
    const M = HELI.missile;
    player.eyePosition(_chest).y -= 0.7;
    this.effects.explosion(at, M.radius, _chest);
    const d = _chest.distanceTo(at);
    if (d < M.radius) player.takeDamage(M.damage * (1 - d / M.radius));
  }

  update(dt, player, colliders) {
    for (const m of this.missiles) {
      if (!m.active) continue;
      m.life -= dt;
      const speed = m.vel.length();
      const dir = _d.copy(m.vel).divideScalar(speed);
      const step = speed * dt;
      const wd = raycastWorld(m.pos, dir, step, colliders);
      if (wd < step) { this.explodeMissile(m, _b.copy(m.pos).addScaledVector(dir, wd), player); continue; }
      m.pos.addScaledVector(dir, step);
      player.eyePosition(_chest).y -= 0.7;
      if (m.pos.distanceTo(_chest) < 1.1 || m.life <= 0) { this.explodeMissile(m, m.pos, player); continue; }
      m.trailT -= dt;
      if (m.trailT <= 0) { m.trailT = 0.025; this.effects.smokePuff(m.pos, 0xc0bcb4, 0.3, 0.8); }
    }
  }

  // Flight + attacks for one gunship (called from EnemyManager.update).
  updateHeli(e, dt, player, colliders) {
    const H = HELI;
    const pp = player.pos;
    e.age += dt;

    // Alternate between circling the arena and hovering to strafe the player.
    e.modeT -= dt;
    if (e.modeT <= 0) {
      e.mode = e.mode === 'orbit' ? 'strafe' : 'orbit';
      e.modeT = e.mode === 'orbit' ? 7 + Math.random() * 4 : 5;
      if (e.mode === 'orbit') e.theta = Math.atan2(e.pos.z, e.pos.x);
    }
    let tx, ty, tz;
    if (e.mode === 'orbit') {
      e.theta += (H.speed / H.orbitRadius) * dt * e.orbitDir;
      tx = Math.cos(e.theta) * H.orbitRadius;
      tz = Math.sin(e.theta) * H.orbitRadius;
      ty = H.altitude + Math.sin(e.age * 0.7) * 2;
    } else {
      const ang = Math.atan2(e.pos.z - pp.z, e.pos.x - pp.x);
      tx = Math.max(-30, Math.min(30, pp.x + Math.cos(ang) * 16));
      tz = Math.max(-30, Math.min(30, pp.z + Math.sin(ang) * 16));
      ty = H.altitude - 3 + pp.y;
    }

    // Steer: arrive at the target point, limited speed and acceleration.
    _a.set(tx - e.pos.x, ty - e.pos.y, tz - e.pos.z);
    const dist = _a.length();
    const want = Math.min(H.speed * 1.3, dist * 1.2);
    if (dist > 0.01) _a.multiplyScalar(want / dist);
    _b.subVectors(_a, e.vel);
    const maxDv = H.accel * dt;
    if (_b.length() > maxDv) _b.setLength(maxDv);
    e.vel.add(_b);
    e.pos.addScaledVector(e.vel, dt);

    // Face the player when strafing, the direction of travel when circling.
    const dx = pp.x - e.pos.x, dz = pp.z - e.pos.z;
    const faceYaw = e.mode === 'strafe' || Math.hypot(e.vel.x, e.vel.z) < 2
      ? Math.atan2(dx, dz) : Math.atan2(e.vel.x, e.vel.z);
    e.yaw = angleLerp(e.yaw, faceYaw, Math.min(1, dt * 2));
    const fwd = e.vel.x * Math.sin(e.yaw) + e.vel.z * Math.cos(e.yaw);
    const side = e.vel.x * Math.cos(e.yaw) - e.vel.z * Math.sin(e.yaw);
    const u = e.mesh.userData;
    e.mesh.rotation.y = e.yaw;
    e.mesh.rotation.x = Math.max(-0.3, Math.min(0.3, fwd * 0.025));
    e.mesh.rotation.z = Math.max(-0.35, Math.min(0.35, side * 0.03));
    u.rotor.rotation.y += dt * 38;
    u.tail.rotation.x += dt * 50;
    u.beacon.visible = Math.sin(e.age * 8) > 0;

    // Line of sight to the player.
    player.eyePosition(_chest).y -= 0.5;
    e.losT -= dt;
    if (e.losT <= 0) {
      e.losT = 0.3;
      _a.set(e.pos.x, e.pos.y + 0.9, e.pos.z);
      _d.subVectors(_chest, _a);
      const len = _d.length();
      _d.divideScalar(len);
      e.hasLOS = raycastWorld(_a, _d, len, colliders) >= len - 0.4;
    }

    // Machine gun: bursts of tracers.
    const G = H.gun;
    e.gunT -= dt;
    if (e.burstLeft > 0) {
      e.shotT -= dt;
      if (e.shotT <= 0) { e.shotT = G.interval; e.burstLeft--; this.gunShot(e, player, colliders); }
    } else if (e.gunT <= 0 && e.hasLOS && e.pos.distanceTo(_chest) < G.range && e.age > 2) {
      e.burstLeft = G.burst;
      e.shotT = 0;
      e.gunT = G.cooldown + G.burst * G.interval;
    }

    // Missiles: a pair from the side pods at where the player is standing now.
    e.missileT -= dt;
    if (e.missileT <= 0 && e.hasLOS && e.age > 3) {
      e.missileT = H.missile.cooldown;
      for (const pod of u.pods) {
        pod.getWorldPosition(_a);
        _b.set(pp.x + (Math.random() - 0.5) * 3, pp.y + 0.3, pp.z + (Math.random() - 0.5) * 3);
        this.fireMissile(_a, _b);
      }
    }
  }

  gunShot(e, player, colliders) {
    const G = HELI.gun;
    const pod = e.mesh.userData.pods[e.burstLeft % 2];
    pod.getWorldPosition(_a);
    player.eyePosition(_chest).y -= 0.6;
    _d.subVectors(_chest, _a).normalize();
    _d.x += (Math.random() - 0.5) * G.spread * 2;
    _d.y += (Math.random() - 0.5) * G.spread * 2;
    _d.z += (Math.random() - 0.5) * G.spread * 2;
    _d.normalize();
    const wd = raycastWorld(_a, _d, G.range, colliders);
    // Does the bullet pass through the player's body (a vertical capsule)?
    const t = _b.subVectors(_chest, _a).dot(_d);
    let end = wd;
    if (t > 0 && t < wd) {
      _b.copy(_a).addScaledVector(_d, t);
      const horiz = Math.hypot(_b.x - player.pos.x, _b.z - player.pos.z);
      if (horiz < 0.55 && _b.y > player.pos.y - 0.1 && _b.y < player.pos.y + 1.9) {
        player.takeDamage(G.damage);
        end = t;
      }
    }
    _b.copy(_a).addScaledVector(_d, end);
    this.effects.tracer(_a, _b, 0.05);
    sound.heliGun(_a);
    if (end === wd && wd < G.range) this.effects.puff(_b, 0xc8c0b0, 0.14);
  }
}
