// The traveller: a jointed paper doll with a lantern staff.

import * as THREE from 'three';
import { makeStandee, makeDecal } from './mesh.js';
import { damp, clamp, clamp01, lerp, TAU, easeOutCubic } from './util.js';

export const WALK = 4.3;
export const RUN = 6.7;
export const SLOW = 1.9;
export const REACH = 2.85;      // how far the staff reaches
export const HALF_ARC = 1.2;    // half-angle of a side swing, radians
const ROLL_T = 0.34;
const ROLL_V = 11.5;
const SCALE = 1.15;
const HIP = 0.42;
const BODY_H = 1.25;
const LEG_H = 0.44;
const ARM_H = 0.56;
const STAFF_H = 1.6;
const SHOULDER = { x: 0.25, y: 0.62 };
const PIVOT = 0.8;              // the roll tumbles around the middle of the body
const PLANE_V = 16;
const PLANE_LIFE = 0.85;

export class Player {
  constructor(scene, art) {
    this.scene = scene;
    this.root = new THREE.Group();          // position + facing yaw
    this.tilt = new THREE.Group();          // tumble around the body centre
    this.tilt.position.y = PIVOT;
    this.doll = new THREE.Group();          // mirror + uniform scale
    this.doll.position.y = -PIVOT;
    this.doll.scale.setScalar(SCALE);
    this.root.add(this.tilt);
    this.tilt.add(this.doll);
    scene.add(this.root);

    this.mats = [];
    const part = (name, h, o = {}) => {
      const m = makeStandee(art, name, h, { local: true, tone: 0, trans: 0.25, segY: 4, ...o });
      this.mats.push(m.material);
      return m;
    };
    const limb = (x, y, z, name, h) => {
      const g = new THREE.Group();
      g.position.set(x, y, z);
      g.add(part(name, h, { anchor: 'top' }));
      this.doll.add(g);
      return g;
    };
    this.legL = limb(-0.12, HIP + 0.04, -0.012, 'trav_leg', LEG_H);
    this.legR = limb(0.12, HIP + 0.04, -0.012, 'trav_leg', LEG_H);
    this.bodyG = new THREE.Group();
    this.bodyG.position.y = HIP;
    const body = part('trav_body', BODY_H);
    body.position.y = -0.14;
    this.bodyG.add(body);
    this.doll.add(this.bodyG);
    this.armL = limb(-SHOULDER.x, HIP + SHOULDER.y, 0.02, 'trav_arm', ARM_H);
    this.armR = limb(SHOULDER.x, HIP + SHOULDER.y, 0.02, 'trav_arm', ARM_H);
    this.staff = part('trav_staff', STAFF_H, { glow: true, trans: 0.15 });
    this.staff.position.z = 0.04;
    this.doll.add(this.staff);
    this.staffMat = this.staff.material;

    this.shadow = makeDecal(art, 'shadow', 1.35, 0.8);
    this.shadow.position.y = 0.022;
    scene.add(this.shadow);
    // the lantern on the staff: a small warm pool that grows at night
    this.lamp = new THREE.PointLight('#ffb45e', 0, 13, 1.3);
    scene.add(this.lamp);

    this.planes = Array.from({ length: 6 }, () => {
      const mesh = makeStandee(art, 'plane', 0.36, { local: true, tone: 0, trans: 0.3, cast: false, segY: 1 });
      mesh.visible = false;
      scene.add(mesh);
      return { mesh, alive: false, x: 0, y: 0, z: 0, vx: 0, vz: 0, life: 0 };
    });

    this.maxHp = 5;
    // relic modifiers, written by the run director (see relics.js); 1 = unchanged
    this.mods = { dmg: 0, reach: 0, speed: 1, swing: 1, roll: 1 };
    this.r = 0.42;
    this.time = 0;
    this.reset(0, 0);
  }

  reset(x, z) {
    this.x = x;
    this.z = z;
    this.vx = this.vz = 0;
    this.kx = this.kz = 0;
    this.rx = 0; this.rz = 1;
    this.yaw = 0;
    this.face = 1;
    this.hp = this.maxHp;
    this.state = 'free';           // free | swing | roll | dead
    this.t = 0;
    this.dur = 0.27;
    this.hitAt = 0.07;
    this.hitDone = false;
    this.queued = false;
    this.spin = false;
    this.combo = -1;
    this.comboT = 0;
    this.swingDir = 1;
    this.inv = 0;
    this.flash = 0;
    this.rollCd = 0;
    this.planeCd = 0;
    this.castT = 0;
    this.aimT = 0;
    this.fold = 1;
    this.phase = 0;
    this.amt = 0;
    this.staffA = 0.14;
    this.lunge = 0;
    this.root.rotation.y = 0;
    this.root.visible = true;
    for (const p of this.planes) { p.alive = false; p.mesh.visible = false; }
    this._foldAll(1);
    this._tint(0);
    this._place();
  }

  get dead() { return this.state === 'dead'; }

  heal(n) { this.hp = Math.min(this.maxHp, this.hp + n); }

  setNight(k) {
    this.staffMat.emissiveIntensity = 0.25 + k * 2.6;
    this.lamp.intensity = k * 30 * (0.93 + 0.07 * Math.sin(this.time * 11) * Math.sin(this.time * 6.3));
  }

  /** Returns false when the hit was avoided (rolling, or still flashing from the last one). */
  hurt(dmg, fromX, fromZ) {
    if (this.state === 'dead' || this.inv > 0) return false;
    this.hp -= dmg;
    this.inv = 1.15;
    this.flash = 1;
    const dx = this.x - fromX, dz = this.z - fromZ, d = Math.hypot(dx, dz) || 1;
    this.kx += (dx / d) * 7.5;
    this.kz += (dz / d) * 7.5;
    this.state = 'free';           // a hit interrupts whatever we were doing
    this.t = 0;
    this.queued = false;
    if (this.hp <= 0) {
      this.hp = 0;
      this.state = 'dead';
      this.fold = 1;
    }
    return true;
  }

  /**
   * it: { mx, mz, run, slow, attack, roll, plane, aim: {x, z} | null } – the frame's intent.
   * g:  the game (world, fx, sfx, monsters, cam).
   */
  update(dt, time, it, g) {
    this.time = time;
    this.inv = Math.max(0, this.inv - dt);
    this.flash = Math.max(0, this.flash - dt * 3.5);
    this.rollCd = Math.max(0, this.rollCd - dt);
    this.planeCd = Math.max(0, this.planeCd - dt);
    this.comboT = Math.max(0, this.comboT - dt);
    this.castT = Math.max(0, this.castT - dt);
    this.aimT = Math.max(0, this.aimT - dt);

    if (this.state === 'dead') {
      this.fold = Math.max(0, this.fold - dt / 0.55);
      this.vx = damp(this.vx, 0, 10, dt);
      this.vz = damp(this.vz, 0, 10, dt);
      this._move(dt, g);
      this._planes(dt, g);
      this._pose(dt, time, 0);
      return;
    }

    const moving = Math.hypot(it.mx, it.mz) > 0.05;
    if (it.aim) this.yaw = Math.atan2(it.aim.x - this.x, it.aim.z - this.z);
    else if (moving && this.state === 'free') this.yaw = Math.atan2(it.mx, it.mz);

    if (it.roll && this.state === 'free' && this.rollCd <= 0) {
      const d = Math.hypot(it.mx, it.mz);
      this.rx = moving ? it.mx / d : Math.sin(this.yaw);
      this.rz = moving ? it.mz / d : Math.cos(this.yaw);
      this.yaw = Math.atan2(this.rx, this.rz);
      this.state = 'roll';
      this.t = 0;
      this.inv = Math.max(this.inv, ROLL_T + 0.06);
      this.queued = false;
      g.sfx.dash();
      g.fx.burst(this.x, 0.2, this.z, 5, '#f4e9cf', { speed: 2, up: 1.6, size: 0.7 });
    }

    if (it.attack) {
      if (this.state === 'free') this._swing(g);
      else if (this.state === 'swing' && this.t > this.dur * 0.4) this.queued = true;
    }
    if (it.plane && this.planeCd <= 0 && this.state !== 'roll') this._throw(g);

    if (this.state === 'free') {
      const top = (it.slow ? SLOW : it.run ? RUN : WALK) * (this.mods.speed || 1);
      this.vx = damp(this.vx, it.mx * top, 14, dt);
      this.vz = damp(this.vz, it.mz * top, 14, dt);
    } else if (this.state === 'swing') {
      this.t += dt;
      const lunge = this.hitDone ? 0 : (this.lunge === undefined ? 3.4 : this.lunge);   // a short step into the swing
      this.vx = damp(this.vx, Math.sin(this.yaw) * lunge, 20, dt);
      this.vz = damp(this.vz, Math.cos(this.yaw) * lunge, 20, dt);
      if (!this.hitDone && this.t >= this.hitAt) {
        this.hitDone = true;
        this._strike(g);
      }
      if (this.t >= this.dur) {
        this.state = 'free';
        this.comboT = 0.5;
        if (this.queued) this._swing(g);
      }
    } else if (this.state === 'roll') {
      this.t += dt;
      const k = clamp01(this.t / ROLL_T);
      const v = ROLL_V * (1 - k * 0.55);
      this.vx = this.rx * v;
      this.vz = this.rz * v;
      if (this.t >= ROLL_T) {
        this.state = 'free';
        this.rollCd = 0.45 * (this.mods.roll || 1);
      }
    }

    this._move(dt, g);
    this._planes(dt, g);
    this._pose(dt, time, Math.hypot(this.vx, this.vz));
  }

  /* ------------------------------------------------------------- actions */

  _swing(g) {
    this.combo = this.comboT > 0 ? (this.combo + 1) % 3 : 0;
    this.spin = this.combo === 2;                                 // the third swing in a row is a full spin
    this.swingDir = this.combo === 0 ? 1 : -1;
    this.state = 'swing';
    this.t = 0;
    this.queued = false;
    this.hitDone = false;
    this.dur = (this.spin ? 0.4 : 0.27) * (this.mods.swing || 1);
    this.hitAt = this.spin ? 0.1 : 0.07;
    // the step into the swing only happens when something is actually in front of us;
    // otherwise swinging on empty air would slide the traveller forward forever
    const m = g.monsters.nearest(this.x, this.z, REACH + (this.mods.reach || 0) + 1.05);
    this.lunge = m ? 3.4 : 0.5;
    g.fx.slash(this.x, this.z, this.yaw, this.swingDir, this.spin);
    g.sfx.swing();
  }

  _strike(g) {
    const n = this.spin
      ? g.monsters.hitArc(this.x, this.z, this.yaw, REACH + (this.mods.reach || 0) + 0.25, Math.PI, 2 + (this.mods.dmg || 0), 9.5, g)
      : g.monsters.hitArc(this.x, this.z, this.yaw, REACH + (this.mods.reach || 0), HALF_ARC, 1 + (this.mods.dmg || 0), 6.5, g);
    if (n) {
      g.cam.kick(this.spin ? 0.5 : 0.28);
      g.hitStop(this.spin ? 0.06 : 0.04);
    }
  }

  _throw(g) {
    const p = this.planes.find((q) => !q.alive);
    if (!p) return;
    const sx = Math.sin(this.yaw), sz = Math.cos(this.yaw);
    p.alive = true;
    p.x = this.x + sx * 0.5;
    p.z = this.z + sz * 0.5;
    p.y = 1.05;
    p.vx = sx * PLANE_V;
    p.vz = sz * PLANE_V;
    p.life = PLANE_LIFE;
    p.mesh.visible = true;
    p.mesh.rotation.y = this.yaw - Math.PI / 2;
    this.planeCd = 0.5;
    this.castT = 0.25;
    g.sfx.plane();
  }

  _planes(dt, g) {
    for (const p of this.planes) {
      if (!p.alive) continue;
      p.life -= dt;
      p.x += p.vx * dt;
      p.z += p.vz * dt;
      p.y = 1.05 + Math.sin((PLANE_LIFE - p.life) * 14) * 0.07;
      const m = g.monsters.nearest(p.x, p.z, 0.45, true);
      if (m) {
        const sp = Math.hypot(p.vx, p.vz) || 1;
        m.hurt(1, p.vx / sp, p.vz / sp, 4.5, g);
        g.fx.burst(p.x, p.y, p.z, 5, '#fbf6ea', { speed: 2.5, up: 2 });
        g.sfx.hit();
        p.life = 0;
      }
      if (p.life <= 0) {
        p.alive = false;
        p.mesh.visible = false;
        continue;
      }
      p.mesh.position.set(p.x, p.y, p.z);
    }
  }

  _move(dt, g) {
    this.x += (this.vx + this.kx) * dt;
    this.z += (this.vz + this.kz) * dt;
    this.kx = damp(this.kx, 0, 9, dt);
    this.kz = damp(this.kz, 0, 9, dt);
    g.world.resolve(this, 0.42);
  }

  /* ---------------------------------------------------------------- pose */

  _pose(dt, time, speed) {
    const amt = clamp01(speed / WALK);
    this.amt = damp(this.amt, amt, 12, dt);
    this.phase += speed * dt * 2.5;
    const sw = Math.sin(this.phase) * 0.62 * this.amt;
    this.legL.rotation.z = sw;
    this.legR.rotation.z = -sw;
    const bob = Math.abs(Math.sin(this.phase)) * 0.05 * this.amt;
    this.bodyG.position.y = HIP + bob;

    let st = 0.14 + Math.sin(time * 1.8) * 0.03;      // at rest the staff stands nearly upright
    let twist = 0, tumble = 0, snap = false;
    if (this.state === 'swing') {
      snap = true;
      const k = clamp01(this.t / this.dur);
      if (this.spin) {
        st = this.swingDir * (1.2 - TAU * easeOutCubic(clamp01(k / 0.85)));
        twist = -this.swingDir * 0.5 * Math.sin(k * Math.PI);
      } else {
        const e = easeOutCubic(clamp01(k / 0.42));
        st = this.swingDir * lerp(1.15, -1.35, e);
        twist = this.swingDir * lerp(0.5, -0.5, e);
      }
    } else if (this.state === 'roll') {
      tumble = -this.face * TAU * easeOutCubic(clamp01(this.t / ROLL_T));
      st = 1.0;
    } else if (this.castT > 0) {
      st = -1.0 * Math.sin((1 - this.castT / 0.25) * Math.PI);
    }
    this.staffA = snap ? st : damp(this.staffA, st, 16, dt);

    const a = 0.3 + this.staffA * 0.42;
    this.armR.rotation.z = a;
    this.armL.rotation.z = -sw * 0.7 - 0.06;
    this.staff.position.set(SHOULDER.x + Math.sin(a) * ARM_H, HIP + SHOULDER.y + bob - Math.cos(a) * ARM_H, 0.04);
    this.staff.rotation.z = this.staffA;

    // The sheet always keeps its printed face toward the viewer: yaw is clamped to a small
    // angle and the art is mirrored when the traveller walks away from the camera.
    const raw = this.yaw;
    const away = Math.abs(raw) > Math.PI / 2;
    const f = raw > Math.PI / 2 ? Math.PI - raw : raw < -Math.PI / 2 ? -Math.PI - raw : raw;
    this.face = away ? -1 : 1;
    this.root.rotation.y = damp(this.root.rotation.y, clamp(f, -0.55, 0.55) + twist, 20, dt);
    this.doll.scale.set(SCALE * this.face, SCALE, SCALE);
    this.tilt.rotation.z = tumble - 0.05 * this.amt * this.face;

    this.root.visible = this.inv <= 0 || this.state === 'roll' || this.state === 'dead' || Math.floor(time * 18) % 2 === 0;
    this._tint(this.flash);
    this._foldAll(this.fold);
    this._place();
  }

  _tint(k) {
    const r = 1, g = 1 - 0.62 * k, b = 1 - 0.62 * k;
    for (const m of this.mats) m.color.setRGB(r, g, b);
  }

  _foldAll(k) {
    for (const m of this.mats) m.userData.paper.uPaperFold.value = k;
  }

  _place() {
    this.root.position.set(this.x, 0, this.z);
    this.shadow.position.x = this.x;
    this.shadow.position.z = this.z;
    this.lamp.position.set(this.x, 2.1, this.z + 0.7);
  }
}
