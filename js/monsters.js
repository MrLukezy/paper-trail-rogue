// Monsters: ink blots that rise out of the page, tear-paper moths, a brute and the Ink King.

import * as THREE from 'three';
import { makeStandee, makeWing, makeDecal } from './mesh.js';
import { damp, clamp, clamp01, lerp, TAU, easeOutBack, easeOutCubic } from './util.js';

export const TYPES = {
  inkling: { art: 'blob_a', h: 0.98, r: 0.5, hp: 2, speed: 2.9, touch: 1.2, windup: 0.5, reach: 1.5, dmg: 1, rest: 0.7, stagger: 0.22, knock: 1, mass: 1, color: '#34425e', score: 10 },
  inkling2: { art: 'blob_b', h: 0.9, r: 0.48, hp: 2, speed: 3.1, touch: 1.2, windup: 0.5, reach: 1.5, dmg: 1, rest: 0.7, stagger: 0.22, knock: 1, mass: 1, color: '#3f4d45', score: 10 },
  brute: { art: 'brute', h: 1.85, r: 0.95, hp: 7, speed: 1.85, touch: 2.0, windup: 0.85, reach: 2.75, dmg: 2, rest: 1.1, stagger: 0, knock: 0.3, mass: 5, color: '#7a2e2a', score: 40 },
  moth: { fly: true, h: 0.62, r: 0.45, hp: 1, speed: 3.4, windup: 0.7, reach: 7.5, dmg: 1, rest: 0.9, stagger: 0.3, knock: 1.2, mass: 0.5, color: '#3f7f84', score: 15 },
  king: { art: 'boss', h: 3.0, r: 1.55, hp: 40, speed: 1.5, windup: 1.0, reach: 3.9, dmg: 2, rest: 1.35, stagger: 0, knock: 0.12, mass: 30, boss: true, color: '#2a2422', score: 300 },
};

const RISE = 0.55;
const FALL = 0.4;

class Monster {
  constructor(scene, art, type) {
    this.type = type;
    this.def = TYPES[type];
    this.scene = scene;
    this.root = new THREE.Group();
    this.inner = new THREE.Group();
    this.root.add(this.inner);
    this.mats = [];
    const d = this.def;

    if (d.fly) {
      const body = makeStandee(art, 'moth_body', d.h * 0.82, { local: true, tone: 0, trans: 0.3, segY: 2 });
      this.wingL = makeWing(art, 'moth_l', d.h, -1);
      this.wingR = makeWing(art, 'moth_r', d.h, 1);
      this.inner.add(body, this.wingL, this.wingR);
      this.mats.push(body.material, this.wingL.material, this.wingR.material);
    } else {
      this.sheet = makeStandee(art, d.art, d.h, { local: true, tone: 0, trans: 0.3, segY: 5 });
      this.inner.add(this.sheet);
      this.mats.push(this.sheet.material);
      if (d.boss) {
        this.crown = makeStandee(art, 'crown', 0.62, { local: true, tone: 0, trans: 0.3, segY: 2 });
        this.crown.position.set(0.08, d.h * 0.9, 0.03);
        this.crown.rotation.z = -0.14;
        this.inner.add(this.crown);
        this.mats.push(this.crown.material);
      }
    }
    this.shadow = makeDecal(art, 'shadow', d.r * 3.1, d.r * 1.9);
    this.shadow.position.y = 0.02;
    this.root.visible = false;
    this.shadow.visible = false;
    scene.add(this.root, this.shadow);
    this.state = 'gone';
    this.x = 0;
    this.z = 0;
    this.seed = Math.random() * TAU;
    this.side = 1;
  }

  spawn(x, z) {
    const d = this.def;
    this.x = x; this.z = z;
    this.kx = this.kz = 0;
    this.vx = this.vz = 0;
    this.hp = this.maxHp = d.hp;
    this.state = 'rise';
    this.t = 0;
    this.dur = RISE;
    this.kind = '';
    this.yaw = Math.atan2(-x, -z);
    this.flash = 0;
    this.squash = 0;
    this.phase = Math.random() * TAU;
    this.side = Math.random() < 0.5 ? -1 : 1;
    this.pat = -1;
    this.patT = 1.6;
    this.cool = 0.8 + Math.random() * 1.2;
    this.hitDone = false;
    this.tele = null;
    this.seed = Math.random() * TAU;
    this.enraged = false;
    this.root.visible = true;
    this.shadow.visible = true;
    this.root.rotation.y = 0;
    this.inner.scale.set(1, 1, 1);
    this._setFold(0);
    this._tint(0);
    this._place(0);
  }

  get active() { return this.state !== 'gone' && this.state !== 'dying'; }
  get targetable() { return this.state !== 'gone' && this.state !== 'dying' && this.state !== 'rise'; }

  /** Returns true when this hit killed the monster. */
  hurt(dmg, dirX, dirZ, knock, g) {
    if (!this.active) return false;
    const d = this.def;
    this.hp -= dmg;
    this.flash = 1;
    this.kx += dirX * knock * d.knock;
    this.kz += dirZ * knock * d.knock;
    g.fx.burst(this.x, d.fly ? 1.2 : d.h * 0.5, this.z, 5, d.color, { speed: 3, up: 2.6 });
    g.fx.floater(this.x, d.h + 0.3, this.z, String(dmg), d.boss ? 'big' : '');
    if (this.hp <= 0) {
      this._release(g);
      this.state = 'dying';
      this.t = 0;
      g.fx.burst(this.x, d.fly ? 1.2 : d.h * 0.5, this.z, d.boss ? 60 : 14, d.color, { speed: d.boss ? 7 : 4.2, up: d.boss ? 6 : 4, h: d.h * 0.6, life: 1.2 });
      g.fx.burst(this.x, d.fly ? 1.2 : d.h * 0.5, this.z, d.boss ? 40 : 6, '#fbf6ea', { speed: 3.5, up: 3.5, h: d.h * 0.5 });
      g.fx.splat(this.x, this.z, d.r * (d.boss ? 4.2 : 3), d.boss ? 14 : 7, 0.3);
      g.sfx.kill();
      if (d.boss) { g.cam.kick(1); g.hitStop(0.14); }
      return true;
    }
    if (d.boss && !this.enraged && this.hp <= this.maxHp * 0.5) {
      this.enraged = true;
      g.sfx.boss();
      g.fx.floater(this.x, d.h + 0.8, this.z, 'enraged!', 'warn');
      g.fx.burst(this.x, 1.4, this.z, 24, d.color, { speed: 6, up: 5, h: 1.5 });
    }
    if (d.stagger > 0) {
      this._cancelTele(g);
      this.state = 'stagger';
      this.t = 0;
      this.dur = d.stagger;
    }
    return false;
  }

  _cancelTele(g) {
    if (this.tele) { g.fx.cancel(this.tele); this.tele = null; }
  }

  _release(g) {
    this._cancelTele(g);
    this.kind = '';
  }

  despawn(g) {
    this._release(g);
    this.state = 'gone';
    this.root.visible = false;
    this.shadow.visible = false;
    this.inner.scale.set(1, 1, 1);
  }

  /* ---------------------------------------------------------------- brain */

  update(dt, time, g) {
    const d = this.def;
    const p = g.player;
    const dx = p.x - this.x, dz = p.z - this.z;
    const dist = Math.hypot(dx, dz) || 1e-4;
    this.flash = Math.max(0, this.flash - dt * 5);
    let wantX = 0, wantZ = 0, squash = 0, lift = 0;

    switch (this.state) {
      case 'rise': {
        this.t += dt;
        this._setFold(easeOutBack(clamp01(this.t / RISE)));
        if (this.t >= RISE) { this.state = 'chase'; this._setFold(1); }
        break;
      }
      case 'stagger': {
        this.t += dt;
        squash = 0.3;
        if (this.t >= this.dur) this.state = 'chase';
        break;
      }
      case 'chase': {
        if (p.dead) { wantX = Math.sin(time * 0.7 + this.seed) * 0.4; wantZ = Math.cos(time * 0.6 + this.seed) * 0.4; break; }
        if (d.fly) this._fly(dt, time, dx, dz, dist, g);
        else if (d.boss) { const w = this._king(dt, dx, dz, dist, g); wantX = w.x; wantZ = w.z; }
        else {
          // hop toward the traveller, each blot drifting to its own side
          const ax = dx / dist, az = dz / dist;
          const ox = -az * this.side * 0.45, oz = ax * this.side * 0.45;
          const hop = 0.45 + 0.75 * Math.abs(Math.sin(this.phase));
          wantX = (ax + ox) * d.speed * hop;
          wantZ = (az + oz) * d.speed * hop;
          this.yaw = Math.atan2(dx, dz);
          if (dist < d.touch + p.r * 0.2) this._windup('slam', d.windup, g);
        }
        break;
      }
      case 'windup': {
        this.t += dt;
        const k = clamp01(this.t / this.dur);
        squash = 0.5 * k;
        if (this.kind === 'charge') {
          if (k < 0.65) {                                  // track, then commit
            this.yaw += clamp(Math.atan2(dx, dz) - this.yaw, -4 * dt, 4 * dt);
            g.fx.aimLane(this.tele, this.x, this.z, this.yaw);
          }
        } else if (this.kind === 'slam' && this.tele && !d.boss) {
          this.tele.mesh.position.x = this.x;
          this.tele.mesh.position.z = this.z;
        }
        if (this.t >= this.dur) this._strike(g, dist);
        break;
      }
      case 'strike': {
        this.t += dt;
        if (this.kind === 'charge') {
          const sp = d.boss ? (this.enraged ? 17.5 : 15.5) : 14.5;
          wantX = Math.sin(this.yaw) * sp;
          wantZ = Math.cos(this.yaw) * sp;
          this.vx = wantX; this.vz = wantZ;
          squash = -0.35;
          if (!this.hitDone && dist < d.r + 0.6 && p.hurt(d.dmg, this.x, this.z)) { this.hitDone = true; g.onPlayerHurt(d.dmg); }
        }
        if (this.t >= this.dur) {
          if (this.kind === 'charge') this._endCharge(g);
          this.state = 'recover'; this.t = 0; this.dur = d.rest;
        }
        break;
      }
      case 'recover': {
        this.t += dt;
        squash = 0.2 * (1 - clamp01(this.t / this.dur));
        if (this.t >= this.dur) {
          this.state = 'chase';
          if (d.boss) this.patT = this.enraged ? 0.7 : 1.5;
          if (d.fly) this.cool = 1.2 + Math.random() * 1.2;
        }
        break;
      }
      case 'dying': {
        this.t += dt;
        this._setFold(1 - clamp01(this.t / FALL));
        if (this.t >= FALL) this.state = 'gone';
        break;
      }
      default:
        break;
    }

    const grip = this.state === 'strike' && this.kind === 'charge' ? 60 : this.state === 'stagger' ? 18 : 9;
    this.vx = damp(this.vx, wantX, grip, dt);
    this.vz = damp(this.vz, wantZ, grip, dt);
    this.x += (this.vx + this.kx) * dt;
    this.z += (this.vz + this.kz) * dt;
    this.kx = damp(this.kx, 0, 9, dt);
    this.kz = damp(this.kz, 0, 9, dt);
    g.world.resolve(this, d.r, d.fly);
    this.squash = damp(this.squash, squash, 16, dt);
    this.phase += dt * (d.boss ? 5 : 8.5);
    if (d.fly) lift = 1.25 + Math.sin(time * 3 + this.seed) * 0.14;
    this._place(lift);
  }

  _windup(kind, dur, g) {
    const d = this.def;
    this.state = 'windup';
    this.kind = kind;
    this.t = 0;
    this.dur = dur * (this.enraged ? 0.82 : 1);
    this.hitDone = false;
    if (kind === 'slam') this.tele = g.fx.ring(this.x, this.z, d.reach + 0.25, this.dur);
    else if (kind === 'charge') this.tele = g.fx.lane(this.x, this.z, this.yaw, d.reach, d.r * 2 + 0.5, this.dur);
  }

  _endCharge(g) {
    this._cancelTele(g);
  }

  _strike(g, dist) {
    const d = this.def;
    const p = g.player;
    this.t = 0;
    if (this.kind === 'slam') {
      this._cancelTele(g);
      this.state = 'recover';
      this.dur = d.rest;
      g.fx.burst(this.x, 0.2, this.z, d.boss ? 26 : 9, '#c6a865', { speed: d.boss ? 6 : 3.4, up: 3.2, size: 0.9 });
      g.fx.splat(this.x, this.z, d.reach * 1.5, 5, 0.25);
      g.cam.kick(d.boss ? 0.7 : 0.22);
      g.sfx.hit();
      if (!p.dead && dist < d.reach + 0.3 && p.hurt(d.dmg, this.x, this.z)) g.onPlayerHurt(d.dmg);
      return;
    }
    if (this.kind === 'summon') {
      this.state = 'recover';
      this.dur = d.rest;
      g.sfx.boss();
      g.fx.burst(this.x, 1.6, this.z, 18, d.color, { speed: 5, up: 4, h: 1.4 });
      const n = this.enraged ? 4 : 3;
      for (let i = 0; i < n; i++) {
        const a = this.yaw + ((i - (n - 1) / 2) * TAU) / n;
        g.monsters.spawnNear(i % 2 ? 'inkling2' : 'inkling', this.x + Math.sin(a) * 3, this.z + Math.cos(a) * 3);
      }
      return;
    }
    // charge: the telegraph stays until the dash is over, so the lane reads as the path taken
    this.state = 'strike';
    this.dur = d.boss ? 0.6 : 0.5;
    g.sfx.dash();
  }

  _fly(dt, time, dx, dz, dist, g) {
    const d = this.def;
    this.cool -= dt;
    const a = time * 0.55 * this.side + this.seed;
    const tx = dx + Math.cos(a) * 4.4, tz = dz + Math.sin(a) * 4.4;      // circle the traveller at arm's length
    const tl = Math.hypot(tx, tz) || 1;
    this.vx = damp(this.vx, (tx / tl) * d.speed, 4, dt);
    this.vz = damp(this.vz, (tz / tl) * d.speed, 4, dt);
    this.yaw = Math.atan2(this.vx, this.vz);
    if (this.cool <= 0 && dist < 8.5) {
      this.yaw = Math.atan2(dx, dz);
      this._windup('charge', d.windup, g);
    }
  }

  _king(dt, dx, dz, dist, g) {
    const d = this.def;
    this.patT -= dt;
    if (this.patT <= 0 && dist < 12) {
      this.pat = (this.pat + 1) % 3;
      if (this.pat === 0) { this.yaw = Math.atan2(dx, dz); this._windup('charge', d.windup, g); }
      else if (this.pat === 1) this._windup('slam', 1.05, g);
      else this._windup('summon', 0.9, g);
      return { x: 0, z: 0 };
    }
    this.yaw = Math.atan2(dx, dz);
    const sp = d.speed * (this.enraged ? 1.35 : 1);
    return dist > 3 ? { x: (dx / dist) * sp, z: (dz / dist) * sp } : { x: 0, z: 0 };
  }

  /* ----------------------------------------------------------------- pose */

  _place(lift) {
    const d = this.def;
    const bob = d.fly ? 0 : Math.abs(Math.sin(this.phase)) * 0.07 * (this.state === 'chase' ? 1 : 0.3);
    this.root.position.set(this.x, lift + bob, this.z);
    const raw = this.yaw;
    // Sheets always face the viewer; mirrored sheets would read as a different creature, so
    // the body only turns, within a small angle, and it is never flipped.
    this.root.rotation.y = damp(this.root.rotation.y, clamp(Math.sin(raw), -0.45, 0.45), 12, 0.016);
    this.inner.scale.set(1 + this.squash * 0.45, 1 - this.squash * 0.5, 1);
    this.shadow.position.x = this.x;
    this.shadow.position.z = this.z;
    const s = 1 - clamp01(lift / 3) * 0.35;
    this.shadow.scale.set(s, 1, s);
  }

  flap(time) {
    if (!this.def.fly) return;
    const fast = this.state === 'windup' || this.state === 'strike';
    const a = 0.15 + 0.75 * (0.5 + 0.5 * Math.sin(time * (fast ? 34 : 19) + this.seed));
    this.wingL.rotation.y = a;
    this.wingR.rotation.y = -a;
  }

  _setFold(k) {
    for (const m of this.mats) m.userData.paper.uPaperFold.value = k;
  }

  _tint(k) {
    const c = 1 + k * 2.2;
    for (const m of this.mats) m.color.setRGB(c, c - k * 0.3, c - k * 0.3);
  }
}

export class Monsters {
  constructor(scene, art) {
    this.scene = scene;
    this.art = art;
    this.list = [];
    this.pool = {};
    this.alive = 0;
    this.boss = null;
    for (const t of Object.keys(TYPES)) this.pool[t] = [];
    for (const t of ['inkling', 'inkling2', 'brute', 'moth', 'king']) this.list.push(this._make(t));
    this.reset();
  }

  _make(type) {
    const m = new Monster(this.scene, this.art, type);
    this.pool[type].push(m);
    return m;
  }

  _get(type) {
    return this.pool[type].find((m) => m.state === 'gone') || this._make(type);
  }

  reset() {
    for (const m of this.list) if (m.state !== 'gone') m.despawn({ fx: { cancel() {} } });
    this.list.length = 0;
    this.boss = null;
    this.alive = 0;
  }

  /** Picks a free spot at the rim of the clearing and raises a monster there. */
  spawn(type, world) {
    for (let i = 0; i < 24; i++) {
      const a = Math.random() * TAU, r = world.playR - 2.2;
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      if (world.blocked(x, z, TYPES[type].r + 0.3)) continue;
      return this.spawnAt(type, x, z);
    }
    return null;
  }

  spawnAt(type, x, z) {
    const m = this._get(type);
    if (!this.list.includes(m)) this.list.push(m);
    m.spawn(x, z);
    if (m.def.boss) this.boss = m;
    return m;
  }

  spawnNear(type, x, z) {
    if (this.alive >= 9) return null;
    const r = Math.hypot(x, z), max = 21;
    if (r > max) { x *= max / r; z *= max / r; }
    return this.spawnAt(type, x, z);
  }

  /** Hits every targetable monster inside an arc in front of (x, z). Returns the number hit. */
  hitArc(x, z, yaw, reach, half, dmg, knock, g) {
    let n = 0;
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    for (const m of this.list) {
      if (!m.targetable) continue;
      const dx = m.x - x, dz = m.z - z, d = Math.hypot(dx, dz) || 1e-4;
      if (d - m.def.r > reach) continue;
      if (half < Math.PI - 0.01) {
        const ang = Math.acos(clamp((dx * fx + dz * fz) / d, -1, 1));
        if (ang > half + Math.atan2(m.def.r, d)) continue;
      }
      n++;
      const killed = m.hurt(dmg, dx / d, dz / d, knock, g);
      g.sfx.hit();
      if (killed) g.onKill(m);
    }
    return n;
  }

  /** Nearest monster whose body overlaps a circle at (x, z), or null. */
  nearest(x, z, extra) {
    let best = null, bd = 1e9;
    for (const m of this.list) {
      if (!m.targetable) continue;
      const d = Math.hypot(m.x - x, m.z - z) - m.def.r;
      if (d < extra && d < bd) { bd = d; best = m; }
    }
    return best;
  }

  update(dt, time, g) {
    this._g = g;
    let alive = 0;
    for (let i = this.list.length - 1; i >= 0; i--) {
      const m = this.list[i];
      if (m.state === 'gone') { this.list.splice(i, 1); continue; }
      m.update(dt, time, g);
      if (m.state === 'gone') { this.list.splice(i, 1); continue; }
      if (m.state !== 'dying') alive++;
    }
    // blots do not stack: push overlapping ones apart
    const L = this.list;
    for (let i = 0; i < L.length; i++) {
      const a = L[i];
      if (!a.active) continue;
      for (let j = i + 1; j < L.length; j++) {
        const b = L[j];
        if (!b.active || a.def.fly !== b.def.fly) continue;
        const dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz) || 1e-4, min = a.def.r + b.def.r;
        if (d >= min) continue;
        const push = (min - d) * Math.min(1, dt * 8), wa = b.def.mass / (a.def.mass + b.def.mass), wb = 1 - wa;
        a.x -= (dx / d) * push * wa; a.z -= (dz / d) * push * wa;
        b.x += (dx / d) * push * wb; b.z += (dz / d) * push * wb;
      }
    }
    // the traveller cannot walk through grounded monsters
    const p = g.player;
    if (!p.dead && p.state !== 'roll') {
      for (const m of L) {
        if (!m.active || m.def.fly || (m.state === 'strike' && m.kind === 'charge')) continue;
        const dx = p.x - m.x, dz = p.z - m.z, d = Math.hypot(dx, dz) || 1e-4, min = m.def.r + 0.34;
        if (d < min) { p.x = m.x + (dx / d) * min; p.z = m.z + (dz / d) * min; }
      }
    }
    if (this.boss && this.boss.state === 'gone') this.boss = null;
    this.alive = alive;
    for (const m of L) { m.flap(time); m._tint(m.flash); }
  }
}
