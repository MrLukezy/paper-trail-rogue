// Effects: paper scraps, staff arcs, attack telegraphs, ink splats, drifting leaves, damage numbers.

import * as THREE from 'three';
import { paperMaterial, paperDepthMaterial } from './paper.js';
import { standeeGeo, flatGeo, makeDecal } from './mesh.js';
import { TAU, clamp01, lerp, easeOutBack } from './util.js';

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _c = new THREE.Color();

/* ----------------------------------------------------------------- scraps */

class Scraps {
  constructor(scene, art, max = 360) {
    this.max = max;
    const mat = paperMaterial({ map: art.tex, alphaTest: 0.5, local: true, tone: 0, trans: 0.4 });
    this.mesh = new THREE.InstancedMesh(standeeGeo(art, 'scrap', 0.16, 'bottom', 1), mat, max);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true;
    this.mesh.customDepthMaterial = paperDepthMaterial(art.tex, mat);
    this.list = [];
    _m.makeScale(0, 0, 0);
    for (let i = 0; i < max; i++) {
      this.list.push({ life: 0, max: 1 });
      this.mesh.setMatrixAt(i, _m);
      this.mesh.setColorAt(i, _c.set('#ffffff'));
    }
    this.next = 0;
    this.live = 0;
    scene.add(this.mesh);
  }

  burst(x, y, z, n, color, o = {}) {
    for (let k = 0; k < n; k++) {
      const i = this.next;
      this.next = (this.next + 1) % this.max;
      const p = this.list[i];
      const a = Math.random() * TAU, sp = (o.speed ?? 3.5) * (0.35 + Math.random() * 0.85);
      const spread = o.spread ?? 0.3;
      p.x = x + (Math.random() - 0.5) * spread;
      p.y = y + Math.random() * (o.h ?? 0.5);
      p.z = z + (Math.random() - 0.5) * spread;
      p.vx = Math.cos(a) * sp + (o.dx ?? 0);
      p.vz = Math.sin(a) * sp + (o.dz ?? 0);
      p.vy = (o.up ?? 3.6) * (0.45 + Math.random());
      p.rx = Math.random() * TAU; p.ry = Math.random() * TAU; p.rz = Math.random() * TAU;
      p.sx = (Math.random() - 0.5) * 16; p.sy = (Math.random() - 0.5) * 16; p.sz = (Math.random() - 0.5) * 16;
      p.size = (o.size ?? 1) * (0.6 + Math.random() * 0.9);
      p.life = p.max = (o.life ?? 0.9) * (0.7 + Math.random() * 0.6);
      this.mesh.setColorAt(i, _c.set(color));
    }
    this.mesh.instanceColor.needsUpdate = true;
  }

  update(dt) {
    if (this.live <= 0 && !this._dirty) return;
    let live = 0;
    for (let i = 0; i < this.max; i++) {
      const p = this.list[i];
      if (p.life <= 0) continue;
      p.life -= dt;
      if (p.life <= 0) {
        _m.makeScale(0, 0, 0);
        this.mesh.setMatrixAt(i, _m);
        continue;
      }
      live++;
      p.vy -= 9.5 * dt;
      const drag = Math.max(0, 1 - 2.4 * dt);          // paper flutters down, it does not fly like a stone
      p.vx *= drag; p.vz *= drag;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      if (p.y < 0.02) {
        p.y = 0.02; p.vy = Math.abs(p.vy) * 0.22; p.vx *= 0.5; p.vz *= 0.5;
        p.sx *= 0.35; p.sy *= 0.35; p.sz *= 0.35;
      }
      p.rx += p.sx * dt; p.ry += p.sy * dt; p.rz += p.sz * dt;
      const k = clamp01(p.life / (p.max * 0.35));
      _e.set(p.rx, p.ry, p.rz);
      _q.setFromEuler(_e);
      _p.set(p.x, p.y, p.z);
      _s.setScalar(p.size * k);
      _m.compose(_p, _q, _s);
      this.mesh.setMatrixAt(i, _m);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    this._dirty = live > 0;
    this.live = live;
  }
}

/* ------------------------------------------------------------------ leaves */

const LEAF_COLORS = ['#d9822b', '#c8552a', '#e2b04a', '#b8392e', '#ffc45a', '#a8452a'];

class Leaves {
  constructor(scene, art, max = 44) {
    this.max = max;
    const mat = paperMaterial({ map: art.tex, alphaTest: 0.5, local: true, tone: 0, trans: 0.5 });
    this.mesh = new THREE.InstancedMesh(standeeGeo(art, 'leaf', 0.26, 'bottom', 1), mat, max);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true;
    this.mesh.customDepthMaterial = paperDepthMaterial(art.tex, mat);
    this.list = [];
    for (let i = 0; i < max; i++) {
      const L = { state: 0, t: 0, ph: Math.random() * TAU };
      this._drop(L, 0, 0, true);
      this.list.push(L);
      this.mesh.setColorAt(i, _c.set(LEAF_COLORS[i % LEAF_COLORS.length]));
    }
    scene.add(this.mesh);
  }

  _drop(L, cx, cz, initial) {
    L.x = cx + (Math.random() - 0.5) * 36;
    L.z = cz - 12 + Math.random() * 22;
    L.y = initial ? Math.random() * 9 : 6 + Math.random() * 4;
    L.vy = 0.7 + Math.random() * 0.6;
    L.sx = (Math.random() - 0.5) * 5; L.sz = (Math.random() - 0.5) * 5;
    L.rx = Math.random() * TAU; L.rz = Math.random() * TAU;
    L.flat = Math.random() * TAU;
    L.rest = 2.5 + Math.random() * 3.5;
    L.state = 0; L.t = 0;
  }

  update(dt, time, cx, cz) {
    for (let i = 0; i < this.max; i++) {
      const L = this.list[i];
      L.t += dt;
      let k = 1;
      if (L.state === 0) {
        L.y -= L.vy * dt;
        L.x += (0.55 + Math.sin(time * 1.3 + L.ph) * 0.7) * dt;
        L.z += Math.cos(time * 0.9 + L.ph) * 0.35 * dt;
        L.rx += L.sx * dt; L.rz += L.sz * dt;
        if (L.y <= 0.03) { L.y = 0.03; L.state = 1; L.t = 0; }
      } else {
        L.rx = -Math.PI / 2; L.rz = 0;
        k = L.t > L.rest ? 1 - clamp01((L.t - L.rest) / 0.5) : 1;
        if (k <= 0) this._drop(L, cx, cz, false);
      }
      _e.set(L.rx, L.flat, L.rz);
      _q.setFromEuler(_e);
      _p.set(L.x, L.y, L.z);
      _s.setScalar(Math.max(0.0001, k));
      _m.compose(_p, _q, _s);
      this.mesh.setMatrixAt(i, _m);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

/* ------------------------------------------------------------------- arcs */

/** A crescent bent along an arc on the page: the 'slash' art, u along the sweep, v across the radius. */
function arcGeometry(art, name, span = 2.3, r0 = 0.85, r1 = 2.5, n = 22) {
  const piece = art.pieces[name];
  const pos = [], uv = [], idx = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, a = -span / 2 + span * t;
    for (const [r, v] of [[r0, piece.uv[1]], [r1, piece.uv[3]]]) {
      pos.push(Math.sin(a) * r, 0, Math.cos(a) * r);
      uv.push(lerp(piece.uv[0], piece.uv[2], t), v);
    }
    if (i < n) {
      const k = i * 2;
      idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('aHinge', new THREE.Float32BufferAttribute(new Float32Array(pos.length / 3), 1));
  g.setIndex(idx);
  g.computeVertexNormals();
  g.userData.n = n;
  return g;
}

/* --------------------------------------------------------------------- fx */

export class Fx {
  constructor(scene, art) {
    this.scene = scene;
    this.art = art;
    this.scraps = new Scraps(scene, art);
    this.leaves = new Leaves(scene, art);
    this.proj = null;        // (x, y, z) => { x, y } in CSS pixels, set by the game
    this.onFloater = null;   // (sx, sy, text, cls) => void

    const arc = arcGeometry(art, 'slash');
    this.slashes = [];
    for (let i = 0; i < 4; i++) {
      const geo = arc.clone();
      const mat = paperMaterial({
        map: art.tex, alphaTest: 0.35, transparent: true, depthWrite: false, tone: 0, trans: 0,
        emissive: new THREE.Color(1, 0.86, 0.6), emissiveIntensity: 0.45,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.visible = false;
      mesh.frustumCulled = false;
      mesh.renderOrder = 5;
      scene.add(mesh);
      this.slashes.push({ mesh, geo, n: geo.userData.n, t: -1, dur: 0.24, yaw: 0, dir: 1, spin: false });
    }

    const unit = (name) => {
      const mesh = makeDecal(art, name, 1, 1, { order: 3 });
      mesh.visible = false;
      scene.add(mesh);
      return { mesh, on: false, t: 0, dur: 1 };
    };
    this.rings = Array.from({ length: 6 }, unit.bind(null, 'ring'));
    this.lanes = Array.from({ length: 3 }, unit.bind(null, 'lane'));
    this.splats = Array.from({ length: 28 }, (_, i) => {
      const s = unit(i % 2 ? 'splat1' : 'splat0');
      s.mesh.position.y = 0.02 + i * 0.0003;
      s.size = 1; s.life = 1; s.grow = 0.2;
      return s;
    });
  }

  burst(x, y, z, n, color, o) { this.scraps.burst(x, y, z, n, color, o); }

  /** The staff's sweep: a crescent that draws itself across the aim arc. */
  slash(x, z, yaw, dir = 1, spin = false) {
    const s = this.slashes.find((q) => q.t < 0) || this.slashes[0];
    s.t = 0; s.dur = spin ? 0.36 : 0.24; s.yaw = yaw; s.dir = dir; s.spin = spin;
    s.mesh.visible = true;
    s.mesh.position.set(x, 0.45, z);
    s.geo.setDrawRange(0, 0);
  }

  /** Dashed danger circle that swells to `radius` over `dur` seconds. */
  ring(x, z, radius, dur) {
    const r = this.rings.find((q) => !q.on) || this.rings[0];
    r.on = true; r.t = 0; r.dur = dur; r.size = radius * 2;
    r.mesh.visible = true;
    r.mesh.position.set(x, 0.035, z);
    r.mesh.rotation.y = Math.random() * TAU;
    return r;
  }

  /** Dashed danger strip from (x, z) along `yaw`, `length` long and `width` wide. */
  lane(x, z, yaw, length, width, dur) {
    const l = this.lanes.find((q) => !q.on) || this.lanes[0];
    l.on = true; l.t = 0; l.dur = dur; l.len = length; l.w = width;
    l.mesh.visible = true;
    l.mesh.position.set(x + (Math.sin(yaw) * length) / 2, 0.035, z + (Math.cos(yaw) * length) / 2);
    l.mesh.rotation.y = yaw + Math.PI;          // the art's tip points north at rest
    return l;
  }

  /** Re-aims a lane telegraph that is still growing (its owner is tracking a target). */
  aimLane(l, x, z, yaw) {
    if (!l || !l.on) return;
    l.mesh.position.set(x + (Math.sin(yaw) * l.len) / 2, 0.035, z + (Math.cos(yaw) * l.len) / 2);
    l.mesh.rotation.y = yaw + Math.PI;
  }

  /** An ink stain that blooms on the page and dries away. */
  splat(x, z, size, life = 6, grow = 0.25) {
    const s = this.splats.find((q) => !q.on) || this.splats[0];
    s.on = true; s.t = 0; s.size = size; s.life = life; s.grow = grow;
    s.mesh.visible = true;
    s.mesh.position.x = x; s.mesh.position.z = z;
    s.mesh.rotation.y = Math.random() * TAU;
  }

  floater(x, y, z, text, cls = '') {
    if (!this.proj || !this.onFloater) return;
    const p = this.proj(x, y, z);
    if (p) this.onFloater(p.x, p.y, text, cls);
  }

  /** Releases a telegraph early (its owner changed its mind or died). */
  cancel(h) {
    if (!h) return;
    h.on = false;
    h.mesh.visible = false;
  }

  clear() {
    for (const s of this.slashes) { s.t = -1; s.mesh.visible = false; }
    for (const h of [...this.rings, ...this.lanes, ...this.splats]) { h.on = false; h.mesh.visible = false; }
  }

  update(dt, time, cx, cz) {
    this.scraps.update(dt);
    this.leaves.update(dt, time, cx, cz);

    for (const s of this.slashes) {
      if (s.t < 0) continue;
      s.t += dt;
      const k = s.t / s.dur;
      if (k >= 1) { s.t = -1; s.mesh.visible = false; continue; }
      const grow = (s.spin ? 1.16 : 1) * (1 + k * 0.12);
      if (s.spin) {
        s.geo.setDrawRange(0, s.n * 6);
        s.mesh.rotation.y = s.yaw + s.dir * clamp01(k / 0.75) * TAU;
      } else {
        s.geo.setDrawRange(0, Math.floor(clamp01(s.t / 0.07) * s.n) * 6);
        s.mesh.rotation.y = s.yaw;
      }
      s.mesh.scale.set(s.dir * grow, 1, grow);
      s.mesh.material.opacity = k < 0.45 ? 1 : 1 - (k - 0.45) / 0.55;
    }

    for (const r of this.rings) {
      if (!r.on) continue;
      r.t += dt;
      const k = clamp01(r.t / r.dur);
      const s = r.size * (0.5 + 0.5 * k);
      r.mesh.scale.set(s, 1, s);
      r.mesh.material.opacity = Math.min(1, r.t / 0.12) * (0.72 + 0.28 * Math.sin(r.t * 24));
      if (r.t >= r.dur + 0.1) { r.on = false; r.mesh.visible = false; }
    }

    for (const l of this.lanes) {
      if (!l.on) continue;
      l.t += dt;
      const k = clamp01(l.t / l.dur);
      l.mesh.scale.set(l.w, 1, l.len * (0.25 + 0.75 * k));
      l.mesh.material.opacity = Math.min(1, l.t / 0.12) * (0.7 + 0.3 * Math.sin(l.t * 24));
      if (l.t >= l.dur + 0.1) { l.on = false; l.mesh.visible = false; }
    }

    for (const s of this.splats) {
      if (!s.on) continue;
      s.t += dt;
      const k = s.t / s.life;
      if (k >= 1) { s.on = false; s.mesh.visible = false; continue; }
      const g = s.size * easeOutBack(clamp01(s.t / s.grow));
      s.mesh.scale.set(g, 1, g);
      s.mesh.material.opacity = k < 0.6 ? 0.88 : 0.88 * (1 - (k - 0.6) / 0.4);
    }
  }
}
