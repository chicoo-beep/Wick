// ---------------------------------------------------------------------------
// Procedural sound: every effect and the music are synthesised with the Web
// Audio API at runtime, so there are no audio files. Sounds in the world are
// panned left/right and quieter with distance from the listener (the camera).
// Every method is a safe no-op until unlock() runs on the first click.
// To use real recordings later (e.g. Kenney audio packs), replace a method's
// body with playback of a decoded AudioBuffer.
// ---------------------------------------------------------------------------

export const AUDIO_CFG = {
  master: 0.8,
  sfx: 0.9,
  music: 0.32,
  maxVoices: 48,     // cap on simultaneous sounds (minigun + explosions can pile up)
  bpm: 126,
};

// Remembers mute / music choices between visits (if the browser allows it).
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* private mode etc. */ } },
};

class Sound {
  constructor() {
    this.ctx = null;
    this.muted = store.get('wick-muted') === '1';
    this.musicOn = store.get('wick-music') !== '0';
    this.listener = { x: 0, y: 0, z: 0, yaw: 0 };
    this.voices = 0;
  }

  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      const ctx = this.ctx = new AC();
      this.comp = ctx.createDynamicsCompressor();
      this.comp.threshold.value = -14;
      this.comp.ratio.value = 6;
      this.master = ctx.createGain();
      this.master.gain.value = this.muted ? 0 : AUDIO_CFG.master;
      this.sfxBus = ctx.createGain();
      this.sfxBus.gain.value = AUDIO_CFG.sfx;
      this.musicBus = ctx.createGain();
      this.musicBus.gain.value = this.musicOn ? AUDIO_CFG.music : 0;
      this.sfxBus.connect(this.comp);
      this.musicBus.connect(this.comp);
      this.comp.connect(this.master);
      this.master.connect(ctx.destination);
      // One second of white noise, reused by every noisy sound.
      this.noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const d = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      this.startAmbience();
      this.startMusic();
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
  }

  pause() { if (this.ctx && this.ctx.state === 'running') this.ctx.suspend(); }
  resume() { if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume(); }

  toggleMute() {
    this.muted = !this.muted;
    store.set('wick-muted', this.muted ? '1' : '0');
    if (this.master) this.master.gain.setTargetAtTime(this.muted ? 0 : AUDIO_CFG.master, this.ctx.currentTime, 0.05);
    return !this.muted;
  }

  toggleMusic() {
    this.musicOn = !this.musicOn;
    store.set('wick-music', this.musicOn ? '1' : '0');
    if (this.musicBus) this.musicBus.gain.setTargetAtTime(this.musicOn ? AUDIO_CFG.music : 0, this.ctx.currentTime, 0.1);
    return this.musicOn;
  }

  setListener(pos, yaw) {
    this.listener.x = pos.x; this.listener.y = pos.y; this.listener.z = pos.z; this.listener.yaw = yaw;
  }

  // ---- building blocks ------------------------------------------------------

  // Output node for one sound: volume by distance, stereo pan by direction.
  out(pos, vol = 1) {
    const ctx = this.ctx;
    const g = ctx.createGain();
    let v = vol;
    if (pos && ctx.createStereoPanner) {
      const L = this.listener;
      const dx = pos.x - L.x, dy = pos.y - L.y, dz = pos.z - L.z;
      const dist = Math.hypot(dx, dy, dz);
      v *= 1 / (1 + dist * 0.07);
      const p = ctx.createStereoPanner();
      // Listener right vector = (cos yaw, 0, -sin yaw)
      const rx = Math.cos(L.yaw), rz = -Math.sin(L.yaw);
      p.pan.value = dist > 0.5 ? Math.max(-0.9, Math.min(0.9, (dx * rx + dz * rz) / dist)) : 0;
      g.connect(p);
      p.connect(this.sfxBus);
    } else {
      g.connect(this.sfxBus);
    }
    g.gain.value = v;
    return g;
  }

  canPlay() { return this.ctx && this.ctx.state === 'running' && this.voices < AUDIO_CFG.maxVoices; }

  track(node, dur) {
    this.voices++;
    node.onended = () => { this.voices--; };
    return dur;
  }

  // Oscillator with a pitch sweep and a fast-attack decay envelope.
  tone(dest, { type = 'sine', f0 = 440, f1 = f0, dur = 0.2, vol = 0.5, delay = 0, attack = 0.005 }) {
    const ctx = this.ctx, t = ctx.currentTime + delay;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(dest);
    o.start(t); o.stop(t + dur + 0.02);
    this.track(o, dur);
  }

  // Filtered noise burst with a filter sweep.
  noise(dest, { dur = 0.2, vol = 0.5, type = 'lowpass', f0 = 2000, f1 = f0, q = 1, delay = 0, attack = 0.003 }) {
    const ctx = this.ctx, t = ctx.currentTime + delay;
    const s = ctx.createBufferSource();
    s.buffer = this.noiseBuf;
    s.loop = true;   // random start offset + long sounds can run past the 1 s buffer
    const f = ctx.createBiquadFilter();
    f.type = type; f.Q.value = q;
    f.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) f.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(dest);
    s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.02);
    this.track(s, dur);
  }

  // ---- weapons --------------------------------------------------------------

  shot(id) {
    if (!this.canPlay()) return;
    const o = this.out(null, 1);
    switch (id) {
      case 'pistol':
        this.noise(o, { dur: 0.13, vol: 0.55, type: 'bandpass', f0: 2600, f1: 700, q: 0.8 });
        this.tone(o, { type: 'square', f0: 190, f1: 60, dur: 0.08, vol: 0.18 });
        break;
      case 'shotgun':
        this.noise(o, { dur: 0.45, vol: 0.9, type: 'lowpass', f0: 4000, f1: 250 });
        this.tone(o, { f0: 95, f1: 38, dur: 0.3, vol: 0.6 });
        this.noise(o, { dur: 0.06, vol: 0.25, type: 'highpass', f0: 2500, delay: 0.42 });   // pump
        this.noise(o, { dur: 0.06, vol: 0.25, type: 'highpass', f0: 1800, delay: 0.55 });
        break;
      case 'rifle':
        this.noise(o, { dur: 0.09, vol: 0.45, type: 'bandpass', f0: 3200, f1: 900, q: 0.7 });
        this.tone(o, { type: 'square', f0: 230, f1: 80, dur: 0.05, vol: 0.14 });
        break;
      case 'minigun':
        this.noise(o, { dur: 0.05, vol: 0.32, type: 'bandpass', f0: 2200, f1: 900, q: 0.8 });
        this.tone(o, { type: 'square', f0: 160, f1: 90, dur: 0.035, vol: 0.08 });
        break;
      case 'sniper':
        this.noise(o, { dur: 0.04, vol: 0.6, type: 'highpass', f0: 3000 });
        this.noise(o, { dur: 0.7, vol: 0.8, type: 'lowpass', f0: 6000, f1: 180 });
        this.tone(o, { f0: 130, f1: 30, dur: 0.5, vol: 0.55 });
        this.noise(o, { dur: 0.07, vol: 0.2, type: 'highpass', f0: 2000, delay: 0.6 });     // bolt
        break;
      case 'grenade':
        this.tone(o, { f0: 170, f1: 65, dur: 0.18, vol: 0.6 });
        this.noise(o, { dur: 0.15, vol: 0.35, type: 'lowpass', f0: 900, f1: 200 });
        break;
      case 'rocket':
        this.noise(o, { dur: 0.7, vol: 0.6, type: 'bandpass', f0: 350, f1: 1600, q: 1.2 });
        this.tone(o, { type: 'sawtooth', f0: 70, f1: 180, dur: 0.5, vol: 0.12 });
        break;
    }
  }

  switchWeapon() {
    if (!this.canPlay()) return;
    const o = this.out(null, 0.5);
    this.noise(o, { dur: 0.04, vol: 0.4, type: 'highpass', f0: 2500 });
    this.noise(o, { dur: 0.05, vol: 0.35, type: 'highpass', f0: 1600, delay: 0.09 });
  }

  spinUp() {
    if (!this.canPlay()) return;
    this.tone(this.out(null, 0.5), { type: 'sawtooth', f0: 90, f1: 420, dur: 0.45, vol: 0.12, attack: 0.05 });
  }

  hit() {
    if (!this.canPlay()) return;
    this.tone(this.out(null, 0.4), { type: 'triangle', f0: 1500, f1: 1200, dur: 0.05, vol: 0.35 });
  }

  explosion(pos, size = 5) {
    if (!this.canPlay()) return;
    const o = this.out(pos, Math.min(1.6, 0.6 + size * 0.15));
    this.noise(o, { dur: 1.4, vol: 0.9, type: 'lowpass', f0: 1600, f1: 90 });
    this.tone(o, { f0: 70, f1: 24, dur: 0.9, vol: 0.9, attack: 0.01 });
    this.noise(o, { dur: 0.5, vol: 0.25, type: 'highpass', f0: 1800, f1: 600, delay: 0.05 });   // crackle
  }

  // ---- enemies --------------------------------------------------------------

  spawn(pos) {
    if (!this.canPlay()) return;
    const o = this.out(pos, 0.6);
    this.tone(o, { type: 'sawtooth', f0: 80, f1: 600, dur: 0.4, vol: 0.12, attack: 0.05 });
    this.noise(o, { dur: 0.4, vol: 0.15, type: 'bandpass', f0: 500, f1: 3000, q: 2 });
  }

  swing(pos) {
    if (!this.canPlay()) return;
    this.noise(this.out(pos, 0.9), { dur: 0.2, vol: 0.4, type: 'bandpass', f0: 500, f1: 2400, q: 1.5, attack: 0.05 });
  }

  growl(pos) {
    if (!this.canPlay()) return;
    this.tone(this.out(pos, 0.7), { type: 'sawtooth', f0: 110, f1: 70, dur: 0.3, vol: 0.18, attack: 0.04 });
  }

  throwFire(pos) {
    if (!this.canPlay()) return;
    const o = this.out(pos, 0.9);
    this.noise(o, { dur: 0.5, vol: 0.4, type: 'bandpass', f0: 300, f1: 1200, q: 1.2, attack: 0.04 });
    this.tone(o, { type: 'triangle', f0: 180, f1: 420, dur: 0.3, vol: 0.15 });
  }

  fizzle(pos) {
    if (!this.canPlay()) return;
    this.noise(this.out(pos, 0.8), { dur: 0.35, vol: 0.45, type: 'lowpass', f0: 2500, f1: 200 });
  }

  death(pos, type) {
    if (!this.canPlay()) return;
    const o = this.out(pos, 1);
    const f = type === 'imp' ? 420 : 260;
    this.tone(o, { type: 'sawtooth', f0: f, f1: f * 0.2, dur: 0.4, vol: 0.25 });
    this.noise(o, { dur: 0.25, vol: 0.35, type: 'lowpass', f0: 1200, f1: 150 });
  }

  // ---- gunship --------------------------------------------------------------

  heliGun(pos) {
    if (!this.canPlay()) return;
    const o = this.out(pos, 1.2);
    this.noise(o, { dur: 0.07, vol: 0.5, type: 'bandpass', f0: 1500, f1: 600, q: 0.8 });
    this.tone(o, { type: 'square', f0: 120, f1: 60, dur: 0.05, vol: 0.12 });
  }

  missile(pos) {
    if (!this.canPlay()) return;
    this.noise(this.out(pos, 1.2), { dur: 0.9, vol: 0.5, type: 'bandpass', f0: 600, f1: 2200, q: 1.5 });
  }

  // Continuous rotor chop that follows the gunship. Pass null when it's gone.
  rotor(pos) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    if (pos && !this.rotorNodes) {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuf; src.loop = true;
      const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 380;
      const chop = ctx.createGain(); chop.gain.value = 0.5;
      const lfo = ctx.createOscillator(); lfo.frequency.value = 13;
      const lfoAmt = ctx.createGain(); lfoAmt.gain.value = 0.5;
      lfo.connect(lfoAmt); lfoAmt.connect(chop.gain);
      const hum = ctx.createOscillator(); hum.type = 'sawtooth'; hum.frequency.value = 55;
      const humF = ctx.createBiquadFilter(); humF.type = 'lowpass'; humF.frequency.value = 200;
      const humG = ctx.createGain(); humG.gain.value = 0.25;
      hum.connect(humF); humF.connect(humG); humG.connect(chop);
      const vol = ctx.createGain(); vol.gain.value = 0;
      const pan = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
      src.connect(f); f.connect(chop); chop.connect(vol);
      if (pan) { vol.connect(pan); pan.connect(this.sfxBus); } else vol.connect(this.sfxBus);
      src.start(); lfo.start(); hum.start();
      this.rotorNodes = { src, lfo, hum, vol, pan };
    }
    if (!this.rotorNodes) return;
    const n = this.rotorNodes;
    if (!pos) {
      n.vol.gain.setTargetAtTime(0, ctx.currentTime, 0.3);
      const nodes = n;
      this.rotorNodes = null;
      setTimeout(() => { nodes.src.stop(); nodes.lfo.stop(); nodes.hum.stop(); }, 1500);
      return;
    }
    const L = this.listener;
    const dx = pos.x - L.x, dz = pos.z - L.z;
    const dist = Math.hypot(dx, pos.y - L.y, dz);
    n.vol.gain.setTargetAtTime(1.6 / (1 + dist * 0.05), ctx.currentTime, 0.1);
    if (n.pan) {
      const p = dist > 0.5 ? (dx * Math.cos(L.yaw) - dz * Math.sin(L.yaw)) / dist : 0;
      n.pan.pan.setTargetAtTime(Math.max(-0.8, Math.min(0.8, p)), ctx.currentTime, 0.1);
    }
  }

  // ---- allies ---------------------------------------------------------------

  droneShot(pos) {
    if (!this.canPlay()) return;
    this.tone(this.out(pos, 0.5), { type: 'square', f0: 1500, f1: 500, dur: 0.07, vol: 0.12 });
  }

  sentryShot(pos) {
    if (!this.canPlay()) return;
    const o = this.out(pos, 0.6);
    this.noise(o, { dur: 0.05, vol: 0.3, type: 'bandpass', f0: 2800, f1: 1200, q: 1 });
    this.tone(o, { type: 'square', f0: 900, f1: 300, dur: 0.04, vol: 0.08 });
  }

  deploy() {
    if (!this.canPlay()) return;
    const o = this.out(null, 0.6);
    [400, 600, 900].forEach((f, i) => this.tone(o, { type: 'square', f0: f, dur: 0.08, vol: 0.12, delay: i * 0.07 }));
  }

  // ---- player ---------------------------------------------------------------

  jump() {
    if (!this.canPlay()) return;
    this.noise(this.out(null, 0.4), { dur: 0.1, vol: 0.25, type: 'lowpass', f0: 900, f1: 300 });
  }

  land(hard) {
    if (!this.canPlay()) return;
    const o = this.out(null, hard ? 0.8 : 0.4);
    this.noise(o, { dur: 0.12, vol: 0.5, type: 'lowpass', f0: 500, f1: 120 });
    this.tone(o, { f0: 90, f1: 50, dur: 0.1, vol: 0.3 });
  }

  step() {
    if (!this.canPlay()) return;
    this.noise(this.out(null, 0.25), { dur: 0.07, vol: 0.35, type: 'lowpass', f0: 700 + Math.random() * 300, f1: 150 });
  }

  pad() {
    if (!this.canPlay()) return;
    const o = this.out(null, 0.8);
    this.tone(o, { f0: 180, f1: 900, dur: 0.4, vol: 0.4 });
    this.noise(o, { dur: 0.5, vol: 0.3, type: 'bandpass', f0: 400, f1: 2500, q: 1.5 });
  }

  hurt() {
    if (!this.canPlay()) return;
    const o = this.out(null, 0.8);
    this.tone(o, { type: 'sawtooth', f0: 200, f1: 90, dur: 0.18, vol: 0.25 });
    this.noise(o, { dur: 0.15, vol: 0.4, type: 'lowpass', f0: 700, f1: 150 });
  }

  pickup(kind) {
    if (!this.canPlay()) return;
    const o = this.out(null, 0.6);
    const notes = kind === 'health' ? [523, 659, 784] : kind === 'armor' ? [392, 523, 659, 784] : [880, 1175];
    notes.forEach((f, i) => this.tone(o, { type: 'triangle', f0: f, dur: 0.12, vol: 0.3, delay: i * 0.06 }));
  }

  toggle(on) {
    if (!this.canPlay()) return;
    this.tone(this.out(null, 0.5), { type: 'square', f0: on ? 660 : 440, f1: on ? 990 : 330, dur: 0.1, vol: 0.12 });
  }

  // ---- game flow ------------------------------------------------------------

  waveStart() {
    if (!this.canPlay()) return;
    const o = this.out(null, 0.7);
    for (const f of [110, 165]) this.tone(o, { type: 'sawtooth', f0: f, dur: 1.2, vol: 0.18, attack: 0.08 });
    this.tone(o, { type: 'sawtooth', f0: 82, dur: 1.4, vol: 0.2, attack: 0.08, delay: 0.3 });
  }

  waveClear() {
    if (!this.canPlay()) return;
    const o = this.out(null, 0.6);
    [392, 494, 587, 784].forEach((f, i) => this.tone(o, { type: 'square', f0: f, dur: 0.18, vol: 0.14, delay: i * 0.1 }));
  }

  alarm() {
    if (!this.canPlay()) return;
    const o = this.out(null, 0.7);
    for (let i = 0; i < 3; i++) this.tone(o, { type: 'sawtooth', f0: 520, f1: 760, dur: 0.35, vol: 0.18, delay: i * 0.45 });
  }

  gameOver() {
    if (!this.ctx) return;
    const o = this.out(null, 0.8);
    this.tone(o, { type: 'sawtooth', f0: 220, f1: 55, dur: 1.6, vol: 0.3 });
    this.tone(o, { type: 'sawtooth', f0: 165, f1: 41, dur: 1.8, vol: 0.25, delay: 0.1 });
  }

  // ---- background -----------------------------------------------------------

  startAmbience() {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf; src.loop = true;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 320;
    const g = ctx.createGain(); g.gain.value = 0.05;
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.08;
    const amt = ctx.createGain(); amt.gain.value = 0.03;
    lfo.connect(amt); amt.connect(g.gain);
    src.connect(f); f.connect(g); g.connect(this.sfxBus);
    src.start(); lfo.start();
  }

  // Simple industrial loop: kick, snare, hats and a driving minor bass line,
  // scheduled a little ahead of time so it stays in perfect rhythm.
  startMusic() {
    const ctx = this.ctx;
    const step = 60 / AUDIO_CFG.bpm / 4;   // 16th notes
    const bass = [40, 40, 52, 40, 43, 40, 47, 45, 40, 40, 52, 40, 38, 40, 43, 47];   // MIDI notes (E minor)
    let next = ctx.currentTime + 0.1, i = 0;
    const midi = (n) => 440 * Math.pow(2, (n - 69) / 12);
    const play = (t, n) => {
      const bar = Math.floor(n / 16) % 8, s = n % 16;
      const kick = s % 4 === 0;
      const snare = s === 4 || s === 12;
      if (kick) {
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.frequency.setValueAtTime(140, t); o.frequency.exponentialRampToValueAtTime(40, t + 0.15);
        g.gain.setValueAtTime(0.9, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.25);
        o.connect(g); g.connect(this.musicBus); o.start(t); o.stop(t + 0.3);
      }
      if (snare || (bar === 7 && s >= 12)) {
        const src = ctx.createBufferSource(); src.buffer = this.noiseBuf;
        const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1800;
        const g = ctx.createGain();
        g.gain.setValueAtTime(snare ? 0.5 : 0.3, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.15);
        src.connect(f); f.connect(g); g.connect(this.musicBus); src.start(t, Math.random() * 0.5); src.stop(t + 0.2);
      }
      if (s % 2 === 0) {   // hats
        const src = ctx.createBufferSource(); src.buffer = this.noiseBuf;
        const f = ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 7000;
        const g = ctx.createGain();
        g.gain.setValueAtTime(s % 4 === 2 ? 0.18 : 0.08, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.05);
        src.connect(f); f.connect(g); g.connect(this.musicBus); src.start(t, Math.random() * 0.5); src.stop(t + 0.06);
      }
      // Bass: 8th notes, transposed up in bars 4-5 for movement.
      if (s % 2 === 0) {
        const note = bass[s] + (bar === 4 || bar === 5 ? 5 : 0);
        const o = ctx.createOscillator(), f = ctx.createBiquadFilter(), g = ctx.createGain();
        o.type = 'sawtooth'; o.frequency.value = midi(note);
        f.type = 'lowpass'; f.Q.value = 6;
        f.frequency.setValueAtTime(900, t); f.frequency.exponentialRampToValueAtTime(150, t + step * 1.8);
        g.gain.setValueAtTime(0.35, t); g.gain.exponentialRampToValueAtTime(0.001, t + step * 1.9);
        o.connect(f); f.connect(g); g.connect(this.musicBus); o.start(t); o.stop(t + step * 2);
      }
    };
    this.musicTimer = setInterval(() => {
      if (ctx.state !== 'running') { next = Math.max(next, ctx.currentTime + 0.05); return; }
      while (next < ctx.currentTime + 0.12) { play(next, i++); next += step; }
    }, 25);
  }
}

export const sound = new Sound();
