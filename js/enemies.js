import * as THREE from 'three';
import { moveAndCollide, findGroundBelow, rayAABB, raycastWorld } from './physics.js';
import { NAV } from './arena.js';
import { HELI, HeliSystem, createHeliMesh } from './heli.js';
import { sound } from './audio.js';

// ---------------------------------------------------------------------------
// Enemy tuning
// ---------------------------------------------------------------------------
export const ENEMY_TYPES = {
  heli: HELI,   // boss: see heli.js
  grunt: {
    hp: 60, speed: 8, accel: 40, radius: 0.45, height: 1.9, score: 100,
    color: 0x4b5320, gearColor: 0x2b2f24, eyeColor: 0xff2a10,   // olive assault trooper, red visor
    meleeRange: 1.9, meleeDamage: 10, meleeWindup: 0.3, meleeCooldown: 1.0,
  },
  imp: {
    hp: 90, speed: 6, accel: 30, radius: 0.4, height: 1.7, score: 200,
    color: 0xb59a6a, gearColor: 0x6e5a3a, eyeColor: 0xffa020,   // desert grenadier, amber visor
    preferMin: 10, preferMax: 20,          // keeps this distance from the player
    fireWindup: 0.45, fireCooldown: [1.8, 3.0],
    fireballSpeed: 13, fireballDamage: 15, fireballRadius: 0.3,
  },
};

// ---------------------------------------------------------------------------
// Model factory: the ONE place to swap in Kenney .glb models later.
// Must return an Object3D whose origin is at the feet, facing +z.
// userData.bodyMat (optional) is flashed white when the enemy is hit.
// ---------------------------------------------------------------------------
const geoCache = {};
const visorGeo = new THREE.BoxGeometry(0.34, 0.07, 0.06);
const packGeo = new THREE.BoxGeometry(0.42, 0.5, 0.2);
const helmetGeo = new THREE.SphereGeometry(1, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2);
const gearMats = {};
const visorMats = {};

export function createMesh(type) {
  if (type === 'heli') return createHeliMesh();
  const T = ENEMY_TYPES[type];
  const g = new THREE.Group();
  const r = T.radius;
  const geo = geoCache[type] ||= new THREE.CapsuleGeometry(r, T.height - 2 * r, 4, 10);
  const bodyMat = new THREE.MeshLambertMaterial({ color: T.color });
  const gear = gearMats[type] ||= new THREE.MeshLambertMaterial({ color: T.gearColor });
  const visor = visorMats[type] ||= new THREE.MeshBasicMaterial({ color: T.eyeColor });
  const add = (geom, mat, x, y, z, sx = 1, sy = 1, sz = 1) => {
    const m = new THREE.Mesh(geom, mat);
    m.position.set(x, y, z); m.scale.set(sx, sy, sz);
    m.castShadow = true;
    g.add(m);
    return m;
  };
  add(geo, bodyMat, 0, T.height / 2, 0);                                        // body
  add(helmetGeo, gear, 0, T.height - r * 0.9, 0, r * 1.12, r * 1.0, r * 1.12);  // helmet
  add(visorGeo, visor, 0, T.height - 0.33, r * 0.92);                            // glowing visor
  add(packGeo, gear, 0, T.height * 0.58, -r * 0.95);                             // backpack
  add(packGeo, gear, 0, T.height * 0.55, r * 0.75, 1.9, 0.9, 0.6);               // chest vest
  g.userData.bodyMat = bodyMat;
  return g;
}

const SPAWN_TIME = 0.6;
const tmpA = new THREE.Vector3();
const tmpB = new THREE.Vector3();

export class EnemyManager {
  constructor(scene, effects) {
    this.scene = scene;
    this.effects = effects;
    this.list = [];
    this.onKill = null;
    this.heli = new HeliSystem(scene, effects);

    // Fireball pool
    const fbGeo = new THREE.SphereGeometry(ENEMY_TYPES.imp.fireballRadius, 12, 8);
    const fbMat = new THREE.MeshBasicMaterial({ color: 0xff7a1a });
    const glowGeo = new THREE.SphereGeometry(ENEMY_TYPES.imp.fireballRadius * 1.8, 12, 8);
    const glowMat = new THREE.MeshBasicMaterial({
      color: 0xff3a00, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false,
    });
    this.fireballs = [];
    for (let i = 0; i < 30; i++) {
      const m = new THREE.Mesh(fbGeo, fbMat);
      m.add(new THREE.Mesh(glowGeo, glowMat));
      m.visible = false;
      scene.add(m);
      this.fireballs.push({ mesh: m, pos: m.position, vel: new THREE.Vector3(), life: 0, active: false });
    }
  }

  get alive() { return this.list.length; }
  get boss() { return this.list.find((e) => e.type === 'heli') || null; }

  spawn(type, pos, opts = {}) {
    const T = ENEMY_TYPES[type];
    const mesh = createMesh(type);
    mesh.position.copy(pos);
    this.scene.add(mesh);
    if (type === 'heli') {
      // Gunship flies in from outside the arena: no spawn-in effect.
      const e = {
        type, T, mesh, pos: mesh.position, vel: new THREE.Vector3(),
        hp: opts.hp || T.hp, maxHp: opts.hp || T.hp, dead: false, spawnT: 0, flash: 0, age: 0,
        mode: 'orbit', modeT: 9, theta: Math.atan2(pos.z, pos.x), orbitDir: Math.random() < 0.5 ? -1 : 1,
        yaw: Math.atan2(-pos.x, -pos.z), losT: 0, hasLOS: false,
        gunT: 3, burstLeft: 0, shotT: 0, missileT: 5,
      };
      this.list.push(e);
      return e;
    }
    mesh.scale.setScalar(0.05);
    sound.spawn(pos);
    this.effects.burst(tmpA.copy(pos).setY(pos.y + 0.5), 0xff3a10, 10, 1.2, 0.25);
    this.list.push({
      type, T, mesh,
      pos: mesh.position, vel: new THREE.Vector3(),
      hp: T.hp, dead: false, onGround: false,
      spawnT: SPAWN_TIME,
      attackT: 0.5 + Math.random(), windupT: 0,
      flash: 0,
      losT: 0, hasLOS: false,
      strafeDir: Math.random() < 0.5 ? -1 : 1, strafeT: 1 + Math.random() * 2,
      stuckT: 0, sideT: 0, sideDir: 1,
    });
  }

  clear() {
    for (const e of this.list) this.disposeEnemy(e);
    this.list.length = 0;
    for (const f of this.fireballs) { f.active = false; f.mesh.visible = false; }
    this.heli.clear();
  }

  disposeEnemy(e) {
    this.scene.remove(e.mesh);
    if (e.mesh.userData.bodyMat) e.mesh.userData.bodyMat.dispose();
  }

  box(e) {
    const r = e.T.radius;
    return {
      min: { x: e.pos.x - r, y: e.pos.y, z: e.pos.z - r },
      max: { x: e.pos.x + r, y: e.pos.y + e.T.height, z: e.pos.z + r },
    };
  }

  // Closest enemy hit by a ray, within maxDist. Returns { enemy, dist } or null.
  raycast(o, d, maxDist) {
    let best = null, bestDist = maxDist;
    for (const e of this.list) {
      if (e.dead) continue;
      const t = rayAABB(o, d, this.box(e), bestDist);
      if (t < bestDist) { bestDist = t; best = e; }
    }
    return best ? { enemy: best, dist: bestDist } : null;
  }

  // Every enemy along a ray (nearest first), within maxDist.
  raycastAll(o, d, maxDist) {
    const out = [];
    for (const e of this.list) {
      if (e.dead) continue;
      const t = rayAABB(o, d, this.box(e), maxDist);
      if (t < maxDist) out.push({ enemy: e, dist: t });
    }
    return out.sort((a, b) => a.dist - b.dist);
  }

  // Is a small sphere at p (radius r) touching any enemy?
  touching(p, r) {
    for (const e of this.list) {
      if (e.spawnT > 0) continue;
      const cy = Math.min(Math.max(p.y, e.pos.y), e.pos.y + e.T.height);
      if (Math.hypot(p.x - e.pos.x, p.y - cy, p.z - e.pos.z) < r + e.T.radius) return true;
    }
    return false;
  }

  damage(e, amount) {
    if (e.dead) return;
    e.hp -= amount;
    e.flash = 0.08;
    if (e.hp <= 0) this.kill(e);
  }

  // Damage everything within radius, falling off linearly with distance.
  // Returns how many enemies were hit.
  splash(center, radius, amount) {
    let n = 0;
    for (const e of this.list.slice()) {
      const cy = Math.min(Math.max(center.y, e.pos.y), e.pos.y + e.T.height);
      const d = Math.hypot(e.pos.x - center.x, cy - center.y, e.pos.z - center.z) - e.T.radius;
      if (d < radius) { this.damage(e, amount * (1 - Math.max(0, d) / radius)); n++; }
    }
    return n;
  }

  kill(e) {
    e.dead = true;
    if (e.type !== 'heli') sound.death(e.pos, e.type);
    if (e.type === 'heli') {
      // Gunship goes down in a chain of explosions.
      for (let i = 0; i < 4; i++) {
        tmpA.set(e.pos.x + (Math.random() - 0.5) * 4, e.pos.y + Math.random() * 2, e.pos.z + (Math.random() - 0.5) * 6);
        this.effects.explosion(tmpA, 6, this.viewer);
      }
    }
    this.effects.burst(tmpA.copy(e.pos).setY(e.pos.y + e.T.height * 0.5), e.T.color, 14, 1.0, 0.3);
    this.effects.burst(tmpA, 0xff2200, 6, 0.8, 0.2);
    this.disposeEnemy(e);
    const i = this.list.indexOf(e);
    if (i >= 0) this.list.splice(i, 1);
    if (this.onKill) this.onKill(e);
  }

  // Where to walk to reach the player (handles getting up to the balconies).
  navTarget(e, pp) {
    if (pp.y > NAV.upperY) {
      const r = pp.z < 0 ? NAV.north : NAV.south;
      const nearFoot = Math.hypot(e.pos.x - r.bottom[0], e.pos.z - r.bottom[1]) < 2;
      if (nearFoot || r.onRamp(e.pos)) return tmpB.set(r.top[0], 0, r.top[1]);   // climb all the way up
      if (e.pos.y < NAV.upperY) return tmpB.set(r.bottom[0], 0, r.bottom[1]);    // go to the ramp
    }
    return tmpB.set(pp.x, 0, pp.z);
  }

  throwFireball(e, player) {
    const f = this.fireballs.find((x) => !x.active);
    if (!f) return;
    f.pos.set(e.pos.x, e.pos.y + e.T.height * 0.75, e.pos.z);
    player.eyePosition(tmpA).y -= 0.5;            // aim at the chest
    f.vel.subVectors(tmpA, f.pos).normalize().multiplyScalar(e.T.fireballSpeed);
    f.life = 6;
    f.active = true;
    f.mesh.visible = true;
  }

  update(dt, player, colliders) {
    const pp = player.pos;
    this.viewer = player.pos;
    for (const e of this.list) {
      const T = e.T;
      if (e.type === 'heli') {
        this.heli.updateHeli(e, dt, player, colliders);
        e.flash = Math.max(0, e.flash - dt);
        e.mesh.userData.bodyMat.emissive.setRGB(e.flash > 0 ? 0.8 : 0, e.flash > 0 ? 0.8 : 0, e.flash > 0 ? 0.8 : 0);
        continue;
      }

      // Spawn-in: grow from nothing, harmless meanwhile.
      if (e.spawnT > 0) {
        e.spawnT -= dt;
        e.mesh.scale.setScalar(Math.max(0.05, 1 - e.spawnT / SPAWN_TIME));
        continue;
      }

      const dx = pp.x - e.pos.x, dz = pp.z - e.pos.z, dy = pp.y - e.pos.y;
      const dist = Math.hypot(dx, dz);
      let wx = 0, wz = 0;

      if (e.type === 'grunt') {
        // Chase, then melee with a short wind-up.
        const tgt = this.navTarget(e, pp);
        wx = tgt.x - e.pos.x; wz = tgt.z - e.pos.z;
        const inRange = dist < T.meleeRange && Math.abs(dy) < 1.5;
        if (inRange) { wx = 0; wz = 0; }
        e.attackT -= dt;
        if (e.windupT > 0) {
          e.windupT -= dt;
          if (e.windupT <= 0) {
            if (dist < T.meleeRange + 0.6 && Math.abs(dy) < 1.5) player.takeDamage(T.meleeDamage);
            e.attackT = T.meleeCooldown;
          }
        } else if (inRange && e.attackT <= 0) {
          e.windupT = T.meleeWindup;
          sound.swing(e.pos);
        }
      } else {
        // Imp: keep distance, strafe, throw slow fireballs when it can see you.
        e.losT -= dt;
        if (e.losT <= 0) {
          e.losT = 0.25;
          tmpA.set(e.pos.x, e.pos.y + T.height * 0.75, e.pos.z);
          const eye = player.eyePosition(new THREE.Vector3());
          const dir = eye.sub(tmpA);
          const len = dir.length();
          dir.divideScalar(len);
          e.hasLOS = raycastWorld(tmpA, dir, len, colliders) >= len - 0.3;
        }
        e.noLosT = e.hasLOS ? 0 : (e.noLosT || 0) + dt;
        e.strafeT -= dt;
        if (e.strafeT <= 0) { e.strafeDir *= -1; e.strafeT = 1.5 + Math.random() * 1.5; }
        if (e.hasLOS) {
          if (dist < T.preferMin) { wx = -dx; wz = -dz; }
          else if (dist > T.preferMax) { wx = dx; wz = dz; }
          else { wx = -dz * e.strafeDir; wz = dx * e.strafeDir; }
        } else if (e.noLosT < 2.5 && dist < T.preferMax && Math.abs(dy) < NAV.upperY) {
          // Close but blocked by cover: circle sideways (and back a bit) to find an angle.
          // If that doesn't work within 2.5 s, fall through to hunting the player down.
          wx = -dz * e.strafeDir - dx * 0.3; wz = dx * e.strafeDir - dz * 0.3;
        } else {
          const tgt = this.navTarget(e, pp);
          wx = tgt.x - e.pos.x; wz = tgt.z - e.pos.z;
        }
        e.attackT -= dt;
        if (e.windupT > 0) {
          e.windupT -= dt;
          wx = 0; wz = 0;   // stands still while winding up: a readable tell
          if (e.windupT <= 0) {
            if (e.hasLOS) { this.throwFireball(e, player); sound.throwFire(e.pos); }
            const [a, b] = T.fireCooldown;
            e.attackT = a + Math.random() * (b - a);
          }
        } else if (e.hasLOS && e.attackT <= 0 && dist < 45) {
          e.windupT = T.fireWindup;
        }
      }

      // Unstick: if blocked for a moment, sidestep for a bit.
      let wl = Math.hypot(wx, wz);
      if (wl > 0) { wx /= wl; wz /= wl; }
      if (e.sideT > 0) {
        e.sideT -= dt;
        const sx = -wz * e.sideDir, sz = wx * e.sideDir;
        wx = sx; wz = sz;
      }

      // Separation from other enemies.
      for (const o of this.list) {
        if (o === e) continue;
        const ox = e.pos.x - o.pos.x, oz = e.pos.z - o.pos.z;
        const d2 = ox * ox + oz * oz;
        const min = T.radius + o.T.radius + 0.2;
        if (d2 > 0.0001 && d2 < min * min && Math.abs(e.pos.y - o.pos.y) < 1.5) {
          const d = Math.sqrt(d2);
          wx += (ox / d) * 1.5; wz += (oz / d) * 1.5;
        }
      }
      wl = Math.hypot(wx, wz);
      if (wl > 1) { wx /= wl; wz /= wl; }

      // Accelerate toward wish velocity.
      const tx = wx * T.speed, tz = wz * T.speed;
      const ax = tx - e.vel.x, az = tz - e.vel.z;
      const al = Math.hypot(ax, az), step = T.accel * dt;
      if (al <= step) { e.vel.x = tx; e.vel.z = tz; }
      else { e.vel.x += (ax / al) * step; e.vel.z += (az / al) * step; }

      const before = tmpA.copy(e.pos);
      const bx = before.x, bz = before.z;
      const wasGrounded = e.onGround;
      e.vel.y -= 26 * dt;
      const res = moveAndCollide(e.pos, e.vel, T.radius, T.height, colliders, dt,
        { stepHeight: wasGrounded ? 0.35 : 0 });
      e.onGround = res.grounded;
      if (!e.onGround && wasGrounded && e.vel.y <= 0) {
        const g = findGroundBelow(e.pos, T.radius, colliders, 0.35);
        if (g !== null) { e.pos.y = g; e.vel.y = 0; e.onGround = true; }
      }

      const moved = Math.hypot(e.pos.x - bx, e.pos.z - bz);
      if (wl > 0.1 && moved < T.speed * dt * 0.25) {
        e.stuckT += dt;
        if (e.stuckT > 0.35) { e.stuckT = 0; e.sideT = 1.0; e.sideDir = Math.random() < 0.5 ? -1 : 1; }
      } else {
        e.stuckT = 0;
      }

      // Visuals: face the player, flash white when hit, lean in during wind-up.
      e.mesh.rotation.y = Math.atan2(dx, dz);
      e.mesh.rotation.x = e.windupT > 0 ? 0.25 : 0;
      e.flash = Math.max(0, e.flash - dt);
      const bm = e.mesh.userData.bodyMat;
      if (bm) {
        if (e.flash > 0) bm.emissive.setRGB(0.9, 0.9, 0.9);
        else if (e.windupT > 0) bm.emissive.setRGB(0.6, 0.15, 0);
        else bm.emissive.setRGB(0, 0, 0);
      }
    }

    this.updateFireballs(dt, player, colliders);
    this.heli.update(dt, player, colliders);
  }

  // Auto-aim helper: the enemy closest to the aim direction (within maxAngle
  // radians) that is in clear view. Returns an aim point or null.
  aimTarget(o, fwd, maxAngle, colliders, out) {
    let best = null, bestAng = maxAngle;
    for (const e of this.list) {
      if (e.spawnT > 0) continue;
      tmpA.set(e.pos.x, e.pos.y + e.T.height * (e.type === 'heli' ? 0.5 : 0.6), e.pos.z);
      const v = tmpB.subVectors(tmpA, o);
      const dist = v.length();
      if (dist < 0.5 || dist > 120) continue;
      v.divideScalar(dist);
      const ang = Math.acos(Math.min(1, v.dot(fwd)));
      if (ang >= bestAng) continue;
      if (raycastWorld(o, v, dist, colliders) < dist - 0.5) continue;
      bestAng = ang;
      best = out.copy(tmpA);
    }
    return best;
  }

  updateFireballs(dt, player, colliders) {
    const R = ENEMY_TYPES.imp.fireballRadius;
    for (const f of this.fireballs) {
      if (!f.active) continue;
      f.life -= dt;
      const speed = f.vel.length();
      const step = speed * dt;
      const dir = tmpA.copy(f.vel).divideScalar(speed);
      const wd = raycastWorld(f.pos, dir, step, colliders);
      f.pos.addScaledVector(dir, Math.min(wd, step));

      // Hit the player? (distance to the player's vertical body segment)
      const py = Math.min(Math.max(f.pos.y, player.pos.y), player.pos.y + 1.8);
      const pd = Math.hypot(f.pos.x - player.pos.x, f.pos.y - py, f.pos.z - player.pos.z);
      if (pd < R + 0.4) {
        player.takeDamage(ENEMY_TYPES.imp.fireballDamage);
        this.effects.burst(f.pos, 0xff7a1a, 8, 0.5, 0.2);
        sound.fizzle(f.pos);
        f.active = false; f.mesh.visible = false;
        continue;
      }
      if (wd < step || f.life <= 0) {
        this.effects.burst(f.pos, 0xff7a1a, 6, 0.4, 0.2);
        sound.fizzle(f.pos);
        f.active = false; f.mesh.visible = false;
      }
    }
  }
}
