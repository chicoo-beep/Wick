import * as THREE from 'three';
import { Input } from './input.js';
import { Player, KEYS } from './player.js';
import { buildArena, MOOD } from './arena.js';
import { Effects } from './effects.js';
import { EnemyManager } from './enemies.js';
import { Weapons } from './weapons.js';
import { Pickups } from './pickups.js';
import { WaveManager } from './waves.js';
import { Hud } from './hud.js';
import { Allies } from './allies.js';

const FIXED_DT = 1 / 120;   // physics tick
const MAX_STEPS = 8;        // avoid spiral of death after a long stall

// --- renderer / scene / camera ---
const canvas = document.getElementById('game');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
renderer.setSize(innerWidth, innerHeight);
renderer.autoClear = false;  // world, then gun on top
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = MOOD.exposure;

const scene = new THREE.Scene();   // sky, fog and lights come from arena.js (MOOD)
const BASE_FOV = 90;
const camera = new THREE.PerspectiveCamera(BASE_FOV, innerWidth / innerHeight, 0.05, 1000);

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
const allies = new Allies(scene, enemies, effects, arena.colliders);

let score = 0;
enemies.onKill = (e) => { score += e.T.score; };
weapons.onHit = () => hud.hitMarker();
pickups.onPickup = (msg, color) => hud.toast(msg, color);
waves.onWaveStart = (n) => hud.showBanner(`WAVE ${n}`, 2);
waves.onBoss = () => hud.showBanner('GUNSHIP INBOUND', 3);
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
  camera.fov = BASE_FOV;
  camera.updateProjectionMatrix();
  player.reset(arena.spawn, arena.spawnYaw);
  enemies.clear();
  effects.clear();
  weapons.reset();
  pickups.reset();
  waves.reset();
  allies.reset();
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

// --- automatic quality: if FPS stays low while playing, drop shadows and resolution ---
let lowQuality = false, slowTime = 0;
function autoQuality(fps) {
  if (lowQuality || state !== 'playing') return;
  slowTime = fps < 45 ? slowTime + 0.5 : 0;
  if (slowTime >= 3) {
    lowQuality = true;
    arena.setShadows(false);
    renderer.setPixelRatio(1);
    renderer.setSize(innerWidth, innerHeight);
  }
}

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
    // God mode toggle (G): no damage + unlimited ammo.
    if (KEYS.god.some((k) => input.wasPressed(k))) {
      player.god = !player.god;
      weapons.infiniteAmmo = player.god;
      hud.toast(player.god ? 'GOD MODE ON' : 'GOD MODE OFF', 0xf2b705);
    }
    if (KEYS.sentry.some((k) => input.wasPressed(k))) {
      if (!allies.deploySentry(player)) hud.toast(`SENTRY RECHARGING ${Math.ceil(allies.sentryCooldown)}s`, 0x7fe8ff);
    }
    if (KEYS.robots.some((k) => input.wasPressed(k))) {
      allies.setRobots(!allies.robotsOn);
      hud.toast(allies.robotsOn ? 'ROBOTS ON' : 'ROBOTS OFF', 0x7fe8ff);
    }
    if (KEYS.autoAim.some((k) => input.wasPressed(k))) {
      weapons.autoAim = !weapons.autoAim;
      hud.toast(weapons.autoAim ? 'AUTO-AIM ON' : 'AUTO-AIM OFF', 0x7fe8ff);
    }
    if (KEYS.boss.some((k) => input.wasPressed(k)) && !waves.summonBoss()) hud.toast('GUNSHIP ALREADY HERE', 0xff6a3a);
    const m = input.consumeMouse();
    const sens = camera.fov / BASE_FOV;   // slower look while zoomed
    player.look(m.x * sens, m.y * sens);

    acc += dt;
    let steps = 0;
    while (acc >= FIXED_DT && steps < MAX_STEPS) {
      player.update(FIXED_DT, input, arena.colliders);
      arena.checkJumpPads(player, FIXED_DT);
      enemies.update(FIXED_DT, player, arena.colliders);
      allies.update(FIXED_DT, player, (performance.now() / 1000));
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
  if (effects.shake > 0) {   // explosion camera shake
    const k = effects.shake * effects.shake;
    camera.position.x += (Math.random() - 0.5) * 0.35 * k;
    camera.position.y += (Math.random() - 0.5) * 0.35 * k;
    camera.rotation.z += (Math.random() - 0.5) * 0.04 * k;
  }
  arena.update(t);
  pickups.animate(t);
  if (state === 'playing') {
    weapons.update(dt, input, player);
    // Sniper zoom: ease the field of view.
    const targetFov = weapons.zoomed ? weapons.weapon.zoomFov : BASE_FOV;
    if (Math.abs(camera.fov - targetFov) > 0.05) {
      camera.fov += (targetFov - camera.fov) * Math.min(1, dt * 18);
      camera.updateProjectionMatrix();
    }
    effects.update(dt);
    hud.update(dt, { player, weapons, wave: waves.wave, score, boss: enemies.boss, allies });
    if (player.dead) gameOver();
  }

  renderer.clear();
  renderer.render(scene, camera);
  renderer.clearDepth();
  renderer.render(weapons.viewScene, weapons.viewCam);
  input.endFrame();

  fpsFrames++; fpsTime += dt;
  if (fpsTime >= 0.5) {
    const fps = fpsFrames / fpsTime;
    autoQuality(fps);
    fpsEl.textContent = `${Math.round(fps)} FPS${lowQuality ? ' · LOW' : ''}`;
    fpsFrames = 0; fpsTime = 0;
  }
}
requestAnimationFrame(frame);
