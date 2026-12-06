// Keyboard + mouse + Pointer Lock. Mouse deltas accumulate until consumed each frame.

export class Input {
  constructor(canvas) {
    this.canvas = canvas;
    this.keys = new Set();
    this.pressed = new Set();   // keys pressed since last endFrame() (edge-triggered)
    this.mouseDX = 0;
    this.mouseDY = 0;
    this.locked = false;
    this.mouseLeft = false;  // left button held
    this.mouseRight = false; // right button held (zoom)
    this.wheel = 0;          // accumulated wheel steps
    this.onLockChange = null;

    // Each key is stored under both its physical code (e.g. 'KeyW', 'Numpad8')
    // and its arrow name from e.key (e.g. 'ArrowUp'). Some laptops and number
    // pads report arrows only one way, so checking both makes them work everywhere.
    const names = (e) => {
      const n = [e.code];
      if (e.key && e.key.startsWith('Arrow') && e.key !== e.code) n.push(e.key);
      return n;
    };
    addEventListener('keydown', (e) => {
      if (e.code === 'Space' || (e.key && e.key.startsWith('Arrow'))) e.preventDefault(); // no page scroll
      for (const n of names(e)) {
        if (!this.keys.has(n)) this.pressed.add(n);
        this.keys.add(n);
      }
    });
    addEventListener('keyup', (e) => { for (const n of names(e)) this.keys.delete(n); });
    addEventListener('blur', () => this.keys.clear());

    addEventListener('mousemove', (e) => {
      if (!this.locked) return;
      // Some browsers emit occasional huge spikes on lock; ignore them.
      if (Math.abs(e.movementX) > 400 || Math.abs(e.movementY) > 400) return;
      this.mouseDX += e.movementX;
      this.mouseDY += e.movementY;
    });

    addEventListener('mousedown', (e) => {
      if (!this.locked) return;
      if (e.button === 0) this.mouseLeft = true;
      if (e.button === 2) this.mouseRight = true;
    });
    addEventListener('mouseup', (e) => {
      if (e.button === 0) this.mouseLeft = false;
      if (e.button === 2) this.mouseRight = false;
    });
    addEventListener('contextmenu', (e) => e.preventDefault());
    addEventListener('wheel', (e) => { if (this.locked) this.wheel += Math.sign(e.deltaY); }, { passive: true });

    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === canvas;
      if (!this.locked) { this.keys.clear(); this.mouseLeft = false; this.mouseRight = false; }
      if (this.onLockChange) this.onLockChange(this.locked);
    });
  }

  requestLock() {
    const p = this.canvas.requestPointerLock();
    if (p && p.catch) p.catch(() => {}); // browsers throttle re-lock right after Esc
  }

  down(code) { return this.keys.has(code); }
  anyDown(codes) {
    for (let i = 0; i < codes.length; i++) if (this.keys.has(codes[i])) return true;
    return false;
  }
  wasPressed(code) { return this.pressed.has(code); }

  consumeMouse() {
    const d = { x: this.mouseDX, y: this.mouseDY };
    this.mouseDX = this.mouseDY = 0;
    return d;
  }

  consumeWheel() { const w = this.wheel; this.wheel = 0; return w; }

  endFrame() { this.pressed.clear(); }
}
