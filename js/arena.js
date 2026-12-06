import * as THREE from 'three';

// STEP 1 PLACEHOLDER: a flat test floor with walls and a few blocks to test
// movement and collision. Replaced by the real two-level arena in step 2.

const sharedGeo = new THREE.BoxGeometry(1, 1, 1);
const matCache = new Map();
function mat(color) {
  if (!matCache.has(color)) matCache.set(color, new THREE.MeshLambertMaterial({ color }));
  return matCache.get(color);
}

// Adds a box by centre-bottom position and size. Returns the collider.
function addBox(scene, colliders, x, y, z, w, h, d, color = 0x777777) {
  const m = new THREE.Mesh(sharedGeo, mat(color));
  m.scale.set(w, h, d);
  m.position.set(x, y + h / 2, z);
  m.matrixAutoUpdate = false;
  m.updateMatrix();
  scene.add(m);
  const c = { min: { x: x - w / 2, y, z: z - d / 2 }, max: { x: x + w / 2, y: y + h, z: z + d / 2 } };
  colliders.push(c);
  return c;
}

export function buildArena(scene) {
  const colliders = [];
  const S = 60;   // floor size
  const WH = 6;   // wall height

  addBox(scene, colliders, 0, -1, 0, S, 1, S, 0x555555);               // floor
  addBox(scene, colliders, 0, 0, -S / 2, S, WH, 1, 0x6a6a6a);           // walls
  addBox(scene, colliders, 0, 0, S / 2, S, WH, 1, 0x6a6a6a);
  addBox(scene, colliders, -S / 2, 0, 0, 1, WH, S, 0x6a6a6a);
  addBox(scene, colliders, S / 2, 0, 0, 1, WH, S, 0x6a6a6a);

  // Test blocks
  addBox(scene, colliders, 0, 0, -10, 4, 1, 4, 0x8a8a8a);               // low step (jumpable)
  addBox(scene, colliders, 8, 0, -10, 4, 2, 4, 0x8a8a8a);               // tall block (too high to jump)
  addBox(scene, colliders, -8, 0, -10, 2, 5, 2, 0x8a8a8a);              // pillar
  addBox(scene, colliders, 0, 2.6, 6, 6, 0.4, 6, 0x8a8a8a);             // low ceiling slab (head bump)

  // Grid lines help you feel your speed.
  const grid = new THREE.GridHelper(S, S / 2, 0x444444, 0x3a3a3a);
  grid.position.y = 0.01;
  scene.add(grid);

  return { colliders, spawn: new THREE.Vector3(0, 0, 10), spawnYaw: 0 };
}
