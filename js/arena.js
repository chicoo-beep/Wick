import * as THREE from 'three';
import { PLAYER_CFG } from './player.js';

// Grey-box arena: 64 x 64 m, two height levels (ground y=0, balconies y=4),
// two ramps, pillars and low walls for cover. Open sky.
//
// Top view (north = -z is "forward" at spawn):
//
//   +------------------- NORTH BALCONY (y=4) -------------------+
//   |  ##                    [crate]                       ##   |
//   +--+-----------------------------------------------------+--+
//   |R |                                                      |  |
//   |A |      []            ====            []                |  |
//   |M |                                                      |  |
//   |P |                                                      |  |
//   |  |   ||                 ■                  ||           |  |
//   |  |                                                      |R |
//   |  |      []            ====            []                |A |
//   |  |                                                      |M |
//   |  |                     (spawn)                          |P |
//   +--+-----------------------------------------------------+--+
//   |  ##                    [crate]                       ##   |
//   +------------------- SOUTH BALCONY (y=4) -------------------+
//
//   [] tall pillar   ==== / || low cover wall   ■ hop-up block   ## balcony pillar

// Jump pads: where each pad sits and where it should land you.
export const JUMP_PADS = [
  { at: [20, -17],  land: [20, 4, -27.5] },   // north-east  -> north balcony
  { at: [0, -18.5], land: [0, 4, -25.5] },    // centre-north -> north balcony
  { at: [-20, 17],  land: [-20, 4, 27.5] },   // south-west  -> south balcony
];
const PAD_RADIUS = 1.3;

// Pickup spots [x, y, z]. Rockets sit on the centre block: high risk, high reward.
export const PICKUP_SPOTS = [
  { type: 'health',  at: [-24, 0, 2] },
  { type: 'health',  at: [24, 0, -2] },
  { type: 'health',  at: [-22, 4, -28] },
  { type: 'health',  at: [22, 4, 28] },
  { type: 'armor',   at: [0, 0, -8] },
  { type: 'armor',   at: [0, 4, 30.5] },
  { type: 'shells',  at: [-12, 0, 4] },
  { type: 'shells',  at: [12, 0, -4] },
  { type: 'shells',  at: [-8, 4, 28] },
  { type: 'shells',  at: [8, 4, -28] },
  { type: 'rockets', at: [0, 1, 0] },
];

// Enemy spawn points [x, y, z]: ground corners and both balconies.
export const SPAWN_POINTS = [
  [-24, 0, -18], [24, 0, -21], [-25, 0, 20], [24, 0, 18], [-8, 0, -21], [8, 0, 21],
  [-24, 4, -28], [24, 4, -28], [-24, 4, 28], [24, 4, 28], [-6, 4, -28], [6, 4, 28],
];

// Simple navigation: to reach a balcony from the ground, walk to the bottom of
// its ramp, then up to the top. North balcony = west ramp, south = east ramp.
export const NAV = {
  upperY: 3.5,   // above this an enemy/player counts as "on the upper level"
  north: { bottom: [-29.5, -5], top: [-29.5, -27], onRamp: (p) => p.x < -26.6 && p.z < -6 },
  south: { bottom: [29.5, 5],   top: [29.5, 27],   onRamp: (p) => p.x > 26.6 && p.z > 6 },
};
const PAD_APEX = 2.8;      // how far above the landing height the arc peaks

// Velocity that flies from `from` to `to` peaking PAD_APEX above the landing spot.
function launchVelocity(from, to, g) {
  const up = to.y + PAD_APEX - from.y;
  const vy = Math.sqrt(2 * g * up);
  const t = vy / g + Math.sqrt((2 * PAD_APEX) / g);
  return new THREE.Vector3((to.x - from.x) / t, vy, (to.z - from.z) / t);
}

export const ARENA = {
  size: 64,
  wallHeight: 12,
  upperY: 4,        // height of the upper level
  balconyDepth: 8,
  rampWidth: 5,
  rampLength: 16,
  rampSteps: 20,    // collision stairs per ramp (0.2 m each)
};

const sharedBox = new THREE.BoxGeometry(1, 1, 1);
const matCache = new Map();
function mat(color, opts = {}) {
  const key = color + JSON.stringify(opts);
  if (!matCache.has(key)) matCache.set(key, new THREE.MeshLambertMaterial({ color, ...opts }));
  return matCache.get(key);
}

function addStatic(scene, mesh) {
  mesh.matrixAutoUpdate = false;
  mesh.updateMatrix();
  scene.add(mesh);
  return mesh;
}

// Box by centre-x, bottom-y, centre-z and size. Adds mesh + collider.
function addBox(ctx, x, y, z, w, h, d, color) {
  const m = new THREE.Mesh(sharedBox, mat(color));
  m.scale.set(w, h, d);
  m.position.set(x, y + h / 2, z);
  addStatic(ctx.scene, m);
  ctx.colliders.push({
    min: { x: x - w / 2, y, z: z - d / 2 },
    max: { x: x + w / 2, y: y + h, z: z + d / 2 },
  });
  return m;
}

// Ramp running along z between x0..x1, from zLow (y=0) up to zHigh (y=height).
// Visual: one smooth wedge. Collision: thin stairs the player auto-steps.
function addRamp(ctx, x0, x1, zLow, zHigh, height, steps, color) {
  const v = [
    // sloped top
    x0, 0, zLow,  x1, 0, zLow,  x1, height, zHigh,
    x0, 0, zLow,  x1, height, zHigh,  x0, height, zHigh,
    // high-end face
    x0, 0, zHigh,  x0, height, zHigh,  x1, height, zHigh,
    x0, 0, zHigh,  x1, height, zHigh,  x1, 0, zHigh,
    // sides
    x0, 0, zLow,  x0, height, zHigh,  x0, 0, zHigh,
    x1, 0, zLow,  x1, 0, zHigh,  x1, height, zHigh,
  ];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  g.computeVertexNormals();
  addStatic(ctx.scene, new THREE.Mesh(g, mat(color, { side: THREE.DoubleSide })));

  const len = zHigh - zLow;
  for (let i = 0; i < steps; i++) {
    const za = zLow + (len * i) / steps;
    const zb = zLow + (len * (i + 1)) / steps;
    ctx.colliders.push({
      min: { x: x0, y: 0, z: Math.min(za, zb) },
      max: { x: x1, y: (height * (i + 1)) / steps, z: Math.max(za, zb) },
    });
  }
}

// ---------------------------------------------------------------------------
// MOOD — every look-and-feel value in one place. Retune here (e.g. when Kenney
// models arrive) without touching layout or gameplay code.
// ---------------------------------------------------------------------------
export const MOOD = {
  sky: 0x1c0b07,
  fog: { color: 0x1c0b07, near: 20, far: 85 },
  colors: {
    floorBase: '#2b2522',   // floor tile (canvas texture)
    floorGrout: '#120e0c',
    wall: 0x4a2c22,          // rust
    upper: 0x3b2f2a,
    ramp: 0x5a3a2c,
    pillar: 0x3a3533,        // charcoal
    cover: 0x5b3424,
  },
  hemi: { sky: 0xff7a4a, ground: 0x2a3348, intensity: 0.9 },   // red-orange above, blue-grey below
  sun: { color: 0xffb07a, intensity: 1.1, pos: [10, 40, 5] },  // warm light from above
  lava: { color: 0xff5a10, pulse: 0.15 },                      // self-lit trim, no lights needed
  panel: { color: 0xff2a10 },                                  // glowing pillar panels
  pad: { color: 0x30ffb0 },                                    // jump pads: cool green stands out on red
  pointLight: { color: 0xff4a1a, intensity: 70, distance: 26, height: 7, flicker: 0.2 },
};

function makeFloorTexture() {
  const N = 128;
  const c = document.createElement('canvas');
  c.width = c.height = N;
  const g = c.getContext('2d');
  g.fillStyle = MOOD.colors.floorBase;
  g.fillRect(0, 0, N, N);
  // grit
  for (let i = 0; i < 900; i++) {
    const v = Math.random() < 0.5 ? 0 : 255;
    g.fillStyle = `rgba(${v},${v},${v},${Math.random() * 0.06})`;
    g.fillRect(Math.random() * N, Math.random() * N, 2, 2);
  }
  // grout lines + a faint bevel
  g.fillStyle = MOOD.colors.floorGrout;
  g.fillRect(0, 0, N, 3);
  g.fillRect(0, 0, 3, N);
  g.fillStyle = 'rgba(255,255,255,0.05)';
  g.fillRect(3, 3, N - 3, 2);
  g.fillRect(3, 3, 2, N - 3);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

function applyLighting(scene) {
  scene.background = new THREE.Color(MOOD.sky);
  scene.fog = new THREE.Fog(MOOD.fog.color, MOOD.fog.near, MOOD.fog.far);
  scene.add(new THREE.HemisphereLight(MOOD.hemi.sky, MOOD.hemi.ground, MOOD.hemi.intensity));
  const sun = new THREE.DirectionalLight(MOOD.sun.color, MOOD.sun.intensity);
  sun.position.set(...MOOD.sun.pos);
  scene.add(sun);
}

// Visual-only box (no collider): lava trim, glowing panels.
function addGlow(scene, material, x, y, z, w, h, d) {
  const m = new THREE.Mesh(sharedBox, material);
  m.scale.set(w, h, d);
  m.position.set(x, y + h / 2, z);
  return addStatic(scene, m);
}

const PILLARS = [[-10, -8], [10, -8], [-10, 8], [10, 8]];

export function buildArena(scene) {
  const ctx = { scene, colliders: [] };
  applyLighting(scene);
  const A = ARENA;
  const H = A.size / 2;                 // 32
  const U = A.upperY;
  const bz = H - A.balconyDepth;        // balcony inner edge, |z| = 24

  // Floor + outer walls
  const floor = addBox(ctx, 0, -1, 0, A.size, 1, A.size, 0xffffff);
  const floorTex = makeFloorTexture();
  floorTex.repeat.set(A.size / 2, A.size / 2);   // 2 m tiles
  floor.material = new THREE.MeshLambertMaterial({ map: floorTex });
  addBox(ctx, 0, 0, -H - 0.5, A.size + 2, A.wallHeight, 1, MOOD.colors.wall);
  addBox(ctx, 0, 0,  H + 0.5, A.size + 2, A.wallHeight, 1, MOOD.colors.wall);
  addBox(ctx, -H - 0.5, 0, 0, 1, A.wallHeight, A.size, MOOD.colors.wall);
  addBox(ctx,  H + 0.5, 0, 0, 1, A.wallHeight, A.size, MOOD.colors.wall);

  // Upper level: north and south balconies (solid blocks, top at y=4)
  addBox(ctx, 0, 0, -(bz + H) / 2, A.size, U, A.balconyDepth, MOOD.colors.upper);
  addBox(ctx, 0, 0,  (bz + H) / 2, A.size, U, A.balconyDepth, MOOD.colors.upper);

  // Ramps: west one climbs north, east one climbs south
  const rx = H - A.rampWidth;           // 27
  addRamp(ctx, -H, -rx, -bz + A.rampLength, -bz, U, A.rampSteps, MOOD.colors.ramp);
  addRamp(ctx,  rx,  H,  bz - A.rampLength,  bz, U, A.rampSteps, MOOD.colors.ramp);

  // Ground floor: 4 tall pillars
  for (const [x, z] of PILLARS) {
    addBox(ctx, x, 0, z, 2.5, 8, 2.5, MOOD.colors.pillar);
  }
  // Ground floor: low cover walls (chest-high, ~2.2 m hides your body)
  addBox(ctx, 0, 0, -13, 6, 2.2, 1, MOOD.colors.cover);
  addBox(ctx, 0, 0,  13, 6, 2.2, 1, MOOD.colors.cover);
  addBox(ctx, -18, 0, 0, 1, 2.2, 6, MOOD.colors.cover);
  addBox(ctx,  18, 0, 0, 1, 2.2, 6, MOOD.colors.cover);
  // Centre hop-up block (1 m, jumpable)
  addBox(ctx, 0, 0, 0, 3, 1, 3, MOOD.colors.cover);

  // Upper level cover: pillars and crates on both balconies
  for (const s of [-1, 1]) {
    const z = s * (H - 4);
    addBox(ctx, -14, U, z, 1.5, 4, 1.5, MOOD.colors.pillar);
    addBox(ctx,  14, U, z, 1.5, 4, 1.5, MOOD.colors.pillar);
    addBox(ctx, 0, U, z, 3, 1.2, 2, MOOD.colors.cover);
  }

  // --- Mood: lava trim (self-lit, cheap) ---
  const lavaMat = new THREE.MeshBasicMaterial({ color: MOOD.lava.color });
  const T = 0.25, P = 0.12;                         // trim height, how far it sticks out
  addGlow(scene, lavaMat, -H + P / 2, 0, (bz - 8) / 2, P, T, bz + 8);   // west wall (stops at ramp)
  addGlow(scene, lavaMat,  H - P / 2, 0, -(bz - 8) / 2, P, T, bz + 8);  // east wall
  for (const s of [-1, 1]) {
    const face = s * bz - s * P / 2;
    addGlow(scene, lavaMat, 0, 0, face, 2 * rx, T, P);                 // base of balcony front
    addGlow(scene, lavaMat, 0, U - 0.15, face, A.size, 0.15, P);       // glowing balcony lip
  }

  // --- Mood: glowing panels + a few point lights on the tall pillars ---
  const panelMat = new THREE.MeshBasicMaterial({ color: MOOD.panel.color });
  const L = MOOD.pointLight;
  const lights = [];
  for (const [x, z] of PILLARS) {
    addGlow(scene, panelMat, x, 5, z, 2.62, 1.3, 1.6);   // sticks out on +-x faces
    addGlow(scene, panelMat, x, 5, z, 1.6, 1.3, 2.62);   // sticks out on +-z faces
    const pl = new THREE.PointLight(L.color, L.intensity, L.distance, 2);
    pl.position.set(x, L.height, z);
    pl.userData.phase = Math.random() * 10;
    scene.add(pl);
    lights.push(pl);
  }

  // --- Jump pads ---
  const padMat = new THREE.MeshBasicMaterial({ color: MOOD.pad.color });
  const ringMat = new THREE.MeshBasicMaterial({ color: MOOD.pad.color });
  const beamMat = new THREE.MeshBasicMaterial({
    color: MOOD.pad.color, transparent: true, opacity: 0.18,
    blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
  });
  const discGeo = new THREE.CylinderGeometry(PAD_RADIUS * 0.8, PAD_RADIUS * 0.8, 0.12, 24);
  const ringGeo = new THREE.TorusGeometry(PAD_RADIUS, 0.09, 6, 32);
  const beamGeo = new THREE.CylinderGeometry(PAD_RADIUS * 0.75, PAD_RADIUS, 3, 24, 1, true);
  const pads = JUMP_PADS.map(({ at, land }) => {
    const pos = new THREE.Vector3(at[0], 0, at[1]);
    const group = new THREE.Group();
    group.position.copy(pos);
    const disc = new THREE.Mesh(discGeo, padMat);
    disc.position.y = 0.06;
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.1;
    const beam = new THREE.Mesh(beamGeo, beamMat);
    beam.position.y = 1.5;
    group.add(disc, ring, beam);
    scene.add(group);
    const target = new THREE.Vector3(...land);
    return { pos, beam, flash: 0, velocity: launchVelocity(pos, target, PLAYER_CFG.gravity) };
  });

  // Called every physics tick: launch the player if standing on a pad.
  function checkJumpPads(player, dt) {
    for (const p of pads) {
      p.flash = Math.max(0, p.flash - dt * 3);
      if (player.pos.y > 0.5 || player.vel.y > 0.1) continue;
      const dx = player.pos.x - p.pos.x, dz = player.pos.z - p.pos.z;
      if (dx * dx + dz * dz > PAD_RADIUS * PAD_RADIUS) continue;
      player.launch(p.velocity);
      p.flash = 1;
    }
  }

  const baseLava = new THREE.Color(MOOD.lava.color);
  function update(t) {
    for (const p of pads) {
      const k = 1 + 0.15 * Math.sin(t * 4) + p.flash * 1.2;   // breathing beam, bright flash on use
      p.beam.scale.set(1, k, 1);
      p.beam.position.y = 1.5 * k;
    }
    beamMat.opacity = 0.14 + 0.06 * Math.sin(t * 4);
    const k = 1 - MOOD.lava.pulse + MOOD.lava.pulse * (0.5 + 0.5 * Math.sin(t * 2.2));
    lavaMat.color.copy(baseLava).multiplyScalar(k);
    for (const pl of lights) {
      const ph = pl.userData.phase;
      const f = Math.sin(t * 7 + ph) * 0.5 + Math.sin(t * 13.3 + ph * 2) * 0.5;
      pl.intensity = L.intensity * (1 + L.flicker * f);
    }
  }

  return {
    colliders: ctx.colliders,
    update,
    checkJumpPads,
    spawn: new THREE.Vector3(0, 0, 18),
    spawnYaw: 0, // facing north
  };
}
