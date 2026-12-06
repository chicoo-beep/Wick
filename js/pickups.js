import * as THREE from 'three';
import { PICKUP_SPOTS } from './arena.js';
import { PLAYER_CFG } from './player.js';
import { sound } from './audio.js';

// ---------------------------------------------------------------------------
// Pickup tuning. apply() returns a HUD message if picked up, or null if it
// isn't needed (e.g. full health), so it stays on the floor.
// ---------------------------------------------------------------------------
export const PICKUP_TYPES = {
  health: {
    color: 0x3cff6a, respawn: 20,
    apply(player) {
      if (player.health >= PLAYER_CFG.maxHealth) return null;
      player.health = Math.min(PLAYER_CFG.maxHealth, player.health + 25);
      return '+25 HEALTH';
    },
  },
  armor: {
    color: 0x3c9cff, respawn: 25,
    apply(player) {
      if (player.armor >= PLAYER_CFG.maxArmor) return null;
      player.armor = Math.min(PLAYER_CFG.maxArmor, player.armor + 25);
      return '+25 ARMOUR';
    },
  },
  shells: {
    color: 0xffc23c, respawn: 15,
    apply(player, weapons) { return weapons.addAmmo('shotgun', 8) ? '+8 SHELLS' : null; },
  },
  ammo: {
    color: 0x7dd34a, respawn: 20,
    apply(player, weapons) {
      const got = [
        weapons.addAmmo('rifle', 60), weapons.addAmmo('minigun', 100),
        weapons.addAmmo('sniper', 5), weapons.addAmmo('grenade', 3),
      ].some(Boolean);
      return got ? '+AMMO CRATE' : null;
    },
  },
  rockets: {
    color: 0xff3c3c, respawn: 35,
    apply(player, weapons) { return weapons.addAmmo('rocket', 2) ? '+2 ROCKETS' : null; },
  },
};

// Model factory: the ONE place to swap in Kenney pickup models.
const box = new THREE.BoxGeometry(1, 1, 1);
const octa = new THREE.OctahedronGeometry(0.35);
const cyl = new THREE.CylinderGeometry(0.12, 0.12, 0.6, 10);
export function createMesh(type) {
  const T = PICKUP_TYPES[type];
  const mat = new THREE.MeshBasicMaterial({ color: T.color });
  const g = new THREE.Group();
  const add = (geo, sx, sy, sz, x = 0, y = 0, z = 0, rz = 0) => {
    const m = new THREE.Mesh(geo, mat);
    m.scale.set(sx, sy, sz); m.position.set(x, y, z); m.rotation.z = rz;
    g.add(m);
  };
  if (type === 'health') { add(box, 0.6, 0.2, 0.2); add(box, 0.2, 0.6, 0.2); }
  else if (type === 'armor') { add(octa, 1, 1.3, 1); }
  else if (type === 'shells') { add(box, 0.45, 0.3, 0.3); }
  else if (type === 'ammo') { add(box, 0.6, 0.35, 0.4); add(box, 0.62, 0.08, 0.42, 0, 0.12, 0); }
  else { add(cyl, 1, 1, 1, -0.12, 0, 0, 0.3); add(cyl, 1, 1, 1, 0.12, 0, 0, 0.3); }
  return g;
}

export class Pickups {
  constructor(scene) {
    this.onPickup = null;
    this.items = PICKUP_SPOTS.map(({ type, at }) => {
      const mesh = createMesh(type);
      const base = new THREE.Vector3(at[0], at[1] + 0.7, at[2]);
      mesh.position.copy(base);
      scene.add(mesh);
      return { type, T: PICKUP_TYPES[type], mesh, base, timer: 0, phase: Math.random() * 6 };
    });
  }

  reset() {
    for (const it of this.items) { it.timer = 0; it.mesh.visible = true; }
  }

  update(dt, player, weapons) {
    for (const it of this.items) {
      if (it.timer > 0) {
        it.timer -= dt;
        if (it.timer <= 0) it.mesh.visible = true;
        continue;
      }
      const dx = player.pos.x - it.base.x, dz = player.pos.z - it.base.z;
      const dy = player.pos.y + 0.9 - it.base.y;
      if (dx * dx + dz * dz > 1.3 * 1.3 || Math.abs(dy) > 1.5) continue;
      const msg = it.T.apply(player, weapons);
      if (!msg) continue;
      it.timer = it.T.respawn;
      sound.pickup(it.type);
      it.mesh.visible = false;
      if (this.onPickup) this.onPickup(msg, it.T.color);
    }
  }

  // Spin and bob (per rendered frame).
  animate(t) {
    for (const it of this.items) {
      if (!it.mesh.visible) continue;
      it.mesh.rotation.y = t * 2 + it.phase;
      it.mesh.position.y = it.base.y + Math.sin(t * 3 + it.phase) * 0.12;
    }
  }
}
