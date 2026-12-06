import * as THREE from 'three';

// Procedural textures drawn on small canvases at startup: no image files to
// download, and easy to replace with real textures (e.g. Kenney) later.

function make(w, h, draw, { repeat = true } = {}) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  draw(g, w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

const rnd = (a, b) => a + Math.random() * (b - a);

function specks(g, w, h, n, maxAlpha, size = 2) {
  for (let i = 0; i < n; i++) {
    const v = Math.random() < 0.5 ? 0 : 255;
    g.fillStyle = `rgba(${v},${v},${v},${Math.random() * maxAlpha})`;
    g.fillRect(Math.random() * w, Math.random() * h, size, size);
  }
}

function stains(g, w, h, n, color, rMin, rMax) {
  for (let i = 0; i < n; i++) {
    const x = Math.random() * w, y = Math.random() * h, r = rnd(rMin, rMax);
    const grd = g.createRadialGradient(x, y, 0, x, y, r);
    grd.addColorStop(0, color);
    grd.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grd;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  }
}

export const asphalt = () => make(256, 256, (g, w, h) => {
  g.fillStyle = '#4a4a4c'; g.fillRect(0, 0, w, h);
  specks(g, w, h, 4000, 0.18, 2);
  stains(g, w, h, 6, 'rgba(20,20,22,0.35)', 20, 60);
  g.strokeStyle = 'rgba(25,25,25,0.6)'; g.lineWidth = 1.5;
  for (let i = 0; i < 3; i++) {             // cracks
    g.beginPath();
    let x = Math.random() * w, y = Math.random() * h;
    g.moveTo(x, y);
    for (let k = 0; k < 8; k++) { x += rnd(-18, 18); y += rnd(-18, 18); g.lineTo(x, y); }
    g.stroke();
  }
});

export const concrete = () => make(256, 256, (g, w, h) => {
  g.fillStyle = '#a19c92'; g.fillRect(0, 0, w, h);
  specks(g, w, h, 3000, 0.12, 2);
  stains(g, w, h, 8, 'rgba(90,80,70,0.18)', 20, 70);
  for (let i = 0; i < 14; i++) {            // rain streaks
    const x = Math.random() * w;
    const grd = g.createLinearGradient(0, 0, 0, h);
    grd.addColorStop(0, 'rgba(60,55,50,0.25)');
    grd.addColorStop(1, 'rgba(60,55,50,0)');
    g.fillStyle = grd;
    g.fillRect(x, 0, rnd(2, 6), rnd(h * 0.3, h));
  }
  g.fillStyle = 'rgba(50,45,40,0.5)';       // panel seams
  g.fillRect(0, 0, w, 2); g.fillRect(0, 0, 2, h);
  g.fillStyle = 'rgba(40,40,40,0.5)';       // form-tie holes
  for (const x of [48, 128, 208]) for (const y of [64, 192]) g.fillRect(x, y, 4, 4);
});

export const hazard = () => make(128, 128, (g, w, h) => {
  g.fillStyle = '#f2b705'; g.fillRect(0, 0, w, h);
  g.fillStyle = '#1b1b1b';
  for (let i = -2; i < 4; i++) {
    g.beginPath();
    g.moveTo(i * 64, 0); g.lineTo(i * 64 + 32, 0); g.lineTo(i * 64 + 32 + 128, 128); g.lineTo(i * 64 + 128, 128);
    g.closePath(); g.fill();
  }
  specks(g, w, h, 600, 0.25, 2);
});

export const cinder = () => make(256, 256, (g, w, h) => {
  g.fillStyle = '#6f6c66'; g.fillRect(0, 0, w, h);   // mortar
  const bw = 64, bh = 32;
  for (let r = 0; r < h / bh; r++) {
    for (let c = -1; c < w / bw + 1; c++) {
      const x = c * bw + (r % 2 ? bw / 2 : 0);
      const v = 170 + Math.floor(rnd(-14, 14));
      g.fillStyle = `rgb(${v},${v - 3},${v - 8})`;
      g.fillRect(x + 2, r * bh + 2, bw - 4, bh - 4);
    }
  }
  specks(g, w, h, 2500, 0.15, 2);
});

export const container = (base) => make(256, 256, (g, w, h) => {
  g.fillStyle = base; g.fillRect(0, 0, w, h);
  for (let x = 0; x < w; x += 16) {         // corrugation
    g.fillStyle = 'rgba(255,255,255,0.10)'; g.fillRect(x, 0, 6, h);
    g.fillStyle = 'rgba(0,0,0,0.18)'; g.fillRect(x + 8, 0, 4, h);
  }
  g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(0, 0, w, 10); g.fillRect(0, h - 10, w, 10);
  stains(g, w, h, 10, 'rgba(120,60,20,0.25)', 6, 26);   // rust
  specks(g, w, h, 1500, 0.15, 2);
});

export const steel = () => make(128, 128, (g, w, h) => {
  g.fillStyle = '#5b5f64'; g.fillRect(0, 0, w, h);
  specks(g, w, h, 1200, 0.12, 2);
  g.fillStyle = 'rgba(0,0,0,0.35)';
  g.fillRect(0, 0, w, 3); g.fillRect(0, 0, 3, h);
  g.fillStyle = 'rgba(30,30,30,0.7)';       // rivets
  for (let y = 12; y < h; y += 28) { g.fillRect(8, y, 4, 4); g.fillRect(w - 12, y, 4, 4); }
});

export const windows = () => make(256, 128, (g, w, h) => {
  g.fillStyle = '#9a958b'; g.fillRect(0, 0, w, h);
  specks(g, w, h, 1500, 0.12, 2);
  for (let x = 12; x < w; x += 64) {
    g.fillStyle = '#26323d'; g.fillRect(x, 28, 40, 64);
    g.fillStyle = 'rgba(160,200,230,0.25)'; g.fillRect(x + 3, 31, 14, 58);
    g.fillStyle = '#5a5650'; g.fillRect(x - 2, 92, 44, 5);
  }
});

export const lattice = () => make(128, 128, (g, w, h) => {
  g.clearRect(0, 0, w, h);
  g.strokeStyle = '#fff'; g.lineWidth = 10;
  g.strokeRect(5, 5, w - 10, h - 10);
  g.lineWidth = 7;
  g.beginPath(); g.moveTo(5, 5); g.lineTo(w - 5, h - 5); g.stroke();
});

export const padRing = () => make(256, 256, (g, w, h) => {
  const cx = w / 2, cy = h / 2;
  g.fillStyle = '#1b1b1b'; g.beginPath(); g.arc(cx, cy, 126, 0, Math.PI * 2); g.fill();
  for (let i = 0; i < 16; i++) {            // yellow/black segmented rim
    g.fillStyle = i % 2 ? '#f2b705' : '#1b1b1b';
    g.beginPath(); g.moveTo(cx, cy);
    g.arc(cx, cy, 126, (i / 16) * Math.PI * 2, ((i + 1) / 16) * Math.PI * 2);
    g.closePath(); g.fill();
  }
  g.fillStyle = '#2a2a2a'; g.beginPath(); g.arc(cx, cy, 96, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#ffb020';                  // up chevrons
  for (const y of [70, 110, 150]) {
    g.beginPath(); g.moveTo(cx - 40, y + 26); g.lineTo(cx, y); g.lineTo(cx + 40, y + 26);
    g.lineTo(cx + 40, y + 40); g.lineTo(cx, y + 14); g.lineTo(cx - 40, y + 40); g.closePath(); g.fill();
  }
}, { repeat: false });

export const softPuff = () => make(64, 64, (g, w, h) => {
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.5, 'rgba(255,255,255,0.6)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd; g.fillRect(0, 0, w, h);
}, { repeat: false });

export const clouds = () => make(512, 512, (g, w, h) => {
  g.clearRect(0, 0, w, h);
  for (let i = 0; i < 40; i++) {
    const x = Math.random() * w, y = Math.random() * h, r = rnd(30, 90);
    for (const [ox, oy] of [[0, 0], [w, 0], [-w, 0], [0, h], [0, -h]]) {  // tile seamlessly
      const grd = g.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r);
      grd.addColorStop(0, 'rgba(255,255,255,0.55)');
      grd.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = grd;
      g.fillRect(x + ox - r, y + oy - r, r * 2, r * 2);
    }
  }
});
