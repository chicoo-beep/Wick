import * as THREE from 'three';
import { raycastWorld } from './physics.js';
import { sound } from './audio.js';

// ---------------------------------------------------------------------------
// Friendly machines: hovering robot drones that follow you and shoot, and
// sentry guns you drop on the floor. Both aim by themselves and can't be hurt.
// ---------------------------------------------------------------------------
export const ALLY_CFG = {
  drone: { count: 2, range: 30, fireInterval: 0.4, damage: 5, follow: 5 },
  sentry: { max: 2, life: 25, cooldown: 15, range: 38, fireInterval: 0.16, damage: 5 },
};

const CYAN = 0x30e0ff;
const glowMat = new THREE.MeshBasicMaterial({ color: CYAN });
const metal = new THREE.MeshLambertMaterial({ color: 0x9aa3ad });
const darkMetal = new THREE.MeshLambertMaterial({ color: 0x33383e });
const thrustMat = new THREE.MeshBasicMaterial({
  color: CYAN, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false,
});

// Model factories: swap in Kenney robot / turret models here. Front = +z.
export function createDroneMesh() {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.28, 16, 12), metal);
  body.castShadow = true;
  g.add(body);
  const eye = new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.035, 8, 20), glowMat);
  eye.position.z = 0.25;
  g.add(eye);
  const lens = new THREE.Mesh(new THREE.CircleGeometry(0.09, 16), glowMat);
  lens.position.z = 0.27;
  g.add(lens);
  for (const x of [-0.36, 0.36]) {
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.04, 0.3), darkMetal);
    fin.position.set(x, 0, -0.02);
    g.add(fin);
  }
  const gun = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.35, 8).rotateX(Math.PI / 2), darkMetal);
  gun.position.set(0, -0.2, 0.15);
  g.add(gun);
  const thrust = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 6), thrustMat);
  thrust.position.y = -0.3;
  g.add(thrust);
  return g;
}

export function createSentryMesh() {
  const g = new THREE.Group();
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.9, 0.06), darkMetal);
    leg.position.set(Math.cos(a) * 0.3, 0.4, Math.sin(a) * 0.3);
    leg.rotation.set(Math.sin(a) * 0.4, 0, -Math.cos(a) * 0.4);
    leg.castShadow = true;
    g.add(leg);
  }
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 0.2, 12), darkMetal);
  base.position.y = 0.85;
  g.add(base);
  const head = new THREE.Group();
  head.position.y = 1.1;
  const housing = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.3, 0.5), metal);
  housing.castShadow = true;
  head.add(housing);
  for (const x of [-0.08, 0.08]) {
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.55, 8).rotateX(Math.PI / 2), darkMetal);
    barrel.position.set(x, -0.02, 0.45);
    head.add(barrel);
  }
  const light = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.05, 0.02), glowMat);
  light.position.set(0, 0.08, 0.26);
  head.add(light);
  g.add(head);
  g.userData.head = head;
  return g;
}

const _t = new THREE.Vector3();
const _d = new THREE.Vector3();
const _muzzle = new THREE.Vector3();

export class Allies {
  constructor(scene, enemies, effects, colliders) {
    this.scene = scene;
    this.enemies = enemies;
    this.effects = effects;
    this.colliders = colliders;
    this.robotsOn = true;
    this.drones = [];
    for (let i = 0; i < ALLY_CFG.drone.count; i++) {
      const mesh = createDroneMesh();
      scene.add(mesh);
      this.drones.push({ mesh, side: i % 2 ? 1 : -1, fireT: Math.random() * 0.3, scanT: 0, target: null, point: new THREE.Vector3() });
    }
    this.sentries = [];
    this.reset();
  }

  reset() {
    for (const s of this.sentries) this.scene.remove(s.mesh);
    this.sentries = [];
    this.sentryCooldown = 0;
    this.placed = false;   // drones snap to the player on the first update
    this.setRobots(true);
  }

  setRobots(on) {
    this.robotsOn = on;
    for (const d of this.drones) d.mesh.visible = on;
  }

  // Nearest enemy in clear view within range. Writes its aim point into `out`.
  findTarget(from, range, out) {
    let best = null, bestDist = range;
    for (const e of this.enemies.list) {
      if (e.spawnT > 0 || e.dead) continue;
      _t.set(e.pos.x, e.pos.y + e.T.height * (e.type === 'heli' ? 0.5 : 0.6), e.pos.z);
      const dist = _t.distanceTo(from);
      if (dist >= bestDist) continue;
      _d.subVectors(_t, from).divideScalar(dist);
      if (raycastWorld(from, _d, dist, this.colliders) < dist - 0.4) continue;
      bestDist = dist;
      best = e;
      out.copy(_t);
    }
    return best;
  }

  shoot(from, target, point, damage, kind) {
    if (kind === 'drone') sound.droneShot(from); else sound.sentryShot(from);
    this.effects.tracer(from, point, 0.025);
    this.effects.puff(point, 0x30e0ff, 0.1);
    this.enemies.damage(target, damage);
  }

  // Drop a sentry gun at the player's feet. Returns false while on cooldown.
  deploySentry(player) {
    if (this.sentryCooldown > 0) return false;
    if (this.sentries.length >= ALLY_CFG.sentry.max) {
      const old = this.sentries.shift();
      this.scene.remove(old.mesh);
    }
    const mesh = createSentryMesh();
    mesh.position.copy(player.pos);
    mesh.rotation.y = player.yaw + Math.PI;
    this.scene.add(mesh);
    this.effects.burst(mesh.position, CYAN, 10, 1, 0.2);
    this.sentries.push({ mesh, life: ALLY_CFG.sentry.life, fireT: 0, scanT: 0, target: null, point: new THREE.Vector3() });
    this.sentryCooldown = ALLY_CFG.sentry.cooldown;
    sound.deploy();
    return true;
  }

  update(dt, player, t) {
    const D = ALLY_CFG.drone, S = ALLY_CFG.sentry;
    this.sentryCooldown = Math.max(0, this.sentryCooldown - dt);

    // --- Drones: hover beside your shoulders, shoot what they can see ---
    if (this.robotsOn) {
      const sin = Math.sin(player.yaw), cos = Math.cos(player.yaw);
      const k = this.placed ? 1 - Math.exp(-D.follow * dt) : 1;
      this.placed = true;
      for (const d of this.drones) {
        const ox = d.side * 1.5, oz = 1.0;   // right/left, slightly behind
        _t.set(
          player.pos.x + cos * ox + sin * oz,
          player.pos.y + 2.4 + Math.sin(t * 2 + d.side) * 0.15,
          player.pos.z - sin * ox + cos * oz,
        );
        d.mesh.position.lerp(_t, k);
        d.scanT -= dt;
        if (d.scanT <= 0) { d.scanT = 0.2; d.target = this.findTarget(d.mesh.position, D.range, d.point); }
        if (d.target && !d.target.dead) {
          d.mesh.lookAt(d.point);
          d.fireT -= dt;
          if (d.fireT <= 0) {
            d.fireT = D.fireInterval;
            _muzzle.copy(d.mesh.position).y -= 0.2;
            this.shoot(_muzzle, d.target, d.point, D.damage, 'drone');
          }
        } else {
          d.target = null;
          d.mesh.rotation.set(0, player.yaw + Math.PI, 0);
        }
      }
    }

    // --- Sentry guns: turn to the nearest enemy and fire ---
    for (let i = this.sentries.length - 1; i >= 0; i--) {
      const s = this.sentries[i];
      s.life -= dt;
      if (s.life <= 0) {
        this.effects.burst(s.mesh.position, 0x888888, 8, 0.8, 0.2);
        this.scene.remove(s.mesh);
        this.sentries.splice(i, 1);
        continue;
      }
      s.mesh.visible = s.life > 5 || Math.sin(s.life * 12) > -0.3;   // blinks when about to expire
      const head = s.mesh.userData.head;
      head.getWorldPosition(_muzzle);
      s.scanT -= dt;
      if (s.scanT <= 0) { s.scanT = 0.15; s.target = this.findTarget(_muzzle, S.range, s.point); }
      if (s.target && !s.target.dead) {
        head.lookAt(s.point);
        s.fireT -= dt;
        if (s.fireT <= 0) {
          s.fireT = S.fireInterval;
          this.shoot(_muzzle, s.target, s.point, S.damage, 'sentry');
        }
      } else {
        s.target = null;
        head.rotation.y += dt * 0.8;   // idle scan
      }
    }
  }
}
