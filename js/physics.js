// Axis-aligned box collision. The world is a flat list of colliders:
//   { min: {x,y,z}, max: {x,y,z} }
// A body is described by its feet position, a horizontal radius and a height.
// Ramps are built from thin stair boxes; bodies auto-step small ledges and
// snap down onto them, so ramps feel smooth.

const MAX_STEP = 0.2; // max distance moved per sub-step, prevents tunnelling

function overlaps(p, r, h, b) {
  return p.x - r < b.max.x && p.x + r > b.min.x &&
         p.y     < b.max.y && p.y + h > b.min.y &&
         p.z - r < b.max.z && p.z + r > b.min.z;
}

function anyOverlap(p, r, h, colliders) {
  for (let i = 0; i < colliders.length; i++) if (overlaps(p, r, h, colliders[i])) return true;
  return false;
}

const AXES = ['x', 'z', 'y'];

// Moves pos by vel*dt, resolving collisions one axis at a time so the body
// slides along walls. Mutates pos and vel.
// opts.stepHeight: ledges up to this height are climbed automatically.
// Returns { grounded, hitCeiling, stepped } (stepped = total height climbed).
export function moveAndCollide(pos, vel, r, h, colliders, dt, opts = {}) {
  const stepHeight = opts.stepHeight || 0;
  const result = { grounded: false, hitCeiling: false, stepped: 0 };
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
          vel.y = 0;
          continue;
        }
        // Horizontal hit: try stepping up onto a low ledge first.
        const rise = b.max.y - pos.y;
        if (stepHeight > 0 && rise > 0 && rise <= stepHeight) {
          const oldY = pos.y;
          pos.y = b.max.y;
          if (!anyOverlap(pos, r, h, colliders)) { result.stepped += rise; continue; }
          pos.y = oldY;
        }
        pos[axis] = amt > 0 ? b.min[axis] - r : b.max[axis] + r;
        vel[axis] = 0;
      }
    }
  }
  return result;
}

// Finds the highest floor top under the body within maxDist below its feet.
// Returns that y, or null if there is none.
export function findGroundBelow(pos, r, colliders, maxDist) {
  let best = null;
  for (let i = 0; i < colliders.length; i++) {
    const b = colliders[i];
    if (pos.x - r >= b.max.x || pos.x + r <= b.min.x) continue;
    if (pos.z - r >= b.max.z || pos.z + r <= b.min.z) continue;
    const top = b.max.y;
    if (top > pos.y + 1e-4 || top < pos.y - maxDist) continue;
    if (best === null || top > best) best = top;
  }
  return best;
}

// Ray vs box (slab method). d must be normalized. Returns hit distance or Infinity.
export function rayAABB(o, d, b, maxDist) {
  let tmin = 0, tmax = maxDist;
  for (let a = 0; a < 3; a++) {
    const k = a === 0 ? 'x' : a === 1 ? 'y' : 'z';
    const od = o[k], dd = d[k];
    if (Math.abs(dd) < 1e-9) {
      if (od < b.min[k] || od > b.max[k]) return Infinity;
    } else {
      let t1 = (b.min[k] - od) / dd, t2 = (b.max[k] - od) / dd;
      if (t1 > t2) { const t = t1; t1 = t2; t2 = t; }
      if (t1 > tmin) tmin = t1;
      if (t2 < tmax) tmax = t2;
      if (tmin > tmax) return Infinity;
    }
  }
  return tmin;
}

// Distance along the ray to the first world collider, or maxDist if nothing is hit.
export function raycastWorld(o, d, maxDist, colliders) {
  let best = maxDist;
  for (let i = 0; i < colliders.length; i++) {
    const t = rayAABB(o, d, colliders[i], best);
    if (t < best) best = t;
  }
  return best;
}

// Small bouncing ball (grenades). pos is the centre, r the half-size.
// Reflects velocity on impact with `restitution`, adds friction on floor hits.
export function bounceMove(pos, vel, r, colliders, dt, restitution) {
  const dist = Math.max(Math.abs(vel.x), Math.abs(vel.y), Math.abs(vel.z)) * dt;
  const steps = Math.max(1, Math.ceil(dist / 0.1));
  const sdt = dt / steps;
  for (let s = 0; s < steps; s++) {
    for (const axis of AXES) {
      const amt = vel[axis] * sdt;
      if (amt === 0) continue;
      pos[axis] += amt;
      for (let i = 0; i < colliders.length; i++) {
        const b = colliders[i];
        if (pos.x - r >= b.max.x || pos.x + r <= b.min.x ||
            pos.y - r >= b.max.y || pos.y + r <= b.min.y ||
            pos.z - r >= b.max.z || pos.z + r <= b.min.z) continue;
        pos[axis] = amt > 0 ? b.min[axis] - r - 1e-4 : b.max[axis] + r + 1e-4;
        vel[axis] = -vel[axis] * restitution;
        if (axis === 'y' && amt < 0) { vel.x *= 0.7; vel.z *= 0.7; if (Math.abs(vel.y) < 1) vel.y = 0; }
        break;
      }
    }
  }
}
