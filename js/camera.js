// Tilt-shift camera: looks down at the page from the south, follows the traveller, shakes on hits.

import * as THREE from 'three';
import { damp, clamp } from './util.js';

export class CameraRig {
  constructor(aspect) {
    this.cam = new THREE.PerspectiveCamera(34, aspect, 0.5, 260);
    this.target = new THREE.Vector3(0, 0.8, 0);
    this.dist = 24;
    this.pitch = 0.86;            // radians above the page
    this.yaw = 0;
    this.shake = 0;
    this.views = [
      { name: 'Tilt-shift', pitch: 0.86, dist: 24, fov: 34 },
      { name: 'Close-up', pitch: 0.66, dist: 16, fov: 38 },
      { name: 'Bird’s-eye', pitch: 1.34, dist: 27, fov: 34 },
    ];
    this.view = 0;
    this.t = 0;
    this.zoom = 1.4;             // extra distance: the title shot starts wide and pushes in
    this.zoomTarget = 1;
    this.lead = 6.5;             // look south of the traveller, so the title sits below them
    this.leadTarget = 6.5;
  }

  setAspect(a) {
    // keep the horizontal view from getting too narrow on tall screens
    this.cam.aspect = a;
    this.cam.fov = this.fov = this.views[this.view].fov * (a < 1 ? 1 + (1 - a) * 0.9 : 1);
    this.cam.updateProjectionMatrix();
  }

  nextView() { this.view = (this.view + 1) % this.views.length; return this.views[this.view].name; }

  kick(amount) { this.shake = Math.min(1.2, this.shake + amount); }

  /** snappy: jump straight to the target (used when the page opens). */
  snap(x, z) { this.target.set(x, 0.8, z); }

  update(dt, x, z) {
    this.t += dt;
    const v = this.views[this.view];
    this.pitch = damp(this.pitch, v.pitch, 3.5, dt);
    this.dist = damp(this.dist, v.dist, 3.5, dt);
    this.target.x = damp(this.target.x, x, 4.5, dt);
    this.target.z = damp(this.target.z, z - 0.6 + this.lead, 4.5, dt);
    this.shake = Math.max(0, this.shake - dt * 2.6);
    this.zoom = damp(this.zoom, this.zoomTarget, 1.3, dt);
    this.lead = damp(this.lead, this.leadTarget, 1.6, dt);
    const s = this.shake * this.shake * 0.35;
    const sx = Math.sin(this.t * 61) * s, sy = Math.cos(this.t * 47) * s;
    const cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
    const d = this.dist * this.zoom;
    this.cam.position.set(this.target.x + sx, this.target.y + sp * d + sy, this.target.z + cp * d);
    this.cam.lookAt(this.target.x + sx * 0.5, this.target.y, this.target.z + sy * 0.5);
    this.cam.updateMatrixWorld();
  }

  /** Ground-plane point under a screen position (NDC), or null when the ray misses the page. */
  pick(ndcX, ndcY, out) {
    const o = this.cam.position;
    const dx = ndcX, dy = ndcY, dz = 0.5;
    const e = this.cam.projectionMatrixInverse.elements, m = this.cam.matrixWorld.elements;
    const un = (x, y, z) => {
      const w = e[3] * x + e[7] * y + e[11] * z + e[15];
      const px = (e[0] * x + e[4] * y + e[8] * z + e[12]) / w;
      const py = (e[1] * x + e[5] * y + e[9] * z + e[13]) / w;
      const pz = (e[2] * x + e[6] * y + e[10] * z + e[14]) / w;
      return [
        m[0] * px + m[4] * py + m[8] * pz + m[12],
        m[1] * px + m[5] * py + m[9] * pz + m[13],
        m[2] * px + m[6] * py + m[10] * pz + m[14],
      ];
    };
    const p = un(dx, dy, dz);
    const vx = p[0] - o.x, vy = p[1] - o.y, vz = p[2] - o.z;
    if (vy > -1e-4) return null;
    const k = -o.y / vy;
    out.x = clamp(o.x + vx * k, -60, 60);
    out.z = clamp(o.z + vz * k, -60, 60);
    return out;
  }

  /** Screen-space right / toward-viewer axes projected on the page. */
  basis() {
    const m = this.cam.matrixWorld.elements;
    const rx = m[0], rz = m[2], l = Math.hypot(rx, rz) || 1;
    return { rx: rx / l, rz: rz / l, fx: -rz / l, fz: rx / l };   // f = toward the viewer
  }
}
