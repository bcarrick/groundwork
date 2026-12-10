// Geometry builder and primitives shared by all plant generators.
import * as THREE from 'three';

export type RGB = [number, number, number];
export type V3 = THREE.Vector3;
export const v3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const UP = new THREE.Vector3(0, 1, 0);

/** Hex (sRGB) to linear RGB triple. */
export function rgb(hex: string): RGB {
  const c = new THREE.Color(hex);
  return [c.r, c.g, c.b];
}
export function mix(a: RGB, b: RGB, t: number): RGB {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}
export function mul(a: RGB, k: number): RGB {
  return [a[0] * k, a[1] * k, a[2] * k];
}

export class MeshBuilder {
  p: number[] = [];
  n: number[] = [];
  uv: number[] = [];
  c: number[] = [];
  idx: number[] = [];
  get vcount() {
    return this.p.length / 3;
  }
  get tris() {
    return this.idx.length / 3;
  }
  vert(p: V3, n: V3, u: number, v: number, c: RGB): number {
    this.p.push(p.x, p.y, p.z);
    this.n.push(n.x, n.y, n.z);
    this.uv.push(u, v);
    this.c.push(c[0], c[1], c[2]);
    return this.p.length / 3 - 1;
  }
  tri(a: number, b: number, c: number) {
    this.idx.push(a, b, c);
  }
  quad(a: number, b: number, c: number, d: number) {
    this.idx.push(a, b, c, a, c, d);
  }
  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setIndex(this.idx);
    return g;
  }
}

function anyPerp(t: V3): V3 {
  const a = Math.abs(t.y) < 0.9 ? UP : new THREE.Vector3(1, 0, 0);
  return new THREE.Vector3().crossVectors(t, a).normalize();
}

/** Tangents along a polyline (central differences). */
export function tangents(pts: V3[]): V3[] {
  return pts.map((p, i) => {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
    const t = new THREE.Vector3().subVectors(b, a);
    return t.lengthSq() > 1e-12 ? t.normalize() : UP.clone();
  });
}

export interface TubeOpts {
  /** Ribs (cactus) count and relative depth. */
  ribs?: number;
  ribDepth?: number;
  /** Root flare: extra radius factor at the first ring, with lobes. */
  flare?: number;
  capEnd?: boolean;
  /** Texture repeats around. */
  uRepeat?: number;
}

/** Generalized cylinder along a path with parallel-transport frames. */
export function tube(b: MeshBuilder, pts: V3[], radii: number[], radial: number, color: (t: number, a: number) => RGB, o: TubeOpts = {}) {
  if (pts.length < 2) return;
  const T = tangents(pts);
  let N = anyPerp(T[0]);
  const lens = [0];
  for (let i = 1; i < pts.length; i++) lens.push(lens[i - 1] + pts[i].distanceTo(pts[i - 1]));
  const total = lens[lens.length - 1] || 1;
  const circ = Math.max(1e-3, 2 * Math.PI * radii[0]);
  const start = b.vcount;
  const ribs = o.ribs ?? 0, rd = o.ribDepth ?? 0;
  const tmp = new THREE.Vector3();
  for (let i = 0; i < pts.length; i++) {
    if (i > 0) {
      const q = new THREE.Quaternion().setFromUnitVectors(T[i - 1], T[i]);
      N = N.clone().applyQuaternion(q).normalize();
    }
    const B = new THREE.Vector3().crossVectors(T[i], N).normalize();
    const t = lens[i] / total;
    for (let j = 0; j <= radial; j++) {
      const a = (j / radial) * Math.PI * 2;
      const dir = tmp.copy(N).multiplyScalar(Math.cos(a)).addScaledVector(B, Math.sin(a)).clone();
      let r = radii[i];
      if (ribs > 0) r *= 1 - rd * (0.5 - 0.5 * Math.cos(a * ribs));
      if (o.flare && i === 0) r *= 1 + o.flare * (0.75 + 0.25 * Math.sin(a * 5));
      const p = pts[i].clone().addScaledVector(dir, r);
      b.vert(p, dir, (j / radial) * (o.uRepeat ?? 1), lens[i] / circ, color(t, a));
    }
  }
  const row = radial + 1;
  for (let i = 0; i < pts.length - 1; i++)
    for (let j = 0; j < radial; j++) {
      const a = start + i * row + j;
      b.quad(a, a + 1, a + row + 1, a + row);
    }
  if (o.capEnd && radii[radii.length - 1] > 1e-4) {
    const last = pts[pts.length - 1];
    const c = b.vert(last, T[T.length - 1], 0.5, 0.5, color(1, 0));
    const base = start + (pts.length - 1) * row;
    for (let j = 0; j < radial; j++) b.tri(base + j, base + j + 1, c);
  }
}

/** Textured quad. right/up are half-extent vectors. rect = [u0, vTop, u1, vBottom]. */
export function card(
  b: MeshBuilder,
  c: V3,
  right: V3,
  up: V3,
  rect: [number, number, number, number],
  col: (p: V3, k: number) => RGB,
  nrm: (p: V3) => V3,
) {
  const ps = [
    c.clone().sub(right).sub(up),
    c.clone().add(right).sub(up),
    c.clone().add(right).add(up),
    c.clone().sub(right).add(up),
  ];
  const uvs = [
    [rect[0], rect[3]],
    [rect[2], rect[3]],
    [rect[2], rect[1]],
    [rect[0], rect[1]],
  ];
  const i0 = b.vcount;
  for (let k = 0; k < 4; k++) b.vert(ps[k], nrm(ps[k]), uvs[k][0], uvs[k][1], col(ps[k], k));
  b.quad(i0, i0 + 1, i0 + 2, i0 + 3);
}

/**
 * Ribbon along a path, 3 vertices per row (left, mid, right). `fold` lifts the edges along the row normal
 * (V-shaped fronds). Texture u spans the row, v runs from rect bottom (base) to rect top (tip).
 */
export function strip(
  b: MeshBuilder,
  pts: V3[],
  halfW: number[],
  rect: [number, number, number, number],
  color: (t: number, side: number) => RGB,
  o: { normalHint?: V3; fold?: number; twist?: number; sideHint?: V3; nrm?: (p: V3, n: V3) => V3 } = {},
) {
  const T = tangents(pts);
  const start = b.vcount;
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1);
    let side = o.sideHint ? new THREE.Vector3().crossVectors(T[i], o.sideHint).cross(T[i]) : new THREE.Vector3().crossVectors(T[i], UP);
    if (side.lengthSq() < 1e-8) side = anyPerp(T[i]);
    side.normalize();
    if (o.twist) side.applyAxisAngle(T[i], o.twist * t);
    let nr = new THREE.Vector3().crossVectors(side, T[i]).normalize();
    const hint = o.normalHint ?? UP;
    if (nr.dot(hint) < 0) nr.negate();
    const lift = (o.fold ?? 0) * halfW[i];
    const L = pts[i].clone().addScaledVector(side, -halfW[i]).addScaledVector(nr, lift);
    const R = pts[i].clone().addScaledVector(side, halfW[i]).addScaledVector(nr, lift);
    const v = rect[3] + (rect[1] - rect[3]) * t;
    const um = (rect[0] + rect[2]) / 2;
    const fin = (p: V3) => (o.nrm ? o.nrm(p, nr) : nr);
    b.vert(L, fin(L), rect[0], v, color(t, -1));
    b.vert(pts[i], fin(pts[i]), um, v, color(t, 0));
    b.vert(R, fin(R), rect[2], v, color(t, 1));
  }
  for (let i = 0; i < n - 1; i++) {
    const a = start + i * 3;
    b.quad(a, a + 1, a + 4, a + 3);
    b.quad(a + 1, a + 2, a + 5, a + 4);
  }
}

/**
 * Lat-long surface. pos(u, v): u around [0,1], v bottom->top [0,1]. Normals are computed from faces and
 * welded by position (closes seams and poles).
 */
export function gridSurface(
  b: MeshBuilder,
  segs: number,
  rings: number,
  pos: (u: number, v: number) => V3,
  color: (p: V3, u: number, v: number) => RGB,
  uvScale: [number, number] = [1, 1],
) {
  const start = b.vcount, i0 = b.idx.length;
  for (let i = 0; i <= rings; i++)
    for (let j = 0; j <= segs; j++) {
      const u = j / segs, v = i / rings;
      const p = pos(u, v);
      b.vert(p, UP, u * uvScale[0], v * uvScale[1], color(p, u, v));
    }
  const row = segs + 1;
  for (let i = 0; i < rings; i++)
    for (let j = 0; j < segs; j++) {
      const a = start + i * row + j;
      b.quad(a, a + row, a + row + 1, a + 1);
    }
  computeNormals(b, start, i0, true);
}

/** Smooth normals for vertices [v0..) from triangles [i0..). With weld, coincident vertices share normals. */
export function computeNormals(b: MeshBuilder, v0: number, i0: number, weld: boolean) {
  const nv = b.vcount - v0;
  const acc = new Float32Array(nv * 3);
  const P = b.p;
  for (let k = i0; k < b.idx.length; k += 3) {
    const a = b.idx[k], c1 = b.idx[k + 1], c2 = b.idx[k + 2];
    const ax = P[a * 3], ay = P[a * 3 + 1], az = P[a * 3 + 2];
    const ux = P[c1 * 3] - ax, uy = P[c1 * 3 + 1] - ay, uz = P[c1 * 3 + 2] - az;
    const wx = P[c2 * 3] - ax, wy = P[c2 * 3 + 1] - ay, wz = P[c2 * 3 + 2] - az;
    const nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx;
    for (const q of [a, c1, c2]) {
      const o = (q - v0) * 3;
      if (o < 0) continue;
      acc[o] += nx; acc[o + 1] += ny; acc[o + 2] += nz;
    }
  }
  if (weld) {
    const map = new Map<string, number[]>();
    for (let i = 0; i < nv; i++) {
      const q = (v0 + i) * 3;
      const key = `${Math.round(P[q] * 1e4)},${Math.round(P[q + 1] * 1e4)},${Math.round(P[q + 2] * 1e4)}`;
      const l = map.get(key);
      if (l) l.push(i); else map.set(key, [i]);
    }
    for (const l of map.values()) {
      if (l.length < 2) continue;
      let x = 0, y = 0, z = 0;
      for (const i of l) { x += acc[i * 3]; y += acc[i * 3 + 1]; z += acc[i * 3 + 2]; }
      for (const i of l) { acc[i * 3] = x; acc[i * 3 + 1] = y; acc[i * 3 + 2] = z; }
    }
  }
  for (let i = 0; i < nv; i++) {
    let x = acc[i * 3], y = acc[i * 3 + 1], z = acc[i * 3 + 2];
    const l = Math.hypot(x, y, z);
    if (l < 1e-12) { x = 0; y = 1; z = 0; } else { x /= l; y /= l; z /= l; }
    const q = (v0 + i) * 3;
    b.n[q] = x; b.n[q + 1] = y; b.n[q + 2] = z;
  }
}

/**
 * Closed tapered leaf with a 4-point cross-section (edge, top ridge, edge, keel). Used for agave/aloe
 * and rosette succulents. cup > 0 makes a channelled (V) upper surface.
 */
export function thickLeaf(b: MeshBuilder, pts: V3[], halfW: number[], thick: number[], cup: number, color: (t: number) => RGB) {
  const T = tangents(pts);
  const start = b.vcount, i0 = b.idx.length;
  for (let i = 0; i < pts.length; i++) {
    let side = new THREE.Vector3().crossVectors(T[i], UP);
    if (side.lengthSq() < 1e-8) side = anyPerp(T[i]);
    side.normalize();
    const nr = new THREE.Vector3().crossVectors(side, T[i]).normalize();
    if (nr.y < 0) nr.negate();
    const w = halfW[i], th = thick[i];
    const c = color(i / (pts.length - 1));
    const p = pts[i];
    b.vert(p.clone().addScaledVector(side, -w).addScaledVector(nr, cup * w), nr, 0, 0, c);
    b.vert(p.clone().addScaledVector(nr, th * 0.5), nr, 0, 0, c);
    b.vert(p.clone().addScaledVector(side, w).addScaledVector(nr, cup * w), nr, 0, 0, c);
    b.vert(p.clone().addScaledVector(nr, -th * 0.5), nr, 0, 0, mul(c, 0.85));
  }
  for (let i = 0; i < pts.length - 1; i++) {
    const a = start + i * 4, n = a + 4;
    for (let k = 0; k < 4; k++) {
      const k1 = (k + 1) % 4;
      b.quad(a + k, a + k1, n + k1, n + k);
    }
  }
  computeNormals(b, start, i0, false);
}

/** Small low-poly ellipsoid (fruit, berries). */
export function blob(b: MeshBuilder, c: V3, r: V3, color: RGB, segs = 6, rings = 4) {
  gridSurface(
    b,
    segs,
    rings,
    (u, v) => {
      const th = u * Math.PI * 2, ph = v * Math.PI - Math.PI / 2;
      return v3(c.x + Math.cos(ph) * Math.cos(th) * r.x, c.y + Math.sin(ph) * r.y, c.z + Math.cos(ph) * Math.sin(th) * r.z);
    },
    (p) => mul(color, 0.75 + 0.25 * Math.min(1, Math.max(0, (p.y - c.y) / r.y + 0.6))),
  );
}

/** Quadratic bezier points. */
export function bezier(a: V3, ctrl: V3, c: V3, n: number): V3[] {
  const out: V3[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, u = 1 - t;
    out.push(v3(u * u * a.x + 2 * u * t * ctrl.x + t * t * c.x, u * u * a.y + 2 * u * t * ctrl.y + t * t * c.y, u * u * a.z + 2 * u * t * ctrl.z + t * t * c.z));
  }
  return out;
}

/** Random unit vector. */
export function randDir(r: () => number): V3 {
  const z = r() * 2 - 1, a = r() * Math.PI * 2, s = Math.sqrt(1 - z * z);
  return v3(Math.cos(a) * s, z, Math.sin(a) * s);
}

export function dirFromAngles(azimuth: number, fromVertical: number): V3 {
  const s = Math.sin(fromVertical);
  return v3(Math.cos(azimuth) * s, Math.cos(fromVertical), Math.sin(azimuth) * s);
}
