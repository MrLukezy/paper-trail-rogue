// Mesh helpers shared by the world and the actors.

import * as THREE from 'three';
import { paperMaterial, paperDepthMaterial, QUALITY } from './paper.js';
import { standeeGeometry } from './art.js';

const cache = new Map();

/** Cached standee geometry (see art.standeeGeometry). */
export function standeeGeo(art, name, h, anchor = 'bottom', segY = 6) {
  const key = `s|${name}|${h.toFixed(3)}|${anchor}|${segY}`;
  let g = cache.get(key);
  if (!g) {
    g = standeeGeometry(art.pieces[name], h, { segY, anchor });
    cache.set(key, g);
  }
  return g;
}

/** A cut-out sheet standing in the world, with its own fold / sway uniforms. */
export function makeStandee(art, name, h, o = {}) {
  const mat = paperMaterial({
    map: art.tex,
    alphaTest: 0.5,
    alphaToCoverage: QUALITY.msaa,
    local: !!o.local,
    sway: o.sway ?? 0,
    tone: o.tone ?? 0.05,
    trans: o.trans ?? 0.3,
    fill: o.fill ?? 0.2,
    emissiveMap: o.glow ? art.glowTex : null,
    emissive: o.glow ? new THREE.Color(1, 0.72, 0.34) : new THREE.Color(0, 0, 0),
    emissiveIntensity: 0,
  });
  const mesh = new THREE.Mesh(standeeGeo(art, name, h, o.anchor, o.segY), mat);
  mesh.customDepthMaterial = paperDepthMaterial(art.tex, mat);
  mesh.castShadow = o.cast !== false;
  mesh.receiveShadow = o.receive !== false;
  return mesh;
}

/** A wing: a cut-out sheet hinged along its inner edge (x = 0), centred on y = 0. side -1 = left. */
export function makeWing(art, name, h, side) {
  const p = art.pieces[name];
  const key = `w|${name}|${h.toFixed(3)}`;
  let g = cache.get(key);
  if (!g) {
    g = standeeGeometry(p, h);
    g.translate((side * h * (p.w / p.h)) / 2, -h / 2, 0);   // the root edge of the art sits on x = 0
    g.attributes.aHinge.array.fill(0);       // rigid: the wing flaps by rotating, it never folds
    cache.set(key, g);
  }
  const mat = paperMaterial({
    map: art.tex,
    alphaTest: 0.5,
    alphaToCoverage: QUALITY.msaa,
    local: true,
    tone: 0,
    trans: 0.35,
    fill: 0.2,
  });
  const mesh = new THREE.Mesh(g, mat);
  mesh.customDepthMaterial = paperDepthMaterial(art.tex, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/** Cached horizontal quad (lying on the page, art upright as seen from the south). */
export function flatGeo(art, name, w, h) {
  const key = `f|${name}|${w.toFixed(3)}|${h.toFixed(3)}`;
  let g = cache.get(key);
  if (!g) {
    const p = art.pieces[name];
    g = new THREE.PlaneGeometry(w, h).rotateX(-Math.PI / 2);
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) {
      uv.setXY(i, p.uv[0] + (p.uv[2] - p.uv[0]) * uv.getX(i), p.uv[1] + (p.uv[3] - p.uv[1]) * uv.getY(i));
    }
    // sheets lying on the page never fold or sway, but the shader still wants the attribute
    g.setAttribute('aHinge', new THREE.BufferAttribute(new Float32Array(uv.count), 1));
    cache.set(key, g);
  }
  return g;
}

/** A printed decal lying on the page. */
export function makeDecal(art, name, w, h, o = {}) {
  const { order = 1, ...matOpts } = o;
  const mat = paperMaterial({
    map: art.tex,
    transparent: true,
    depthWrite: false,
    tone: 0,
    trans: 0,
    normal: 0.12,
    ...matOpts,
  });
  const mesh = new THREE.Mesh(flatGeo(art, name, w, h), mat);
  mesh.receiveShadow = true;
  mesh.renderOrder = order;
  return mesh;
}
