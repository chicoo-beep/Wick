import * as THREE from 'three';
import { Input } from './input.js';
import { Player } from './player.js';
import { buildArena } from './arena.js';
import { Effects } from './effects.js';
import { EnemyManager } from './enemies.js';
import { Weapons } from './weapons.js';
import { Pickups } from './pickups.js';
import { WaveManager } from './waves.js';
import { Hud } from './hud.js';

const FIXED_DT = 1 / 120;   // physics tick
const MAX_STEPS = 8;        // avoid spiral of death after a long stall

// --- renderer / scene / camera ---
const canvas = document.getElementById('game');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
renderer.setSize(innerWidth, innerHeight);
renderer.autoClear = false;  // world, then gun on top

const scene = new THREE.Scene();   // sky, fog and lights come from arena.js (MOOD)
const camera = new THREE.PerspectiveCamera(90, innerWidth / innerHeight, 0.05, 200);

// --- game objects ---
const input = new Input(canvas);
const arena = buildArena(scene);
const player = new Player();
const effects = new Effects(scene);
const enemies = new EnemyManager(scene, effects);
const weapons = new Weapons({ scene, camera, enemies, effects, colliders: arena.colliders });
const pickups = new Pickups(scene);
const waves = new WaveManager(enemies);
const hud = new Hud();

let score = 0;
enemies.onKill = (e) => { score += e.T.score; };
weapons.onHit = () => hud.hitMarker();
pickups.onPickup = (msg, color) => hud.toast(msg, color);
waves.onWaveStart = (n) => hud.showBanner(`WAVE ${n}`, 2);
waves.onWaveClear = (n, bonus) => { score += bonus; hud.showBanner(`WAVE ${n} CLEARED  +${bonus}`, 3); };

addEventListener('resize', () => {
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  weapons.resize(camera.aspect);
});

// --- game states: menu -> playing <-> paused -> gameover -> (restart) -> playing ---
const overlay = document.getElementById('overlay');
const overlayMsg = document.getElementById('overlay-msg');
const gameoverEl = document.getElementById('gameover');
let state = 'menu';

function restart() {
  score = 0;
  player.reset(arena.spawn, arena.spawnYaw);
  enemies.clear();
  effects.clear();
  weapons.reset();
  pickups.reset();
  waves.reset();
}

function gameOver() {
  state = 'gameover';
  document.getElementById('final-score').textContent = `SCORE ${score}`;
  document.getElementById('final-wave').textContent = `You reached wave ${waves.wave}`;
  gameoverEl.classList.remove('hidden');
  hud.show(false);
  document.exitPointerLock();
}

overlay.addEventListener('click', () => input.requestLock());
document.getElementById('restart').addEventListener('click', () => {
  restart();
  gameoverEl.classList.add('hidden');
  overlayMsg.textContent = 'Click to play';
  overlay.classList.remove('hidden');   // stays up only if the browser refuses the lock
  input.requestLock();
});

input.onLockChange = (locked) => {
  if (locked) {
    if (state === 'gameover') return;
    state = 'playing';
    overlay.classList.add('hidden');
    hud.show(true);
  } else if (state === 'playing') {
    state = 'paused';
    overlayMsg.textContent = 'Paused — click to resume';
    overlay.classList.remove('hidden');
  }
};

restart();

// --- main loop ---
const fpsEl = document.getElementById('fps');
let fpsFrames = 0, fpsTime = 0;
let last = performance.now();
let acc = 0;

function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min((now - last) / 1000, 0.1);
  last = now;
  const t = now / 1000;

  if (state === 'playing') {
    const m = input.consumeMouse();
    player.look(m.x, m.y);

    acc += dt;
    let steps = 0;
    while (acc >= FIXED_DT && steps < MAX_STEPS) {
      player.update(FIXED_DT, input, arena.colliders);
      arena.checkJumpPads(player, FIXED_DT);
      enemies.update(FIXED_DT, player, arena.colliders);
      weapons.tick(FIXED_DT);
      pickups.update(FIXED_DT, player, weapons);
      waves.update(FIXED_DT, player);
      acc -= FIXED_DT;
      steps++;
      if (player.dead) break;
    }
    if (steps === MAX_STEPS) acc = 0;
  } else {
    input.consumeMouse();
    input.consumeWheel();
  }

  player.applyToCamera(camera, state === 'playing' ? acc / FIXED_DT : 1);
  arena.update(t);
  pickups.animate(t);
  if (state === 'playing') {
    weapons.update(dt, input, player);
    effects.update(dt);
    hud.update(dt, { player, weapons, wave: waves.wave, score });
    if (player.dead) gameOver();
  }

  renderer.clear();
  renderer.render(scene, camera);
  renderer.clearDepth();
  renderer.render(weapons.viewScene, weapons.viewCam);
  input.endFrame();

  fpsFrames++; fpsTime += dt;
  if (fpsTime >= 0.5) { fpsEl.textContent = `${Math.round(fpsFrames / fpsTime)} FPS`; fpsFrames = 0; fpsTime = 0; }
}
requestAnimationFrame(frame);
