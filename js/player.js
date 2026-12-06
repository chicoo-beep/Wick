import * as THREE from 'three';
import { moveAndCollide, findGroundBelow } from './physics.js';
import { sound } from './audio.js';

// Tuning — fast, snappy, Doom-style.
export const PLAYER_CFG = {
  radius: 0.4,
  height: 1.8,
  eyeHeight: 1.6,
  runSpeed: 13,        // m/s
  groundAccel: 120,    // how quickly you reach / change speed on the ground
  groundDecel: 90,     // how quickly you stop with no input
  airAccel: 35,        // air control
  jumpSpeed: 9.5,
  gravity: 26,
  coyoteTime: 0.1,     // can still jump shortly after leaving a ledge
  jumpBuffer: 0.12,    // jump pressed shortly before landing still counts
  stepHeight: 0.35,    // ledges this high are climbed automatically (ramps are stairs)
  snapDown: 0.35,      // stay glued to the ground when walking down ramps
  mouseSensitivity: 0.0022,
  killY: -40,          // fell out of the world -> respawn
  maxHealth: 100,
  maxArmor: 100,
  armorAbsorb: 0.5,    // armour soaks up this share of incoming damage
};

const C = PLAYER_CFG;

// Movement keys: WASD, arrow keys, and number-pad 8/4/6/2 all work.
export const KEYS = {
  forward: ['KeyW', 'ArrowUp', 'Numpad8'],
  back:    ['KeyS', 'ArrowDown', 'Numpad2', 'Numpad5'],
  left:    ['KeyA', 'ArrowLeft', 'Numpad4'],
  right:   ['KeyD', 'ArrowRight', 'Numpad6'],
  jump:    ['Space'],
  zoom:    ['KeyZ'],   // alternative to right mouse (sniper scope)
  god:     ['KeyG'],   // toggle god mode
  sentry:  ['KeyQ'],   // drop a sentry gun
  robots:  ['KeyR'],   // robot drones on/off
  autoAim: ['KeyT'],   // aim assist on/off
  boss:    ['KeyB'],   // call in the helicopter gunship now
  mute:    ['KeyM'],   // all sound on/off
  music:   ['KeyN'],   // music on/off
  fire:    ['KeyF'],   // alternative to left mouse (handy on a touchpad)
};

export class Player {
  constructor() {
    this.pos = new THREE.Vector3();
    this.prevPos = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.yaw = 0;
    this.pitch = 0;
    this.onGround = false;
    this.coyote = 0;
    this.jumpBuf = 0;
    this.eyeOffset = 0;   // smooths the camera over auto-steps
    this.spawnPoint = new THREE.Vector3();
    this.spawnYaw = 0;
    this.health = C.maxHealth;
    this.armor = 0;
    this.dead = false;
    this.hurtFlash = 0;   // 0..1, drives the red screen flash
    this.god = false;     // god mode: no damage
  }

  reset(point, yaw) {
    this.health = C.maxHealth;
    this.armor = 0;
    this.dead = false;
    this.hurtFlash = 0;
    this.spawn(point, yaw);
  }

  takeDamage(amount) {
    if (this.dead) return;
    if (this.god) { this.hurtFlash = Math.min(1, this.hurtFlash + 0.15); return; }
    const absorbed = Math.min(this.armor, amount * C.armorAbsorb);
    this.armor -= absorbed;
    this.health -= amount - absorbed;
    this.hurtFlash = Math.min(1, this.hurtFlash + 0.5 + amount / 40);
    if (this.health <= 0) { this.health = 0; this.dead = true; }
  }

  eyePosition(out) { return out.set(this.pos.x, this.pos.y + C.eyeHeight, this.pos.z); }

  spawn(point, yaw = 0) {
    this.spawnPoint.copy(point);
    this.spawnYaw = yaw;
    this.pos.copy(point);
    this.prevPos.copy(point);
    this.vel.set(0, 0, 0);
    this.eyeOffset = 0;
    this.yaw = yaw;
    this.pitch = 0;
  }

  look(dx, dy) {
    this.yaw -= dx * C.mouseSensitivity;
    this.pitch -= dy * C.mouseSensitivity;
    const lim = Math.PI / 2 - 0.01;
    this.pitch = Math.max(-lim, Math.min(lim, this.pitch));
  }

  // Fixed-timestep update.
  update(dt, input, colliders) {
    this.prevPos.copy(this.pos);
    this.hurtFlash = Math.max(0, this.hurtFlash - dt * 2);

    // --- wish direction from WASD, relative to yaw ---
    const fwd = input.anyDown(KEYS.forward);
    const back = input.anyDown(KEYS.back);
    const right = input.anyDown(KEYS.right);
    const left = input.anyDown(KEYS.left);
    const f = (fwd ? 1 : 0) - (back ? 1 : 0);
    const s = (right ? 1 : 0) - (left ? 1 : 0);
    const sin = Math.sin(this.yaw), cos = Math.cos(this.yaw);
    let wx = -sin * f + cos * s;
    let wz = -cos * f - sin * s;
    const wl = Math.hypot(wx, wz);
    if (wl > 0) { wx /= wl; wz /= wl; }

    // --- horizontal velocity: move toward target velocity ---
    const tx = wx * C.runSpeed, tz = wz * C.runSpeed;
    let rate;
    if (this.onGround) rate = wl > 0 ? C.groundAccel : C.groundDecel;
    else rate = wl > 0 ? C.airAccel : 0; // keep momentum in the air
    const dx = tx - this.vel.x, dz = tz - this.vel.z;
    const dl = Math.hypot(dx, dz);
    const maxStep = rate * dt;
    if (dl <= maxStep) { this.vel.x = tx; this.vel.z = tz; }
    else if (dl > 0) { this.vel.x += (dx / dl) * maxStep; this.vel.z += (dz / dl) * maxStep; }

    // --- jumping (with coyote time + input buffer) ---
    this.coyote = this.onGround ? C.coyoteTime : Math.max(0, this.coyote - dt);
    this.jumpBuf = input.anyDown(KEYS.jump) ? C.jumpBuffer : Math.max(0, this.jumpBuf - dt);
    if (this.jumpBuf > 0 && this.coyote > 0 && this.vel.y <= 0.01) {
      this.vel.y = C.jumpSpeed;
      sound.jump();
      this.jumpBuf = 0;
      this.coyote = 0;
    }

    // --- gravity + collide ---
    const wasGrounded = this.onGround;
    this.vel.y -= C.gravity * dt;
    const fallSpeed = -this.vel.y;
    const res = moveAndCollide(this.pos, this.vel, C.radius, C.height, colliders, dt,
      { stepHeight: wasGrounded ? C.stepHeight : 0 });
    this.onGround = res.grounded;
    if (this.onGround && !wasGrounded && fallSpeed > 6) sound.land(fallSpeed > 14);
    this.eyeOffset -= res.stepped;

    // Walking down a ramp or off a small ledge: snap to the ground instead of hopping.
    if (!this.onGround && wasGrounded && this.vel.y <= 0) {
      const g = findGroundBelow(this.pos, C.radius, colliders, C.snapDown);
      if (g !== null) {
        this.eyeOffset += this.pos.y - g;
        this.pos.y = g;
        this.vel.y = 0;
        this.onGround = true;
      }
    }
    this.eyeOffset *= Math.exp(-18 * dt);

    if (this.pos.y < C.killY) this.spawn(this.spawnPoint, this.spawnYaw);
  }

  // Jump pad / external launch: replaces velocity, cancels ground state.
  launch(v) {
    sound.pad();
    this.vel.copy(v);
    this.onGround = false;
    this.coyote = 0;
    this.jumpBuf = 0;
  }

  // Place the camera at the interpolated eye position.
  applyToCamera(camera, alpha) {
    camera.position.lerpVectors(this.prevPos, this.pos, alpha);
    camera.position.y += C.eyeHeight + this.eyeOffset;
    camera.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
  }

  horizontalSpeed() { return Math.hypot(this.vel.x, this.vel.z); }
}
