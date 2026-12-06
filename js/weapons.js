import * as THREE from 'three';
import { raycastWorld, bounceMove } from './physics.js';
import { MOOD } from './arena.js';
import { KEYS } from './player.js';
import { sound } from './audio.js';

// ---------------------------------------------------------------------------
// Weapon tuning. Keys 1-7 select; mouse wheel cycles.
//   hitscan:    damage per pellet, pellets, spread (radians), optional pierce
//   projectile: rocket (straight, explodes on contact) or grenade (arcs, bounces, fuse)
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
    projectile: { kind: 'rocket', speed: 28, direct: 80, splash: 120, radius: 5, life: 4 },
  },
  {
    id: 'rifle', name: 'ASSAULT RIFLE', key: 'Digit4',
    damage: 14, pellets: 1, spread: 0.018, cooldown: 0.095,
    startAmmo: 120, maxAmmo: 300, recoil: 0.03,
  },
  {
    id: 'minigun', name: 'MINIGUN', key: 'Digit5',
    damage: 10, pellets: 1, spread: 0.04, cooldown: 0.04, spinUp: 0.45,
    startAmmo: 200, maxAmmo: 500, recoil: 0.012,
  },
  {
    id: 'sniper', name: 'SNIPER RIFLE', key: 'Digit6',
    damage: 150, pellets: 1, spread: 0.025, zoomSpread: 0, pierce: 3, zoomFov: 25,
    cooldown: 1.1, startAmmo: 10, maxAmmo: 30, recoil: 0.25,
  },
  {
    id: 'grenade', name: 'GRENADE LAUNCHER', key: 'Digit7',
    cooldown: 0.7, startAmmo: 8, maxAmmo: 24, recoil: 0.14,
    projectile: { kind: 'grenade', speed: 22, lift: 4, gravity: 20, fuse: 2.0, splash: 110, radius: 4.5, bounce: 0.45 },
  },
];

const RANGE = 250;
const SWITCH_TIME = 0.25;
const VIEW_POS = new THREE.Vector3(0.2, -0.19, -0.48);   // where the gun sits in view space

// ---------------------------------------------------------------------------
// First-person gun models: the ONE place to swap in Kenney weapon models.
// Each returns a Group in view space; userData.muzzle marks the barrel tip.
// ---------------------------------------------------------------------------
const box = new THREE.BoxGeometry(1, 1, 1);
const cyl = new THREE.CylinderGeometry(1, 1, 1, 14);
const matCache = new Map();
function mat(color) {
  if (!matCache.has(color)) matCache.set(color, new THREE.MeshLambertMaterial({ color }));
  return matCache.get(color);
}
// Box part: size, position, optional x-rotation.
function bx(g, color, sx, sy, sz, x, y, z, rx = 0) {
  const m = new THREE.Mesh(box, mat(color));
  m.scale.set(sx, sy, sz); m.position.set(x, y, z); m.rotation.x = rx;
  g.add(m); return m;
}
// Tube part lying along z: radius, length, position.
function tube(g, color, r, len, x, y, z) {
  const m = new THREE.Mesh(cyl, mat(color));
  m.scale.set(r, len, r); m.position.set(x, y, z); m.rotation.x = Math.PI / 2;
  g.add(m); return m;
}

const GUNMETAL = 0x2c2f33, DARK = 0x1c1d20, STEEL = 0x6b7076, WOOD = 0x6b4325, OLIVE = 0x4b5320,
  TAN = 0x9c8458, ACCENT = 0xf2b705;

export function createViewModel(id) {
  const g = new THREE.Group();
  let tipZ = -0.3;
  if (id === 'pistol') {
    bx(g, GUNMETAL, 0.05, 0.06, 0.24, 0, 0.02, -0.1);          // slide
    bx(g, DARK, 0.045, 0.04, 0.2, 0, -0.02, -0.08);             // frame
    bx(g, DARK, 0.045, 0.12, 0.06, 0, -0.08, 0.0, 0.25);        // grip
    bx(g, ACCENT, 0.052, 0.008, 0.06, 0, 0.052, -0.18);         // front sight stripe
    tipZ = -0.23;
  } else if (id === 'shotgun') {
    tube(g, GUNMETAL, 0.024, 0.62, -0.026, 0.02, -0.3);
    tube(g, GUNMETAL, 0.024, 0.62, 0.026, 0.02, -0.3);
    bx(g, WOOD, 0.09, 0.07, 0.22, 0, -0.03, -0.18);             // fore-end
    bx(g, STEEL, 0.1, 0.09, 0.16, 0, 0.0, 0.0);                 // receiver
    bx(g, WOOD, 0.08, 0.1, 0.2, 0, -0.06, 0.16, -0.25);         // stock
    tipZ = -0.62;
  } else if (id === 'rocket') {
    tube(g, OLIVE, 0.07, 0.8, 0, 0.02, -0.22);
    tube(g, DARK, 0.078, 0.06, 0, 0.02, -0.6);
    tube(g, DARK, 0.078, 0.06, 0, 0.02, 0.16);
    bx(g, DARK, 0.04, 0.1, 0.05, 0, -0.09, -0.05, 0.2);         // grip
    bx(g, ACCENT, 0.02, 0.05, 0.12, 0.07, 0.07, -0.12);         // sight
    tipZ = -0.64;
  } else if (id === 'rifle') {
    bx(g, DARK, 0.06, 0.08, 0.34, 0, 0.0, -0.12);               // receiver
    tube(g, GUNMETAL, 0.016, 0.3, 0, 0.015, -0.43);              // barrel
    bx(g, OLIVE, 0.065, 0.06, 0.18, 0, 0.0, -0.32);              // handguard
    bx(g, DARK, 0.045, 0.14, 0.06, 0, -0.1, -0.12, 0.25);        // magazine
    bx(g, DARK, 0.04, 0.1, 0.05, 0, -0.08, 0.02, 0.3);           // grip
    bx(g, OLIVE, 0.05, 0.08, 0.16, 0, -0.01, 0.13);              // stock
    bx(g, GUNMETAL, 0.03, 0.03, 0.12, 0, 0.06, -0.1);            // optic
    tipZ = -0.58;
  } else if (id === 'minigun') {
    const barrels = new THREE.Group();
    barrels.position.set(0, 0, -0.3);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      tube(barrels, STEEL, 0.014, 0.5, Math.cos(a) * 0.04, Math.sin(a) * 0.04, 0);
    }
    tube(barrels, DARK, 0.06, 0.03, 0, 0, -0.18);
    tube(barrels, DARK, 0.06, 0.03, 0, 0, 0.1);
    g.add(barrels);
    g.userData.barrels = barrels;
    bx(g, GUNMETAL, 0.13, 0.13, 0.22, 0, 0, 0.02);               // motor housing
    bx(g, ACCENT, 0.135, 0.02, 0.1, 0, 0.06, 0.02);              // hazard band
    bx(g, OLIVE, 0.12, 0.14, 0.12, -0.1, -0.06, 0.04);           // ammo box
    tipZ = -0.56;
  } else if (id === 'sniper') {
    tube(g, GUNMETAL, 0.014, 0.55, 0, 0.015, -0.48);              // long barrel
    bx(g, TAN, 0.06, 0.07, 0.4, 0, -0.01, -0.12);                 // stock / body
    tube(g, DARK, 0.03, 0.22, 0, 0.08, -0.1);                     // scope
    tube(g, DARK, 0.036, 0.03, 0, 0.08, -0.22);
    bx(g, DARK, 0.04, 0.1, 0.05, 0, -0.08, -0.02, 0.3);           // grip
    bx(g, TAN, 0.05, 0.1, 0.16, 0, -0.03, 0.14, -0.15);           // butt
    tipZ = -0.76;
  } else if (id === 'grenade') {
    tube(g, GUNMETAL, 0.05, 0.36, 0, 0.02, -0.26);                // fat barrel
    tube(g, DARK, 0.085, 0.14, 0, -0.03, -0.02);                  // drum
    bx(g, OLIVE, 0.07, 0.07, 0.2, 0, 0.03, 0.08);                 // body
    bx(g, DARK, 0.04, 0.1, 0.05, 0, -0.1, 0.06, 0.25);            // grip
    bx(g, ACCENT, 0.075, 0.015, 0.08, 0, 0.07, -0.06);
    tipZ = -0.45;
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
    this.infiniteAmmo = false; // god mode
    this.autoAim = true;       // aim assist: snap shots to the enemy nearest the crosshair

    // Gun is drawn in its own scene on top of the world, so it never clips walls.
    this.viewScene = new THREE.Scene();
    this.viewCam = new THREE.PerspectiveCamera(70, innerWidth / innerHeight, 0.01, 10);
    this.viewScene.add(new THREE.HemisphereLight(MOOD.hemi.sky, MOOD.hemi.ground, 1.6));
    const key = new THREE.DirectionalLight(MOOD.sun.color, 2.2);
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
      new THREE.PlaneGeometry(0.16, 0.16),
      new THREE.MeshBasicMaterial({ color: 0xffb040, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }),
    );
    this.flash.visible = false;
    this.holder.add(this.flash);

    // Projectile pools
    this.projectiles = [];
    const rocketGeo = new THREE.CylinderGeometry(0.07, 0.07, 0.5, 8);
    rocketGeo.rotateX(Math.PI / 2);
    const rocketMat = new THREE.MeshLambertMaterial({ color: 0x55603f });
    const glowMat = new THREE.MeshBasicMaterial({ color: 0xffa040 });
    const tipGeo = new THREE.SphereGeometry(0.1, 8, 6);
    const grenadeGeo = new THREE.SphereGeometry(0.12, 10, 8);
    const grenadeMat = new THREE.MeshLambertMaterial({ color: 0x3f4a2c });
    const blinkGeo = new THREE.SphereGeometry(0.04, 6, 4);
    for (let i = 0; i < 24; i++) {
      const kind = i < 12 ? 'rocket' : 'grenade';
      const m = new THREE.Mesh(kind === 'rocket' ? rocketGeo : grenadeGeo, kind === 'rocket' ? rocketMat : grenadeMat);
      const glow = new THREE.Mesh(kind === 'rocket' ? tipGeo : blinkGeo, glowMat);
      if (kind === 'rocket') glow.position.z = -0.28; else glow.position.y = 0.12;
      m.add(glow);
      m.castShadow = true;
      m.visible = false;
      scene.add(m);
      this.projectiles.push({ kind, mesh: m, pos: m.position, vel: new THREE.Vector3(), life: 0, age: 0, trailT: 0, active: false, P: null });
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
    this.spin = 0;
    this.zoomed = false;
    for (const p of this.projectiles) { p.active = false; p.mesh.visible = false; }
    this.models.forEach((m, i) => (m.visible = i === 0));
  }

  get weapon() { return WEAPONS[this.current]; }
  get currentAmmo() { return this.infiniteAmmo && this.ammo[this.current] !== Infinity ? '∞' : this.ammo[this.current]; }

  resize(aspect) {
    this.viewCam.aspect = aspect;
    this.viewCam.updateProjectionMatrix();
  }

  select(i) {
    if (i === this.current || i < 0 || i >= WEAPONS.length) return;
    if (this.ammo[i] <= 0 && !this.infiniteAmmo) return;   // can't pick an empty weapon
    this.models[this.current].visible = false;
    this.current = i;
    this.models[i].visible = true;
    this.switchT = SWITCH_TIME;
    this.spin = 0;
    sound.switchWeapon();
    this.cooldown = Math.max(this.cooldown, SWITCH_TIME * 0.6);
  }

  addAmmo(id, n) {
    const i = WEAPONS.findIndex((w) => w.id === id);
    if (i < 0 || this.ammo[i] >= WEAPONS[i].maxAmmo) return false;
    this.ammo[i] = Math.min(WEAPONS[i].maxAmmo, this.ammo[i] + n);
    return true;
  }

  // Per rendered frame: switching, zoom, firing, gun animation.
  update(dt, input, player) {
    WEAPONS.forEach((w, i) => { if (input.wasPressed(w.key)) this.select(i); });
    const wheel = Math.sign(input.consumeWheel());
    if (wheel !== 0) {
      for (let k = 1; k < WEAPONS.length; k++) {
        const i = ((this.current + wheel * k) % WEAPONS.length + WEAPONS.length) % WEAPONS.length;
        if (this.ammo[i] > 0 || this.infiniteAmmo) { this.select(i); break; }
      }
    }

    const w = this.weapon;
    this.zoomed = !!w.zoomFov && (input.mouseRight || input.anyDown(KEYS.zoom)) && this.switchT <= 0;

    this.cooldown -= dt;
    this.switchT = Math.max(0, this.switchT - dt);
    const wantsFire = input.mouseLeft || input.anyDown(KEYS.fire);
    const hasAmmo = this.ammo[this.current] > 0 || this.infiniteAmmo;

    // Minigun spins up before it fires, and spins down when you let go.
    if (w.spinUp) {
      if (wantsFire && hasAmmo && this.spin === 0) sound.spinUp();
      this.spin = wantsFire && hasAmmo ? Math.min(1, this.spin + dt / w.spinUp) : Math.max(0, this.spin - dt / 0.8);
      const barrels = this.models[this.current].userData.barrels;
      if (barrels) barrels.rotation.z += this.spin * dt * 40;
    }
    const spunUp = !w.spinUp || this.spin >= 1;

    if (wantsFire && hasAmmo && spunUp && this.cooldown <= 0 && this.switchT <= 0) this.fire();
    // Out of ammo: fall back to the pistol.
    if (!hasAmmo && this.cooldown <= 0) this.select(0);

    this.animate(dt, player);
  }

  fire() {
    const w = this.weapon;
    this.cooldown = w.cooldown;
    if (w.startAmmo !== Infinity && !this.infiniteAmmo) this.ammo[this.current]--;
    this.kick = w.recoil;
    this.flashT = 0.05;
    sound.shot(w.id);

    const cam = this.camera;
    cam.getWorldDirection(_fwd);
    _right.crossVectors(_fwd, cam.up).normalize();
    _up.crossVectors(_right, _fwd).normalize();
    _origin.copy(cam.position);
    // Aim assist: bend the shot toward the enemy closest to the crosshair (within ~11°).
    if (this.autoAim && !this.zoomed && this.enemies.aimTarget(_origin, _fwd, 0.19, this.colliders, _p)) {
      _fwd.subVectors(_p, _origin).normalize();
      _right.crossVectors(_fwd, cam.up).normalize();
      _up.crossVectors(_right, _fwd).normalize();
    }
    _muzzle.copy(_origin).addScaledVector(_fwd, 0.7).addScaledVector(_right, 0.2).addScaledVector(_up, -0.17);
    if (this.zoomed) _muzzle.copy(_origin).addScaledVector(_up, -0.1);

    if (w.projectile) { this.launch(w.projectile); return; }

    // Hitscan: pellets add up per enemy, then damage is applied once.
    const spread = this.zoomed ? w.zoomSpread : w.spread;
    const hits = new Map();
    for (let i = 0; i < w.pellets; i++) {
      const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * spread;
      _dir.copy(_fwd).addScaledVector(_right, Math.cos(a) * r).addScaledVector(_up, Math.sin(a) * r).normalize();
      const wd = raycastWorld(_origin, _dir, RANGE, this.colliders);
      let endDist = wd;
      if (w.pierce) {
        // Sniper: passes through several enemies in a line.
        const list = this.enemies.raycastAll(_origin, _dir, wd).slice(0, w.pierce);
        for (const h of list) {
          hits.set(h.enemy, (hits.get(h.enemy) || 0) + w.damage);
          this.effects.burst(_p.copy(_origin).addScaledVector(_dir, h.dist), 0xff2a10, 6, 0.4, 0.15);
        }
      } else {
        const eh = this.enemies.raycast(_origin, _dir, wd);
        if (eh) {
          endDist = eh.dist;
          hits.set(eh.enemy, (hits.get(eh.enemy) || 0) + w.damage);
        }
      }
      _end.copy(_origin).addScaledVector(_dir, endDist);
      this.effects.tracer(_muzzle, _end, w.pierce ? 0.07 : 0.03);
      if (endDist < wd) {
        this.effects.puff(_end, 0xff2a10, 0.14);
      } else if (wd < RANGE) {
        this.effects.puff(_end.addScaledVector(_dir, -0.05), 0xc8c0b0, 0.12);
        if (i < 3) this.effects.smokePuff(_end, 0xb8b0a0, 0.25, 0.5);
      }
    }
    for (const [e, dmg] of hits) this.enemies.damage(e, dmg);
    if (hits.size && this.onHit) this.onHit();
  }

  launch(P) {
    const p = this.projectiles.find((x) => !x.active && x.kind === P.kind);
    if (!p) return;
    p.active = true;
    p.P = P;
    p.age = 0;
    p.trailT = 0;
    p.mesh.visible = false;                   // shown after a moment (not in your face)
    if (P.kind === 'rocket') {
      p.pos.copy(_origin);
      p.vel.copy(_fwd).multiplyScalar(P.speed);
      p.life = P.life;
      p.mesh.lookAt(_p.copy(p.pos).sub(_fwd));  // geometry points down -z
    } else {
      p.pos.copy(_origin).addScaledVector(_fwd, 0.4).addScaledVector(_up, -0.15);
      // Don't start inside a wall when firing point-blank.
      if (raycastWorld(_origin, _fwd, 0.6, this.colliders) < 0.6) p.pos.copy(_origin);
      p.vel.copy(_fwd).multiplyScalar(P.speed);
      p.vel.y += P.lift;
      p.life = P.fuse;
    }
  }

  // Per physics tick: move projectiles, collide, explode.
  tick(dt) {
    for (const p of this.projectiles) {
      if (!p.active) continue;
      const P = p.P;
      p.life -= dt;
      p.age += dt;
      if (p.age > 0.05) p.mesh.visible = true;

      if (p.kind === 'rocket') {
        const speed = p.vel.length();
        const dir = _dir.copy(p.vel).divideScalar(speed);
        const step = speed * dt;
        const wd = raycastWorld(p.pos, dir, step, this.colliders);
        const eh = this.enemies.raycast(p.pos, dir, Math.min(wd, step));
        if (eh) {
          this.enemies.damage(eh.enemy, P.direct);
          if (this.onHit) this.onHit();
          this.explode(p, _p.copy(p.pos).addScaledVector(dir, eh.dist));
          continue;
        }
        if (wd < step) { this.explode(p, _p.copy(p.pos).addScaledVector(dir, Math.max(0, wd - 0.1))); continue; }
        p.pos.addScaledVector(dir, step);
        if (p.life <= 0) { this.explode(p, p.pos); continue; }
        p.trailT -= dt;
        if (p.trailT <= 0 && p.age > 0.05) {
          p.trailT = 0.02;
          this.effects.smokePuff(_p.copy(p.pos).addScaledVector(dir, 0.35), 0xb0aca6, 0.35, 0.9);
        }
      } else {
        // Grenade: gravity, bounces off the world, explodes on an enemy or when the fuse runs out.
        p.vel.y -= P.gravity * dt;
        bounceMove(p.pos, p.vel, 0.12, this.colliders, dt, P.bounce);
        p.mesh.rotation.x += dt * 8;
        if (this.enemies.touching(p.pos, 0.25) || p.life <= 0) { this.explode(p, p.pos); continue; }
        p.trailT -= dt;
        if (p.trailT <= 0 && p.age > 0.05) {
          p.trailT = 0.05;
          this.effects.smokePuff(p.pos, 0x8a8a8a, 0.15, 0.5);
        }
      }
    }
  }

  explode(p, at) {
    const P = p.P;
    p.active = false;
    p.mesh.visible = false;
    this.effects.explosion(at, P.radius, this.camera.position);
    if (this.enemies.splash(at, P.radius, P.splash) > 0 && this.onHit) this.onHit();
  }

  animate(dt, player) {
    const speed = player.onGround ? player.horizontalSpeed() : 0;
    this.bobT += dt * (4 + speed * 0.5);
    const bobAmt = Math.min(1, speed / 13) * 0.015;
    this.kick = Math.max(0, this.kick - dt * 1.2);
    const lower = this.switchT / SWITCH_TIME;
    const shake = this.spin > 0 && this.weapon.spinUp ? (Math.random() - 0.5) * 0.004 * this.spin : 0;
    this.holder.visible = !this.zoomed;   // scope overlay replaces the gun
    this.holder.position.set(
      VIEW_POS.x + Math.cos(this.bobT) * bobAmt + shake,
      VIEW_POS.y - Math.abs(Math.sin(this.bobT)) * bobAmt - lower * 0.3 + shake,
      VIEW_POS.z + this.kick * 0.5,
    );
    this.holder.rotation.x = this.kick * 1.2;

    this.flashT -= dt;
    const tip = this.models[this.current].userData.muzzle;
    this.flash.visible = this.flashT > 0;
    this.flash.position.copy(tip);
    this.flash.rotation.z = Math.random() * Math.PI;
  }
}
