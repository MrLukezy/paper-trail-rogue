// Paper look: a tiling fibre texture, a Lambert material patched to read as
// cut card (tooth, mottling, warm translucency, dithered fade, fold-up hinge,
// wind sway), and a small post pass (tilt-shift blur, vignette, grain) that
// gives the page its miniature, photographed-on-a-desk feel.

import * as THREE from 'three';
import { rng } from './util.js';

/* ------------------------------------------------------------------ fibre */

function periodicNoise(period, rnd) {
  const g = new Float32Array(period * period);
  for (let i = 0; i < g.length; i++) g[i] = rnd();
  const at = (i, j) => g[(((j % period) + period) % period) * period + (((i % period) + period) % period)];
  return (u, v) => {
    const x = u * period;
    const y = v * period;
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    const fx = x - x0;
    const fy = y - y0;
    const sx = fx * fx * (3 - 2 * fx);
    const sy = fy * fy * (3 - 2 * fy);
    return (at(x0, y0) * (1 - sx) + at(x0 + 1, y0) * sx) * (1 - sy) + (at(x0, y0 + 1) * (1 - sx) + at(x0 + 1, y0 + 1) * sx) * sy;
  };
}

/**
 * Tiling RGBA data texture.
 *   R, G : two fine noise fields, used to perturb the shading normal
 *   B    : paper "tooth" (high frequency)
 *   A    : large soft mottling
 */
export function makeFibreTexture(size = 512) {
  const R = rng(4242);
  const cloud = periodicNoise(6, R);
  const cloud2 = periodicNoise(23, R);
  const tooth = periodicNoise(96, R);
  const tooth2 = periodicNoise(190, R);
  const nx = periodicNoise(128, R);
  const ny = periodicNoise(128, R);
  const d = new Uint8Array(size * size * 4);
  const b = (v) => (v < 0 ? 0 : v > 255 ? 255 : v);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      const i = (y * size + x) * 4;
      const cl = (cloud(u, v) - 0.5) * 0.7 + (cloud2(u, v) - 0.5) * 0.5;
      const to = (tooth(u, v) - 0.5) * 0.6 + (tooth2(u, v) - 0.5) * 0.5 + (R() - 0.5) * 0.5;
      d[i] = b(255 * (0.5 + (nx(u, v) - 0.5) * 1.2 + (R() - 0.5) * 0.3));
      d[i + 1] = b(255 * (0.5 + (ny(u, v) - 0.5) * 1.2 + (R() - 0.5) * 0.3));
      d[i + 2] = b(255 * (0.5 + to * 0.9));
      d[i + 3] = b(255 * (0.5 + cl * 0.9));
    }
  }
  const t = new THREE.DataTexture(d, size, size, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

/* --------------------------------------------------------------- material */

/** Uniform objects shared by every paper material (same object identity = one update). */
export const QUALITY = { msaa: true };

export const SHARED = {
  uPaperFibre: { value: null },
  uPaperSunDir: { value: new THREE.Vector3(-0.45, 0.7, 0.55).normalize() },
  uPaperSunCol: { value: new THREE.Color(1, 0.9, 0.75) },
  uPaperTime: { value: 0 },
};

/* Fold hinge: uPaperFold 1 = standing, 0 = lying flat on the page (folded away
   from the viewer). The top of the sheet lags a little mid-fold, so it bends. */
const FOLD_PARS = /* glsl */ `
uniform float uPaperFold;
uniform float uPaperSway;
uniform float uPaperTime;
attribute float aHinge;
float gPaperAng = 0.0;
float gPaperPhase = 0.0;
`;

const FOLD_ANG = /* glsl */ `
{
  float lay = 1.0 - uPaperFold;
  gPaperAng = -1.5707963 * lay * ( 1.0 + 0.35 * aHinge * sin( 3.14159265 * clamp( lay, 0.0, 1.0 ) ) );
  gPaperPhase = modelMatrix[ 3 ].x * 0.37 + modelMatrix[ 3 ].z * 0.21;
}
`;

// Turns the sheet's normal with the hinge. Only the lit material has `objectNormal`.
const FOLD_NORMAL = /* glsl */ `
{
  float pc = cos( gPaperAng ), ps = sin( gPaperAng );
  objectNormal = vec3( objectNormal.x, objectNormal.y * pc - objectNormal.z * ps, objectNormal.y * ps + objectNormal.z * pc );
}
`;

const FOLD_POS = /* glsl */ `
{
  float py = transformed.y;
  transformed.y = py * cos( gPaperAng );
  transformed.z += py * sin( gPaperAng );
  transformed.y += 0.006 * ( 1.0 - clamp( uPaperFold, 0.0, 1.0 ) );   // lie on the page, not in it
  float pw = aHinge * aHinge;
  transformed.z += sin( uPaperTime * 1.6 + gPaperPhase ) * uPaperSway * pw;
  transformed.x += cos( uPaperTime * 1.1 + gPaperPhase * 1.7 ) * uPaperSway * 0.4 * pw;
}
`;

const VERT_PARS = /* glsl */ `
uniform float uPaperLocal;
varying vec3 vPaperW;
varying vec3 vPaperN;
varying float vPaperTone;
` + FOLD_PARS;

const VERT_MAIN = /* glsl */ `
{
  vec4 paperP = vec4( transformed, 1.0 );
  vec3 paperO = vec3( 0.0 );
  #ifdef USE_INSTANCING
    paperP = instanceMatrix * paperP;
    paperO = ( instanceMatrix * vec4( 0.0, 0.0, 0.0, 1.0 ) ).xyz;
  #endif
  paperP = modelMatrix * paperP;
  paperO = ( modelMatrix * vec4( paperO, 1.0 ) ).xyz;
  vPaperW = mix( paperP.xyz, transformed, uPaperLocal );
  vPaperN = normalize( mix( mat3( modelMatrix ) * objectNormal, objectNormal, uPaperLocal ) );
  vPaperTone = fract( sin( dot( paperO.xz + paperO.y * 1.7, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 ) * 2.0 - 1.0;
}
`;

const FRAG_PARS = /* glsl */ `
uniform sampler2D uPaperFibre;
uniform float uPaperScale;
uniform float uPaperTooth;
uniform float uPaperCloud;
uniform float uPaperNormal;
uniform float uPaperTone;
uniform float uPaperTrans;
uniform float uPaperFill;
uniform float uPaperFade;
uniform vec3 uPaperSunDir;
uniform vec3 uPaperSunCol;
varying vec3 vPaperW;
varying vec3 vPaperN;
varying float vPaperTone;
vec2 gPaperUv;
float paperIGN( vec2 p ) { return fract( 52.9829189 * fract( dot( p, vec2( 0.06711056, 0.00583715 ) ) ) ); }
`;

const FRAG_COLOR = /* glsl */ `
if ( uPaperFade < 0.999 && paperIGN( gl_FragCoord.xy ) > uPaperFade ) discard;
{
  vec3 paperAN = abs( vPaperN );
  gPaperUv = ( paperAN.y >= max( paperAN.x, paperAN.z ) ) ? vPaperW.xz : ( ( paperAN.x > paperAN.z ) ? vPaperW.zy : vPaperW.xy );
  gPaperUv *= uPaperScale;
  vec4 pf1 = texture2D( uPaperFibre, gPaperUv );
  vec4 pf2 = texture2D( uPaperFibre, gPaperUv * 3.73 + vec2( 0.37, 0.61 ) );
  float paperTooth = ( pf1.b - 0.5 ) + ( pf2.b - 0.5 ) * 0.6;
  float paperCloud = ( pf1.a - 0.5 ) + ( pf2.a - 0.5 ) * 0.5;
  diffuseColor.rgb *= max( 0.0, 1.0 + paperTooth * uPaperTooth + paperCloud * uPaperCloud );
  diffuseColor.rgb *= 1.0 + vPaperTone * uPaperTone;
}
`;

const FRAG_NORMAL = /* glsl */ `
{
  vec2 paperPn = ( texture2D( uPaperFibre, gPaperUv ).rg - 0.5 ) * 2.0;
  vec3 paperTx = normalize( ( viewMatrix * vec4( 1.0, 0.0, 0.0, 0.0 ) ).xyz );
  vec3 paperTz = normalize( ( viewMatrix * vec4( 0.0, 0.0, 1.0, 0.0 ) ).xyz );
  normal = normalize( normal + ( paperTx * paperPn.x + paperTz * paperPn.y ) * uPaperNormal );
}
`;

// Must come after <emissivemap_fragment>, which multiplies totalEmissiveRadiance by the
// emissive map (black where nothing glows) and would otherwise erase the translucency term.
const FRAG_TRANS = /* glsl */ `
{
  // thin card lit from behind: a little of the sun comes through the sheet
  vec3 paperSun = normalize( ( viewMatrix * vec4( uPaperSunDir, 0.0 ) ).xyz );
  float paperBack = max( 0.0, - dot( normal, paperSun ) );
  totalEmissiveRadiance += diffuseColor.rgb * uPaperSunCol * ( uPaperTrans * paperBack );
  // art-direction fill: lifts upright sheets, which the high sun would leave a little dull
  totalEmissiveRadiance += diffuseColor.rgb * ( uPaperFill * ( 1.0 - abs( vPaperN.y ) ) );
}
`;

/**
 * Lambert material with the paper treatment.
 * opts: any MeshLambertMaterial parameter, plus
 *   local  – sample the fibre in object space (moving things), default world space
 *   scale, tooth, cloud, normal, tone, trans – strength of each paper cue
 *   fill    – extra self-illumination for upright sheets (0 = off)
 *   sway    – wind sway amplitude at the top of the sheet, in world units
 * The per-material uniforms live in `material.userData.paper`.
 */
export function paperMaterial(opts = {}) {
  const { local = false, scale, tooth = 0.1, cloud = 0.07, normal = 0.3, tone = 0.05, trans = 0.3, fill = 0, sway = 0, ...rest } = opts;
  const m = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide, ...rest });
  const u = {
    uPaperFibre: SHARED.uPaperFibre,
    uPaperSunDir: SHARED.uPaperSunDir,
    uPaperSunCol: SHARED.uPaperSunCol,
    uPaperTime: SHARED.uPaperTime,
    uPaperLocal: { value: local ? 1 : 0 },
    uPaperScale: { value: scale ?? (local ? 1.6 : 0.5) },
    uPaperTooth: { value: tooth },
    uPaperCloud: { value: cloud },
    uPaperNormal: { value: normal },
    uPaperTone: { value: tone },
    uPaperTrans: { value: trans },
    uPaperFill: { value: fill },
    uPaperFade: { value: 1 },
    uPaperFold: { value: 1 },
    uPaperSway: { value: sway },
  };
  m.userData.paper = u;
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\n' + VERT_PARS)
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\n' + FOLD_ANG + FOLD_NORMAL)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n' + FOLD_POS + VERT_MAIN);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n' + FRAG_PARS)
      .replace('#include <map_fragment>', '#include <map_fragment>\n' + FRAG_COLOR)
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + FRAG_NORMAL)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n' + FRAG_TRANS);
  };
  m.customProgramCacheKey = () => 'paper-v4';
  return m;
}

/** Shadow-pass material that follows the same cut-out and fold as `mat`. */
export function paperDepthMaterial(map, mat) {
  const u = mat.userData.paper;
  const m = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map, alphaTest: 0.5 });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uPaperFold = u.uPaperFold;
    sh.uniforms.uPaperSway = u.uPaperSway;
    sh.uniforms.uPaperTime = SHARED.uPaperTime;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\n' + FOLD_PARS)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n' + FOLD_ANG + FOLD_POS);
  };
  m.customProgramCacheKey = () => 'paper-depth-v3';
  return m;
}

/* ------------------------------------------------------------------- post */

const POST_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4( position.xy, 0.0, 1.0 );
}
`;

const POST_FRAG = /* glsl */ `
uniform sampler2D tScene;
uniform vec2 uTexel;
uniform float uFocusY;
uniform float uBand;
uniform float uBlur;
uniform float uVig;
uniform float uGrain;
uniform float uTime;
uniform vec3 uGrade;
varying vec2 vUv;
float ign( vec2 p ) { return fract( 52.9829189 * fract( dot( p, vec2( 0.06711056, 0.00583715 ) ) ) ); }
float hash12( vec2 p ) { vec3 p3 = fract( vec3( p.xyx ) * 0.1031 ); p3 += dot( p3, p3.yzx + 33.33 ); return fract( ( p3.x + p3.y ) * p3.z ); }
void main() {
  vec3 col = texture2D( tScene, vUv ).rgb;
  // tilt-shift: sharp band around the focus line, soft falloff above and below
  float k = smoothstep( uBand, uBand + 0.42, abs( vUv.y - uFocusY ) ) * uBlur;
  if ( k > 0.25 ) {
    float phi = ign( gl_FragCoord.xy ) * 6.2831853;
    float wsum = 0.0;
    vec3 acc = vec3( 0.0 );
    for ( int i = 0; i < 12; i ++ ) {
      float r = sqrt( ( float( i ) + 0.5 ) / 12.0 );
      float a = float( i ) * 2.399963 + phi;
      vec2 o = vec2( cos( a ), sin( a ) ) * r * k * uTexel;
      vec3 s = texture2D( tScene, vUv + o ).rgb;
      float w = 1.0 + dot( s, vec3( 0.3333 ) );      // let bright lantern panes bloom a little more
      acc += s * w;
      wsum += w;
    }
    col = acc / wsum;
  }
  // vignette, like the corner of a desk lamp
  vec2 q = ( vUv - 0.5 ) * vec2( 1.0, 1.12 );
  col *= mix( 1.0 - uVig, 1.0, smoothstep( 0.82, 0.28, length( q ) ) );
  col *= uGrade;
  // paper grain
  col += ( hash12( gl_FragCoord.xy + fract( uTime ) * 91.7 ) - 0.5 ) * uGrain;
  gl_FragColor = vec4( max( col, 0.0 ), 1.0 );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

/** Renders the scene into a multisampled HDR target, then through the tilt-shift pass. */
export class PostFX {
  constructor(renderer, { samples = 4 } = {}) {
    this.renderer = renderer;
    const ext = renderer.extensions;
    const hdr = ext.has('EXT_color_buffer_float') || ext.has('EXT_color_buffer_half_float');
    this.rt = new THREE.WebGLRenderTarget(4, 4, {
      type: hdr ? THREE.HalfFloatType : THREE.UnsignedByteType,
      samples,
      depthBuffer: true,
      stencilBuffer: false,
    });
    this.rt.texture.generateMipmaps = false;
    this.rt.texture.minFilter = THREE.LinearFilter;
    this.rt.texture.magFilter = THREE.LinearFilter;
    this.uniforms = {
      tScene: { value: this.rt.texture },
      uTexel: { value: new THREE.Vector2(1, 1) },
      uFocusY: { value: 0.5 },
      uBand: { value: 0.16 },
      uBlur: { value: 6 },
      uVig: { value: 0.3 },
      uGrain: { value: 0.012 },
      uTime: { value: 0 },
      uGrade: { value: new THREE.Vector3(1, 1, 1) },
    };
    this.scene = new THREE.Scene();
    this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const quad = new THREE.Mesh(
      new THREE.PlaneGeometry(2, 2),
      new THREE.ShaderMaterial({ uniforms: this.uniforms, vertexShader: POST_VERT, fragmentShader: POST_FRAG, depthTest: false, depthWrite: false }),
    );
    quad.frustumCulled = false;
    this.scene.add(quad);
  }

  setSize(w, h) {
    this.rt.setSize(w, h);
    this.uniforms.uTexel.value.set(1 / w, 1 / h);
    this.uniforms.uBlur.value = 6.5 * (h / 1080);
  }

  render(scene, camera, time) {
    const r = this.renderer;
    this.uniforms.uTime.value = time;
    r.setRenderTarget(this.rt);
    r.render(scene, camera);
    r.setRenderTarget(null);
    r.render(this.scene, this.cam);
  }
}
