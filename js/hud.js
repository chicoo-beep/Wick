// DOM HUD. Text is only written when a value changes, to keep frames cheap.
const $ = (id) => document.getElementById(id);

export class Hud {
  constructor() {
    this.root = $('hud');
    this.el = {
      health: $('health'), armor: $('armor'), weapon: $('weapon-name'), ammo: $('ammo'),
      wave: $('wave'), score: $('score'),
    };
    this.slots = [...document.querySelectorAll('#slots span')];
    this.banner = $('banner');
    this.toastEl = $('toast');
    this.hitEl = $('hitmarker');
    this.damageEl = $('damage');
    this.healthBox = $('health-box');
    this.cache = {};
    this.bannerT = 0;
    this.toastT = 0;
    this.hitT = 0;
  }

  set(key, value) {
    if (this.cache[key] === value) return;
    this.cache[key] = value;
    this.el[key].textContent = value;
  }

  show(on) { this.root.classList.toggle('hidden', !on); }

  showBanner(text, seconds = 2) {
    this.banner.textContent = text;
    this.bannerT = seconds;
  }

  toast(text, color) {
    this.toastEl.textContent = text;
    this.toastEl.style.color = '#' + color.toString(16).padStart(6, '0');
    this.toastT = 1.5;
  }

  hitMarker() { this.hitT = 0.12; }

  update(dt, { player, weapons, wave, score }) {
    this.set('health', String(Math.ceil(player.health)));
    this.set('armor', String(Math.ceil(player.armor)));
    this.set('weapon', weapons.weapon.name);
    const a = weapons.currentAmmo;
    this.set('ammo', a === Infinity ? '∞' : String(a));
    this.set('wave', wave > 0 ? `WAVE ${wave}` : 'GET READY');
    this.set('score', String(score));

    const low = player.health <= 25;
    if (this.cache.low !== low) { this.cache.low = low; this.healthBox.classList.toggle('low', low); }

    const slotKey = weapons.current + ':' + weapons.ammo.map((x) => (x > 0 ? 1 : 0)).join('');
    if (this.cache.slots !== slotKey) {
      this.cache.slots = slotKey;
      this.slots.forEach((s, i) => {
        s.classList.toggle('active', i === weapons.current);
        s.classList.toggle('empty', weapons.ammo[i] <= 0);
      });
    }

    this.bannerT = Math.max(0, this.bannerT - dt);
    this.banner.style.opacity = Math.min(1, this.bannerT * 2);
    this.toastT = Math.max(0, this.toastT - dt);
    this.toastEl.style.opacity = Math.min(1, this.toastT * 2);
    this.hitT = Math.max(0, this.hitT - dt);
    this.hitEl.style.opacity = this.hitT > 0 ? 1 : 0;
    this.damageEl.style.opacity = player.hurtFlash * 0.7;
  }
}
