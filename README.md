# Wick

A fast, single-player arena shooter in the spirit of Doom Eternal that runs in the browser.
Plain HTML + JavaScript + [Three.js](https://threejs.org) (loaded from a CDN). No build step.

**Play:** https://chicoo-beep.github.io/Wick/

## Controls

| Action | Keys |
|---|---|
| Move | Arrow keys or W A S D |
| Look / aim | Mouse (or touchpad / TrackPoint) |
| Jump | Space |
| Fire | Left mouse button or F |
| Zoom (sniper rifle) | Right mouse button or Z |
| Switch weapon | 1–7 (see below), or mouse wheel |
| God mode | G (no damage + unlimited ammo; press again to turn off) |
| Drop a sentry gun | Q (max 2, each lasts 25 s, 15 s recharge) |
| Robot drones on/off | R |
| Auto-aim on/off | T (on by default) |
| Call the gunship now | B |
| Sound on/off | M |
| Music on/off | N |
| Pause | Esc |

Click the screen to start. The game locks the mouse pointer while you play; Esc releases it.

## How to play

- Enemies come in **waves**. Each wave has more of them. Clear a wave for a score bonus.
- **Grunts** (dark red) run at you and hit hard up close.
- **Imps** (orange, yellow eyes) keep their distance and throw slow fireballs. They stop and glow just before
  they throw: strafe to dodge.
- Every **5th wave** a **helicopter gunship** joins: it circles the yard, strafes you with machine-gun
  bursts and fires missile pairs at where you stand. Keep moving, use cover, and bring rockets or the sniper.
  It comes back tougher each time.
- Two **robot drones** hover at your shoulders and shoot whatever they can see. **Sentry guns** (Q) aim and
  fire on their own. **Auto-aim** bends your shots toward the enemy nearest the crosshair.
- The green **jump pads** launch you onto the balconies. Grunts use the ramps to follow you.
- **Pickups** respawn on a timer: green cross = health, blue crystal = armour, yellow box = shells,
  green crate = ammo for rifle / minigun / sniper / grenades, red tubes = rockets (on the centre block).
- Armour absorbs half of the damage you take. There is no fall damage.

| Key | Weapon | Ammo | Notes |
|---|---|---|---|
| 1 | Pistol | Unlimited | Accurate, hitscan |
| 2 | Shotgun | Shells (max 40) | 10-pellet spread, deadly up close |
| 3 | Rocket launcher | Rockets (max 10, rare) | Slow rocket, big splash damage |
| 4 | Assault rifle | 300 | Full-auto, accurate |
| 5 | Minigun | 500 | Spins up for half a second, then shreds |
| 6 | Sniper rifle | 30 | Right-click to zoom; one-shots and pierces up to 3 enemies |
| 7 | Grenade launcher | 24 | Bouncing grenades, explode on contact or after 2 s |

## Run it locally

ES modules don't load from `file://`, so serve the folder with any static web server:

```bash
python3 -m http.server 8000
```

Then open http://localhost:8000.

## Turn on GitHub Pages

1. On GitHub, open the repo, then **Settings → Pages**.
2. Under **Build and deployment → Source**, choose **Deploy from a branch**.
3. Choose branch **main** and folder **/ (root)**, then click **Save**.
4. After 1–2 minutes the game is live at `https://<your-user>.github.io/<repo-name>/`
   (the repo name is case-sensitive).

After each push to `main`, Pages redeploys automatically. Hard-refresh (Ctrl+Shift+R) to skip the browser cache.

## Code layout

```
index.html      HUD markup, start / game-over screens, import map for Three.js
style.css       HUD and overlay styling
js/
├─ main.js      renderer, game states, fixed 120 Hz physics loop
├─ input.js     keyboard, mouse, Pointer Lock
├─ physics.js   box collision with wall sliding, step-up, raycasts
├─ player.js    movement, health, armour        (tuning: PLAYER_CFG, KEYS)
├─ arena.js     level, mood, jump pads, pickup and spawn spots   (MOOD, ARENA, JUMP_PADS)
├─ effects.js   pooled tracers, puffs, explosions
├─ weapons.js   pistol, shotgun, rocket launcher, first-person gun   (WEAPONS)
├─ enemies.js   grunt and imp AI, fireballs      (ENEMY_TYPES)
├─ heli.js      helicopter gunship boss: model, flight, gun, missiles   (HELI)
├─ allies.js    robot drones and sentry guns     (ALLY_CFG)
├─ textures.js  procedural canvas textures
├─ pickups.js   health, armour, ammo on respawn timers   (PICKUP_TYPES)
├─ waves.js     wave sizes and spawning          (WAVE_CFG, waveComposition)
├─ hud.js       HUD updates
└─ audio.js     procedural sound effects and music   (AUDIO_CFG)
```

All tuning values are plain objects at the top of each file.

## Sound

All sound effects and the music loop are synthesised at runtime with the Web Audio API (`js/audio.js`),
so there are no audio files to download. Sounds in the world are panned and fade with distance.
Volumes and tempo are in `AUDIO_CFG`. Browsers only allow audio after a click, so sound starts when you
click to play. To use recorded sounds later (e.g. a Kenney audio pack), replace the body of a method in
`audio.js` with playback of a decoded file.

## Swapping in Kenney.nl models later

Each kind of object is built by one small factory function. Replace its body to load a `.glb`
(e.g. with `GLTFLoader` from `three/addons/loaders/GLTFLoader.js`) and return the loaded scene:

| What | Function |
|---|---|
| Enemies | `createMesh(type)` in `js/enemies.js` (origin at the feet, facing +z) |
| Gunship | `createHeliMesh()` in `js/heli.js` |
| Robots / sentries | `createDroneMesh()` / `createSentryMesh()` in `js/allies.js` |
| First-person guns | `createViewModel(id)` in `js/weapons.js` |
| Pickups | `createMesh(type)` in `js/pickups.js` |
| Arena boxes | `addBox()` / `addRamp()` in `js/arena.js` (collision boxes stay the same) |

Gameplay code never touches meshes directly beyond position and rotation, so the AI and physics don't change.
