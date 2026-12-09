// Procedural paper cut-out art. Everything is drawn on canvases at start-up:
// no image files. A "piece" is one flat sheet of card (or a stack of sheets
// sharing one atlas) with its cut edge painted as a pale paper core, so the
// standees read as real card rather than as flat sprites.

import * as THREE from 'three';
import { makeCanvas, rng, TAU, lerp } from './util.js';

/* ------------------------------------------------------------------ palette */

export const PAL = {
  cream: '#f4e9cf',
  creamDark: '#e3d2ad',
  ink: '#3a2a20',
  inkSoft: '#5a3a28',
  line: '#4a3426',
  red: '#b8392e',
  redDark: '#8f2a22',
  rust: '#c8552a',
  orange: '#d9822b',
  amber: '#e2b04a',
  gold: '#ffc45a',
  straw: '#e8d3ac',
  tan: '#c99a5e',
  brown: '#8a5a3c',
  brownDark: '#6a4630',
  wood: '#a8773f',
  green: '#4f6b4a',
  greenDark: '#3f4d45',
  moss: '#8e9a5b',
  leaf: '#9cc468',
  teal: '#5e9c9a',
  tealDark: '#3f7f84',
  water: '#7fb2c4',
  waterLight: '#cfe3e6',
  pink: '#f29db4',
  rose: '#f7bfcd',
  plum: '#7a2e2a',
  night: '#34425e',
  white: '#fbf6ea',
};

/* ------------------------------------------------------------------- atlas */

const PAD = 6;

/** Packs flat sheets into one canvas and one texture. */
export class Atlas {
  constructor(w = 2048, h = 2048) {
    this.w = w;
    this.h = h;
    this.canvas = makeCanvas(w, h);
    this.ctx = this.canvas.getContext('2d');
    this.x = PAD;
    this.y = PAD;
    this.rowH = 0;
    this.rects = new Map();
  }

  /** Reserve a w x h cell; returns its rect in atlas pixels. */
  alloc(name, w, h) {
    w = Math.ceil(w) + PAD;
    h = Math.ceil(h) + PAD;
    if (this.x + w + PAD > this.w) {
      this.x = PAD;
      this.y += this.rowH + PAD;
      this.rowH = 0;
    }
    if (this.y + h + PAD > this.h) {
      console.warn('[art] atlas is full, piece dropped:', name);
      return null;
    }
    const r = { x: this.x + PAD / 2, y: this.y + PAD / 2, w: w - PAD, h: h - PAD };
    this.x += w + PAD;
    this.rowH = Math.max(this.rowH, h);
    this.rects.set(name, r);
    return r;
  }

  texture() {
    const t = new THREE.CanvasTexture(this.canvas);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    return t;
  }
}

/* ------------------------------------------------------------- draw helpers */

/** Fill with a slightly per-sheet tone shift so stacked sheets differ. */
/** Rounded rectangle path. */
export function rr(ctx, x, y, w, h, r) {
  const q = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + q, y);
  ctx.lineTo(x + w - q, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + q);
  ctx.lineTo(x + w, y + h - q);
  ctx.quadraticCurveTo(x + w, y + h, x + w - q, y + h);
  ctx.lineTo(x + q, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - q);
  ctx.lineTo(x, y + q);
  ctx.quadraticCurveTo(x, y, x + q, y);
  ctx.closePath();
}

/** Draw a polygon/blob path from points. */
export function poly(ctx, pts, close = true) {
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
  if (close) ctx.closePath();
}

/** Subtle printed-halftone / hatch shading inside a rectangle. */
export function hatch(ctx, x, y, w, h, color, gap = 6, width = 1, angle = -0.6) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  ctx.translate(x + w / 2, y + h / 2);
  ctx.rotate(angle);
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  const r = Math.hypot(w, h);
  ctx.beginPath();
  for (let i = -r; i < r; i += gap) {
    ctx.moveTo(i, -r);
    ctx.lineTo(i, r);
  }
  ctx.stroke();
  ctx.restore();
}

/* ------------------------------------------------------------- sheet pieces */

/**
 * One flat sheet of card.
 *   w, h    : size in pixels (pxPerUnit pixels per world unit)
 *   paint   : (ctx, w, h) => void, draws in a 0..w x 0..h box
 *   cut     : optional (ctx, w, h) => void building the silhouette path
 * The silhouette is used to (1) paint a pale paper core along the cut edge and
 * (2) give the fold-in animation a matching contact shadow.
 */
export function makePiece(atlas, name, w, h, paint, opts = {}) {
  const rect = atlas.alloc(name, w, h);
  if (!rect) return null;
  const ctx = atlas.ctx;
  ctx.save();
  ctx.translate(rect.x, rect.y);
  ctx.beginPath();
  ctx.rect(0, 0, rect.w, rect.h);
  ctx.clip();

  ctx.save();
  if (opts.cut) {
    opts.cut(ctx, rect.w, rect.h);
    ctx.clip();
  }
  paint(ctx, rect.w, rect.h);
  ctx.restore();

  // Pale paper core along the cut edge. The stroke is centred on the silhouette, so its
  // outer half grows the sheet by about a pixel and a half: that is the visible rim.
  if (opts.cut) {
    ctx.save();
    opts.cut(ctx, rect.w, rect.h);
    ctx.strokeStyle = PAL.white;
    ctx.lineWidth = opts.rim ?? 3.5;
    ctx.lineJoin = 'round';
    ctx.stroke();
    ctx.restore();
  }
  ctx.restore();          // the cell translate + clip; without this every later piece is drawn into the first

  return {
    name,
    rect,
    w: rect.w,
    h: rect.h,
    // UVs: [u0, vBottom, u1, vTop]
    uv: [rect.x / atlas.w, 1 - (rect.y + rect.h) / atlas.h, (rect.x + rect.w) / atlas.w, 1 - rect.y / atlas.h],
  };
}

/**
 * Geometry for a standee: a flat sheet in the XY plane facing +Z.
 *   anchor 'bottom' – the sheet stands on y = 0 and rises to `height`
 *   anchor 'top'    – the sheet hangs from y = 0 down to -`height` (limbs)
 * `aHinge` is 0 at the anchored edge and 1 at the free edge: the shader uses
 * it to bend the sheet while it folds up and to sway it in the wind.
 */
export function standeeGeometry(piece, height, { segY = 6, anchor = 'bottom' } = {}) {
  const w = height * (piece.w / piece.h);
  const g = new THREE.PlaneGeometry(w, height, 1, segY);
  const uv = g.attributes.uv;
  const pos = g.attributes.position;
  const hinge = new Float32Array(pos.count);
  for (let i = 0; i < pos.count; i++) {
    const t = uv.getY(i); // 0 = bottom of the art .. 1 = top
    pos.setXYZ(i, pos.getX(i), anchor === 'top' ? (t - 1) * height : t * height, 0);
    uv.setXY(i, lerp(piece.uv[0], piece.uv[2], uv.getX(i)), lerp(piece.uv[1], piece.uv[3], t));
    hinge[i] = anchor === 'top' ? 0 : t;
  }
  g.setAttribute('aHinge', new THREE.BufferAttribute(hinge, 1));
  g.computeVertexNormals();
  return g;
}

/* ------------------------------------------------------------- art: figures */

/* The traveller ------------------------------------------------------------ */

export const TRAVELLER = {
  body: { w: 120, h: 190 },
  arm: { w: 44, h: 96 },
  leg: { w: 46, h: 78 },
  staff: { w: 52, h: 210 },
  plane: { w: 72, h: 44 },
};

export function paintTravellerBody(ctx, w, h) {
  // cloak
  const cx = w / 2;
  ctx.fillStyle = PAL.red;
  ctx.beginPath();
  ctx.moveTo(cx - 22, 44);
  ctx.quadraticCurveTo(cx - 50, 96, cx - 44, h - 6);
  ctx.quadraticCurveTo(cx, h + 2, cx + 44, h - 6);
  ctx.quadraticCurveTo(cx + 50, 96, cx + 22, 44);
  ctx.closePath();
  ctx.fill();
  // darker cloak fold
  ctx.fillStyle = PAL.redDark;
  ctx.beginPath();
  ctx.moveTo(cx + 6, 70);
  ctx.quadraticCurveTo(cx + 34, 110, cx + 40, h - 8);
  ctx.quadraticCurveTo(cx + 18, h - 2, cx + 8, h - 2);
  ctx.quadraticCurveTo(cx + 16, 120, cx + 6, 70);
  ctx.fill();
  // scarf
  ctx.fillStyle = PAL.amber;
  rr(ctx, cx - 26, 36, 52, 18, 8);
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(cx + 10, 46);
  ctx.quadraticCurveTo(cx + 40, 60, cx + 34, 92);
  ctx.quadraticCurveTo(cx + 22, 76, cx + 6, 54);
  ctx.fill();
  // face
  ctx.fillStyle = '#f3d3ae';
  ctx.beginPath();
  ctx.arc(cx, 26, 19, 0, TAU);
  ctx.fill();
  // hat (wide straw cone)
  ctx.fillStyle = PAL.amber;
  ctx.beginPath();
  ctx.moveTo(cx - 42, 20);
  ctx.quadraticCurveTo(cx, 30, cx + 42, 20);
  ctx.quadraticCurveTo(cx + 18, 2, cx + 2, -4);
  ctx.quadraticCurveTo(cx - 18, 2, cx - 42, 20);
  ctx.fill();
  ctx.fillStyle = PAL.orange;
  ctx.beginPath();
  ctx.moveTo(cx + 2, -4);
  ctx.quadraticCurveTo(cx + 20, 4, cx + 42, 20);
  ctx.quadraticCurveTo(cx + 26, 22, cx + 12, 22);
  ctx.quadraticCurveTo(cx + 8, 8, cx + 2, -4);
  ctx.fill();
  // eyes
  ctx.fillStyle = PAL.ink;
  ctx.beginPath();
  ctx.arc(cx - 7, 29, 2.2, 0, TAU);
  ctx.arc(cx + 7, 29, 2.2, 0, TAU);
  ctx.fill();
  // belt
  ctx.fillStyle = PAL.brownDark;
  rr(ctx, cx - 40, 120, 80, 9, 3);
  ctx.fill();
  ctx.fillStyle = PAL.gold;
  rr(ctx, cx - 7, 118, 14, 13, 2);
  ctx.fill();
}

export function paintTravellerCut(ctx) {
  const cx = TRAVELLER.body.w / 2;
  const h = TRAVELLER.body.h;
  ctx.beginPath();
  ctx.moveTo(cx, -4);
  ctx.quadraticCurveTo(cx + 20, 2, cx + 44, 20);
  ctx.quadraticCurveTo(cx + 30, 30, cx + 22, 38);
  ctx.quadraticCurveTo(cx + 50, 96, cx + 46, h - 4);
  ctx.quadraticCurveTo(cx, h + 2, cx - 46, h - 4);
  ctx.quadraticCurveTo(cx - 50, 96, cx - 22, 38);
  ctx.quadraticCurveTo(cx - 30, 30, cx - 44, 20);
  ctx.quadraticCurveTo(cx - 20, 2, cx, -4);
  ctx.closePath();
}

export function paintArm(ctx, w, h) {
  ctx.fillStyle = PAL.red;
  rr(ctx, w / 2 - 11, 4, 22, h - 22, 10);
  ctx.fill();
  ctx.fillStyle = '#f3d3ae';
  ctx.beginPath();
  ctx.arc(w / 2, h - 12, 9, 0, TAU);
  ctx.fill();
}

export function paintLeg(ctx, w, h) {
  ctx.fillStyle = PAL.brownDark;
  rr(ctx, w / 2 - 9, 0, 18, h - 14, 7);
  ctx.fill();
  ctx.fillStyle = PAL.ink;
  rr(ctx, w / 2 - 13, h - 18, 30, 16, 7);
  ctx.fill();
}

export function paintStaff(ctx, w, h) {
  const cx = w / 2;
  ctx.fillStyle = PAL.wood;
  rr(ctx, cx - 4, 40, 8, h - 40, 4);
  ctx.fill();
  ctx.strokeStyle = PAL.brownDark;
  ctx.lineWidth = 1.5;
  for (let y = 60; y < h; y += 34) {
    ctx.beginPath();
    ctx.moveTo(cx - 4, y);
    ctx.lineTo(cx + 4, y + 6);
    ctx.stroke();
  }
  // hook
  ctx.strokeStyle = PAL.wood;
  ctx.lineWidth = 7;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cx, 44);
  ctx.quadraticCurveTo(cx, 6, cx + 14, 10);
  ctx.stroke();
  // lantern
  ctx.fillStyle = PAL.gold;
  rr(ctx, cx - 4, 14, 30, 30, 6);
  ctx.fill();
  ctx.fillStyle = '#fff3c4';
  rr(ctx, cx + 1, 19, 20, 20, 4);
  ctx.fill();
  ctx.strokeStyle = PAL.brownDark;
  ctx.lineWidth = 2;
  rr(ctx, cx - 4, 14, 30, 30, 6);
  ctx.stroke();
}

export function paintPlane(ctx, w, h) {
  const cx = w / 2;
  ctx.fillStyle = PAL.white;
  ctx.beginPath();
  ctx.moveTo(4, h / 2 + 2);
  ctx.lineTo(w - 4, 4);
  ctx.lineTo(w - 18, h - 4);
  ctx.lineTo(cx - 4, h / 2 + 4);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = PAL.creamDark;
  ctx.beginPath();
  ctx.moveTo(4, h / 2 + 2);
  ctx.lineTo(w - 4, 4);
  ctx.lineTo(cx + 4, h / 2 + 2);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = PAL.line;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(4, h / 2 + 2);
  ctx.lineTo(w - 18, h - 4);
  ctx.stroke();
}

/* ------------------------------------------------------------ art: monsters */

/** Blob monster: a torn-paper ink blot with eyes. `tone` picks the body colour. */
export function paintBlob(ctx, w, h, tone, seed) {
  const R = rng(seed);
  const cx = w / 2;
  const by = h - 6;
  const body = tone.body;
  const dark = tone.dark;
  // body: lumpy blob
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.moveTo(cx - w * 0.4, by);
  ctx.quadraticCurveTo(cx - w * 0.5, h * 0.55, cx - w * 0.34, h * 0.3);
  ctx.quadraticCurveTo(cx - w * 0.2, h * 0.02, cx, h * 0.04);
  ctx.quadraticCurveTo(cx + w * 0.24, h * 0.02, cx + w * 0.36, h * 0.3);
  ctx.quadraticCurveTo(cx + w * 0.52, h * 0.58, cx + w * 0.4, by);
  ctx.quadraticCurveTo(cx, by + 6, cx - w * 0.4, by);
  ctx.fill();
  // darker belly wash
  ctx.fillStyle = dark;
  ctx.globalAlpha = 0.5;
  ctx.beginPath();
  ctx.moveTo(cx - w * 0.34, by);
  ctx.quadraticCurveTo(cx - w * 0.3, h * 0.62, cx - w * 0.05, h * 0.6);
  ctx.quadraticCurveTo(cx + w * 0.3, h * 0.62, cx + w * 0.36, by);
  ctx.quadraticCurveTo(cx, by + 5, cx - w * 0.34, by);
  ctx.fill();
  ctx.globalAlpha = 1;
  // ink drips at the rim
  ctx.fillStyle = body;
  for (let i = 0; i < 5; i++) {
    const x = cx + (R() - 0.5) * w * 0.6;
    const r = 5 + R() * 6;
    ctx.beginPath();
    ctx.arc(x, h * 0.2 + R() * h * 0.3, r, 0, TAU);
    ctx.fill();
  }
  // eyes
  const ey = h * 0.38;
  for (const s of [-1, 1]) {
    const ex = cx + s * w * 0.16;
    ctx.fillStyle = PAL.white;
    ctx.beginPath();
    ctx.ellipse(ex, ey, w * 0.1, h * 0.075, 0, 0, TAU);
    ctx.fill();
    ctx.fillStyle = PAL.ink;
    ctx.beginPath();
    ctx.arc(ex + s * -1.5, ey + 1, w * 0.045, 0, TAU);
    ctx.fill();
  }
  // mouth
  ctx.strokeStyle = PAL.ink;
  ctx.lineWidth = 2.5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  if (tone.fangs) {
    ctx.moveTo(cx - w * 0.16, h * 0.56);
    ctx.quadraticCurveTo(cx, h * 0.68, cx + w * 0.16, h * 0.56);
  } else {
    ctx.moveTo(cx - w * 0.1, h * 0.58);
    ctx.quadraticCurveTo(cx, h * 0.62, cx + w * 0.1, h * 0.58);
  }
  ctx.stroke();
  if (tone.fangs) {
    ctx.fillStyle = PAL.white;
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(cx + s * w * 0.1 - 4, h * 0.6);
      ctx.lineTo(cx + s * w * 0.1, h * 0.68);
      ctx.lineTo(cx + s * w * 0.1 + 4, h * 0.6);
      ctx.fill();
    }
  }
}

export function blobCut(ctx, w, h) {
  const cx = w / 2;
  const by = h - 4;
  ctx.beginPath();
  ctx.moveTo(cx - w * 0.41, by);
  ctx.quadraticCurveTo(cx - w * 0.52, h * 0.55, cx - w * 0.35, h * 0.28);
  ctx.quadraticCurveTo(cx - w * 0.2, 0, cx, 2);
  ctx.quadraticCurveTo(cx + w * 0.24, 0, cx + w * 0.37, h * 0.28);
  ctx.quadraticCurveTo(cx + w * 0.54, h * 0.58, cx + w * 0.41, by);
  ctx.quadraticCurveTo(cx, by + 6, cx - w * 0.41, by);
  ctx.closePath();
}

/** Moth: two paper wings that flap. Painted as a left and a right half. */
export function paintMothWing(ctx, w, h, side, tone) {
  ctx.fillStyle = tone.body;
  ctx.beginPath();
  if (side < 0) {
    ctx.moveTo(w, h * 0.5);
    ctx.quadraticCurveTo(w * 0.55, 0, 4, h * 0.16);
    ctx.quadraticCurveTo(0, h * 0.55, w * 0.3, h * 0.72);
    ctx.quadraticCurveTo(w * 0.2, h * 0.98, w * 0.62, h * 0.96);
    ctx.quadraticCurveTo(w * 0.9, h * 0.86, w, h * 0.5);
  } else {
    ctx.moveTo(0, h * 0.5);
    ctx.quadraticCurveTo(w * 0.45, 0, w - 4, h * 0.16);
    ctx.quadraticCurveTo(w, h * 0.55, w * 0.7, h * 0.72);
    ctx.quadraticCurveTo(w * 0.8, h * 0.98, w * 0.38, h * 0.96);
    ctx.quadraticCurveTo(w * 0.1, h * 0.86, 0, h * 0.5);
  }
  ctx.fill();
  // wing spot
  ctx.fillStyle = tone.accent;
  ctx.beginPath();
  ctx.arc(side < 0 ? w * 0.4 : w * 0.6, h * 0.36, w * 0.13, 0, TAU);
  ctx.fill();
}

export function mothWingCut(ctx, w, h, side) {
  paintMothWing(ctx, w, h, side, { body: PAL.white, accent: PAL.white });
  ctx.beginPath();
  if (side < 0) {
    ctx.moveTo(w, h * 0.5);
    ctx.quadraticCurveTo(w * 0.55, 0, 4, h * 0.16);
    ctx.quadraticCurveTo(0, h * 0.55, w * 0.3, h * 0.72);
    ctx.quadraticCurveTo(w * 0.2, h * 0.98, w * 0.62, h * 0.96);
    ctx.quadraticCurveTo(w * 0.9, h * 0.86, w, h * 0.5);
  } else {
    ctx.moveTo(0, h * 0.5);
    ctx.quadraticCurveTo(w * 0.45, 0, w - 4, h * 0.16);
    ctx.quadraticCurveTo(w, h * 0.55, w * 0.7, h * 0.72);
    ctx.quadraticCurveTo(w * 0.8, h * 0.98, w * 0.38, h * 0.96);
    ctx.quadraticCurveTo(w * 0.1, h * 0.86, 0, h * 0.5);
  }
  ctx.closePath();
}

/* --------------------------------------------------------------- art: props */

/** A round-crowned tree on a trunk. kind 0 round, 1 conifer, 2 autumn. */
export function paintTree(ctx, w, h, kind, seed) {
  const R = rng(seed);
  const cx = w / 2;
  const trunkW = w * 0.11;
  // trunk
  ctx.fillStyle = PAL.brown;
  ctx.beginPath();
  ctx.moveTo(cx - trunkW, h);
  ctx.lineTo(cx - trunkW * 0.6, h * 0.5);
  ctx.lineTo(cx + trunkW * 0.6, h * 0.5);
  ctx.lineTo(cx + trunkW, h);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = PAL.brownDark;
  ctx.beginPath();
  ctx.moveTo(cx + trunkW * 0.2, h * 0.5);
  ctx.lineTo(cx + trunkW * 0.6, h * 0.5);
  ctx.lineTo(cx + trunkW, h);
  ctx.lineTo(cx + trunkW * 0.3, h);
  ctx.closePath();
  ctx.fill();

  const greens = kind === 2 ? [PAL.orange, PAL.rust, PAL.amber] : [PAL.green, PAL.greenDark, PAL.moss];
  const layers = kind === 1 ? 3 : 3;
  for (let i = 0; i < layers; i++) {
    const t = i / (layers - 1 || 1);
    const fill = greens[(i + (kind === 2 ? 0 : 1)) % greens.length];
    const top = h * (0.03 + t * 0.14);
    const bot = h * (0.5 + t * 0.07);
    const hw = w * (0.2 + t * 0.25);
    ctx.fillStyle = fill;
    ctx.beginPath();
    if (kind === 1) {
      ctx.moveTo(cx, top);
      ctx.lineTo(cx + hw, bot);
      ctx.quadraticCurveTo(cx, bot + 10, cx - hw, bot);
      ctx.closePath();
    } else {
      const r = hw;
      const cy = lerp(top + r, bot - r * 0.4, 0.6);
      const bumps = 7;
      for (let k = 0; k <= bumps; k++) {
        const a = Math.PI + (k / bumps) * Math.PI;
        const rr2 = r * (0.92 + R() * 0.16);
        const px = cx + Math.cos(a) * rr2 * 1.05;
        const py = cy + Math.sin(a) * rr2 * 0.82;
        if (k === 0) ctx.moveTo(px, py);
        else {
          const pa = Math.PI + ((k - 0.5) / bumps) * Math.PI;
          ctx.quadraticCurveTo(cx + Math.cos(pa) * rr2 * 1.28, cy + Math.sin(pa) * rr2 * 1.08, px, py);
        }
      }
      ctx.quadraticCurveTo(cx + hw * 0.7, bot, cx, bot + 4);
      ctx.quadraticCurveTo(cx - hw * 0.7, bot, cx - hw * 1.05, cy);
      ctx.closePath();
    }
    ctx.fill();
  }
  // a few printed leaf flecks
  ctx.fillStyle = kind === 2 ? PAL.gold : PAL.leaf;
  for (let i = 0; i < 12; i++) {
    const x = cx + (R() - 0.5) * w * 0.55;
    const y = h * (0.14 + R() * 0.36);
    ctx.beginPath();
    ctx.ellipse(x, y, 4, 2.2, R() * 3, 0, TAU);
    ctx.fill();
  }
}

export function treeCut(ctx, w, h, kind) {
  const cx = w / 2;
  const trunkW = w * 0.11;
  ctx.beginPath();
  ctx.moveTo(cx - trunkW, h);
  ctx.lineTo(cx - trunkW * 0.6, h * 0.52);
  if (kind === 1) {
    ctx.lineTo(cx - w * 0.46, h * 0.58);
    ctx.lineTo(cx, 0);
    ctx.lineTo(cx + w * 0.46, h * 0.58);
  } else {
    ctx.lineTo(cx - w * 0.47, h * 0.62);
    ctx.quadraticCurveTo(cx - w * 0.56, h * 0.3, cx - w * 0.3, h * 0.12);
    ctx.quadraticCurveTo(cx, -2, cx + w * 0.3, h * 0.12);
    ctx.quadraticCurveTo(cx + w * 0.56, h * 0.3, cx + w * 0.47, h * 0.62);
  }
  ctx.lineTo(cx + trunkW * 0.6, h * 0.52);
  ctx.lineTo(cx + trunkW, h);
  ctx.closePath();
}

/** A little pop-up house. */
export function paintHouse(ctx, w, h, seed, roof = PAL.red) {
  const R = rng(seed);
  const wallTop = h * 0.42;
  const m = w * 0.1;
  // walls
  ctx.fillStyle = PAL.white;
  ctx.fillRect(m, wallTop, w - m * 2, h - wallTop);
  // plank lines
  ctx.strokeStyle = 'rgba(138, 90, 60, 0.28)';
  ctx.lineWidth = 1;
  for (let y = wallTop + 12; y < h; y += 13) {
    ctx.beginPath();
    ctx.moveTo(m, y);
    ctx.lineTo(w - m, y);
    ctx.stroke();
  }
  // half-timber
  ctx.fillStyle = PAL.brown;
  ctx.fillRect(m, wallTop, 5, h - wallTop);
  ctx.fillRect(w - m - 5, wallTop, 5, h - wallTop);
  // roof
  ctx.fillStyle = roof;
  ctx.beginPath();
  ctx.moveTo(2, wallTop + 6);
  ctx.lineTo(w / 2, 4);
  ctx.lineTo(w - 2, wallTop + 6);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = PAL.redDark;
  ctx.globalAlpha = 0.35;
  ctx.beginPath();
  ctx.moveTo(w / 2, 4);
  ctx.lineTo(w - 2, wallTop + 6);
  ctx.lineTo(w / 2 + 10, wallTop + 6);
  ctx.closePath();
  ctx.fill();
  ctx.globalAlpha = 1;
  // door
  ctx.fillStyle = PAL.brownDark;
  rr(ctx, w / 2 - 13, h - 52, 26, 52, 4);
  ctx.fill();
  ctx.fillStyle = PAL.gold;
  ctx.beginPath();
  ctx.arc(w / 2 + 7, h - 26, 2.2, 0, TAU);
  ctx.fill();
  // windows
  for (const sx of [-1, 1]) {
    const wx = w / 2 + sx * w * 0.24 - 11;
    ctx.fillStyle = PAL.gold;
    rr(ctx, wx, wallTop + 18, 22, 22, 3);
    ctx.fill();
    ctx.strokeStyle = PAL.brown;
    ctx.lineWidth = 2;
    rr(ctx, wx, wallTop + 18, 22, 22, 3);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(wx + 11, wallTop + 18);
    ctx.lineTo(wx + 11, wallTop + 40);
    ctx.moveTo(wx, wallTop + 29);
    ctx.lineTo(wx + 22, wallTop + 29);
    ctx.stroke();
  }
  // chimney
  ctx.fillStyle = PAL.brown;
  ctx.fillRect(w * 0.68, h * 0.1, 12, h * 0.2);
  void R;
}

export function houseCut(ctx, w, h) {
  const wallTop = h * 0.42;
  const m = w * 0.1;
  ctx.beginPath();
  ctx.moveTo(m, h);
  ctx.lineTo(m, wallTop + 4);
  ctx.lineTo(2, wallTop + 6);
  ctx.lineTo(w / 2, 4);
  ctx.lineTo(w * 0.68, h * 0.14);
  ctx.lineTo(w * 0.68, h * 0.1);
  ctx.lineTo(w * 0.68 + 12, h * 0.1);
  ctx.lineTo(w * 0.68 + 12, h * 0.22);
  ctx.lineTo(w - 2, wallTop + 6);
  ctx.lineTo(w - m, wallTop + 4);
  ctx.lineTo(w - m, h);
  ctx.closePath();
}

/** Lamp post with a glowing pane. */
export function paintLamp(ctx, w, h) {
  const cx = w / 2;
  ctx.fillStyle = PAL.inkSoft;
  rr(ctx, cx - 3, 26, 6, h - 26, 3);
  ctx.fill();
  rr(ctx, cx - 9, h - 8, 18, 8, 3);
  ctx.fill();
  // lantern head
  ctx.fillStyle = PAL.gold;
  rr(ctx, cx - 14, 4, 28, 26, 5);
  ctx.fill();
  ctx.fillStyle = '#fff3c4';
  rr(ctx, cx - 9, 9, 18, 16, 3);
  ctx.fill();
  ctx.fillStyle = PAL.inkSoft;
  ctx.beginPath();
  ctx.moveTo(cx - 17, 6);
  ctx.lineTo(cx, -2);
  ctx.lineTo(cx + 17, 6);
  ctx.closePath();
  ctx.fill();
}

export function lampCut(ctx, w, h) {
  const cx = w / 2;
  ctx.beginPath();
  ctx.moveTo(cx, -2);
  ctx.lineTo(cx + 17, 6);
  ctx.lineTo(cx + 14, 30);
  ctx.lineTo(cx + 3, 30);
  ctx.lineTo(cx + 3, h - 8);
  ctx.lineTo(cx + 9, h - 8);
  ctx.lineTo(cx + 9, h);
  ctx.lineTo(cx - 9, h);
  ctx.lineTo(cx - 9, h - 8);
  ctx.lineTo(cx - 3, h - 8);
  ctx.lineTo(cx - 3, 30);
  ctx.lineTo(cx - 14, 30);
  ctx.lineTo(cx - 17, 6);
  ctx.closePath();
}

/** A tuft of grass / flowers / reed, cut from one sheet. */
export function paintTuft(ctx, w, h, seed, kind) {
  const R = rng(seed);
  const n = 7;
  for (let i = 0; i < n; i++) {
    const x = w * (0.14 + (i / (n - 1)) * 0.72);
    const bh = h * (0.45 + R() * 0.5);
    const lean = (R() - 0.5) * w * 0.16;
    ctx.fillStyle = [PAL.green, PAL.moss, PAL.greenDark][i % 3];
    ctx.beginPath();
    ctx.moveTo(x - 4, h);
    ctx.quadraticCurveTo(x + lean * 0.4, h - bh * 0.6, x + lean, h - bh);
    ctx.quadraticCurveTo(x + lean * 0.5 + 4, h - bh * 0.5, x + 4, h);
    ctx.closePath();
    ctx.fill();
  }
  if (kind === 'flower') {
    const cols = [PAL.pink, PAL.gold, PAL.white, PAL.rose];
    for (let i = 0; i < 4; i++) {
      const x = w * (0.2 + R() * 0.6);
      const y = h * (0.2 + R() * 0.4);
      ctx.fillStyle = cols[i % cols.length];
      for (let k = 0; k < 5; k++) {
        const a = (k / 5) * TAU;
        ctx.beginPath();
        ctx.arc(x + Math.cos(a) * 4, y + Math.sin(a) * 4, 3.2, 0, TAU);
        ctx.fill();
      }
      ctx.fillStyle = PAL.orange;
      ctx.beginPath();
      ctx.arc(x, y, 2.4, 0, TAU);
      ctx.fill();
    }
  } else if (kind === 'reed') {
    ctx.fillStyle = PAL.brown;
    for (let i = 0; i < 3; i++) {
      const x = w * (0.25 + i * 0.25);
      rr(ctx, x - 2.5, h * 0.12, 5, h * 0.26, 2.5);
      ctx.fill();
    }
  }
}

export function tuftCut(ctx, w, h) {
  ctx.beginPath();
  ctx.moveTo(w * 0.1, h);
  ctx.lineTo(w * 0.2, h * 0.3);
  ctx.lineTo(w * 0.36, h * 0.1);
  ctx.lineTo(w * 0.5, h * 0.02);
  ctx.lineTo(w * 0.66, h * 0.12);
  ctx.lineTo(w * 0.82, h * 0.34);
  ctx.lineTo(w * 0.9, h);
  ctx.closePath();
}

/** A folded paper bush / rock. */
export function paintBush(ctx, w, h, seed, rock = false) {
  const R = rng(seed);
  const cx = w / 2;
  if (rock) {
    ctx.fillStyle = '#b3a283';
    ctx.beginPath();
    ctx.moveTo(w * 0.08, h);
    ctx.lineTo(w * 0.2, h * 0.42);
    ctx.lineTo(w * 0.46, h * 0.14);
    ctx.lineTo(w * 0.74, h * 0.3);
    ctx.lineTo(w * 0.92, h);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#8f8266';
    ctx.beginPath();
    ctx.moveTo(w * 0.46, h * 0.14);
    ctx.lineTo(w * 0.74, h * 0.3);
    ctx.lineTo(w * 0.92, h);
    ctx.lineTo(w * 0.56, h);
    ctx.closePath();
    ctx.fill();
    return;
  }
  const cols = [PAL.greenDark, PAL.green, PAL.moss];
  for (let i = 0; i < 3; i++) {
    const r = w * (0.2 + i * 0.03);
    const x = cx + (i - 1) * w * 0.2;
    const y = h - r * (0.9 + R() * 0.1);
    ctx.fillStyle = cols[i];
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    ctx.fill();
  }
  ctx.fillStyle = PAL.leaf;
  for (let i = 0; i < 8; i++) {
    ctx.beginPath();
    ctx.ellipse(w * (0.2 + R() * 0.6), h * (0.3 + R() * 0.5), 4, 2.2, R() * 3, 0, TAU);
    ctx.fill();
  }
}

export function bushCut(ctx, w, h, rock = false) {
  if (rock) {
    ctx.beginPath();
    ctx.moveTo(w * 0.08, h);
    ctx.lineTo(w * 0.2, h * 0.42);
    ctx.lineTo(w * 0.46, h * 0.14);
    ctx.lineTo(w * 0.74, h * 0.3);
    ctx.lineTo(w * 0.92, h);
    ctx.closePath();
    return;
  }
  ctx.beginPath();
  ctx.moveTo(w * 0.02, h);
  ctx.arc(w * 0.24, h * 0.62, w * 0.22, Math.PI * 0.5, Math.PI * 1.5);
  ctx.arc(w * 0.5, h * 0.42, w * 0.28, Math.PI, Math.PI * 2);
  ctx.arc(w * 0.76, h * 0.62, w * 0.22, Math.PI * 1.5, Math.PI * 0.5);
  ctx.closePath();
}

/** Fence segment. */
export function paintFence(ctx, w, h) {
  ctx.fillStyle = PAL.tan;
  ctx.fillRect(0, h * 0.36, w, 7);
  ctx.fillRect(0, h * 0.68, w, 7);
  const n = 4;
  for (let i = 0; i < n; i++) {
    const x = (i + 0.5) * (w / n);
    ctx.fillStyle = i % 2 ? PAL.creamDark : PAL.straw;
    ctx.beginPath();
    ctx.moveTo(x - 7, h);
    ctx.lineTo(x - 7, h * 0.16);
    ctx.lineTo(x, h * 0.04);
    ctx.lineTo(x + 7, h * 0.16);
    ctx.lineTo(x + 7, h);
    ctx.closePath();
    ctx.fill();
  }
}

export function fenceCut(ctx, w, h) {
  ctx.beginPath();
  ctx.rect(0, h * 0.36, w, 7);
  ctx.rect(0, h * 0.68, w, 7);
  const n = 4;
  for (let i = 0; i < n; i++) {
    const x = (i + 0.5) * (w / n);
    ctx.moveTo(x - 7, h);
    ctx.lineTo(x - 7, h * 0.16);
    ctx.lineTo(x, h * 0.04);
    ctx.lineTo(x + 7, h * 0.16);
    ctx.lineTo(x + 7, h);
    ctx.closePath();
  }
}

/** Signpost. */
export function paintSign(ctx, w, h) {
  const cx = w / 2;
  ctx.fillStyle = PAL.brown;
  rr(ctx, cx - 4, h * 0.3, 8, h * 0.7, 3);
  ctx.fill();
  ctx.fillStyle = PAL.straw;
  ctx.beginPath();
  ctx.moveTo(6, h * 0.14);
  ctx.lineTo(w - 22, h * 0.14);
  ctx.lineTo(w - 6, h * 0.3);
  ctx.lineTo(w - 22, h * 0.46);
  ctx.lineTo(6, h * 0.46);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = PAL.brownDark;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(16, h * 0.3);
  ctx.lineTo(w - 34, h * 0.3);
  ctx.stroke();
}

export function signCut(ctx, w, h) {
  const cx = w / 2;
  ctx.beginPath();
  ctx.rect(cx - 4, h * 0.3, 8, h * 0.7);
  ctx.moveTo(6, h * 0.14);
  ctx.lineTo(w - 22, h * 0.14);
  ctx.lineTo(w - 6, h * 0.3);
  ctx.lineTo(w - 22, h * 0.46);
  ctx.lineTo(6, h * 0.46);
  ctx.closePath();
}

/** A small collectible: a folded paper star. */
export function paintStar(ctx, w, h) {
  const cx = w / 2;
  const cy = h / 2;
  const R0 = w * 0.46;
  const R1 = w * 0.2;
  ctx.fillStyle = PAL.gold;
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i / 10) * TAU;
    const r = i % 2 ? R1 : R0;
    const x = cx + Math.cos(a) * r;
    const y = cy + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#fff0b8';
  ctx.beginPath();
  for (let i = 0; i < 5; i++) {
    const a = -Math.PI / 2 + (i / 5) * TAU;
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(a) * R0, cy + Math.sin(a) * R0);
    ctx.lineTo(cx + Math.cos(a + TAU / 10) * R1, cy + Math.sin(a + TAU / 10) * R1);
  }
  ctx.closePath();
  ctx.globalAlpha = 0.6;
  ctx.fill();
  ctx.globalAlpha = 1;
}

export function starCut(ctx, w, h) {
  const cx = w / 2;
  const cy = h / 2;
  const R0 = w * 0.47;
  const R1 = w * 0.21;
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i / 10) * TAU;
    const r = i % 2 ? R1 : R0;
    const x = cx + Math.cos(a) * r;
    const y = cy + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

/** A heart-shaped paper scrap (health pickup). */
export function paintHeart(ctx, w, h) {
  const cx = w / 2;
  ctx.fillStyle = PAL.red;
  ctx.beginPath();
  ctx.moveTo(cx, h * 0.92);
  ctx.bezierCurveTo(cx - w * 0.62, h * 0.52, cx - w * 0.42, h * 0.02, cx, h * 0.3);
  ctx.bezierCurveTo(cx + w * 0.42, h * 0.02, cx + w * 0.62, h * 0.52, cx, h * 0.92);
  ctx.fill();
  ctx.fillStyle = PAL.rose;
  ctx.beginPath();
  ctx.ellipse(cx - w * 0.16, h * 0.34, w * 0.1, h * 0.07, -0.5, 0, TAU);
  ctx.fill();
}

export function heartCut(ctx, w, h) {
  const cx = w / 2;
  ctx.beginPath();
  ctx.moveTo(cx, h * 0.94);
  ctx.bezierCurveTo(cx - w * 0.64, h * 0.52, cx - w * 0.44, 0, cx, h * 0.28);
  ctx.bezierCurveTo(cx + w * 0.44, 0, cx + w * 0.64, h * 0.52, cx, h * 0.94);
  ctx.closePath();
}

/** Tiny soft disc used for the blob shadow under every standee. */
export function paintShadow(ctx, w, h) {
  const g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
  g.addColorStop(0, 'rgba(52, 34, 22, 0.5)');
  g.addColorStop(0.55, 'rgba(52, 34, 22, 0.22)');
  g.addColorStop(1, 'rgba(52, 34, 22, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
}

/** Small flat scrap used for particle bursts. */
export function paintScrap(ctx, w, h) {
  ctx.fillStyle = PAL.white;
  ctx.beginPath();
  ctx.moveTo(w * 0.1, h * 0.2);
  ctx.lineTo(w * 0.9, h * 0.08);
  ctx.lineTo(w * 0.8, h * 0.9);
  ctx.lineTo(w * 0.2, h * 0.82);
  ctx.closePath();
  ctx.fill();
}

export function scrapCut(ctx, w, h) {
  ctx.beginPath();
  ctx.moveTo(w * 0.1, h * 0.2);
  ctx.lineTo(w * 0.9, h * 0.08);
  ctx.lineTo(w * 0.8, h * 0.9);
  ctx.lineTo(w * 0.2, h * 0.82);
  ctx.closePath();
}

export function planeCut(ctx, w, h) {
  const cx = w / 2;
  ctx.beginPath();
  ctx.moveTo(4, h / 2 + 2);
  ctx.lineTo(w - 4, 4);
  ctx.lineTo(w - 18, h - 4);
  ctx.lineTo(cx - 4, h / 2 + 4);
  ctx.closePath();
}

/** Slash arc: a crescent of white card swept by the staff. */
export function paintSlash(ctx, w, h) {
  slashPath(ctx, w, h);
  ctx.fillStyle = PAL.white;
  ctx.fill();
  ctx.strokeStyle = PAL.amber;
  ctx.lineWidth = 2;
  ctx.stroke();
}

function slashPath(ctx, w, h) {
  ctx.beginPath();
  ctx.moveTo(w * 0.04, h * 0.5);
  ctx.quadraticCurveTo(w * 0.5, -h * 0.36, w * 0.96, h * 0.5);
  ctx.quadraticCurveTo(w * 0.5, h * 0.14, w * 0.04, h * 0.5);
  ctx.closePath();
}

export function slashCut(ctx, w, h) {
  slashPath(ctx, w, h);
}

/** Paper lantern that the player can hang on lamp posts. */
export function paintLantern(ctx, w, h) {
  const cx = w / 2;
  ctx.fillStyle = PAL.gold;
  ctx.beginPath();
  ctx.ellipse(cx, h * 0.52, w * 0.34, h * 0.38, 0, 0, TAU);
  ctx.fill();
  ctx.fillStyle = '#fff3c4';
  ctx.beginPath();
  ctx.ellipse(cx, h * 0.52, w * 0.2, h * 0.26, 0, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = PAL.orange;
  ctx.lineWidth = 1.5;
  for (const k of [-0.16, 0.16]) {
    ctx.beginPath();
    ctx.ellipse(cx, h * 0.52, w * Math.abs(k) + 1, h * 0.38, 0, 0, TAU);
    ctx.stroke();
  }
  ctx.fillStyle = PAL.inkSoft;
  rr(ctx, cx - w * 0.16, h * 0.08, w * 0.32, h * 0.08, 2);
  ctx.fill();
  rr(ctx, cx - w * 0.16, h * 0.86, w * 0.32, h * 0.08, 2);
  ctx.fill();
}

export function lanternCut(ctx, w, h) {
  const cx = w / 2;
  ctx.beginPath();
  ctx.ellipse(cx, h * 0.52, w * 0.36, h * 0.42, 0, 0, TAU);
  ctx.closePath();
}

/** Boss crown piece. */
export function paintCrown(ctx, w, h) {
  ctx.fillStyle = PAL.gold;
  ctx.beginPath();
  ctx.moveTo(4, h);
  ctx.lineTo(4, h * 0.3);
  ctx.lineTo(w * 0.26, h * 0.62);
  ctx.lineTo(w * 0.5, h * 0.06);
  ctx.lineTo(w * 0.74, h * 0.62);
  ctx.lineTo(w - 4, h * 0.3);
  ctx.lineTo(w - 4, h);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = PAL.red;
  for (const k of [0.2, 0.5, 0.8]) {
    ctx.beginPath();
    ctx.arc(w * k, h * 0.82, 4.5, 0, TAU);
    ctx.fill();
  }
}

export function crownCut(ctx, w, h) {
  ctx.beginPath();
  ctx.moveTo(4, h);
  ctx.lineTo(4, h * 0.3);
  ctx.lineTo(w * 0.26, h * 0.62);
  ctx.lineTo(w * 0.5, h * 0.06);
  ctx.lineTo(w * 0.74, h * 0.62);
  ctx.lineTo(w - 4, h * 0.3);
  ctx.lineTo(w - 4, h);
  ctx.closePath();
}

/** Ground decals: a compass rose printed on the page, the arena ring, ink splats. */

/** Small aim pointer printed on the page (tip up). */
export function paintArrow(ctx, w, h) {
  arrowPath(ctx, w, h);
  ctx.fillStyle = PAL.white;
  ctx.fill();
  ctx.strokeStyle = PAL.amber;
  ctx.lineWidth = 2.5;
  ctx.lineJoin = 'round';
  ctx.stroke();
}

function arrowPath(ctx, w, h) {
  ctx.beginPath();
  ctx.moveTo(w * 0.5, 5);
  ctx.lineTo(w - 7, h - 8);
  ctx.lineTo(w * 0.5, h * 0.6);
  ctx.lineTo(7, h - 8);
  ctx.closePath();
}

export function arrowCut(ctx, w, h) {
  arrowPath(ctx, w, h);
}

/** Charge telegraph: a strip pointing up, dashed edges, faint fill, chevrons. */
export function paintLane(ctx, w, h) {
  ctx.fillStyle = 'rgba(200, 85, 42, 0.2)';
  ctx.fillRect(w * 0.08, 4, w * 0.84, h - 8);
  ctx.strokeStyle = 'rgba(184, 57, 46, 0.95)';
  ctx.lineWidth = w * 0.05;
  ctx.setLineDash([w * 0.24, w * 0.15]);
  ctx.strokeRect(w * 0.08, 4, w * 0.84, h - 8);
  ctx.setLineDash([]);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.lineWidth = w * 0.045;
  for (let i = 0; i < 5; i++) {
    const y = h * (0.9 - i * 0.19);
    ctx.beginPath();
    ctx.moveTo(w * 0.32, y);
    ctx.lineTo(w * 0.5, y - h * 0.06);
    ctx.lineTo(w * 0.68, y);
    ctx.stroke();
  }
}

/** One falling leaf, printed white so each instance can be tinted. */
export function paintLeaf(ctx, w, h) {
  leafPath(ctx, w, h);
  ctx.fillStyle = PAL.white;
  ctx.fill();
  ctx.strokeStyle = 'rgba(120, 60, 30, 0.45)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(5, h * 0.5);
  ctx.lineTo(w - 6, h * 0.5);
  ctx.stroke();
}

function leafPath(ctx, w, h) {
  ctx.beginPath();
  ctx.moveTo(2, h * 0.5);
  ctx.quadraticCurveTo(w * 0.4, -h * 0.25, w - 2, h * 0.5);
  ctx.quadraticCurveTo(w * 0.4, h * 1.25, 2, h * 0.5);
  ctx.closePath();
}

export function leafCut(ctx, w, h) {
  leafPath(ctx, w, h);
}

/** The old villager who keeps house by the lane. */
export function paintVillager(ctx, w, h) {
  const cx = w / 2;
  ctx.fillStyle = PAL.tealDark;
  ctx.beginPath();
  ctx.moveTo(cx - 22, 46);
  ctx.quadraticCurveTo(cx - 50, 96, cx - 44, h - 4);
  ctx.quadraticCurveTo(cx, h + 2, cx + 44, h - 4);
  ctx.quadraticCurveTo(cx + 50, 96, cx + 22, 46);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = PAL.straw;
  ctx.beginPath();
  ctx.moveTo(cx - 20, 80);
  ctx.lineTo(cx + 20, 80);
  ctx.lineTo(cx + 27, h - 8);
  ctx.lineTo(cx - 27, h - 8);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#f3d3ae';
  ctx.beginPath();
  ctx.arc(cx, 28, 19, 0, TAU);
  ctx.fill();
  ctx.fillStyle = '#e9e2d2';
  ctx.beginPath();
  ctx.arc(cx, 24, 21, Math.PI, TAU);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(cx - 19, 27, 7, 0, TAU);
  ctx.arc(cx + 19, 27, 7, 0, TAU);
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(cx - 17, 33);
  ctx.quadraticCurveTo(cx, 78, cx + 17, 33);
  ctx.quadraticCurveTo(cx, 45, cx - 17, 33);
  ctx.fill();
  ctx.fillStyle = PAL.ink;
  ctx.beginPath();
  ctx.arc(cx - 7, 27, 2, 0, TAU);
  ctx.arc(cx + 7, 27, 2, 0, TAU);
  ctx.fill();
}

export function villagerCut(ctx, w, h) {
  const cx = w / 2;
  ctx.beginPath();
  ctx.arc(cx, 24, 23, Math.PI, TAU);
  ctx.lineTo(cx + 23, 42);
  ctx.quadraticCurveTo(cx + 50, 96, cx + 46, h - 4);
  ctx.quadraticCurveTo(cx, h + 2, cx - 46, h - 4);
  ctx.quadraticCurveTo(cx - 50, 96, cx - 23, 42);
  ctx.closePath();
}

export function paintSplat(ctx, w, h, seed) {
  const R = rng(seed);
  const cx = w / 2;
  const cy = h / 2;
  ctx.fillStyle = PAL.ink;
  ctx.beginPath();
  const n = 11;
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * TAU;
    const r = w * (0.3 + R() * 0.14);
    const x = cx + Math.cos(a) * r;
    const y = cy + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(x, y);
    else {
      const pa = ((i - 0.5) / n) * TAU;
      const pr = w * (0.24 + R() * 0.1);
      ctx.quadraticCurveTo(cx + Math.cos(pa) * pr, cy + Math.sin(pa) * pr, x, y);
    }
  }
  ctx.closePath();
  ctx.fill();
  for (let i = 0; i < 9; i++) {
    const a = R() * TAU;
    const d = w * (0.36 + R() * 0.1);
    ctx.beginPath();
    ctx.arc(cx + Math.cos(a) * d, cy + Math.sin(a) * d, 2 + R() * 5, 0, TAU);
    ctx.fill();
  }
}

/** Soft radial glow and the dashed ring used to telegraph a monster's attack. */
export function paintGlow(ctx, w, h) {
  const g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
  g.addColorStop(0, 'rgba(255, 214, 140, 1)');
  g.addColorStop(0.5, 'rgba(255, 190, 110, 0.45)');
  g.addColorStop(1, 'rgba(255, 180, 100, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
}

export function paintRing(ctx, w, h) {
  const cx = w / 2;
  const cy = h / 2;
  ctx.fillStyle = 'rgba(200, 85, 42, 0.22)';
  ctx.beginPath();
  ctx.arc(cx, cy, w * 0.47, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = 'rgba(184, 57, 46, 0.95)';
  ctx.lineWidth = w * 0.035;
  ctx.setLineDash([w * 0.07, w * 0.045]);
  ctx.beginPath();
  ctx.arc(cx, cy, w * 0.46, 0, TAU);
  ctx.stroke();
  ctx.setLineDash([]);
}

/** A wide backdrop hill, printed with contour lines. */
function hillPath(ctx, w, h) {
  ctx.beginPath();
  ctx.moveTo(0, h);
  ctx.lineTo(0, h * 0.62);
  ctx.bezierCurveTo(w * 0.16, h * 0.1, w * 0.4, -h * 0.08, w * 0.58, h * 0.3);
  ctx.bezierCurveTo(w * 0.74, h * 0.08, w * 0.92, h * 0.36, w, h * 0.6);
  ctx.lineTo(w, h);
  ctx.closePath();
}

export function paintHill(ctx, w, h, seed) {
  const R = rng(seed);
  const cols = [
    ['#c9d2a8', '#aebb8c'],
    ['#d6c7a4', '#bfae88'],
    ['#b7c6a6', '#9db08f'],
  ][Math.floor(R() * 3)];
  hillPath(ctx, w, h);
  ctx.fillStyle = cols[0];
  ctx.fill();
  ctx.save();
  ctx.clip();
  ctx.fillStyle = cols[1];
  ctx.globalAlpha = 0.55;
  ctx.beginPath();
  ctx.moveTo(0, h);
  ctx.lineTo(0, h * 0.84);
  ctx.bezierCurveTo(w * 0.3, h * 0.6, w * 0.6, h * 0.92, w, h * 0.72);
  ctx.lineTo(w, h);
  ctx.closePath();
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.strokeStyle = 'rgba(79, 107, 74, 0.3)';
  ctx.lineWidth = 2;
  for (let i = 0; i < 4; i++) {
    const y = h * (0.3 + i * 0.16);
    ctx.beginPath();
    ctx.moveTo(0, y + h * 0.2);
    ctx.bezierCurveTo(w * 0.3, y - h * 0.1, w * 0.6, y + h * 0.12, w, y + h * 0.05);
    ctx.stroke();
  }
  ctx.restore();
}

export function hillCut(ctx, w, h) {
  hillPath(ctx, w, h);
}

/* ------------------------------------------------------------- the art set */

export const TONES = {
  inkling: { body: '#34425e', dark: '#1f2940' },
  inkling2: { body: '#3f4d45', dark: '#26312b' },
  brute: { body: '#7a2e2a', dark: '#4f1b18', fangs: true },
  king: { body: '#2a2422', dark: '#14100f', fangs: true },
  moth: { body: '#3f7f84', accent: '#ffc45a' },
};

/**
 * Paints every piece once into a shared atlas.
 * Returns { atlas, pieces, tex, glowTex }; glowTex has the same layout as
 * tex but is white only where paper should glow (lamp panes, windows).
 */
export function buildArt() {
  const atlas = new Atlas(2048, 2048);
  const pieces = {};
  const glow = [];
  const add = (name, w, h, paint, cut, opts = {}) => {
    const piece = makePiece(atlas, name, w, h, paint, { cut, ...opts });
    if (!piece) return;
    pieces[name] = piece;
    if (opts.glow) glow.push([piece.rect, opts.glow]);
  };

  // traveller
  add('trav_body', 120, 190, paintTravellerBody, paintTravellerCut);
  add('trav_arm', 44, 96, paintArm, (c, w, h) => rr(c, w / 2 - 13, 2, 26, h - 6, 12));
  add('trav_leg', 46, 78, paintLeg, (c, w, h) => rr(c, w / 2 - 13, 0, 30, h - 2, 8));
  add('trav_staff', 52, 200, paintStaff, (c, w, h) => rr(c, w / 2 - 7, 0, 38, h - 2, 10), { glow: [0.71, 0.145, 0.21, 0.06] });
  add('plane', 72, 44, paintPlane, planeCut, { rim: 2 });

  // monsters
  add('blob_a', 120, 116, (c, w, h) => paintBlob(c, w, h, TONES.inkling, 11), (c, w, h) => blobCut(c, w, h));
  add('blob_b', 120, 116, (c, w, h) => paintBlob(c, w, h, TONES.inkling2, 23), (c, w, h) => blobCut(c, w, h));
  add('brute', 190, 176, (c, w, h) => paintBlob(c, w, h, TONES.brute, 37), (c, w, h) => blobCut(c, w, h), { rim: 5 });
  add('boss', 300, 270, (c, w, h) => paintBlob(c, w, h, TONES.king, 51), (c, w, h) => blobCut(c, w, h), { rim: 6 });
  add('crown', 96, 62, paintCrown, crownCut);
  add('moth_l', 90, 100, (c, w, h) => paintMothWing(c, w, h, -1, TONES.moth), (c, w, h) => mothWingCut(c, w, h, -1));
  add('moth_r', 90, 100, (c, w, h) => paintMothWing(c, w, h, 1, TONES.moth), (c, w, h) => mothWingCut(c, w, h, 1));
  add('moth_body', 30, 78, (c, w, h) => {
    c.fillStyle = '#2f3a34';
    c.beginPath();
    c.ellipse(w / 2, h / 2, w * 0.3, h * 0.44, 0, 0, TAU);
    c.fill();
    c.strokeStyle = '#2f3a34';
    c.lineWidth = 2;
    c.beginPath();
    c.moveTo(w / 2 - 3, h * 0.12);
    c.quadraticCurveTo(w / 2 - 12, 0, w / 2 - 10, 2);
    c.moveTo(w / 2 + 3, h * 0.12);
    c.quadraticCurveTo(w / 2 + 12, 0, w / 2 + 10, 2);
    c.stroke();
  }, (c, w, h) => {
    c.beginPath();
    c.ellipse(w / 2, h / 2, w * 0.34, h * 0.46, 0, 0, TAU);
  });

  // scenery
  for (let i = 0; i < 2; i++) {
    add('tree0' + i, 230, 310, (c, w, h) => paintTree(c, w, h, 0, 100 + i), (c, w, h) => treeCut(c, w, h, 0), { rim: 5 });
    add('tree1' + i, 230, 310, (c, w, h) => paintTree(c, w, h, 1, 200 + i), (c, w, h) => treeCut(c, w, h, 1), { rim: 5 });
    add('tree2' + i, 230, 310, (c, w, h) => paintTree(c, w, h, 2, 300 + i), (c, w, h) => treeCut(c, w, h, 2), { rim: 5 });
  }
  [PAL.red, PAL.tealDark, PAL.orange].forEach((roof, i) => {
    const windows = [[0.26, 0.524, 0.05, 0.05], [0.74, 0.524, 0.05, 0.05]];
    add('house' + i, 280, 280, (c, w, h) => paintHouse(c, w, h, 400 + i, roof), houseCut, { rim: 5, glow: windows });
  });
  add('lamp', 64, 190, paintLamp, lampCut, { glow: [0.5, 0.089, 0.156, 0.047] });
  add('tuft0', 90, 62, (c, w, h) => paintTuft(c, w, h, 501, 'grass'), tuftCut);
  add('tuft1', 90, 62, (c, w, h) => paintTuft(c, w, h, 502, 'grass'), tuftCut);
  add('flower', 90, 72, (c, w, h) => paintTuft(c, w, h, 503, 'flower'), tuftCut);
  add('reed', 84, 112, (c, w, h) => paintTuft(c, w, h, 504, 'reed'), tuftCut);
  add('bush0', 150, 92, (c, w, h) => paintBush(c, w, h, 601), (c, w, h) => bushCut(c, w, h));
  add('bush1', 150, 92, (c, w, h) => paintBush(c, w, h, 602), (c, w, h) => bushCut(c, w, h));
  add('rock0', 130, 90, (c, w, h) => paintBush(c, w, h, 603, true), (c, w, h) => bushCut(c, w, h, true));
  add('rock1', 130, 90, (c, w, h) => paintBush(c, w, h, 604, true), (c, w, h) => bushCut(c, w, h, true));
  add('fence', 150, 70, paintFence, fenceCut);
  add('sign', 110, 130, paintSign, signCut);
  for (let i = 0; i < 3; i++) add('hill' + i, 640, 220, (c, w, h) => paintHill(c, w, h, 700 + i), hillCut, { rim: 6 });

  // small things
  add('lantern', 56, 72, paintLantern, lanternCut, { glow: [0.5, 0.52, 0.24, 0.3] });
  add('villager', 120, 180, paintVillager, villagerCut);
  add('arrow', 64, 64, paintArrow, arrowCut, { rim: 2 });
  add('lane', 80, 256, paintLane, null);
  add('leaf', 44, 30, paintLeaf, leafCut, { rim: 2 });
  add('star', 56, 56, paintStar, starCut);
  add('heart', 52, 48, paintHeart, heartCut);
  add('shadow', 64, 64, paintShadow, null);
  add('scrap', 24, 20, paintScrap, scrapCut, { rim: 1.5 });
  add('slash', 220, 100, paintSlash, slashCut);
  add('splat0', 128, 128, (c, w, h) => paintSplat(c, w, h, 801), null);
  add('splat1', 128, 128, (c, w, h) => paintSplat(c, w, h, 802), null);
  add('ring', 160, 160, paintRing, null);
  add('glow', 128, 128, paintGlow, null);

  // glow mask: same layout, white only on lamp panes, lantern paper and windows
  const gc = makeCanvas(atlas.w, atlas.h);
  const g = gc.getContext('2d');
  g.fillStyle = '#000';
  g.fillRect(0, 0, gc.width, gc.height);
  g.fillStyle = '#fff';
  for (const [r, spec] of glow) {
    const list = typeof spec[0] === 'number' ? [spec] : spec;      // [fx, fy] or [[fx, fy, rx, ry], ...]
    for (const [fx, fy, rx = 0.16, ry = 0.09] of list) {
      g.beginPath();
      g.ellipse(r.x + r.w * fx, r.y + r.h * fy, r.w * rx, r.h * ry, 0, 0, TAU);
      g.fill();
    }
  }
  const glowTex = new THREE.CanvasTexture(gc);
  glowTex.colorSpace = THREE.SRGBColorSpace;

  return { atlas, pieces, tex: atlas.texture(), glowTex };
}
