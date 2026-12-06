import * as THREE from 'three';
import { SPAWN_POINTS } from './arena.js';

// Each wave has more enemies. Enemies trickle in so the arena never floods.
export const WAVE_CFG = {
  firstDelay: 2,        // seconds before wave 1
  breakTime: 4,         // seconds between waves
  spawnInterval: 0.6,   // seconds between individual spawns
  maxAlive: 16,         // cap on enemies alive at once
  minSpawnDist: 14,     // don't spawn right next to the player
  clearBonus: 500,      // score bonus x wave number
};

export function waveComposition(n) {
  const grunts = 2 + 2 * n;                  // 4, 6, 8, 10 ...
  const imps = 1 + Math.floor(n * 0.75);     // 1, 2, 3, 4 ...
  return { grunts: Math.min(grunts, 30), imps: Math.min(imps, 15) };
}

export class WaveManager {
  constructor(enemies) {
    this.enemies = enemies;
    this.onWaveStart = null;
    this.onWaveClear = null;
    this.reset();
  }

  reset() {
    this.wave = 0;
    this.state = 'break';
    this.timer = WAVE_CFG.firstDelay;
    this.queue = [];
    this.spawnT = 0;
  }

  startWave() {
    this.wave++;
    const { grunts, imps } = waveComposition(this.wave);
    this.queue = [...Array(grunts).fill('grunt'), ...Array(imps).fill('imp')];
    for (let i = this.queue.length - 1; i > 0; i--) {   // shuffle
      const j = Math.floor(Math.random() * (i + 1));
      [this.queue[i], this.queue[j]] = [this.queue[j], this.queue[i]];
    }
    this.state = 'fighting';
    this.spawnT = 0;
    if (this.onWaveStart) this.onWaveStart(this.wave);
  }

  pickSpawn(player) {
    const far = SPAWN_POINTS.filter(([x, , z]) =>
      Math.hypot(x - player.pos.x, z - player.pos.z) > WAVE_CFG.minSpawnDist);
    const list = far.length ? far : SPAWN_POINTS;
    const [x, y, z] = list[Math.floor(Math.random() * list.length)];
    return new THREE.Vector3(x + (Math.random() - 0.5) * 2, y, z + (Math.random() - 0.5) * 2);
  }

  update(dt, player) {
    if (this.state === 'break') {
      this.timer -= dt;
      if (this.timer <= 0) this.startWave();
      return;
    }
    this.spawnT -= dt;
    if (this.queue.length && this.spawnT <= 0 && this.enemies.alive < WAVE_CFG.maxAlive) {
      this.enemies.spawn(this.queue.pop(), this.pickSpawn(player));
      this.spawnT = WAVE_CFG.spawnInterval;
    }
    if (!this.queue.length && this.enemies.alive === 0) {
      this.state = 'break';
      this.timer = WAVE_CFG.breakTime;
      if (this.onWaveClear) this.onWaveClear(this.wave, WAVE_CFG.clearBonus * this.wave);
    }
  }
}
