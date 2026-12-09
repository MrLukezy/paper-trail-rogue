// An endless pop-up page: paper tiles stream in around the traveller, fold up when they arrive
// and are torn away behind them. Everything is placed deterministically from the tile coordinates,
// so walking back over old ground shows the same trees.

import * as THREE from 'three';
import { standeeGeo } from './mesh.js';
import { paperMaterial } from './paper.js';
import { clamp01, hash2, rng, TAU, easeOutBack } from './util.js';

export const TILE = 7;          // one printed tile, in world units
const RADIUS = 3;               // tiles kept around the player
const POP_T = 0.42;             // fold-up time

const BIOMES = {
  meadow: { ground: '#e9dcb6', props: [['tuft', 3], ['flower', 3], ['bush', 2], ['tree', 3], ['rock', 1], ['sign', 0.4]] },
  forest: { ground: '#dfd2a8', props: [['tree', 6], ['bush', 3], ['tuft', 2], ['rock', 1], ['fence', 0.5]] },
  wild: { ground: '#e6d6ad', props: [['reed', 4], ['tuft', 3], ['rock', 2], ['hill', 1.4], ['tree', 1.5]] },
  village: { ground: '#ecdfbb', props: [['house', 1.1], ['fence', 3], ['sign', 1], ['lamp', 1.6], ['tuft', 2], ['tree', 1]] },
};

const PROP = {
  tree: { names: ['tree00', 'tree10', 'tree20', 'tree01', 'tree11', 'tree21'], h: [3.1, 4.4], r: 0.5, sway: 0.5 },
  bush: { names: ['bush0', 'bush1'], h: [0.8, 1.15], r: 0.42, sway: 0.8 },
  rock: { names: ['rock0', 'rock1'], h: [0.55, 0.95], r: 0.5, sway: 0 },
  hill: { names: ['hill0', 'hill1', 'hill2'], h: [2.2, 3.1], r: 1.7, sway: 0 },
  house: { names: ['house0', 'house1', 'house2'], h: [3.8, 4.6], r: 2.1, sway: 0 },
  lamp: { names: ['lamp'], h: [2.5, 2.9], r: 0.32, sway: 0 },
  fence: { names: ['fence'], h: [1.0, 1.15], r: 0.55, sway: 0.2 },
  sign: { names: ['sign'], h: [1.2, 1.4], r: 0.3, sway: 0.4 },
  reed: { names: ['reed'], h: [0.7, 1.0], r: 0, sway: 1.1 },
  flower: { names: ['flower'], h: [0.32, 0.42], r: 0, sway: 1.3 },
  tuft: { names: ['tuft0', 'tuft1'], h: [0.34, 0.46], r: 0, sway: 1.2 },
};

/** A soft, endless sheet of paper with a faint grassy wash and printed fibres. */
function paintGround(size) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  g.fillStyle = '#efe2c0';
  g.fillRect(0, 0, size, size);
  // broad colour drift, seamless because it wraps at the edges
  for (let i = 0; i < 26; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const r = size * (0.08 + Math.random() * 0.16);
    const grad = g.createRadialGradient(x, y, 0, x, y, r);
    const c1 = ['#e3d3a6', '#e8dab4', '#dfd0a4', '#ecdfbd'][i % 4];
    grad.addColorStop(0, c1 + 'aa');
    grad.addColorStop(1, c1 + '00');
    g.fillStyle = grad;
    for (const ox of [-size, 0, size]) for (const oy of [-size, 0, size]) {
      g.save();
      g.translate(ox, oy);
      g.fillRect(x - r, y - r, r * 2, r * 2);
      g.restore();
    }
  }
  // fibres
  g.lineWidth = 1;
  for (let i = 0; i < 1400; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const a = Math.random() * TAU;
    const l = 3 + Math.random() * 11;
    g.strokeStyle = `rgba(150,124,84,${0.03 + Math.random() * 0.07})`;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l);
    g.stroke();
  }
  // tiny printed grass ticks
  for (let i = 0; i < 220; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    g.strokeStyle = `rgba(120,140,90,${0.06 + Math.random() * 0.1})`;
    g.lineWidth = 1.2;
    g.beginPath();
    g.moveTo(x, y);
    g.quadraticCurveTo(x + 2, y - 4, x + 4, y - 6);
    g.stroke();
  }
  return c;
}

export class World {
  constructor(scene, art) {
    this.scene = scene;
    this.art = art;
    this.group = new THREE.Group();
    scene.add(this.group);

    this.tiles = new Map();       // "tx,tz" -> { g, t, props: [mesh], cols: [{x,z,r}] }
    this.mats = new Map();        // sprite name -> shared material
    this.glow = false;

    const size = 512;
    const tex = new THREE.CanvasTexture(paintGround(size));
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    const period = 9;             // world units per texture repeat
    tex.repeat.set(220 / period, 220 / period);
    tex.anisotropy = 8;
    this.tex = tex;
    this.period = period;
    this.page = new THREE.Mesh(
      new THREE.PlaneGeometry(220, 220).rotateX(-Math.PI / 2),
      paperMaterial({ map: tex, tone: 0, tooth: 0.12, cloud: 0.08, normal: 0.4, scale: 0.5, trans: 0 })
    );
    this.page.receiveShadow = true;
    this.group.add(this.page);
  }

  /* ------------------------------------------------------------- tiles */

  _mat(name) {
    let m = this.mats.get(name);
    if (!m) {
      m = paperMaterial({
        map: this.art.tex,
        alphaTest: 0.5,
        local: false,
        sway: PROP[this._kind(name)]?.sway ?? 0,
        tone: 0.05,
        trans: 0.3,
        fill: 0.2,
      });
      this.mats.set(name, m);
    }
    return m;
  }

  _kind(name) {
    for (const k in PROP) if (PROP[k].names.includes(name)) return k;
    return null;
  }

  _biomeAt(tx, tz) {
    const n = hash2(tx * 0.35, tz * 0.35);
    const m = hash2(tx * 0.09 + 11, tz * 0.09 - 7);
    if (m > 0.78) return BIOMES.village;
    if (n < 0.3) return BIOMES.forest;
    if (n < 0.46) return BIOMES.wild;
    return BIOMES.meadow;
  }

  _makeTile(tx, tz) {
    const g = new THREE.Group();
    g.position.set(tx * TILE, 0, tz * TILE);
    g.scale.y = 0.02;
    this.group.add(g);

    const props = [];
    const cols = [];
    const biome = this._biomeAt(tx, tz);
    const rand = rng(Math.floor(hash2(tx, tz) * 1e9));
    const count = 1 + (rand() < 0.62 ? 1 : 0) + (rand() < 0.18 ? 1 : 0);

    const total = biome.props.reduce((n, p) => n + p[1], 0);
    for (let i = 0; i < count; i++) {
      let pick = rand() * total;
      let kind = 'tuft';
      for (const [k, w] of biome.props) {
        pick -= w;
        if (pick <= 0) { kind = k; break; }
      }
      const spec = PROP[kind];
      if (!spec) continue;
      const name = spec.names[Math.floor(rand() * spec.names.length)];
      const h = spec.h[0] + rand() * (spec.h[1] - spec.h[0]);
      const mesh = new THREE.Mesh(standeeGeo(this.art, name, h), this._mat(name));
      mesh.castShadow = h > 0.9;
      mesh.receiveShadow = true;
      mesh.position.set((rand() - 0.5) * TILE * 0.82, 0, (rand() - 0.5) * TILE * 0.82);
      mesh.rotation.y = (rand() - 0.5) * 0.5;
      g.add(mesh);
      props.push(mesh);
      if (spec.r > 0) cols.push({ x: g.position.x + mesh.position.x, z: g.position.z + mesh.position.z, r: spec.r });
    }
    const tile = { g, t: 0, props, cols };
    this.tiles.set(`${tx},${tz}`, tile);
    return tile;
  }

  _dropTile(key, tile) {
    this.group.remove(tile.g);
    // geometries and materials are shared through the module cache, so there is nothing to dispose
    this.tiles.delete(key);
  }

  update(dt, time, px, pz) {
    const ctx = Math.round(px / TILE);
    const ctz = Math.round(pz / TILE);

    for (let dz = -RADIUS; dz <= RADIUS; dz++) {
      for (let dx = -RADIUS; dx <= RADIUS; dx++) {
        const tx = ctx + dx;
        const tz = ctz + dz;
        const key = `${tx},${tz}`;
        if (!this.tiles.has(key)) {
          if (dx * dx + dz * dz <= (RADIUS + 0.5) ** 2) this._makeTile(tx, tz);
        }
      }
    }

    for (const [key, tile] of this.tiles) {
      const [tx, tz] = key.split(',').map(Number);
      const d = Math.hypot(tx * TILE - px, tz * TILE - pz);
      if (d > (RADIUS + 1.6) * TILE) {
        this._dropTile(key, tile);
        continue;
      }
      if (tile.t < 1) {
        tile.t = Math.min(1, tile.t + dt / POP_T);
        const k = easeOutBack(tile.t);
        tile.g.scale.set(1, Math.max(0.02, k), 1);
      }
    }

    // the page itself slides with the traveller; moving the texture the other way keeps it still
    this.page.position.set(px, 0, pz);
    this.tex.offset.set(px / this.period, -pz / this.period);
  }

  /* --------------------------------------------------------- collisions */

  _nearTiles(x, z) {
    const out = [];
    const tx = Math.round(x / TILE);
    const tz = Math.round(z / TILE);
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        const t = this.tiles.get(`${tx + dx},${tz + dz}`);
        if (t) out.push(t);
      }
    }
    return out;
  }

  blocked(x, z, r) {
    for (const t of this._nearTiles(x, z)) {
      for (const c of t.cols) if (Math.hypot(c.x - x, c.z - z) < c.r + r) return true;
    }
    return false;
  }

  /** Pushes an actor out of the scenery. Monsters that fly ignore the trees below them. */
  resolve(actor, r, fly) {
    if (fly) return;
    for (const t of this._nearTiles(actor.x, actor.z)) {
      for (const c of t.cols) {
        const dx = actor.x - c.x;
        const dz = actor.z - c.z;
        const rr = c.r + r;
        const d2 = dx * dx + dz * dz;
        if (d2 < rr * rr && d2 > 1e-6) {
          const d = Math.sqrt(d2);
          actor.x = c.x + (dx / d) * rr;
          actor.z = c.z + (dz / d) * rr;
        }
      }
    }
  }

  /** A free spot in the ring around (cx, cz), or the ring point anyway if everything is taken. */
  freeSpot(cx, cz, rMin, rMax) {
    let fallback = null;
    for (let i = 0; i < 16; i++) {
      const a = Math.random() * TAU;
      const r = rMin + Math.random() * (rMax - rMin);
      const x = cx + Math.cos(a) * r;
      const z = cz + Math.sin(a) * r;
      if (!fallback) fallback = { x, z };
      if (!this.blocked(x, z, 0.8)) return { x, z };
    }
    return fallback;
  }

  /** Biome name, for the HUD. */
  biomeAt(x, z) {
    const b = this._biomeAt(Math.round(x / TILE), Math.round(z / TILE));
    return b === BIOMES.forest ? '林地' : b === BIOMES.wild ? '荒径' : b === BIOMES.village ? '村落' : '草甸';
  }

  clear() {
    for (const [k, t] of this.tiles) this._dropTile(k, t);
  }
}

export { clamp01, BIOMES };