import * as THREE from 'three';
import { softPuff } from './textures.js';
import { sound } from './audio.js';

// Pooled, short-lived visual effects: bullet tracers, impact puffs, explosions.
// Everything is allocated once up front so firing never creates garbage.

const box = new THREE.BoxGeometry(1, 1, 1);
const _p = new THREE.Vector3();
const _v = new THREE.Vector3();

function glowMat(color, opacity = 1) {
  return new THREE.MeshBasicMaterial({
    color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false,
  });
}

function pool(scene, n, geo, color) {
  const arr = [];
  for (let i = 0; i < n; i++) {
    const m = new THREE.Mesh(geo, glowMat(color));
    m.visible = false;
    m.userData = { life: 0, max: 1, size: 1 };
    scene.add(m);
    arr.push(m);
  }
  return { items: arr, next: 0 };
}

function take(p) {
  const m = p.items[p.next];
  p.next = (p.next + 1) % p.items.length;
  return m;
}

const puffTex = softPuff();
function spritePool(scene, n, additive) {
  const arr = [];
  for (let i = 0; i < n; i++) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({
      map: puffTex, transparent: true, depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    }));
    s.visible = false;
    s.userData = { life: 0, max: 1, size: 1, grow: 1, vel: new THREE.Vector3(), opacity: 1 };
    scene.add(s);
    arr.push(s);
  }
  return { items: arr, next: 0 };
}

const debrisGeo = new THREE.BoxGeometry(1, 1, 1);
const debrisMats = [0x3a3a3a, 0x7a746a, 0x5a4a3a].map((c) => new THREE.MeshLambertMaterial({ color: c }));

export class Effects {
  constructor(scene) {
    this.tracers = pool(scene, 48, box, 0xffd27a);
    this.puffs = pool(scene, 64, box, 0xffffff);
    this.fire = spritePool(scene, 48, true);
    this.smoke = spritePool(scene, 90, false);
    this.debris = { items: [], next: 0 };
    for (let i = 0; i < 40; i++) {
      const m = new THREE.Mesh(debrisGeo, debrisMats[i % 3]);
      m.castShadow = true;
      m.visible = false;
      m.userData = { life: 0, vel: new THREE.Vector3(), spin: new THREE.Vector3() };
      scene.add(m);
      this.debris.items.push(m);
    }
    this.light = new THREE.PointLight(0xff8a30, 0, 26, 2);   // one shared explosion light
    scene.add(this.light);
    this.lightT = 0;
    this.shake = 0;          // camera shake amount, read by main.js
  }

  // Generic sprite emitter used for fire and smoke.
  sprite(poolObj, pos, color, size, grow, life, vel, opacity) {
    const s = take(poolObj);
    s.position.copy(pos);
    s.material.color.setHex(color);
    s.material.rotation = Math.random() * Math.PI * 2;
    Object.assign(s.userData, { size, grow, life, max: life, opacity });
    s.userData.vel.copy(vel);
    s.scale.setScalar(size);
    s.material.opacity = opacity;
    s.visible = true;
  }

  smokePuff(pos, color = 0x9a9a9a, size = 0.5, life = 0.8) {
    _v.set((Math.random() - 0.5) * 0.3, 0.4, (Math.random() - 0.5) * 0.3);
    this.sprite(this.smoke, pos, color, size, 2.2, life, _v, 0.55);
  }

  tracer(from, to, width = 0.03) {
    const m = take(this.tracers);
    m.position.lerpVectors(from, to, 0.5);
    m.lookAt(to);
    m.scale.set(width, width, Math.max(0.01, from.distanceTo(to)));
    m.userData.life = m.userData.max = width > 0.05 ? 0.25 : 0.06;   // thick sniper trails linger
    m.visible = true;
  }

  puff(pos, color = 0xbbbbbb, size = 0.15, life = 0.25) {
    const m = take(this.puffs);
    m.position.copy(pos);
    m.material.color.setHex(color);
    m.rotation.set(Math.random() * 3, Math.random() * 3, 0);
    m.userData.size = size;
    m.userData.life = m.userData.max = life;
    m.visible = true;
  }

  burst(pos, color, count = 8, spread = 0.6, size = 0.2) {
    const p = new THREE.Vector3();
    for (let i = 0; i < count; i++) {
      p.set(pos.x + (Math.random() - 0.5) * spread, pos.y + Math.random() * spread * 1.5,
            pos.z + (Math.random() - 0.5) * spread);
      this.puff(p, color, size * (0.6 + Math.random() * 0.8), 0.35 + Math.random() * 0.2);
    }
  }

  // Big explosion: fireball, black smoke column, debris, light flash, camera shake.
  explosion(pos, radius, viewer) {
    sound.explosion(pos, radius);
    for (let i = 0; i < 9; i++) {                  // fireball
      _p.set(pos.x + (Math.random() - 0.5) * radius * 0.5, pos.y + Math.random() * radius * 0.4,
             pos.z + (Math.random() - 0.5) * radius * 0.5);
      _v.set((Math.random() - 0.5) * 3, 2 + Math.random() * 3, (Math.random() - 0.5) * 3);
      const c = [0xffe08a, 0xffa040, 0xff6a1a][i % 3];
      this.sprite(this.fire, _p, c, radius * (0.35 + Math.random() * 0.3), 1.6, 0.35 + Math.random() * 0.25, _v, 1);
    }
    for (let i = 0; i < 12; i++) {                 // black smoke column
      _p.set(pos.x + (Math.random() - 0.5) * radius * 0.6, pos.y + Math.random() * radius * 0.5,
             pos.z + (Math.random() - 0.5) * radius * 0.6);
      _v.set((Math.random() - 0.5) * 1.5, 2.5 + Math.random() * 3, (Math.random() - 0.5) * 1.5);
      const c = i < 4 ? 0x5a504a : 0x1c1c1c;
      this.sprite(this.smoke, _p, c, radius * (0.4 + Math.random() * 0.3), 2.6, 2 + Math.random() * 1.5, _v, 0.85);
    }
    for (let i = 0; i < 10; i++) {                 // debris
      const d = take(this.debris);
      d.position.copy(pos);
      d.scale.set(0.1 + Math.random() * 0.25, 0.08 + Math.random() * 0.15, 0.1 + Math.random() * 0.25);
      d.userData.vel.set((Math.random() - 0.5) * 14, 5 + Math.random() * 9, (Math.random() - 0.5) * 14);
      d.userData.spin.set(Math.random() * 10, Math.random() * 10, Math.random() * 10);
      d.userData.life = 1.6;
      d.visible = true;
    }
    this.light.position.copy(pos);
    this.light.position.y += 1;
    this.lightT = 0.35;
    if (viewer) {
      const dist = viewer.distanceTo(pos);
      this.shake = Math.min(1, this.shake + Math.max(0, 1 - dist / 30) * 0.9);
    }
  }

  update(dt) {
    for (const m of this.tracers.items) {
      if (!m.visible) continue;
      m.userData.life -= dt;
      if (m.userData.life <= 0) { m.visible = false; continue; }
      m.material.opacity = m.userData.life / m.userData.max;
    }
    for (const m of this.puffs.items) {
      if (!m.visible) continue;
      m.userData.life -= dt;
      if (m.userData.life <= 0) { m.visible = false; continue; }
      const k = m.userData.life / m.userData.max;
      m.scale.setScalar(m.userData.size * (1 + (1 - k) * 1.5));
      m.material.opacity = k;
      m.position.y += dt * 0.6;
    }
    for (const p of [this.fire, this.smoke]) {
      for (const s of p.items) {
        if (!s.visible) continue;
        const u = s.userData;
        u.life -= dt;
        if (u.life <= 0) { s.visible = false; continue; }
        const k = u.life / u.max;
        s.position.addScaledVector(u.vel, dt);
        u.vel.multiplyScalar(1 - dt * 0.8);
        s.scale.setScalar(u.size * (1 + (1 - k) * u.grow));
        s.material.opacity = u.opacity * Math.min(1, k * 1.5);
      }
    }
    for (const d of this.debris.items) {
      if (!d.visible) continue;
      const u = d.userData;
      u.life -= dt;
      if (u.life <= 0) { d.visible = false; continue; }
      u.vel.y -= 26 * dt;
      d.position.addScaledVector(u.vel, dt);
      if (d.position.y < 0.05) { d.position.y = 0.05; u.vel.y *= -0.3; u.vel.x *= 0.6; u.vel.z *= 0.6; u.spin.multiplyScalar(0.5); }
      d.rotation.x += u.spin.x * dt; d.rotation.y += u.spin.y * dt; d.rotation.z += u.spin.z * dt;
    }
    this.lightT = Math.max(0, this.lightT - dt);
    this.light.intensity = this.lightT > 0 ? 900 * (this.lightT / 0.35) : 0;
    this.shake = Math.max(0, this.shake - dt * 2.5);
  }

  clear() {
    for (const p of [this.tracers, this.puffs, this.fire, this.smoke, this.debris]) for (const m of p.items) m.visible = false;
    this.lightT = 0;
    this.shake = 0;
    this.light.intensity = 0;
  }
}
