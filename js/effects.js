import * as THREE from 'three';

// Pooled, short-lived visual effects: bullet tracers, impact puffs, explosions.
// Everything is allocated once up front so firing never creates garbage.

const box = new THREE.BoxGeometry(1, 1, 1);
const sphere = new THREE.SphereGeometry(1, 16, 12);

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

export class Effects {
  constructor(scene) {
    this.tracers = pool(scene, 48, box, 0xffd27a);
    this.puffs = pool(scene, 64, box, 0xffffff);
    this.booms = pool(scene, 8, sphere, 0xff7a20);
    this.light = new THREE.PointLight(0xff8a30, 0, 22, 2);   // one shared explosion light
    scene.add(this.light);
    this.lightT = 0;
  }

  tracer(from, to) {
    const m = take(this.tracers);
    m.position.lerpVectors(from, to, 0.5);
    m.lookAt(to);
    m.scale.set(0.03, 0.03, Math.max(0.01, from.distanceTo(to)));
    m.userData.life = m.userData.max = 0.06;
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

  explosion(pos, radius) {
    const m = take(this.booms);
    m.position.copy(pos);
    m.userData.size = radius;
    m.userData.life = m.userData.max = 0.4;
    m.visible = true;
    this.light.position.copy(pos);
    this.lightT = 0.3;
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
    for (const m of this.booms.items) {
      if (!m.visible) continue;
      m.userData.life -= dt;
      if (m.userData.life <= 0) { m.visible = false; continue; }
      const k = m.userData.life / m.userData.max;
      m.scale.setScalar(m.userData.size * (0.3 + 0.7 * (1 - k)));
      m.material.opacity = k * 0.9;
    }
    this.lightT = Math.max(0, this.lightT - dt);
    this.light.intensity = this.lightT > 0 ? 400 * (this.lightT / 0.3) : 0;
  }

  clear() {
    for (const p of [this.tracers, this.puffs, this.booms]) for (const m of p.items) m.visible = false;
    this.lightT = 0;
    this.light.intensity = 0;
  }
}
