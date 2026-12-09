// Papertrail Rogue — an endless pop-up page. Boot, run director, floors, relic picks, lighting.

import * as THREE from 'three';
import { buildArt } from './art.js';
import { makeFibreTexture, SHARED, PostFX, QUALITY } from './paper.js';
import { World } from './world.js';
import { Input } from './input.js';
import { CameraRig } from './camera.js';
import { Fx } from './fx.js';
import { Player, REACH } from './player.js';
import { Monsters, TYPES } from './monsters.js';
import { Hud } from './hud.js';
import { Sfx } from './audio.js';
import { RELICS, makeMods, offer } from './relics.js';
import { BUILD } from './build.js';
import { clamp01, lerp } from './util.js';

const DAY = { sun: [1.0, 0.93, 0.8], sunI: 2.5, sky: [1.0, 0.95, 0.86], ground: [0.69, 0.56, 0.36], hemiI: 1.15, fog: [0.82, 0.72, 0.5] };
const NIGHT = { sun: [0.5, 0.62, 1.0], sunI: 0.62, sky: [0.2, 0.27, 0.46], ground: [0.1, 0.1, 0.17], hemiI: 0.85, fog: [0.09, 0.11, 0.2] };

const BOSS_EVERY = 5;
const quotaFor = (floor) => 6 + floor * 2;

class Game {
  constructor() {
    const qs = new URLSearchParams(location.search);
    this.low = qs.has('low');
    this.god = qs.has('god');
    QUALITY.msaa = !this.low;

    this.canvas = document.getElementById('gl');
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: false, powerPreference: 'high-performance' });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.scale = this.low ? 1 : Math.min(window.devicePixelRatio || 1, 2);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#2a1d15');
    this.scene.fog = new THREE.Fog('#d8c391', 30, 78);
    SHARED.uPaperFibre.value = makeFibreTexture(512);

    this.art = buildArt();
    this.world = new World(this.scene, this.art);
    this.fx = new Fx(this.scene, this.art);
    this.player = new Player(this.scene, this.art);
    this.monsters = new Monsters(this.scene, this.art);
    this.cam = new CameraRig(window.innerWidth / Math.max(1, window.innerHeight));
    this.input = new Input(this.canvas);
    this.sfx = new Sfx();
    this.hud = new Hud(this.player);
    this.post = new PostFX(this.renderer, { samples: QUALITY.msaa ? 4 : 0 });
    this.fx.proj = (x, y, z) => this._project(x, y, z);
    this.fx.onFloater = (sx, sy, text, cls) => this.hud.floater(sx, sy, text, cls);
    this.hud.onPick = (relic) => this.choose(relic);

    const dir = SHARED.uPaperSunDir.value;
    this.sun = new THREE.DirectionalLight('#fff0d2', DAY.sunI);
    this.sun.position.set(dir.x * 60, dir.y * 60, dir.z * 60);
    this.sun.castShadow = true;
    const sc = this.sun.shadow.camera;
    sc.left = -30; sc.right = 30; sc.top = 30; sc.bottom = -30; sc.near = 10; sc.far = 130;
    this.sun.shadow.mapSize.set(this.low ? 1024 : 2048, this.low ? 1024 : 2048);
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.03;
    this.sun.shadow.radius = 2.5;
    this.hemi = new THREE.HemisphereLight('#fff2dc', '#b08f5c', DAY.hemiI);
    this.scene.add(this.sun, this.sun.target, this.hemi);

    this.state = 'title';
    this.stateT = 0;
    this.time = 0;
    this.freeze = 0;
    this.nightTarget = 0;
    this.night = 0;
    this.runT = 0;
    this.best = Number(localStorage.getItem('ptq-rogue-best') || 0);
    this._v = new THREE.Vector3();
    this._aim = { x: 0, z: 0 };
    this._last = performance.now();
    this._frames = 0;
    this._slow = 0;
    this.mouseT = 99;

    this.newRun(true);
    this.cam.snap(0, 0);
    this._applyNight(0);
    this.resize();
    window.addEventListener('resize', () => this.resize());
    window.addEventListener('pointerdown', () => this.sfx.unlock(), { passive: true });
    window.addEventListener('keydown', (e) => { if (!e.ctrlKey && !e.metaKey) this.sfx.unlock(); });
    document.addEventListener('visibilitychange', () => { this._last = performance.now(); });

    this.hud.showTitle(true);
    this.hud.setFloor(1, 0, quotaFor(1));
    this.hud.setRelics([]);
    if (qs.has('autostart')) this.start();
    requestAnimationFrame((t) => this.frame(t));
  }

  /* ------------------------------------------------------------ run setup */

  newRun(silent = false) {
    this.floor = 1;
    this.kills = 0;
    this.quota = quotaFor(1);
    this.relics = [];
    this.mods = makeMods();
    this.boss = null;
    this.bossPhase = false;
    this.spawnT = 1.2;
    this.runT = 0;
    this.monsters.reset();
    this.fx.clear();
    this.player.mods = { dmg: 0, reach: 0, speed: 1, swing: 1, roll: 1 };
    this.player.maxHp = this.mods.maxHp;
    this.player.reset(0, 0);
    this.player.fold = 0;
    this.hud.setRelics([]);
    this.hud.setBoss(null);
    this.hud.hideCard();
    if (!silent) {
      this.hud.setFloor(1, 0, this.quota);
      this.hud.toast('新的一趟 · 走多远算多远', 2.6);
    }
  }

  start() {
    if (this.state !== 'title') return;
    this.state = 'intro';
    this.stateT = 0;
    this.hud.showTitle(false);
    this.hud.showHelp(true);
    this.hud.showHud(true);
    this.sfx.lantern();
    this.hud.toast('纸页在脚下不断翻开，墨迹从四面八方爬上来……', 3.4);
  }

  restart() {
    this.newRun();
    this.state = 'intro';
    this.stateT = 0;
    this.cam.zoom = 1.4;
    this.cam.zoomTarget = 1;
    this.sfx.lantern();
    this.hud.setFloor(1, 0, this.quota);
  }

  /* -------------------------------------------------------------- director */

  /** What can crawl out on this floor. */
  _roster() {
    const r = [['inkling', 3], ['inkling2', 3]];
    if (this.floor >= 2) r.push(['moth', 2]);
    if (this.floor >= 3) r.push(['brute', 1.2]);
    if (this.floor >= 7) r.push(['brute', 1.6]);
    return r;
  }

  _pickType() {
    const r = this._roster();
    const total = r.reduce((n, [, w]) => n + w, 0);
    let x = Math.random() * total;
    for (const [k, w] of r) { x -= w; if (x <= 0) return k; }
    return 'inkling';
  }

  _scale(m) {
    const k = 1 + (this.floor - 1) * 0.16;
    m.maxHp = Math.max(1, Math.round(m.def.hp * k));
    m.hp = m.maxHp;
    return m;
  }

  _spawnOne() {
    const p = this.player;
    const spot = this.world.freeSpot(p.x, p.z, 13, 19);
    if (!spot) return;
    const m = this.monsters.spawnAt(this._pickType(), spot.x, spot.z);
    this._scale(m);
  }

  _spawnBoss() {
    const p = this.player;
    const spot = this.world.freeSpot(p.x, p.z, 9, 11) || { x: p.x + 9, z: p.z };
    const m = this.monsters.spawnAt('king', spot.x, spot.z);
    this._scale(m);
    this.boss = m;
    this.bossPhase = true;
    this.sfx.boss();
    this.cam.kick(0.6);
    this.hud.toast('墨王从纸面里站了起来', 3);
  }

  _director(dt) {
    if (this.state !== 'play') return;
    const alive = this.monsters.alive;
    const target = 3 + Math.min(7, this.floor);
    this.spawnT -= dt;
    if (this.spawnT <= 0 && alive < target && !this.bossPhase) {
      this._spawnOne();
      this.spawnT = Math.max(0.45, 1.15 - this.floor * 0.05);
    }
    if (!this.bossPhase && this.kills >= this.quota) {
      if (this.floor % BOSS_EVERY === 0) this._spawnBoss();
      else this.openPicks();
    }
  }

  openPicks() {
    this.state = 'pick';
    this.stateT = 0;
    this.offer = offer(this.relics.map((r) => r.id));
    this.hud.showPicks(this.offer, this.floor);
    this.sfx.wave();
  }

  choose(relic, index) {
    if (this.state !== 'pick') return;
    const r = RELICS.find((x) => x.id === relic.id);
    if (!r) return;
    const before = this.mods.maxHp;
    r.apply(this.mods);
    this.relics.push(r);
    // hand the new numbers to the actor
    this.player.mods = {
      dmg: this.mods.dmg,
      reach: this.mods.reach,
      speed: this.mods.speed,
      swing: this.mods.swing,
      roll: this.mods.roll,
    };
    this.player.maxHp = this.mods.maxHp;
    if (this.mods.heal) this.player.hp = Math.min(this.player.maxHp, this.player.hp + this.mods.heal);
    this.mods.heal = 0;
    if (this.mods.maxHp > before) this.player.hp = Math.min(this.player.maxHp, this.player.hp + (this.mods.maxHp - before));
    this.player.hp = Math.min(this.player.maxHp, Math.max(1, this.player.hp));

    this.floor++;
    this.kills = 0;
    this.quota = quotaFor(this.floor);
    this.bossPhase = false;
    this.boss = null;
    this.hud.setBoss(null);
    this.hud.setRelics(this.relics);
    this.hud.setFloor(this.floor, 0, this.quota);
    this.hud.hideCard();
    this.state = 'play';
    this.stateT = 0;
    this.spawnT = 1.6;
    if (this.mods.regen) this.player.hp = Math.min(this.player.maxHp, this.player.hp + this.mods.regen);
    this.sfx.pickup();
    this.hud.toast(`第 ${this.floor} 层 · ${r.name}（${r.desc}）`, 2.6);
    if (this.floor % BOSS_EVERY === 0) this.hud.toast(`第 ${this.floor} 层是墨王的领地`, 2.6);
    if (this.floor > this.best) {
      this.best = this.floor;
      localStorage.setItem('ptq-rogue-best', String(this.best));
    }
  }

  /* ---------------------------------------------------------------- combat */

  onKill(m) {
    this.kills++;
    const p = this.player;
    // ink burst relic: the blot's ink splashes on everything close by
    if (this.mods.boom && !m.def.boss) {
      this.fx.ring(m.x, m.z, 2.6, 0.35);
      for (const o of this.monsters.list) {
        if (o === m || !o.targetable) continue;
        if (Math.hypot(o.x - m.x, o.z - m.z) < 2.6) {
          const killed = o.hurt(this.mods.boom, 0, 0, 2, this);
          if (killed) this.onKill(o);
        }
      }
    }
    if (this.mods.lifesteal && this.kills % 4 === 0 && p.hp < p.maxHp) {
      p.heal(1);
      this.fx.floater(p.x, 1.6, p.z, '+1', 'heal');
    }
    if (m.def.boss) {
      this.bossPhase = false;
      this.boss = null;
      this.hud.setBoss(null);
      this.fx.burst(m.x, 1.6, m.z, 70, '#2a2422', { speed: 7, up: 6 });
      this.cam.kick(1);
      this.hitStop(0.14);
      this.sfx.win();
      this.hud.toast('墨王散成了纸屑', 3);
      for (const o of this.monsters.list) if (o !== m && o.active) o.hurt(99, 0, 0, 0, this);
      this.openPicks();
      return;
    }
    if (Math.random() < this.mods.drop && p.hp < p.maxHp) this._dropHeart(m.x, m.z);
    this.hud.setFloor(this.floor, this.kills, this.quota);
  }

  _dropHeart(x, z) {
    const geo = this.art.pieces.heart;
    if (!geo) return;
    this.fx.floater(x, 1.2, z, '♥', 'heal');
    this.player.heal(1);
  }

  onPlayerHurt() {
    this.cam.kick(0.7);
    this.hud.flashDamage();
    this.sfx.hurt();
    this.hitStop(0.07);
  }

  _die() {
    this.state = 'dead';
    this.stateT = 0;
    this.hud.showHelp(false);
    this.sfx.lose();
    const best = Math.max(this.best, this.floor);
    if (best > this.best) {
      this.best = best;
      localStorage.setItem('ptq-rogue-best', String(best));
    }
    const t = Math.round(this.runT);
    const mm = Math.floor(t / 60);
    const ss = String(t % 60).padStart(2, '0');
    this.hud.showCard(
      '纸页合上了',
      `倒在第 ${this.floor} 层`,
      `最深纪录 <b>${this.best}</b> 层 · 遗物 <b>${this.relics.length}</b> 张 · 用时 <b>${mm}:${ss}</b>`,
      '<kbd>R</kbd> / 点击 再走一趟'
    );
  }

  /* --------------------------------------------------------------- helpers */

  hitStop(t) { this.freeze = Math.max(this.freeze, t); }

  _project(x, y, z) {
    const v = this._v.set(x, y, z).project(this.cam.cam);
    if (v.z > 1) return null;
    return { x: (v.x * 0.5 + 0.5) * window.innerWidth, y: (-v.y * 0.5 + 0.5) * window.innerHeight };
  }

  resize() {
    const w = Math.max(1, window.innerWidth);
    const h = Math.max(1, window.innerHeight);
    this.renderer.setPixelRatio(this.scale);
    this.renderer.setSize(w, h, false);
    this.post.setSize(Math.round(w * this.scale), Math.round(h * this.scale));
    this.cam.setAspect(w / h);
  }

  /* ------------------------------------------------------------------ loop */

  frame(now) {
    requestAnimationFrame((t) => this.frame(t));
    const real = Math.max(0, (now - this._last) / 1000);
    const raw = Math.min(0.05, real);
    this._last = now;
    this.dtReal = real;
    this._adapt(raw);
    let dt = raw;
    if (this.freeze > 0) { this.freeze -= raw; dt = raw * 0.05; }
    this.update(dt, raw);
    this.post.render(this.scene, this.cam.cam, this.time);
    this.input.endFrame();
  }

  _adapt(raw) {
    if (this.low || this.scale <= 1 || this._frames > 240) return;
    this._frames++;
    if (this._frames < 40) return;
    if (raw > 0.03) this._slow++;
    if (this._frames === 240 && this._slow > 120) {
      this.scale = 1;
      this.resize();
    }
  }

  update(dt, raw) {
    const inp = this.input;
    const p = this.player;
    this.time += dt;
    this.stateT += Math.min(0.25, this.dtReal || raw);
    this.mouseT += raw;

    if (inp.hit('KeyM')) this.hud.toast(this.sfx.toggleMusic() ? '音乐：开' : '音乐：关', 1.4);
    if (inp.hit('KeyV') && this.state !== 'title') this.hud.toast('视角：' + this.cam.nextView(), 1.4);
    if (inp.hit('KeyN')) { this.nightTarget = this.nightTarget > 0.5 ? 0 : 1; this.hud.toast(this.nightTarget ? '入夜' : '天亮', 1.4); }
    if (inp.mouse.has && inp.mouse.hit) this.mouseT = 0;

    if (this.state === 'title') {
      if (inp.mouse.hit || inp.hit('Enter') || inp.hit('Space')) this.start();
    } else if (this.state === 'intro') {
      p.fold = clamp01(this.stateT / 0.55);
      if (this.stateT > 1.1) { this.state = 'play'; this.stateT = 0; }
    } else if (this.state === 'play') {
      this.runT += dt;
      this._director(dt);
      if (p.dead && p.fold <= 0) this._die();
    } else if (this.state === 'pick') {
      if (inp.hit('Digit1')) this.choose(this.offer[0], 0);
      else if (inp.hit('Digit2')) this.choose(this.offer[1], 1);
      else if (inp.hit('Digit3')) this.choose(this.offer[2], 2);
    } else if (this.state === 'dead') {
      // holding R counts too: a lost key press should never trap the player on the end card
      if (this.stateT > 0.25 && (inp.hit('KeyR') || inp.down('KeyR') || inp.hit('Enter') || inp.mouse.hit)) this.restart();
    }

    const playing = this.state === 'play' || this.state === 'intro';
    if (this.state === 'pick') dt = 0;

    const ax = playing ? inp.axes() : { x: 0, z: 0 };
    const b = this.cam.basis();
    const it = {
      mx: ax.x * b.rx + ax.z * b.fx,
      mz: ax.x * b.rz + ax.z * b.fz,
      run: inp.running,
      slow: inp.slow,
      roll: playing && inp.hit('Space'),
      attack: playing && (inp.mouse.down || inp.down('KeyJ')),
      plane: playing && (inp.mouse.right || inp.hit('KeyQ')),
      aim: null,
    };
    if (playing && !p.dead) {
      const byMouse = inp.mouse.down || inp.mouse.hit || inp.mouse.right;
      if (byMouse && this.cam.pick(inp.mouse.x, inp.mouse.y, this._aim)) it.aim = this._aim;
      else if (it.attack || it.plane) {
        const m = this.monsters.nearest(p.x, p.z, REACH + 1.6);
        if (m) { this._aim.x = m.x; this._aim.z = m.z; it.aim = this._aim; }
      }
    }
    if (this.god && !p.dead) p.hp = p.maxHp;

    if (this.state !== 'pick') {
      p.update(dt, this.time, it, this);
      this.monsters.update(dt, this.time, this);
      this.world.update(dt, this.time, p.x, p.z);
      this.fx.update(dt, this.time, p.x, p.z);
    } else {
      // the page still breathes behind the cards
      this.world.update(dt, this.time, p.x, p.z);
    }

    this._light(raw);
    this.cam.update(raw, p.x, p.z);
    this.hud.update(raw);
    this.hud.setFloor(this.floor, this.kills, this.quota);
    this.hud.setWhere(this.world.biomeAt(p.x, p.z), p.x, p.z);
    if (this.boss && this.boss.active) this.hud.setBoss(this.boss);
  }

  _light(dt) {
    if (this.night !== this.nightTarget) {
      const step = dt / 2.2;
      this.night = this.night < this.nightTarget ? Math.min(this.nightTarget, this.night + step) : Math.max(this.nightTarget, this.night - step);
      this._applyNight(this.night);
    }
    this.player.setNight(this.night);
  }

  _applyNight(k) {
    const e = k * k * (3 - 2 * k);
    const mix = (a, b) => lerp(a, b, e);
    this.sun.color.setRGB(mix(DAY.sun[0], NIGHT.sun[0]), mix(DAY.sun[1], NIGHT.sun[1]), mix(DAY.sun[2], NIGHT.sun[2]));
    this.sun.intensity = mix(DAY.sunI, NIGHT.sunI);
    this.hemi.color.setRGB(mix(DAY.sky[0], NIGHT.sky[0]), mix(DAY.sky[1], NIGHT.sky[1]), mix(DAY.sky[2], NIGHT.sky[2]));
    this.hemi.groundColor.setRGB(mix(DAY.ground[0], NIGHT.ground[0]), mix(DAY.ground[1], NIGHT.ground[1]), mix(DAY.ground[2], NIGHT.ground[2]));
    this.hemi.intensity = mix(DAY.hemiI, NIGHT.hemiI);
    this.scene.fog.color.setRGB(mix(DAY.fog[0], NIGHT.fog[0]), mix(DAY.fog[1], NIGHT.fog[1]), mix(DAY.fog[2], NIGHT.fog[2]));
    this.scene.background.copy(this.scene.fog.color);
  }
}

function boot() {
  try {
    const game = new Game();
    window.__rogue = game;
    const el = document.getElementById('build');
    if (el) {
      const s = Math.round(BUILD.usedMs / 1000);
      el.textContent = `模型：${BUILD.model} · 模型用时：${Math.floor(s / 60)} 分 ${s % 60} 秒`;
    }
  } catch (err) {
    console.error(err);
    const d = document.getElementById('lost');
    d.style.display = 'flex';
    d.textContent = '这张纸页需要 WebGL2 才能翻开：' + (err && err.message ? err.message : err);
    window.__bootError = String(err && err.stack ? err.stack : err);
  }
}

window.addEventListener('DOMContentLoaded', boot);