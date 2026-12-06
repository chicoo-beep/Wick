import * as THREE from 'three';
import { PLAYER_CFG } from './player.js';
import * as TEX from './textures.js';

// Industrial-yard arena: 64 x 64 m, two height levels (ground y=0, balconies y=4),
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
  { type: 'ammo',    at: [-24, 0, -12] },
  { type: 'ammo',    at: [24, 0, 12] },
  { type: 'ammo',    at: [0, 4, -30.5] },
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

// ---------------------------------------------------------------------------
// MOOD — every look-and-feel value in one place (daylight industrial yard).
// ---------------------------------------------------------------------------
export const MOOD = {
  skyTop: 0x2f6fb5,
  skyHorizon: 0xcfe0ee,
  fog: { color: 0xc4d3df, near: 70, far: 260 },
  hemi: { sky: 0xcfe3ff, ground: 0x8c7b66, intensity: 1.1 },
  sun: { color: 0xfff1dc, intensity: 2.6, pos: [34, 60, 22] },
  shadows: { enabled: true, mapSize: 2048, extent: 44 },
  exposure: 1.05,
  colors: {
    yellow: 0xf2b705,
    orange: 0xe8781e,
    crane: 0xf0a020,
    tank: 0xd9d6cf,
    building: 0x8f8a80,
  },
  pad: { beam: 0xffb020 },
};

// ---------------------------------------------------------------------------
// Materials: textures tile in world units, so nothing looks stretched.
// ---------------------------------------------------------------------------
function buildMaterials() {
  const lam = (map, color = 0xffffff, extra = {}) => new THREE.MeshLambertMaterial({ map, color, ...extra });
  const tex = {
    asphalt: TEX.asphalt(), concrete: TEX.concrete(), hazard: TEX.hazard(), cinder: TEX.cinder(),
    steel: TEX.steel(), windows: TEX.windows(), lattice: TEX.lattice(),
    red: TEX.container('#8e2a1e'), blue: TEX.container('#24507a'), green: TEX.container('#3f5a2c'),
  };
  return {
    asphalt:  { mat: lam(tex.asphalt),  tile: 6 },
    concrete: { mat: lam(tex.concrete), tile: 4 },
    hazard:   { mat: lam(tex.hazard),   tile: 1.2 },
    cinder:   { mat: lam(tex.cinder),   tile: 1.6 },
    steel:    { mat: lam(tex.steel),    tile: 2 },
    yellowSteel: { mat: lam(tex.steel, MOOD.colors.yellow), tile: 2 },
    windows:  { mat: lam(tex.windows),  tile: 6 },
    red:      { mat: lam(tex.red),      tile: 2.5 },
    blue:     { mat: lam(tex.blue),     tile: 2.5 },
    green:    { mat: lam(tex.green),    tile: 2.5 },
    craneLattice: { mat: lam(tex.lattice, MOOD.colors.crane, { alphaTest: 0.5, side: THREE.DoubleSide }), tile: 2 },
    greyLattice:  { mat: lam(tex.lattice, 0x6b6e72, { alphaTest: 0.5, side: THREE.DoubleSide }), tile: 2 },
  };
}

// Box geometry whose UVs are scaled to the box's real size (texture tiles per `tile` metres).
function worldBox(w, h, d, tile) {
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.attributes.uv;
  // Face order: +x, -x, +y, -y, +z, -z (4 vertices each)
  const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++) {
    for (let v = 0; v < 4; v++) {
      const i = f * 4 + v;
      uv.setXY(i, (uv.getX(i) * dims[f][0]) / tile, (uv.getY(i) * dims[f][1]) / tile);
    }
  }
  return g;
}

function addStatic(scene, mesh, { cast = true, receive = true } = {}) {
  mesh.castShadow = cast;
  mesh.receiveShadow = receive;
  mesh.matrixAutoUpdate = false;
  mesh.updateMatrix();
  scene.add(mesh);
  return mesh;
}

// Solid box by centre-x, bottom-y, centre-z and size. Adds mesh + collider.
function addBox(ctx, x, y, z, w, h, d, matKey) {
  const visual = addVisual(ctx, x, y, z, w, h, d, matKey);
  ctx.colliders.push({
    min: { x: x - w / 2, y, z: z - d / 2 },
    max: { x: x + w / 2, y: y + h, z: z + d / 2 },
  });
  return visual;
}

// Visual-only box (no collision): trims, decals, background props.
function addVisual(ctx, x, y, z, w, h, d, matKey, opts) {
  const M = ctx.mats[matKey];
  const m = new THREE.Mesh(worldBox(w, h, d, M.tile), M.mat);
  m.position.set(x, y + h / 2, z);
  return addStatic(ctx.scene, m, opts);
}

// Ramp along z between x0..x1, from zLow (y=0) up to zHigh (y=height).
// Visual: one smooth wedge. Collision: thin stairs the player auto-steps.
function addRamp(ctx, x0, x1, zLow, zHigh, height, steps, matKey) {
  const v = [
    x0, 0, zLow,  x1, 0, zLow,  x1, height, zHigh,
    x0, 0, zLow,  x1, height, zHigh,  x0, height, zHigh,
    x0, 0, zHigh,  x0, height, zHigh,  x1, height, zHigh,
    x0, 0, zHigh,  x1, height, zHigh,  x1, 0, zHigh,
    x0, 0, zLow,  x0, height, zHigh,  x0, 0, zHigh,
    x1, 0, zLow,  x1, 0, zHigh,  x1, height, zHigh,
  ];
  const M = ctx.mats[matKey];
  const uv = [];
  for (let i = 0; i < v.length; i += 3) {
    const tri = Math.floor(i / 9);   // 0-1 slope, 2-3 back, 4-5 sides
    const [x, y, z] = [v[i], v[i + 1], v[i + 2]];
    if (tri < 2) uv.push(x / M.tile, z / M.tile);
    else if (tri < 4) uv.push(x / M.tile, y / M.tile);
    else uv.push(z / M.tile, y / M.tile);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  const mat = M.mat.clone();
  mat.side = THREE.DoubleSide;
  addStatic(ctx.scene, new THREE.Mesh(g, mat));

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

// Flat decal lying on a surface at height y (hazard paint on the ground etc.).
function addDecal(ctx, x, y, z, w, d, matKey) {
  const M = ctx.mats[matKey];
  const g = new THREE.PlaneGeometry(w, d);
  g.rotateX(-Math.PI / 2);
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * w) / M.tile, (uv.getY(i) * d) / M.tile);
  const mat = M.mat.clone();
  mat.polygonOffset = true; mat.polygonOffsetFactor = -2; mat.polygonOffsetUnits = -2;
  const m = new THREE.Mesh(g, mat);
  m.position.set(x, y + 0.005, z);
  return addStatic(ctx.scene, m, { cast: false });
}

function addCylinder(ctx, x, y, z, r, h, color, { axis = 'y', cast = true } = {}) {
  const g = new THREE.CylinderGeometry(r, r, h, 20);
  if (axis === 'x') g.rotateZ(Math.PI / 2);
  if (axis === 'z') g.rotateX(Math.PI / 2);
  const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ color }));
  m.position.set(x, y, z);
  return addStatic(ctx.scene, m, { cast });
}

// ---------------------------------------------------------------------------
// Sky: gradient dome + drifting cloud layer (unaffected by fog).
// ---------------------------------------------------------------------------
function addSky(scene) {
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(450, 32, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false,
      uniforms: { top: { value: new THREE.Color(MOOD.skyTop) }, horizon: { value: new THREE.Color(MOOD.skyHorizon) } },
      vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: 'uniform vec3 top; uniform vec3 horizon; varying vec3 vP; void main(){ float k = pow(clamp(vP.y,0.0,1.0),0.55); gl_FragColor = vec4(mix(horizon, top, k),1.0); }',
    }),
  );
  dome.renderOrder = -2;
  scene.add(dome);

  const cloudTex = TEX.clouds();
  cloudTex.repeat.set(3, 3);
  const cloudMat = new THREE.MeshBasicMaterial({ map: cloudTex, transparent: true, depthWrite: false, fog: false });
  const cloud = new THREE.Mesh(new THREE.PlaneGeometry(900, 900), cloudMat);
  cloud.rotation.x = Math.PI / 2;   // face down
  cloud.position.y = 120;
  cloud.renderOrder = -1;
  scene.add(cloud);
  return cloudTex;
}

function applyLighting(scene) {
  scene.fog = new THREE.Fog(MOOD.fog.color, MOOD.fog.near, MOOD.fog.far);
  scene.add(new THREE.HemisphereLight(MOOD.hemi.sky, MOOD.hemi.ground, MOOD.hemi.intensity));
  const sun = new THREE.DirectionalLight(MOOD.sun.color, MOOD.sun.intensity);
  sun.position.set(...MOOD.sun.pos);
  sun.target.position.set(0, 0, 0);
  const S = MOOD.shadows;
  sun.castShadow = S.enabled;
  sun.shadow.mapSize.set(S.mapSize, S.mapSize);
  Object.assign(sun.shadow.camera, { left: -S.extent, right: S.extent, top: S.extent, bottom: -S.extent, near: 1, far: 160 });
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.04;
  scene.add(sun, sun.target);
  return sun;
}

// ---------------------------------------------------------------------------
// Background set dressing outside the walls (no collision, no shadow casting).
// ---------------------------------------------------------------------------
function addLatticeTower(ctx, x, z, w, h, matKey) {
  addVisual(ctx, x, 0, z, w, h, w, matKey, { cast: false });
}

function addBackdrop(ctx) {
  const C = MOOD.colors;
  const bg = { cast: false };
  // Tower crane (north-west): lattice mast, jib over the arena, counter-weight, cab, cable.
  addLatticeTower(ctx, -46, -50, 2.2, 46, 'craneLattice');
  addVisual(ctx, -46 + 18, 46, -50, 44, 2, 2, 'craneLattice', bg);       // jib
  addVisual(ctx, -46 - 12, 46, -50, 16, 2, 2, 'craneLattice', bg);       // counter-jib
  addVisual(ctx, -46 - 17, 43.5, -50, 4, 3, 3, 'concrete', bg);          // counter-weight
  addVisual(ctx, -46, 44, -48.2, 2.5, 2.4, 2, 'yellowSteel', bg);        // cab
  addVisual(ctx, -46, 48, -50, 1.2, 6, 1.2, 'craneLattice', bg);         // top peak
  addVisual(ctx, -12, 22, -50, 0.08, 24, 0.08, 'steel', bg);             // cable
  addVisual(ctx, -12, 20.5, -50, 1.4, 1.5, 1.4, 'yellowSteel', bg);      // hook block

  // Grey scaffold towers (east)
  addLatticeTower(ctx, 52, -26, 6, 30, 'greyLattice');
  addVisual(ctx, 52, 12, -26, 7, 0.4, 7, 'steel', bg);
  addVisual(ctx, 52, 22, -26, 7, 0.4, 7, 'steel', bg);
  addLatticeTower(ctx, 58, 8, 5, 22, 'greyLattice');

  // Storage tanks with yellow pipes (south-east)
  for (const [x, z, r, h] of [[44, 50, 7, 16], [62, 38, 6, 13]]) {
    addCylinder(ctx, x, h / 2, z, r, h, C.tank, bg);
    addCylinder(ctx, x, h * 0.35, z, r + 0.05, 0.6, C.yellow, bg);
    addCylinder(ctx, x, h + 0.3, z, r * 0.6, 0.6, 0x9a978f, bg);
  }
  addCylinder(ctx, 40, 9, 36, 0.6, 16, C.yellow, { axis: 'x', cast: false });

  // Concrete buildings with windows around the yard
  for (const [x, z, w, h, d] of [
    [-60, 10, 20, 22, 30], [-48, 52, 26, 16, 14], [10, 58, 34, 20, 14], [64, -54, 22, 26, 20], [0, -64, 40, 14, 12],
  ]) {
    addVisual(ctx, x, 0, z, w, h, d, 'windows', bg);
    addVisual(ctx, x, h, z, w + 0.6, 0.6, d + 0.6, 'concrete', bg);
  }
  // Container stacks beyond the walls
  for (const [x, y, z, m] of [[-40, 0, 40, 'red'], [-40, 2.6, 40, 'blue'], [-44, 0, 30, 'green'], [44, 0, -44, 'blue'], [44, 2.6, -44, 'red']]) {
    addVisual(ctx, x, y, z, 6, 2.6, 2.5, m, bg);
  }
}

const PILLARS = [[-10, -8], [10, -8], [-10, 8], [10, 8]];

export function buildArena(scene) {
  const ctx = { scene, colliders: [], mats: buildMaterials() };
  const sun = applyLighting(scene);
  const cloudTex = addSky(scene);
  const A = ARENA;
  const H = A.size / 2;                 // 32
  const U = A.upperY;
  const bz = H - A.balconyDepth;        // balcony inner edge, |z| = 24
  const rx = H - A.rampWidth;           // 27

  // Floor + outer walls
  addBox(ctx, 0, -1, 0, A.size, 1, A.size, 'asphalt').castShadow = false;
  addBox(ctx, 0, 0, -H - 0.5, A.size + 2, A.wallHeight, 1, 'concrete');
  addBox(ctx, 0, 0,  H + 0.5, A.size + 2, A.wallHeight, 1, 'concrete');
  addBox(ctx, -H - 0.5, 0, 0, 1, A.wallHeight, A.size, 'concrete');
  addBox(ctx,  H + 0.5, 0, 0, 1, A.wallHeight, A.size, 'concrete');
  // Window band high on the inside of every outer wall + a top cap
  for (const s of [-1, 1]) {
    addVisual(ctx, 0, 6.5, s * (H - 0.05), A.size, 3.5, 0.1, 'windows', { cast: false });
    addVisual(ctx, s * (H - 0.05), 6.5, 0, 0.1, 3.5, A.size, 'windows', { cast: false });
    addVisual(ctx, 0, A.wallHeight, s * (H + 0.5), A.size + 3, 0.5, 1.6, 'concrete');
    addVisual(ctx, s * (H + 0.5), A.wallHeight, 0, 1.6, 0.5, A.size + 3, 'concrete');
  }

  // Upper level: north and south decks (solid blocks, top at y=4) with a window
  // strip on the front, a hazard-painted edge and yellow pipes on the wall above.
  for (const s of [-1, 1]) {
    addBox(ctx, 0, 0, s * (bz + H) / 2, A.size, U, A.balconyDepth, 'concrete');
    addVisual(ctx, 0, 0.9, s * (bz + 0.03), A.size - 10.2, 2.2, 0.08, 'windows', { cast: false });
    addDecal(ctx, 0, U, s * (bz + 0.3), A.size, 0.6, 'hazard');
    addDecal(ctx, 0, 0, s * (bz - 0.8), 2 * rx, 1.6, 'hazard');                   // floor paint below the deck
    addCylinder(ctx, 0, 9.5, s * (H - 0.6), 0.45, A.size, MOOD.colors.yellow, { axis: 'x' });
    addCylinder(ctx, 0, 10.6, s * (H - 0.6), 0.3, A.size, MOOD.colors.orange, { axis: 'x' });
  }

  // Ramps: west one climbs north, east one climbs south. Hazard paint at the foot.
  addRamp(ctx, -H, -rx, -bz + A.rampLength, -bz, U, A.rampSteps, 'concrete');
  addRamp(ctx,  rx,  H,  bz - A.rampLength,  bz, U, A.rampSteps, 'concrete');
  addDecal(ctx, (-H - rx) / 2, 0, -bz + A.rampLength + 0.8, A.rampWidth, 1.6, 'hazard');
  addDecal(ctx, (H + rx) / 2, 0, bz - A.rampLength - 0.8, A.rampWidth, 1.6, 'hazard');

  // Ground floor: 4 steel columns with hazard-striped concrete bases
  for (const [x, z] of PILLARS) {
    addBox(ctx, x, 0, z, 2.5, 8, 2.5, 'steel');
    addVisual(ctx, x, 0, z, 2.7, 1.2, 2.7, 'hazard');
    addVisual(ctx, x, 8, z, 3.2, 0.4, 3.2, 'yellowSteel');
  }
  // Ground floor: cinder-block cover walls (chest-high, ~2.2 m hides your body)
  addBox(ctx, 0, 0, -13, 6, 2.2, 1, 'cinder');
  addBox(ctx, 0, 0,  13, 6, 2.2, 1, 'cinder');
  addBox(ctx, -18, 0, 0, 1, 2.2, 6, 'cinder');
  addBox(ctx,  18, 0, 0, 1, 2.2, 6, 'cinder');
  // Centre hop-up block: hazard-striped concrete barrier
  addBox(ctx, 0, 0, 0, 3, 1, 3, 'hazard');

  // Upper level cover: yellow steel posts and small containers
  for (const s of [-1, 1]) {
    const z = s * (H - 4);
    addBox(ctx, -14, U, z, 1.5, 4, 1.5, 'yellowSteel');
    addBox(ctx,  14, U, z, 1.5, 4, 1.5, 'yellowSteel');
    addBox(ctx, 0, U, z, 3, 1.2, 2, s < 0 ? 'red' : 'blue');
  }

  // Yard markings: painted lanes on the asphalt
  const lineMat = new THREE.MeshLambertMaterial({ color: 0xe6c64a, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  for (const x of [-23, 23]) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(0.25, 40).rotateX(-Math.PI / 2), lineMat);
    m.position.set(x, 0.006, 0);
    addStatic(scene, m, { cast: false });
  }

  addBackdrop(ctx);

  // --- Jump pads: yellow/black hazard pads with an amber beam ---
  const padTex = TEX.padRing();
  const padMat = new THREE.MeshLambertMaterial({ map: padTex, emissive: 0x332200 });
  const beamMat = new THREE.MeshBasicMaterial({
    color: MOOD.pad.beam, transparent: true, opacity: 0.2,
    blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
  });
  const discGeo = new THREE.CylinderGeometry(PAD_RADIUS, PAD_RADIUS * 1.1, 0.14, 32);
  const beamGeo = new THREE.CylinderGeometry(PAD_RADIUS * 0.75, PAD_RADIUS, 3, 24, 1, true);
  const pads = JUMP_PADS.map(({ at, land }) => {
    const pos = new THREE.Vector3(at[0], 0, at[1]);
    const disc = new THREE.Mesh(discGeo, padMat);
    disc.position.set(pos.x, 0.07, pos.z);
    disc.receiveShadow = true;
    scene.add(disc);
    const beam = new THREE.Mesh(beamGeo, beamMat);
    beam.position.set(pos.x, 1.5, pos.z);
    scene.add(beam);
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

  function update(t) {
    cloudTex.offset.set(t * 0.002, t * 0.001);
    for (const p of pads) {
      const k = 1 + 0.15 * Math.sin(t * 4) + p.flash * 1.2;
      p.beam.scale.set(1, k, 1);
      p.beam.position.y = 1.5 * k;
    }
    beamMat.opacity = 0.16 + 0.06 * Math.sin(t * 4);
  }

  function setShadows(on) { sun.castShadow = on; }

  return {
    colliders: ctx.colliders,
    update,
    checkJumpPads,
    setShadows,
    spawn: new THREE.Vector3(0, 0, 18),
    spawnYaw: 0, // facing north
  };
}
