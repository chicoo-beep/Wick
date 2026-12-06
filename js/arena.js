import * as THREE from 'three';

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

const GREY = {
  floor: 0x4a4a4a,
  wall: 0x6a6a6a,
  upper: 0x5c5c5c,
  ramp: 0x7a7a7a,
  pillar: 0x8a8a8a,
  cover: 0x767676,
};

export function buildArena(scene) {
  const ctx = { scene, colliders: [] };
  const A = ARENA;
  const H = A.size / 2;                 // 32
  const U = A.upperY;
  const bz = H - A.balconyDepth;        // balcony inner edge, |z| = 24

  // Floor + outer walls
  addBox(ctx, 0, -1, 0, A.size, 1, A.size, GREY.floor);
  addBox(ctx, 0, 0, -H - 0.5, A.size + 2, A.wallHeight, 1, GREY.wall);
  addBox(ctx, 0, 0,  H + 0.5, A.size + 2, A.wallHeight, 1, GREY.wall);
  addBox(ctx, -H - 0.5, 0, 0, 1, A.wallHeight, A.size, GREY.wall);
  addBox(ctx,  H + 0.5, 0, 0, 1, A.wallHeight, A.size, GREY.wall);

  // Upper level: north and south balconies (solid blocks, top at y=4)
  addBox(ctx, 0, 0, -(bz + H) / 2, A.size, U, A.balconyDepth, GREY.upper);
  addBox(ctx, 0, 0,  (bz + H) / 2, A.size, U, A.balconyDepth, GREY.upper);

  // Ramps: west one climbs north, east one climbs south
  const rx = H - A.rampWidth;           // 27
  addRamp(ctx, -H, -rx, -bz + A.rampLength, -bz, U, A.rampSteps, GREY.ramp);
  addRamp(ctx,  rx,  H,  bz - A.rampLength,  bz, U, A.rampSteps, GREY.ramp);

  // Ground floor: 4 tall pillars
  for (const [x, z] of [[-10, -8], [10, -8], [-10, 8], [10, 8]]) {
    addBox(ctx, x, 0, z, 2.5, 8, 2.5, GREY.pillar);
  }
  // Ground floor: low cover walls (chest-high, ~2.2 m hides your body)
  addBox(ctx, 0, 0, -13, 6, 2.2, 1, GREY.cover);
  addBox(ctx, 0, 0,  13, 6, 2.2, 1, GREY.cover);
  addBox(ctx, -18, 0, 0, 1, 2.2, 6, GREY.cover);
  addBox(ctx,  18, 0, 0, 1, 2.2, 6, GREY.cover);
  // Centre hop-up block (1 m, jumpable)
  addBox(ctx, 0, 0, 0, 3, 1, 3, GREY.cover);

  // Upper level cover: pillars and crates on both balconies
  for (const s of [-1, 1]) {
    const z = s * (H - 4);
    addBox(ctx, -14, U, z, 1.5, 4, 1.5, GREY.pillar);
    addBox(ctx,  14, U, z, 1.5, 4, 1.5, GREY.pillar);
    addBox(ctx, 0, U, z, 3, 1.2, 2, GREY.cover);
  }

  // Subtle grid on the ground floor helps you feel your speed.
  const grid = new THREE.GridHelper(A.size, A.size / 2, 0x3c3c3c, 0x3c3c3c);
  grid.position.y = 0.01;
  scene.add(grid);

  return {
    colliders: ctx.colliders,
    spawn: new THREE.Vector3(0, 0, 18),
    spawnYaw: 0, // facing north
  };
}
