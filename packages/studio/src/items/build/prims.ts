// Shared primitives for the procedural item library: material cache, geometry helpers,
// and the Kit accumulator that merges geometry per material into a handful of meshes.
//
// Conventions: meters, +Y up, origin at the bottom center of the footprint, front faces +Z.
// Nothing here touches the DOM at import time.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { ItemDef } from '../types';
import { Rng } from '../../lib/random';

export type V2 = [number, number];
export type V3 = [number, number, number];
/** Resolves a color slot key to a hex color (user choice, else slot default). */
export type ColorFn = (key: string) => string;
export type Builder = (k: Kit, c: ColorFn, def: ItemDef) => void;

export const PI = Math.PI;
export const TAU = Math.PI * 2;
export const DEG = Math.PI / 180;
export const clamp = (v: number, a: number, b: number): number => Math.min(b, Math.max(a, v));
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/* ------------------------------------------------------------------ */
/* Colors                                                              */
/* ------------------------------------------------------------------ */

const HEX_RE = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;
export function isHex(s: unknown): s is string {
  return typeof s === 'string' && HEX_RE.test(s);
}
const _c1 = new THREE.Color();
const _c2 = new THREE.Color();
const _hsl = { h: 0, s: 0, l: 0 };

/** Scale HSL lightness (sRGB): f < 1 darkens, f > 1 lightens. */
export function shade(hex: string, f: number): string {
  _c1.set(isHex(hex) ? hex : '#888888');
  _c1.getHSL(_hsl, THREE.SRGBColorSpace);
  _c1.setHSL(_hsl.h, _hsl.s, clamp(_hsl.l * f, 0, 1), THREE.SRGBColorSpace);
  return '#' + _c1.getHexString();
}

/** Linear blend of two hex colors (sRGB). */
export function mixHex(a: string, b: string, t: number): string {
  _c1.set(isHex(a) ? a : '#888888');
  _c2.set(isHex(b) ? b : '#888888');
  _c1.lerp(_c2, t);
  return '#' + _c1.getHexString();
}

/* ------------------------------------------------------------------ */
/* Materials                                                           */
/* ------------------------------------------------------------------ */

export interface Mat {
  color: string;
  rough: number;
  metal: number;
  /** Family. 'glow' meshes get their own (uncached) material and mesh.userData.glow = true. */
  kind: string;
  opacity?: number;
  double?: boolean;
}

export const wood = (color: string): Mat => ({ color, rough: 0.8, metal: 0, kind: 'wood' });
export const fabric = (color: string): Mat => ({ color, rough: 0.95, metal: 0, kind: 'fabric' });
/** Single-surface fabric (canopies, sails, slings): double sided. */
export const canvas = (color: string): Mat => ({ color, rough: 0.92, metal: 0, kind: 'canvas', double: true });
export const stainless = (color = '#c4c8cb'): Mat => ({ color, rough: 0.35, metal: 0.9, kind: 'steel' });
export const powder = (color: string): Mat => ({ color, rough: 0.6, metal: 0.3, kind: 'powder' });
export const metal = (color: string, rough = 0.45, metalness = 0.8): Mat => ({ color, rough, metal: metalness, kind: 'metal' });
export const plastic = (color: string, rough = 0.5): Mat => ({ color, rough, metal: 0, kind: 'plastic' });
export const rubber = (color = '#1d1d1d'): Mat => ({ color, rough: 0.9, metal: 0, kind: 'rubber' });
export const stone = (color: string, rough = 0.9): Mat => ({ color, rough, metal: 0, kind: 'stone' });
export const ceramic = (color: string): Mat => ({ color, rough: 0.25, metal: 0, kind: 'ceramic' });
export const clay = (color: string): Mat => ({ color, rough: 0.85, metal: 0, kind: 'clay' });
export const glass = (color = '#b9d3df', opacity = 0.3): Mat => ({ color, rough: 0.05, metal: 0, kind: 'glass', opacity });
export const darkGlass = (color = '#1b2228'): Mat => ({ color, rough: 0.08, metal: 0.3, kind: 'dglass' });
export const carPaint = (color: string): Mat => ({ color, rough: 0.3, metal: 0.45, kind: 'paint' });
export const glow = (color = '#fff1d6'): Mat => ({ color, rough: 0.4, metal: 0, kind: 'glow' });
export const water = (color = '#6f9db5'): Mat => ({ color, rough: 0.05, metal: 0.1, kind: 'water', opacity: 0.82 });
export const soil = (color = '#4a3828'): Mat => ({ color, rough: 1, metal: 0, kind: 'soil' });
export const netMat = (color = '#f0f0f0', opacity = 0.4): Mat => ({ color, rough: 0.9, metal: 0, kind: 'net', opacity, double: true });
export const matte = (color: string): Mat => ({ color, rough: 0.85, metal: 0, kind: 'matte' });
export const skin = (color: string): Mat => ({ color, rough: 0.7, metal: 0, kind: 'skin' });

const MATERIALS = new Map<string, THREE.MeshStandardMaterial>();

function matKey(m: Mat): string {
  return [m.kind, m.color.toLowerCase(), m.rough, m.metal, m.opacity ?? 1, m.double ? 2 : 1].join('|');
}

function makeMaterial(m: Mat, shared: boolean): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(isHex(m.color) ? m.color : '#888888'),
    roughness: m.rough,
    metalness: m.metal,
  });
  if (m.opacity !== undefined && m.opacity < 1) {
    mat.transparent = true;
    mat.opacity = m.opacity;
    if (m.kind === 'glass' || m.kind === 'net') mat.depthWrite = false;
  }
  if (m.double) mat.side = THREE.DoubleSide;
  mat.name = 'item-' + m.kind;
  // Shared materials are reused across items: the engine must not dispose or mutate them.
  mat.userData.shared = shared;
  if (m.kind === 'glow') {
    mat.userData.glow = true;
    mat.userData.glowColor = m.color;
  }
  return mat;
}

/** Cached material for a spec. Glow specs always return a fresh material (engine sets emissive per item). */
export function getMaterial(m: Mat): THREE.MeshStandardMaterial {
  if (m.kind === 'glow') return makeMaterial(m, false);
  const key = matKey(m);
  let mat = MATERIALS.get(key);
  if (!mat) {
    mat = makeMaterial(m, true);
    MATERIALS.set(key, mat);
  }
  return mat;
}

/* ------------------------------------------------------------------ */
/* Geometry helpers (pure; each returns a new BufferGeometry)          */
/* ------------------------------------------------------------------ */

const _m4 = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

export function vec(p: V3): THREE.Vector3 {
  return new THREE.Vector3(p[0], p[1], p[2]);
}

/** Scale, then rotate (Euler XYZ), then translate a geometry in place. */
export function xf(g: THREE.BufferGeometry, pos?: V3, rot?: V3, scale?: V3 | number): THREE.BufferGeometry {
  if (!pos && !rot && scale === undefined) return g;
  _e.set(rot ? rot[0] : 0, rot ? rot[1] : 0, rot ? rot[2] : 0, 'XYZ');
  _q.setFromEuler(_e);
  if (typeof scale === 'number') _s.set(scale, scale, scale);
  else if (scale) _s.set(scale[0], scale[1], scale[2]);
  else _s.set(1, 1, 1);
  _p.set(pos ? pos[0] : 0, pos ? pos[1] : 0, pos ? pos[2] : 0);
  _m4.compose(_p, _q, _s);
  g.applyMatrix4(_m4);
  return g;
}

/** Convert to flat (faceted) normals. */
export function flat(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const n = g.index ? g.toNonIndexed() : g;
  n.computeVertexNormals();
  return n;
}

/**
 * Rounded box centered at the origin. k = arc segments per 45 degrees, mid = flat-zone segments per axis.
 * bulge pushes the top and bottom faces outward (soft cushion crown).
 */
export function roundedBoxGeo(
  w: number,
  h: number,
  d: number,
  r: number,
  k = 2,
  mid: V3 = [2, 1, 2],
  bulge = 0,
): THREE.BufferGeometry {
  r = Math.max(0, Math.min(r, w / 2, h / 2, d / 2));
  if (r < 1e-4) return new THREE.BoxGeometry(w, h, d);
  const nx = 2 * k + mid[0];
  const ny = 2 * k + mid[1];
  const nz = 2 * k + mid[2];
  const g = new THREE.BoxGeometry(1, 1, 1, nx, ny, nz);
  const fx = 0.5 - k / nx;
  const fy = 0.5 - k / ny;
  const fz = 0.5 - k / nz;
  const ex = w / 2 - r;
  const ey = h / 2 - r;
  const ez = d / 2 - r;
  const hw = w / 2;
  const hd = d / 2;
  const pos = g.attributes.position as THREE.BufferAttribute;
  const nor = g.attributes.normal as THREE.BufferAttribute;
  const arc = (p: number, f: number) => (Math.sign(p) * Math.max(0, Math.abs(p) - f)) / (0.5 - f);
  const inner = (p: number, f: number) => (f > 1e-9 ? clamp(p / f, -1, 1) : 0);
  for (let i = 0; i < pos.count; i++) {
    const px = pos.getX(i);
    const py = pos.getY(i);
    const pz = pos.getZ(i);
    let tx = arc(px, fx);
    let ty = arc(py, fy);
    let tz = arc(pz, fz);
    const len = Math.hypot(tx, ty, tz) || 1;
    tx /= len;
    ty /= len;
    tz /= len;
    const X = inner(px, fx) * ex + r * tx;
    let Y = inner(py, fy) * ey + r * ty;
    const Z = inner(pz, fz) * ez + r * tz;
    let nX = tx;
    let nY = ty;
    let nZ = tz;
    if (bulge !== 0) {
      const ux = X / hw;
      const uz = Z / hd;
      const gx = Math.max(0, 1 - ux * ux);
      const gz = Math.max(0, 1 - uz * uz);
      Y += Math.sign(Y) * bulge * gx * gz;
      const ddx = gx > 0 ? bulge * ((-2 * X) / (hw * hw)) * gz : 0;
      const ddz = gz > 0 ? bulge * ((-2 * Z) / (hd * hd)) * gx : 0;
      const ay = Math.abs(ty);
      nX = tx - ay * ddx;
      nZ = tz - ay * ddz;
      const nl = Math.hypot(nX, nY, nZ) || 1;
      nX /= nl;
      nY /= nl;
      nZ /= nl;
    }
    pos.setXYZ(i, X, Y, Z);
    nor.setXYZ(i, nX, nY, nZ);
  }
  return g;
}

/** Cylinder (or cone) whose axis runs from a to b. r at a, rEnd at b. */
export function rodGeo(a: V3, b: V3, r: number, segs = 8, rEnd?: number): THREE.BufferGeometry {
  const A = vec(a);
  const B = vec(b);
  const dir = B.clone().sub(A);
  const len = Math.max(dir.length(), 1e-5);
  const g = new THREE.CylinderGeometry(rEnd ?? r, r, len, segs, 1, false);
  if (dir.lengthSq() < 1e-12) dir.copy(UP);
  _q.setFromUnitVectors(UP, dir.normalize());
  _m4.compose(A.add(B).multiplyScalar(0.5), _q, _s.set(1, 1, 1));
  g.applyMatrix4(_m4);
  return g;
}

/** Box from a to b: w along widthDir (projected), t along the remaining axis. */
export function boardGeo(a: V3, b: V3, w: number, t: number, widthDir: V3 = [1, 0, 0]): THREE.BufferGeometry {
  const A = vec(a);
  const B = vec(b);
  const L = B.clone().sub(A);
  const len = Math.max(L.length(), 1e-5);
  L.normalize();
  const W = vec(widthDir);
  W.sub(L.clone().multiplyScalar(W.dot(L)));
  if (W.lengthSq() < 1e-8) {
    W.set(1, 0, 0).sub(L.clone().multiplyScalar(L.x));
    if (W.lengthSq() < 1e-8) W.set(0, 0, 1).sub(L.clone().multiplyScalar(L.z));
  }
  W.normalize();
  const T = new THREE.Vector3().crossVectors(W, L);
  const g = new THREE.BoxGeometry(w, len, t);
  const m = new THREE.Matrix4().makeBasis(W, L, T);
  m.setPosition(A.add(B).multiplyScalar(0.5));
  g.applyMatrix4(m);
  return g;
}

export function latheGeo(prof: V2[], segs = 24, phiStart = 0, phiLength = TAU): THREE.BufferGeometry {
  return new THREE.LatheGeometry(
    prof.map((p) => new THREE.Vector2(Math.max(0, p[0]), p[1])),
    segs,
    phiStart,
    phiLength,
  );
}

export function tubeGeo(pts: V3[], r: number, tubular = 24, radial = 8, closed = false): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(
    pts.map((p) => vec(p)),
    closed,
    'catmullrom',
    0.5,
  );
  return new THREE.TubeGeometry(curve, tubular, r, radial, closed);
}

/** Tapered rectangular block, bottom at y=0. dzTop shifts the top face along z. Flat normals. */
export function frustumBoxGeo(w0: number, d0: number, w1: number, d1: number, h: number, dzTop = 0): THREE.BufferGeometry {
  const b0: V3 = [-w0 / 2, 0, -d0 / 2];
  const b1: V3 = [w0 / 2, 0, -d0 / 2];
  const b2: V3 = [w0 / 2, 0, d0 / 2];
  const b3: V3 = [-w0 / 2, 0, d0 / 2];
  const t0: V3 = [-w1 / 2, h, -d1 / 2 + dzTop];
  const t1: V3 = [w1 / 2, h, -d1 / 2 + dzTop];
  const t2: V3 = [w1 / 2, h, d1 / 2 + dzTop];
  const t3: V3 = [-w1 / 2, h, d1 / 2 + dzTop];
  const quads: V3[][] = [
    [b0, b1, b2, b3],
    [t0, t3, t2, t1],
    [b3, b2, t2, t3],
    [b1, b0, t0, t1],
    [b2, b1, t1, t2],
    [b0, b3, t3, t0],
  ];
  return quadsGeo(quads);
}

/** Non-indexed geometry from quads (each 4 points, CCW seen from outside). Flat normals. */
export function quadsGeo(quads: V3[][]): THREE.BufferGeometry {
  const pos: number[] = [];
  const uv: number[] = [];
  for (const q of quads) {
    const tris = [0, 1, 2, 0, 2, 3];
    const uvq = [0, 0, 1, 0, 1, 1, 0, 1];
    for (const t of tris) {
      pos.push(q[t][0], q[t][1], q[t][2]);
      uv.push(uvq[t * 2], uvq[t * 2 + 1]);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  return g;
}

/** Indexed parametric grid surface; fn maps (u, v) in [0,1]^2 to a point. Smooth normals. */
export function surfaceGeo(nu: number, nv: number, fn: (u: number, v: number) => V3): THREE.BufferGeometry {
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  for (let j = 0; j <= nv; j++) {
    for (let i = 0; i <= nu; i++) {
      const p = fn(i / nu, j / nv);
      pos.push(p[0], p[1], p[2]);
      uv.push(i / nu, j / nv);
    }
  }
  for (let j = 0; j < nv; j++) {
    for (let i = 0; i < nu; i++) {
      const a = j * (nu + 1) + i;
      const b = a + 1;
      const c = a + nu + 1;
      const d = c + 1;
      idx.push(a, b, c, b, d, c);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/* Shapes ------------------------------------------------------------ */

export function polyShape(pts: V2[]): THREE.Shape {
  const s = new THREE.Shape();
  s.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) s.lineTo(pts[i][0], pts[i][1]);
  s.closePath();
  return s;
}

/** Plan polygon given as (x, z) pairs; use with extrudeUp. */
export function planShape(pts: V2[]): THREE.Shape {
  return polyShape(pts.map((p) => [p[0], -p[1]] as V2));
}

export function roundRectShape(w: number, h: number, r: number, cx = 0, cy = 0): THREE.Shape {
  const s = new THREE.Shape();
  r = Math.max(0, Math.min(r, w / 2 - 1e-4, h / 2 - 1e-4));
  const x0 = cx - w / 2;
  const x1 = cx + w / 2;
  const y0 = cy - h / 2;
  const y1 = cy + h / 2;
  if (r <= 1e-4) {
    s.moveTo(x0, y0);
    s.lineTo(x1, y0);
    s.lineTo(x1, y1);
    s.lineTo(x0, y1);
    s.closePath();
    return s;
  }
  s.moveTo(x0 + r, y0);
  s.lineTo(x1 - r, y0);
  s.absarc(x1 - r, y0 + r, r, -PI / 2, 0, false);
  s.lineTo(x1, y1 - r);
  s.absarc(x1 - r, y1 - r, r, 0, PI / 2, false);
  s.lineTo(x0 + r, y1);
  s.absarc(x0 + r, y1 - r, r, PI / 2, PI, false);
  s.lineTo(x0, y0 + r);
  s.absarc(x0 + r, y0 + r, r, PI, PI * 1.5, false);
  return s;
}

/** Rectangle of width w with an elliptical arch on top; bottom at y0, springing at y0+hRect, crown at +rise. */
export function archShape(w: number, hRect: number, rise: number, y0 = 0, segs = 12): THREE.Shape {
  const s = new THREE.Shape();
  s.moveTo(-w / 2, y0);
  s.lineTo(w / 2, y0);
  s.lineTo(w / 2, y0 + hRect);
  for (let i = 1; i < segs; i++) {
    const a = (i / segs) * PI;
    s.lineTo((Math.cos(a) * w) / 2, y0 + hRect + Math.sin(a) * rise);
  }
  s.lineTo(-w / 2, y0 + hRect);
  s.closePath();
  return s;
}

export function circlePath(r: number, cx: number, cy: number, segs = 12): THREE.Path {
  const p = new THREE.Path();
  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * TAU;
    const x = cx + Math.cos(a) * r;
    const y = cy + Math.sin(a) * r;
    if (i === 0) p.moveTo(x, y);
    else p.lineTo(x, y);
  }
  p.closePath();
  return p;
}

export interface Bevel {
  /** bevel thickness (along extrusion) */
  t: number;
  /** bevel size (in plane); defaults to t */
  s?: number;
  seg?: number;
}

function extrudeRaw(shape: THREE.Shape | THREE.Shape[], depth: number, b?: Bevel, curve = 8): THREE.BufferGeometry {
  return new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(1e-4, depth),
    bevelEnabled: !!b && b.t > 0,
    bevelThickness: b ? b.t : 0,
    bevelSize: b ? (b.s ?? b.t) : 0,
    bevelOffset: 0,
    bevelSegments: b ? (b.seg ?? 2) : 1,
    curveSegments: curve,
    steps: 1,
  });
}

/** Extrude a plan shape (shape x = world x, shape y = world -z) from y=0 up to y=h (bevel included in h). */
export function extrudeUp(shape: THREE.Shape | THREE.Shape[], h: number, b?: Bevel, curve = 8): THREE.BufferGeometry {
  const t = b ? Math.min(b.t, h / 2.2) : 0;
  const bb = b ? { ...b, t } : undefined;
  const g = extrudeRaw(shape, h - 2 * t, bb, curve);
  g.translate(0, 0, t);
  g.rotateX(-PI / 2);
  return g;
}

/** Extrude a side profile (shape x = world z, shape y = world y) across X, centered, total width w. */
export function extrudeSide(shape: THREE.Shape | THREE.Shape[], w: number, b?: Bevel, curve = 8): THREE.BufferGeometry {
  const t = b ? Math.min(b.t, w / 2.2) : 0;
  const bb = b ? { ...b, t } : undefined;
  const g = extrudeRaw(shape, w - 2 * t, bb, curve);
  g.translate(0, 0, -(w - 2 * t) / 2);
  g.rotateY(-PI / 2);
  return g;
}

/** Extrude a front profile (shape x = world x, shape y = world y) along Z, centered, total depth d. */
export function extrudeFront(shape: THREE.Shape | THREE.Shape[], d: number, b?: Bevel, curve = 8): THREE.BufferGeometry {
  const t = b ? Math.min(b.t, d / 2.2) : 0;
  const bb = b ? { ...b, t } : undefined;
  const g = extrudeRaw(shape, d - 2 * t, bb, curve);
  g.translate(0, 0, -(d - 2 * t) / 2);
  return g;
}

/** Rounded-corner slab with beveled edges: exact w x h x d, bottom at y=0. */
export function slabGeo(w: number, d: number, h: number, r: number, bevel = 0.006, curve = 6): THREE.BufferGeometry {
  const b = Math.min(bevel, h / 2.5, w / 4, d / 4);
  const shape = roundRectShape(w - 2 * b, d - 2 * b, Math.max(0, r - b));
  return extrudeUp(shape, h, b > 0 ? { t: b, s: b, seg: 2 } : undefined, curve);
}

/** Offset a simple polygon inward by d (2D, either winding). Works for convex and mildly concave shapes. */
export function offsetPoly(p: V2[], d: number): V2[] {
  let area = 0;
  for (let i = 0; i < p.length; i++) {
    const a = p[i];
    const b = p[(i + 1) % p.length];
    area += a[0] * b[1] - b[0] * a[1];
  }
  const sgn = area > 0 ? 1 : -1;
  const lines = p.map((a, i) => {
    const b = p[(i + 1) % p.length];
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const l = Math.hypot(dx, dy) || 1;
    const nx = (-dy / l) * sgn;
    const ny = (dx / l) * sgn;
    return { x: a[0] + nx * d, y: a[1] + ny * d, dx, dy };
  });
  return lines.map((L1, i) => {
    const L0 = lines[(i - 1 + lines.length) % lines.length];
    const den = L0.dx * L1.dy - L0.dy * L1.dx;
    if (Math.abs(den) < 1e-9) return [L1.x, L1.y] as V2;
    const t = ((L1.x - L0.x) * L1.dy - (L1.y - L0.y) * L1.dx) / den;
    return [L0.x + L0.dx * t, L0.y + L0.dy * t] as V2;
  });
}

/* Points helpers ----------------------------------------------------- */

export function pts(n: number, f: (t: number, i: number) => V3): V3[] {
  const out: V3[] = [];
  for (let i = 0; i <= n; i++) out.push(f(i / n, i));
  return out;
}

export function randUnit(rng: Rng): THREE.Vector3 {
  const z = rng.range(-1, 1);
  const a = rng.range(0, TAU);
  const r = Math.sqrt(Math.max(0, 1 - z * z));
  return new THREE.Vector3(r * Math.cos(a), z, r * Math.sin(a));
}

export interface RockOpts {
  detail?: number;
  /** bump amplitude multiplier */
  lump?: number;
  /** number of planar fracture cuts */
  cuts?: number;
  /** relative height (unit sphere coords, -1..1) below which the base is flattened */
  flatBase?: number;
  /** cut-plane distance range (smaller = more angular) */
  cutMin?: number;
  /** extra flat cut on top (slabs) */
  flatTop?: number;
  smooth?: boolean;
}

/** Seeded irregular rock: displaced icosahedron with fracture planes and a flat base, fit exactly to size [w, d, h]. */
export function rockGeo(seed: string | number, size: V3, o: RockOpts = {}): THREE.BufferGeometry {
  const rng = new Rng(seed);
  let g: THREE.BufferGeometry = new THREE.IcosahedronGeometry(1, o.detail ?? 2);
  const lump = o.lump ?? 1;
  const bumps = Array.from({ length: 8 }, () => ({
    d: randUnit(rng),
    a: rng.range(-0.1, 0.16) * lump,
    w: rng.range(0.25, 0.8),
  }));
  const cutMin = o.cutMin ?? 0.74;
  const cuts = Array.from({ length: o.cuts ?? 5 }, () => {
    const n = randUnit(rng);
    n.y = n.y * 0.5 + 0.15;
    n.normalize();
    return { n, c: rng.range(cutMin, Math.min(0.97, cutMin + 0.18)) };
  });
  const fb = o.flatBase ?? -0.4;
  const v = new THREE.Vector3();
  const pos = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).normalize();
    let r = 1;
    for (const b of bumps) r += b.a * Math.exp(-(1 - v.dot(b.d)) / (b.w * 0.35));
    for (const cu of cuts) {
      const dn = v.dot(cu.n);
      if (dn > 1e-3) r = Math.min(r, cu.c / dn);
    }
    v.multiplyScalar(r);
    if (v.y < fb) v.y = fb + (v.y - fb) * 0.06;
    if (o.flatTop !== undefined && v.y > o.flatTop) v.y = o.flatTop + (v.y - o.flatTop) * 0.08;
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  if (o.smooth) {
    g.deleteAttribute('normal');
    g.deleteAttribute('uv');
    // weld by position then compute smooth normals
    const welded = weld(g);
    welded.computeVertexNormals();
    g = welded;
  } else {
    g.computeVertexNormals();
  }
  fitGeo(g, size);
  return g;
}

/** Translate + scale a geometry so its bounding box is exactly [w, d, h] with bottom-center at the origin. */
export function fitGeo(g: THREE.BufferGeometry, size: V3): THREE.BufferGeometry {
  g.computeBoundingBox();
  const bb = g.boundingBox as THREE.Box3;
  g.translate(-(bb.min.x + bb.max.x) / 2, -bb.min.y, -(bb.min.z + bb.max.z) / 2);
  const sx = size[0] / Math.max(1e-6, bb.max.x - bb.min.x);
  const sy = size[2] / Math.max(1e-6, bb.max.y - bb.min.y);
  const sz = size[1] / Math.max(1e-6, bb.max.z - bb.min.z);
  g.scale(sx, sy, sz);
  g.computeBoundingBox();
  return g;
}

/** Merge duplicate positions into an indexed geometry (position only + zero uv). */
function weld(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const pos = g.attributes.position as THREE.BufferAttribute;
  const map = new Map<string, number>();
  const out: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const key = `${Math.round(x * 1e4)},${Math.round(y * 1e4)},${Math.round(z * 1e4)}`;
    let id = map.get(key);
    if (id === undefined) {
      id = out.length / 3;
      map.set(key, id);
      out.push(x, y, z);
    }
    idx.push(id);
  }
  const n = new THREE.BufferGeometry();
  n.setAttribute('position', new THREE.Float32BufferAttribute(out, 3));
  n.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((out.length / 3) * 2), 2));
  n.setIndex(idx);
  return n;
}

/* ------------------------------------------------------------------ */
/* Kit: geometry accumulator                                           */
/* ------------------------------------------------------------------ */

interface Bucket {
  mat: Mat;
  geos: THREE.BufferGeometry[];
}

function prep(g: THREE.BufferGeometry): THREE.BufferGeometry {
  for (const name of Object.keys(g.attributes)) {
    if (name !== 'position' && name !== 'normal' && name !== 'uv') g.deleteAttribute(name);
  }
  const n = g.attributes.position.count;
  if (!g.attributes.normal) g.computeVertexNormals();
  if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(n * 2), 2));
  if (!g.index) {
    const idx = n > 65535 ? new Uint32Array(n) : new Uint16Array(n);
    for (let i = 0; i < n; i++) idx[i] = i;
    g.setIndex(new THREE.BufferAttribute(idx, 1));
  }
  g.morphAttributes = {};
  g.clearGroups();
  return g;
}

export class Kit {
  private buckets = new Map<string, Bucket>();
  private stack: THREE.Matrix4[] = [];
  /** When true, build() shifts everything so the bbox is centered in x/z with min y = 0. */
  recenter = false;

  /** Add a geometry (already positioned) with a material. */
  add(m: Mat, g: THREE.BufferGeometry): void {
    if (this.stack.length) g.applyMatrix4(this.stack[this.stack.length - 1]);
    const key = m.kind === 'glow' ? 'glow|' + m.color : matKey(m);
    let b = this.buckets.get(key);
    if (!b) {
      b = { mat: m, geos: [] };
      this.buckets.set(key, b);
    }
    b.geos.push(g);
  }

  /** Run fn with an extra transform (translate + yaw [+ uniform scale]) applied to everything it adds. */
  group(pos: V3, rotY: number, fn: () => void, scale = 1): void {
    const m = new THREE.Matrix4().compose(
      vec(pos),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(0, rotY, 0)),
      new THREE.Vector3(scale, scale, scale),
    );
    const parent = this.stack[this.stack.length - 1];
    if (parent) m.premultiply(parent);
    this.stack.push(m);
    try {
      fn();
    } finally {
      this.stack.pop();
    }
  }

  geo(m: Mat, g: THREE.BufferGeometry, pos?: V3, rot?: V3, scale?: V3 | number): void {
    this.add(m, xf(g, pos, rot, scale));
  }
  /** Box centered at pos. */
  box(m: Mat, s: V3, pos: V3, rot?: V3): void {
    this.add(m, xf(new THREE.BoxGeometry(s[0], s[1], s[2]), pos, rot));
  }
  /** Box whose bottom sits at pos[1]. */
  blk(m: Mat, s: V3, pos: V3, rot?: V3): void {
    this.box(m, s, [pos[0], pos[1] + s[1] / 2, pos[2]], rot);
  }
  /** Rounded box centered at pos (k=1: chamfer-like, k=2: smooth). */
  rbox(m: Mat, s: V3, r: number, pos: V3, rot?: V3, k = 1): void {
    this.add(m, xf(roundedBoxGeo(s[0], s[1], s[2], r, k, [1, 1, 1]), pos, rot));
  }
  /** Rounded box whose bottom sits at pos[1]. */
  rblk(m: Mat, s: V3, r: number, pos: V3, rot?: V3, k = 1): void {
    this.rbox(m, s, r, [pos[0], pos[1] + s[1] / 2, pos[2]], rot, k);
  }
  /** Soft cushion (rounded box with a crowned top), centered at pos. */
  cushion(m: Mat, s: V3, pos: V3, rot?: V3, r?: number, bulge?: number): void {
    const rr = r ?? Math.min(0.045, s[1] * 0.42, s[0] * 0.3, s[2] * 0.3);
    const bb = bulge ?? Math.min(0.018, s[1] * 0.12);
    this.add(m, xf(roundedBoxGeo(s[0], s[1], s[2], rr, 2, [2, 1, 2], bb), pos, rot));
  }
  /** Cylinder centered at pos (axis Y before rotation). */
  cyl(m: Mat, r: number, h: number, pos: V3, segs = 16, rot?: V3): void {
    this.add(m, xf(new THREE.CylinderGeometry(r, r, h, segs), pos, rot));
  }
  /** Truncated cone centered at pos. */
  cone(m: Mat, rTop: number, rBot: number, h: number, pos: V3, segs = 16, rot?: V3, open = false): void {
    this.add(m, xf(new THREE.CylinderGeometry(rTop, rBot, h, segs, 1, open), pos, rot));
  }
  /** Vertical cylinder from y0 to y1 at (x, z). */
  post(m: Mat, r: number, y0: number, y1: number, x: number, z: number, segs = 12): void {
    this.cyl(m, r, y1 - y0, [x, (y0 + y1) / 2, z], segs);
  }
  /** Square post from y0 to y1 at (x, z). */
  sq(m: Mat, s: number, y0: number, y1: number, x: number, z: number): void {
    this.box(m, [s, y1 - y0, s], [x, (y0 + y1) / 2, z]);
  }
  rod(m: Mat, r: number, a: V3, b: V3, segs = 8, rEnd?: number): void {
    this.add(m, rodGeo(a, b, r, segs, rEnd));
  }
  /** Polyline of rods with ball joints. */
  rods(m: Mat, r: number, path: V3[], segs = 8, joints = true): void {
    for (let i = 0; i < path.length - 1; i++) this.rod(m, r, path[i], path[i + 1], segs);
    if (joints) for (let i = 1; i < path.length - 1; i++) this.sphere(m, r, path[i], Math.max(6, segs));
  }
  sphere(m: Mat, r: number, pos: V3, segs = 12, scale?: V3, rot?: V3): void {
    const g = new THREE.SphereGeometry(r, segs, Math.max(4, Math.round(segs * 0.66)));
    this.add(m, xf(g, pos, rot, scale));
  }
  lathe(m: Mat, prof: V2[], pos: V3 = [0, 0, 0], segs = 24, rot?: V3, phiStart = 0, phiLength = TAU): void {
    this.add(m, xf(latheGeo(prof, segs, phiStart, phiLength), pos, rot));
  }
  /** Torus (ring in the XY plane before rotation). */
  torus(m: Mat, R: number, r: number, pos: V3, rot?: V3, radial = 8, tubular = 24, arc = TAU): void {
    this.add(m, xf(new THREE.TorusGeometry(R, r, radial, tubular, arc), pos, rot));
  }
  /** Horizontal ring at height y. */
  ring(m: Mat, R: number, r: number, y: number, x = 0, z = 0, tubular = 24, radial = 6): void {
    this.torus(m, R, r, [x, y, z], [PI / 2, 0, 0], radial, tubular);
  }
  tube(m: Mat, path: V3[], r: number, tubular = 24, radial = 8, closed = false): void {
    this.add(m, tubeGeo(path, r, tubular, radial, closed));
  }
  board(m: Mat, a: V3, b: V3, w: number, t: number, widthDir: V3 = [1, 0, 0]): void {
    this.add(m, boardGeo(a, b, w, t, widthDir));
  }
  /** Rounded slab (plan rounded corners + edge bevel), bottom at pos[1]. */
  slab(m: Mat, w: number, d: number, h: number, r: number, pos: V3, rotY = 0, bevel = 0.006): void {
    this.add(m, xf(slabGeo(w, d, h, r, bevel), pos, [0, rotY, 0]));
  }

  /** Merge per material into meshes. */
  build(id: string): THREE.Group {
    const group = new THREE.Group();
    group.name = id;
    const all: THREE.BufferGeometry[] = [];
    for (const b of this.buckets.values()) all.push(...b.geos);
    if (this.recenter && all.length) {
      const box = new THREE.Box3();
      const tmp = new THREE.Box3();
      for (const g of all) {
        g.computeBoundingBox();
        if (g.boundingBox) box.union(tmp.copy(g.boundingBox));
      }
      const dx = -(box.min.x + box.max.x) / 2;
      const dy = -box.min.y;
      const dz = -(box.min.z + box.max.z) / 2;
      for (const g of all) g.translate(dx, dy, dz);
    }
    for (const b of this.buckets.values()) {
      const geos = b.geos.map(prep);
      let merged: THREE.BufferGeometry | null = geos.length === 1 ? geos[0] : null;
      if (!merged) {
        try {
          merged = mergeGeometries(geos, false);
        } catch {
          merged = null;
        }
      }
      const material = getMaterial(b.mat);
      if (!merged) {
        for (const g of geos) group.add(makeMesh(g, material, b.mat));
        continue;
      }
      if (geos.length > 1) for (const g of geos) g.dispose();
      merged.computeBoundingBox();
      merged.computeBoundingSphere();
      group.add(makeMesh(merged, material, b.mat));
    }
    group.userData.itemId = id;
    return group;
  }
}

function makeMesh(g: THREE.BufferGeometry, material: THREE.Material, m: Mat): THREE.Mesh {
  const mesh = new THREE.Mesh(g, material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.name = m.kind;
  if (m.kind === 'glow') mesh.userData.glow = true;
  return mesh;
}

/* ------------------------------------------------------------------ */
/* Shared furniture parts                                              */
/* ------------------------------------------------------------------ */

/** Four square legs from y0 to y1 inset from a w x d rectangle. */
export function legs4(k: Kit, m: Mat, w: number, d: number, y0: number, y1: number, s: number, inset = 0, round = false): void {
  const x = w / 2 - inset - s / 2;
  const z = d / 2 - inset - s / 2;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      if (round) k.post(m, s / 2, y0, y1, sx * x, sz * z, 10);
      else k.sq(m, s, y0, y1, sx * x, sz * z);
    }
  }
}

/** Rectangle of rails (apron) at height y with outer size w x d. */
export function apron(k: Kit, m: Mat, w: number, d: number, y: number, h: number, t: number): void {
  k.box(m, [w, h, t], [0, y, d / 2 - t / 2]);
  k.box(m, [w, h, t], [0, y, -d / 2 + t / 2]);
  k.box(m, [t, h, d - 2 * t], [w / 2 - t / 2, y, 0]);
  k.box(m, [t, h, d - 2 * t], [-w / 2 + t / 2, y, 0]);
}

/** Simple placeholder for unknown ids: a translucent box of def.size, labeled when a DOM is present. */
export function placeholder(def: ItemDef): THREE.Group {
  const sz = Array.isArray(def.size) ? def.size : [1, 1, 1];
  const ok = (v: unknown) => (typeof v === 'number' && isFinite(v) && v > 0.001 ? v : 1);
  const w = ok(sz[0]);
  const d = ok(sz[1]);
  const h = ok(sz[2]);
  const k = new Kit();
  k.box(plastic('#b8bcc4', 0.7), [w, h, d], [0, h / 2, 0]);
  const g = k.build(def.id);
  g.userData.placeholder = true;
  g.userData.label = def.name;
  if (typeof document !== 'undefined') {
    try {
      const cv = document.createElement('canvas');
      cv.width = 512;
      cv.height = 128;
      const ctx = cv.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, 512, 128);
        ctx.fillStyle = '#333333';
        ctx.font = 'bold 44px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(def.name || def.id).slice(0, 22), 256, 64);
        const tex = new THREE.CanvasTexture(cv);
        tex.colorSpace = THREE.SRGBColorSpace;
        const lm = new THREE.MeshBasicMaterial({ map: tex, transparent: true });
        const lw = Math.min(w * 0.9, d * 3.6, h * 3.6);
        const lh = lw / 4;
        const front = new THREE.Mesh(new THREE.PlaneGeometry(lw, lh), lm);
        front.position.set(0, h / 2, d / 2 + 0.002);
        const top = new THREE.Mesh(new THREE.PlaneGeometry(Math.min(w * 0.9, d * 3.6), Math.min(w * 0.9, d * 3.6) / 4), lm);
        top.rotation.x = -PI / 2;
        top.position.set(0, h + 0.002, 0);
        for (const mm of [front, top]) {
          mm.castShadow = true;
          mm.receiveShadow = true;
          g.add(mm);
        }
      }
    } catch {
      /* label is optional */
    }
  }
  return g;
}
