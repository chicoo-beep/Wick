// DOM HUD. Text is only written when a value changes, to keep frames cheap.
import { WEAPONS } from './weapons.js';

const $ = (id) => document.getElementById(id);

export class Hud {
  constructor() {
    this.root = $('hud');
    this.el = {
      health: $('health'), armor: $('armor'), weapon: $('weapon-name'), ammo: $('ammo'),
      wave: $('wave'), score: $('score'),
    };
    const slotBox = $('slots');
    this.slots = WEAPONS.map((w, i) => {
      const el = document.createElement('span');
      el.textContent = String(i + 1);
      el.title = w.name;
      slotBox.appendChild(el);
      return el;
    });
    this.scopeEl = $('scope');
    this.bossEl = $('boss');
    this.bossFill = $('boss-fill');
    this.alliesEl = $('allies');
    this.godEl = $('god');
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

  update(dt, { player, weapons, wave, score, boss, allies }) {
    const bossOn = !!boss;
    if (this.cache.bossOn !== bossOn) { this.cache.bossOn = bossOn; this.bossEl.classList.toggle('on', bossOn); }
    if (boss) {
      const pct = Math.max(0, Math.round((boss.hp / boss.maxHp) * 100)) + '%';
      if (this.cache.bossPct !== pct) { this.cache.bossPct = pct; this.bossFill.style.width = pct; }
    }
    if (allies) {
      const cd = Math.ceil(allies.sentryCooldown);
      const txt = `ROBOTS ${allies.robotsOn ? 'ON' : 'OFF'} [R]  ·  SENTRY ${cd > 0 ? cd + 's' : 'READY'} [Q]` +
        ` (${allies.sentries.length}/2)  ·  AUTO-AIM ${weapons.autoAim ? 'ON' : 'OFF'} [T]`;
      if (this.cache.allies !== txt) { this.cache.allies = txt; this.alliesEl.textContent = txt; }
    }
    this.set('health', String(Math.ceil(player.health)));
    this.set('armor', String(Math.ceil(player.armor)));
    this.set('weapon', weapons.weapon.name);
    const a = weapons.currentAmmo;
    this.set('ammo', a === Infinity ? '∞' : String(a));
    this.set('wave', wave > 0 ? `WAVE ${wave}` : 'GET READY');
    this.set('score', String(score));

    const low = player.health <= 25;
    if (this.cache.low !== low) { this.cache.low = low; this.healthBox.classList.toggle('low', low); }

    const slotKey = weapons.current + ':' + weapons.infiniteAmmo + ':' + weapons.ammo.map((x) => (x > 0 ? 1 : 0)).join('');
    if (this.cache.slots !== slotKey) {
      this.cache.slots = slotKey;
      this.slots.forEach((s, i) => {
        s.classList.toggle('active', i === weapons.current);
        s.classList.toggle('empty', weapons.ammo[i] <= 0 && !weapons.infiniteAmmo);
      });
    }
    if (this.cache.zoom !== weapons.zoomed) { this.cache.zoom = weapons.zoomed; this.scopeEl.classList.toggle('on', weapons.zoomed); }
    if (this.cache.god !== player.god) { this.cache.god = player.god; this.godEl.classList.toggle('on', player.god); }

    this.bannerT = Math.max(0, this.bannerT - dt);
    this.banner.style.opacity = Math.min(1, this.bannerT * 2);
    this.toastT = Math.max(0, this.toastT - dt);
    this.toastEl.style.opacity = Math.min(1, this.toastT * 2);
    this.hitT = Math.max(0, this.hitT - dt);
    this.hitEl.style.opacity = this.hitT > 0 ? 1 : 0;
    this.damageEl.style.opacity = player.hurtFlash * 0.7;
  }
}
