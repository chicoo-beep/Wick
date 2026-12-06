import * as THREE from 'three';
import { raycastWorld } from './physics.js';
import { MOOD } from './arena.js';
import { KEYS } from './player.js';

// ---------------------------------------------------------------------------
// Weapon tuning
// ---------------------------------------------------------------------------
export const WEAPONS = [
  {
    id: 'pistol', name: 'PISTOL', key: 'Digit1',
    damage: 20, pellets: 1, spread: 0.006, cooldown: 0.24,
    startAmmo: Infinity, maxAmmo: Infinity, recoil: 0.05,
  },
  {
    id: 'shotgun', name: 'SHOTGUN', key: 'Digit2',
    damage: 9, pellets: 10, spread: 0.075, cooldown: 0.85,
    startAmmo: 16, maxAmmo: 40, recoil: 0.16,
  },
  {
    id: 'rocket', name: 'ROCKET LAUNCHER', key: 'Digit3',
    cooldown: 0.95, startAmmo: 3, maxAmmo: 10, recoil: 0.2,
    projectile: { speed: 28, direct: 80, splash: 120, radius: 5, life: 4 },
  },
];

const RANGE = 200;
const SWITCH_TIME = 0.25;

// ---------------------------------------------------------------------------
// First-person gun models: the ONE place to swap in Kenney weapon models.
// Each returns a Group positioned in view space; userData.muzzle marks the tip.
// ---------------------------------------------------------------------------
const box = new THREE.BoxGeometry(1, 1, 1);
const cyl = new THREE.CylinderGeometry(1, 1, 1, 12);
function part(geo, color, sx, sy, sz, x, y, z, rx = 0) {
  const m = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color }));
  m.scale.set(sx, sy, sz);
  m.position.set(x, y, z);
  m.rotation.x = rx;
  return m;
}

export function createViewModel(id) {
  const g = new THREE.Group();
  let tipZ;
  if (id === 'pistol') {
    g.add(part(box, 0x3a3a40, 0.07, 0.09, 0.32, 0, 0, -0.12));
    g.add(part(box, 0x2a2a2e, 0.06, 0.16, 0.08, 0, -0.1, -0.01, 0.2));
    g.add(part(box, 0xff5a1f, 0.075, 0.015, 0.2, 0, 0.05, -0.12));
    tipZ = -0.3;
  } else if (id === 'shotgun') {
    g.add(part(cyl, 0x2e2e33, 0.035, 0.7, 0.035, -0.035, 0.02, -0.3, Math.PI / 2));
    g.add(part(cyl, 0x2e2e33, 0.035, 0.7, 0.035, 0.035, 0.02, -0.3, Math.PI / 2));
    g.add(part(box, 0x6b4325, 0.12, 0.1, 0.35, 0, -0.04, 0.05));
    g.add(part(box, 0x4a3020, 0.1, 0.08, 0.2, 0, -0.03, -0.25));
    tipZ = -0.66;
  } else {
    g.add(part(cyl, 0x3b4a32, 0.08, 0.75, 0.08, 0, 0, -0.22, Math.PI / 2));
    g.add(part(cyl, 0xb02a10, 0.085, 0.05, 0.085, 0, 0, -0.55, Math.PI / 2));
    g.add(part(box, 0x2a2a2e, 0.06, 0.14, 0.08, 0, -0.11, -0.05, 0.2));
    g.add(part(box, 0xff5a1f, 0.03, 0.03, 0.3, 0, 0.09, -0.2));
    tipZ = -0.6;
  }
  g.userData.muzzle = new THREE.Vector3(0, 0.02, tipZ);
  return g;
}

const _fwd = new THREE.Vector3();
const _right = new THREE.Vector3();
const _up = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _origin = new THREE.Vector3();
const _end = new THREE.Vector3();
const _muzzle = new THREE.Vector3();
const _p = new THREE.Vector3();

export class Weapons {
  constructor({ scene, camera, enemies, effects, colliders }) {
    this.scene = scene;
    this.camera = camera;
    this.enemies = enemies;
    this.effects = effects;
    this.colliders = colliders;
    this.onHit = null;        // called when a shot damages an enemy (HUD hit marker)

    // Gun is drawn in its own scene on top of the world, so it never clips walls.
    this.viewScene = new THREE.Scene();
    this.viewCam = new THREE.PerspectiveCamera(70, innerWidth / innerHeight, 0.01, 10);
    this.viewScene.add(new THREE.HemisphereLight(MOOD.hemi.sky, MOOD.hemi.ground, 1.2));
    const key = new THREE.DirectionalLight(MOOD.sun.color, 1.2);
    key.position.set(1, 2, 1);
    this.viewScene.add(key);
    this.holder = new THREE.Group();
    this.viewScene.add(this.holder);
    this.models = WEAPONS.map((w) => {
      const m = createViewModel(w.id);
      m.visible = false;
      this.holder.add(m);
      return m;
    });
    this.flash = new THREE.Mesh(
      new THREE.PlaneGeometry(0.22, 0.22),
      new THREE.MeshBasicMaterial({ color: 0xffb040, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }),
    );
    this.flash.visible = false;
    this.holder.add(this.flash);

    // Rocket pool
    const rocketGeo = new THREE.CylinderGeometry(0.07, 0.07, 0.5, 8);
    rocketGeo.rotateX(Math.PI / 2);
    const rocketMat = new THREE.MeshLambertMaterial({ color: 0x55603f });
    const tipMat = new THREE.MeshBasicMaterial({ color: 0xffa040 });
    const tipGeo = new THREE.SphereGeometry(0.1, 8, 6);
    this.rockets = [];
    for (let i = 0; i < 12; i++) {
      const m = new THREE.Mesh(rocketGeo, rocketMat);
      const tip = new THREE.Mesh(tipGeo, tipMat);
      tip.position.z = -0.28;
      m.add(tip);
      m.visible = false;
      scene.add(m);
      this.rockets.push({ mesh: m, pos: m.position, dir: new THREE.Vector3(), life: 0, active: false, trailT: 0, age: 0 });
    }

    this.bobT = 0;
    this.reset();
  }

  reset() {
    this.ammo = WEAPONS.map((w) => w.startAmmo);
    this.current = 0;
    this.cooldown = 0;
    this.switchT = 0;
    this.kick = 0;
    this.flashT = 0;
    for (const r of this.rockets) { r.active = false; r.mesh.visible = false; }
    this.models.forEach((m, i) => (m.visible = i === 0));
  }

  get weapon() { return WEAPONS[this.current]; }
  get currentAmmo() { return this.ammo[this.current]; }

  resize(aspect) {
    this.viewCam.aspect = aspect;
    this.viewCam.updateProjectionMatrix();
  }

  select(i) {
    if (i === this.current || i < 0 || i >= WEAPONS.length) return;
    if (this.ammo[i] <= 0) return;   // can't pick an empty weapon
    this.models[this.current].visible = false;
    this.current = i;
    this.models[i].visible = true;
    this.switchT = SWITCH_TIME;
    this.cooldown = Math.max(this.cooldown, SWITCH_TIME * 0.6);
  }

  addAmmo(id, n) {
    const i = WEAPONS.findIndex((w) => w.id === id);
    if (i < 0 || this.ammo[i] >= WEAPONS[i].maxAmmo) return false;
    this.ammo[i] = Math.min(WEAPONS[i].maxAmmo, this.ammo[i] + n);
    return true;
  }

  // Per rendered frame: switching, firing, gun animation.
  update(dt, input, player) {
    WEAPONS.forEach((w, i) => { if (input.wasPressed(w.key)) this.select(i); });
    const wheel = Math.sign(input.consumeWheel());
    if (wheel !== 0) {
      for (let k = 1; k < WEAPONS.length; k++) {
        const i = (this.current + wheel * k + WEAPONS.length * k) % WEAPONS.length;
        if (this.ammo[i] > 0) { this.select(i); break; }
      }
    }

    this.cooldown -= dt;
    this.switchT = Math.max(0, this.switchT - dt);
    const wantsFire = input.mouseLeft || input.anyDown(KEYS.fire);
    if (wantsFire && this.cooldown <= 0 && this.switchT <= 0) {
      if (this.ammo[this.current] > 0) this.fire();
    }
    // Out of ammo: fall back to the pistol.
    if (this.ammo[this.current] <= 0 && this.cooldown <= 0) this.select(0);

    this.animate(dt, player);
  }

  fire() {
    const w = this.weapon;
    this.cooldown = w.cooldown;
    if (w.startAmmo !== Infinity) this.ammo[this.current]--;
    this.kick = w.recoil;
    this.flashT = 0.05;

    const cam = this.camera;
    cam.getWorldDirection(_fwd);
    _right.crossVectors(_fwd, cam.up).normalize();
    _up.crossVectors(_right, _fwd).normalize();
    _origin.copy(cam.position);
    _muzzle.copy(_origin).addScaledVector(_fwd, 0.7).addScaledVector(_right, 0.22).addScaledVector(_up, -0.18);

    if (w.projectile) { this.launchRocket(); return; }

    // Hitscan: pellets add up per enemy, then damage is applied once.
    const hits = new Map();
    for (let i = 0; i < w.pellets; i++) {
      const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * w.spread;
      _dir.copy(_fwd).addScaledVector(_right, Math.cos(a) * r).addScaledVector(_up, Math.sin(a) * r).normalize();
      const wd = raycastWorld(_origin, _dir, RANGE, this.colliders);
      const eh = this.enemies.raycast(_origin, _dir, wd);
      const dist = eh ? eh.dist : wd;
      _end.copy(_origin).addScaledVector(_dir, dist);
      this.effects.tracer(_muzzle, _end);
      if (eh) {
        hits.set(eh.enemy, (hits.get(eh.enemy) || 0) + w.damage);
        this.effects.puff(_end, 0xff2a10, 0.14);
      } else if (wd < RANGE) {
        this.effects.puff(_end.addScaledVector(_dir, -0.05), 0xc8c0b0, 0.12);
        this.effects.smokePuff(_end, 0xb8b0a0, 0.25, 0.5);
      }
    }
    for (const [e, dmg] of hits) this.enemies.damage(e, dmg);
    if (hits.size && this.onHit) this.onHit();
  }

  launchRocket() {
    const r = this.rockets.find((x) => !x.active);
    if (!r) return;
    const P = this.weapon.projectile;
    r.active = true;
    r.pos.copy(_origin);
    r.dir.copy(_fwd);
    r.life = P.life;
    r.age = 0;
    r.trailT = 0;
    r.mesh.lookAt(_p.copy(r.pos).sub(r.dir));   // geometry points down -z
    r.mesh.visible = false;                      // shown after a moment (not in your face)
  }

  // Per physics tick: move rockets, collide, explode.
  tick(dt) {
    const P = WEAPONS[2].projectile;
    for (const r of this.rockets) {
      if (!r.active) continue;
      r.life -= dt;
      r.age += dt;
      if (r.age > 0.05) r.mesh.visible = true;
      const step = P.speed * dt;
      const wd = raycastWorld(r.pos, r.dir, step, this.colliders);
      const eh = this.enemies.raycast(r.pos, r.dir, Math.min(wd, step));
      if (eh) {
        this.enemies.damage(eh.enemy, P.direct);
        if (this.onHit) this.onHit();
        this.explode(r, _p.copy(r.pos).addScaledVector(r.dir, eh.dist));
        continue;
      }
      if (wd < step) { this.explode(r, _p.copy(r.pos).addScaledVector(r.dir, Math.max(0, wd - 0.1))); continue; }
      r.pos.addScaledVector(r.dir, step);
      if (r.life <= 0) { this.explode(r, r.pos); continue; }
      r.trailT -= dt;
      if (r.trailT <= 0 && r.age > 0.05) {
        r.trailT = 0.02;
        this.effects.smokePuff(_p.copy(r.pos).addScaledVector(r.dir, 0.35), 0xb0aca6, 0.35, 0.9);
      }
    }
  }

  explode(r, at) {
    const P = WEAPONS[2].projectile;
    r.active = false;
    r.mesh.visible = false;
    this.effects.explosion(at, P.radius, this.camera.position);
    if (this.enemies.splash(at, P.radius, P.splash) > 0 && this.onHit) this.onHit();
  }

  animate(dt, player) {
    const speed = player.onGround ? player.horizontalSpeed() : 0;
    this.bobT += dt * (4 + speed * 0.5);
    const bobAmt = Math.min(1, speed / 13) * 0.02;
    this.kick = Math.max(0, this.kick - dt * 1.2);
    const lower = this.switchT / SWITCH_TIME;
    this.holder.position.set(
      0.22 + Math.cos(this.bobT) * bobAmt,
      -0.2 - Math.abs(Math.sin(this.bobT)) * bobAmt - lower * 0.35,
      -0.35 + this.kick * 0.8,
    );
    this.holder.rotation.x = this.kick * 1.5;

    this.flashT -= dt;
    const tip = this.models[this.current].userData.muzzle;
    this.flash.visible = this.flashT > 0;
    this.flash.position.copy(tip);
    this.flash.rotation.z = Math.random() * Math.PI;
  }
}
