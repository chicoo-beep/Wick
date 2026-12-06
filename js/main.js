import * as THREE from 'three';
import { Input } from './input.js';
import { Player } from './player.js';
import { buildArena } from './arena.js';

const FIXED_DT = 1 / 120;   // physics tick
const MAX_STEPS = 8;        // avoid spiral of death after a long stall

// --- renderer / scene / camera ---
const canvas = document.getElementById('game');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
renderer.setSize(innerWidth, innerHeight);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x1a1412);
scene.fog = new THREE.Fog(0x1a1412, 30, 90);

const camera = new THREE.PerspectiveCamera(90, innerWidth / innerHeight, 0.05, 200);

scene.add(new THREE.HemisphereLight(0xffeedd, 0x332222, 1.2));
const sun = new THREE.DirectionalLight(0xffffff, 1.4);
sun.position.set(20, 40, 10);
scene.add(sun);

addEventListener('resize', () => {
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
});

// --- game objects ---
const input = new Input(canvas);
const arena = buildArena(scene);
const player = new Player();
player.spawn(arena.spawn, arena.spawnYaw);

// --- pause / pointer lock ---
const overlay = document.getElementById('overlay');
const overlayMsg = document.getElementById('overlay-msg');
let paused = true;
overlay.addEventListener('click', () => input.requestLock());
input.onLockChange = (locked) => {
  paused = !locked;
  overlay.classList.toggle('hidden', locked);
  if (!locked) overlayMsg.textContent = 'Paused — click to resume';
};

// --- debug readout (temporary, replaced by HUD in step 9) ---
const debugEl = document.getElementById('debug');
let fpsFrames = 0, fpsTime = 0, fps = 0;

// --- main loop ---
let last = performance.now();
let acc = 0;

function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min((now - last) / 1000, 0.25);
  last = now;

  if (!paused) {
    const m = input.consumeMouse();
    player.look(m.x, m.y);

    acc += dt;
    let steps = 0;
    while (acc >= FIXED_DT && steps < MAX_STEPS) {
      player.update(FIXED_DT, input, arena.colliders);
      acc -= FIXED_DT;
      steps++;
    }
    if (steps === MAX_STEPS) acc = 0;
  } else {
    input.consumeMouse();
  }

  player.applyToCamera(camera, paused ? 1 : acc / FIXED_DT);
  renderer.render(scene, camera);
  input.endFrame();

  fpsFrames++; fpsTime += dt;
  if (fpsTime >= 0.5) { fps = Math.round(fpsFrames / fpsTime); fpsFrames = 0; fpsTime = 0; }
  debugEl.textContent =
    `FPS ${fps}\nspeed ${player.horizontalSpeed().toFixed(1)} m/s\n` +
    `ground ${player.onGround ? 'yes' : 'no'}  y ${player.pos.y.toFixed(2)}`;
}
requestAnimationFrame(frame);
