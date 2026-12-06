// Axis-aligned box collision. The world is a flat list of colliders:
//   { min: {x,y,z}, max: {x,y,z} }
// A body is described by its feet position, a horizontal radius and a height.

const MAX_STEP = 0.2; // max distance moved per sub-step, prevents tunnelling

function overlaps(p, r, h, b) {
  return p.x - r < b.max.x && p.x + r > b.min.x &&
         p.y     < b.max.y && p.y + h > b.min.y &&
         p.z - r < b.max.z && p.z + r > b.min.z;
}

// Moves pos by vel*dt, resolving collisions one axis at a time so the body
// slides along walls. Mutates pos and vel. Returns { grounded, hitCeiling }.
export function moveAndCollide(pos, vel, r, h, colliders, dt) {
  const result = { grounded: false, hitCeiling: false };
  const dist = Math.max(Math.abs(vel.x), Math.abs(vel.y), Math.abs(vel.z)) * dt;
  const steps = Math.max(1, Math.ceil(dist / MAX_STEP));
  const sdt = dt / steps;

  for (let s = 0; s < steps; s++) {
    for (const axis of AXES) {
      const amt = vel[axis] * sdt;
      if (amt === 0) continue;
      pos[axis] += amt;
      for (let i = 0; i < colliders.length; i++) {
        const b = colliders[i];
        if (!overlaps(pos, r, h, b)) continue;
        if (axis === 'y') {
          if (amt < 0) { pos.y = b.max.y; result.grounded = true; }
          else { pos.y = b.min.y - h; result.hitCeiling = true; }
        } else if (amt > 0) {
          pos[axis] = b.min[axis] - r;
        } else {
          pos[axis] = b.max[axis] + r;
        }
        vel[axis] = 0;
      }
    }
  }
  return result;
}

const AXES = ['x', 'z', 'y'];
