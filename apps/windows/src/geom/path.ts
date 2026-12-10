// 2D path math. Paths are arrays of {x, y, b?} where b is the DXF bulge of the segment starting at
// that point: sweep = 4*atan(b); b > 0 sweeps counter-clockwise (the arc bulges to the RIGHT of the
// direction of travel), b < 0 sweeps clockwise.
import type { PathPoint, Vec2 } from '../model/types';

export const EPS = 1e-9;

export function v(x: number, y: number): Vec2 {
  return { x, y };
}
export function add(a: Vec2, b: Vec2): Vec2 {
  return { x: a.x + b.x, y: a.y + b.y };
}
export function sub(a: Vec2, b: Vec2): Vec2 {
  return { x: a.x - b.x, y: a.y - b.y };
}
export function mul(a: Vec2, s: number): Vec2 {
  return { x: a.x * s, y: a.y * s };
}
export function dot(a: Vec2, b: Vec2): number {
  return a.x * b.x + a.y * b.y;
}
export function cross(a: Vec2, b: Vec2): number {
  return a.x * b.y - a.y * b.x;
}
export function len(a: Vec2): number {
  return Math.hypot(a.x, a.y);
}
export function dist(a: Vec2, b: Vec2): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}
export function norm(a: Vec2): Vec2 {
  const l = Math.hypot(a.x, a.y) || 1;
  return { x: a.x / l, y: a.y / l };
}
export function perpL(a: Vec2): Vec2 {
  return { x: -a.y, y: a.x };
}
export function lerp(a: Vec2, b: Vec2, t: number): Vec2 {
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}
export function rotate(p: Vec2, ang: number, c: Vec2 = { x: 0, y: 0 }): Vec2 {
  const s = Math.sin(ang),
    co = Math.cos(ang);
  const dx = p.x - c.x,
    dy = p.y - c.y;
  return { x: c.x + dx * co - dy * s, y: c.y + dx * s + dy * co };
}
export function angleOf(a: Vec2): number {
  return Math.atan2(a.y, a.x);
}

export interface ArcInfo {
  center: Vec2;
  r: number;
  a0: number;
  sweep: number;
}

/** Arc parameters for the segment p0->p1 with bulge b (null for straight segments). */
export function arcInfo(p0: Vec2, p1: Vec2, b: number | undefined): ArcInfo | null {
  if (!b || Math.abs(b) < 1e-6) return null;
  const dx = p1.x - p0.x,
    dy = p1.y - p0.y;
  const c = Math.hypot(dx, dy);
  if (c < EPS) return null;
  const ux = dx / c,
    uy = dy / c;
  const nLx = -uy,
    nLy = ux;
  const h = (b * c) / 2;
  const mx = (p0.x + p1.x) / 2,
    my = (p0.y + p1.y) / 2;
  const amx = mx - nLx * h,
    amy = my - nLy * h;
  const r = (c * (1 + b * b)) / (4 * Math.abs(b));
  const s = Math.sign(b);
  const center = { x: amx + nLx * s * r, y: amy + nLy * s * r };
  const a0 = Math.atan2(p0.y - center.y, p0.x - center.x);
  const sweep = 4 * Math.atan(b);
  return { center, r, a0, sweep };
}

/** Bulge for an arc from p0 to p1 passing through (or near) point m. */
export function bulgeThrough(p0: Vec2, p1: Vec2, m: Vec2): number {
  const c = dist(p0, p1);
  if (c < EPS) return 0;
  const d = sub(p1, p0);
  const nL = perpL(norm(d));
  const mid = lerp(p0, p1, 0.5);
  // signed sagitta: positive when m is to the right of travel
  const h = -dot(sub(m, mid), nL);
  const b = (2 * h) / c;
  return Math.max(-8, Math.min(8, b));
}

/** Point on the segment at parameter t in [0,1] (arc-aware). */
export function segPoint(p0: Vec2, p1: Vec2, b: number | undefined, t: number): Vec2 {
  const arc = arcInfo(p0, p1, b);
  if (!arc) return lerp(p0, p1, t);
  const a = arc.a0 + arc.sweep * t;
  return { x: arc.center.x + arc.r * Math.cos(a), y: arc.center.y + arc.r * Math.sin(a) };
}

/** Tangent direction (unit) of the segment at parameter t. */
export function segTangent(p0: Vec2, p1: Vec2, b: number | undefined, t: number): Vec2 {
  const arc = arcInfo(p0, p1, b);
  if (!arc) return norm(sub(p1, p0));
  const a = arc.a0 + arc.sweep * t;
  const s = Math.sign(arc.sweep);
  return { x: -Math.sin(a) * s, y: Math.cos(a) * s };
}

export function segLength(p0: Vec2, p1: Vec2, b: number | undefined): number {
  const arc = arcInfo(p0, p1, b);
  if (!arc) return dist(p0, p1);
  return arc.r * Math.abs(arc.sweep);
}

/** Midpoint on the segment (arc-aware). */
export function segMid(p0: Vec2, p1: Vec2, b: number | undefined): Vec2 {
  return segPoint(p0, p1, b, 0.5);
}

export function segCount(points: PathPoint[], closed: boolean): number {
  return closed ? points.length : Math.max(0, points.length - 1);
}

export function segAt(points: PathPoint[], i: number): [PathPoint, PathPoint] {
  return [points[i], points[(i + 1) % points.length]];
}

/**
 * Convert a path into a polyline. Arcs are split into steps of at most `maxAngle` radians.
 * The first point is not repeated at the end for closed paths.
 */
export function tessellate(points: PathPoint[], closed: boolean, maxAngle = Math.PI / 24): Vec2[] {
  const out: Vec2[] = [];
  const n = points.length;
  if (n === 0) return out;
  const segs = segCount(points, closed);
  out.push({ x: points[0].x, y: points[0].y });
  for (let i = 0; i < segs; i++) {
    const p0 = points[i],
      p1 = points[(i + 1) % n];
    const arc = arcInfo(p0, p1, p0.b);
    if (arc) {
      const steps = Math.max(2, Math.ceil(Math.abs(arc.sweep) / maxAngle));
      for (let k = 1; k <= steps; k++) {
        const a = arc.a0 + (arc.sweep * k) / steps;
        out.push({ x: arc.center.x + arc.r * Math.cos(a), y: arc.center.y + arc.r * Math.sin(a) });
      }
    } else out.push({ x: p1.x, y: p1.y });
  }
  if (closed && out.length > 1) {
    const f = out[0],
      l = out[out.length - 1];
    if (Math.abs(f.x - l.x) < 1e-7 && Math.abs(f.y - l.y) < 1e-7) out.pop();
  }
  return dedupe(out);
}

/** Like tessellate but also returns, for each output vertex, the index of the source segment. */
export function tessellateWithSeg(points: PathPoint[], closed: boolean, maxAngle = Math.PI / 24): { pts: Vec2[]; seg: number[] } {
  const pts: Vec2[] = [];
  const seg: number[] = [];
  const n = points.length;
  const segs = segCount(points, closed);
  if (n === 0) return { pts, seg };
  for (let i = 0; i < segs; i++) {
    const p0 = points[i],
      p1 = points[(i + 1) % n];
    pts.push({ x: p0.x, y: p0.y });
    seg.push(i);
    const arc = arcInfo(p0, p1, p0.b);
    if (arc) {
      const steps = Math.max(2, Math.ceil(Math.abs(arc.sweep) / maxAngle));
      for (let k = 1; k < steps; k++) {
        const a = arc.a0 + (arc.sweep * k) / steps;
        pts.push({ x: arc.center.x + arc.r * Math.cos(a), y: arc.center.y + arc.r * Math.sin(a) });
        seg.push(i);
      }
    }
  }
  if (!closed) {
    pts.push({ x: points[n - 1].x, y: points[n - 1].y });
    seg.push(segs - 1);
  }
  return { pts, seg };
}

export function dedupe(pts: Vec2[], eps = 1e-6): Vec2[] {
  const out: Vec2[] = [];
  for (const p of pts) {
    const l = out[out.length - 1];
    if (!l || Math.abs(l.x - p.x) > eps || Math.abs(l.y - p.y) > eps) out.push(p);
  }
  return out;
}

/** Signed polygon area (CCW positive) of a polyline. */
export function polyArea(pts: Vec2[]): number {
  let a = 0;
  for (let i = 0, n = pts.length; i < n; i++) {
    const p = pts[i],
      q = pts[(i + 1) % n];
    a += p.x * q.y - q.x * p.y;
  }
  return a / 2;
}

/** Exact signed area of a closed path including circular segments. */
export function pathSignedArea(points: PathPoint[]): number {
  let a = 0;
  const n = points.length;
  for (let i = 0; i < n; i++) {
    const p = points[i],
      q = points[(i + 1) % n];
    a += (p.x * q.y - q.x * p.y) / 2;
    const arc = arcInfo(p, q, p.b);
    if (arc) {
      const th = Math.abs(arc.sweep);
      a += Math.sign(arc.sweep) * ((arc.r * arc.r) / 2) * (th - Math.sin(th));
    }
  }
  return a;
}

export function pathArea(points: PathPoint[], holes: PathPoint[][] = []): number {
  let a = Math.abs(pathSignedArea(points));
  for (const h of holes) a -= Math.abs(pathSignedArea(h));
  return Math.max(0, a);
}

export function pathLength(points: PathPoint[], closed: boolean): number {
  let l = 0;
  const segs = segCount(points, closed);
  for (let i = 0; i < segs; i++) {
    const [p, q] = segAt(points, i);
    l += segLength(p, q, p.b);
  }
  return l;
}

export function centroid(pts: Vec2[]): Vec2 {
  const a = polyArea(pts);
  if (Math.abs(a) < 1e-9) {
    let x = 0,
      y = 0;
    for (const p of pts) {
      x += p.x;
      y += p.y;
    }
    return { x: x / (pts.length || 1), y: y / (pts.length || 1) };
  }
  let cx = 0,
    cy = 0;
  for (let i = 0, n = pts.length; i < n; i++) {
    const p = pts[i],
      q = pts[(i + 1) % n];
    const f = p.x * q.y - q.x * p.y;
    cx += (p.x + q.x) * f;
    cy += (p.y + q.y) * f;
  }
  return { x: cx / (6 * a), y: cy / (6 * a) };
}

export function pathCentroid(points: PathPoint[], closed = true): Vec2 {
  const pts = tessellate(points, closed);
  if (!closed) {
    let x = 0,
      y = 0;
    for (const p of pts) {
      x += p.x;
      y += p.y;
    }
    return { x: x / pts.length, y: y / pts.length };
  }
  return centroid(pts);
}

export interface Bounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}
export function boundsOf(pts: Vec2[]): Bounds {
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  for (const p of pts) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  return { minX, minY, maxX, maxY };
}
export function boundsUnion(a: Bounds, b: Bounds): Bounds {
  return { minX: Math.min(a.minX, b.minX), minY: Math.min(a.minY, b.minY), maxX: Math.max(a.maxX, b.maxX), maxY: Math.max(a.maxY, b.maxY) };
}
export function boundsContains(b: Bounds, p: Vec2, pad = 0): boolean {
  return p.x >= b.minX - pad && p.x <= b.maxX + pad && p.y >= b.minY - pad && p.y <= b.maxY + pad;
}

export function pointInPolygon(p: Vec2, poly: Vec2[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i],
      b = poly[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y + 1e-300) + a.x) inside = !inside;
  }
  return inside;
}

export function pointInShape(p: Vec2, outer: Vec2[], holes: Vec2[][] = []): boolean {
  if (!pointInPolygon(p, outer)) return false;
  for (const h of holes) if (pointInPolygon(p, h)) return false;
  return true;
}

export function closestOnSegment(p: Vec2, a: Vec2, b: Vec2): { point: Vec2; t: number; d: number } {
  const abx = b.x - a.x,
    aby = b.y - a.y;
  const l2 = abx * abx + aby * aby;
  let t = l2 > 0 ? ((p.x - a.x) * abx + (p.y - a.y) * aby) / l2 : 0;
  t = Math.max(0, Math.min(1, t));
  const point = { x: a.x + abx * t, y: a.y + aby * t };
  return { point, t, d: Math.hypot(p.x - point.x, p.y - point.y) };
}

export function distToPolyline(p: Vec2, pts: Vec2[], closed: boolean): number {
  let best = Infinity;
  const n = pts.length;
  const segs = closed ? n : n - 1;
  for (let i = 0; i < segs; i++) {
    const r = closestOnSegment(p, pts[i], pts[(i + 1) % n]);
    if (r.d < best) best = r.d;
  }
  return best;
}

/** Closest point on a (possibly arc) path: returns segment index and parameter. */
export function closestOnPath(p: Vec2, points: PathPoint[], closed: boolean): { point: Vec2; seg: number; t: number; d: number } {
  let best = { point: { x: 0, y: 0 }, seg: -1, t: 0, d: Infinity };
  const segs = segCount(points, closed);
  for (let i = 0; i < segs; i++) {
    const [p0, p1] = segAt(points, i);
    const arc = arcInfo(p0, p1, p0.b);
    if (!arc) {
      const r = closestOnSegment(p, p0, p1);
      if (r.d < best.d) best = { point: r.point, seg: i, t: r.t, d: r.d };
    } else {
      const steps = Math.max(8, Math.ceil(Math.abs(arc.sweep) / (Math.PI / 64)));
      let prev = segPoint(p0, p1, p0.b, 0);
      for (let k = 1; k <= steps; k++) {
        const cur = segPoint(p0, p1, p0.b, k / steps);
        const r = closestOnSegment(p, prev, cur);
        if (r.d < best.d) best = { point: r.point, seg: i, t: (k - 1 + r.t) / steps, d: r.d };
        prev = cur;
      }
    }
  }
  return best;
}

/** Point and tangent at a distance along the path. */
export function pointAtDistance(points: PathPoint[], closed: boolean, d: number): { point: Vec2; tangent: Vec2; seg: number } {
  const segs = segCount(points, closed);
  let acc = 0;
  for (let i = 0; i < segs; i++) {
    const [p0, p1] = segAt(points, i);
    const l = segLength(p0, p1, p0.b);
    if (d <= acc + l || i === segs - 1) {
      const t = l > 0 ? Math.max(0, Math.min(1, (d - acc) / l)) : 0;
      return { point: segPoint(p0, p1, p0.b, t), tangent: segTangent(p0, p1, p0.b, t), seg: i };
    }
    acc += l;
  }
  return { point: { x: points[0]?.x ?? 0, y: points[0]?.y ?? 0 }, tangent: { x: 1, y: 0 }, seg: 0 };
}

/** Distance along the path of the closest point to p. */
export function distanceAlong(points: PathPoint[], closed: boolean, p: Vec2): number {
  const c = closestOnPath(p, points, closed);
  let acc = 0;
  for (let i = 0; i < c.seg; i++) {
    const [p0, p1] = segAt(points, i);
    acc += segLength(p0, p1, p0.b);
  }
  const [p0, p1] = segAt(points, c.seg);
  return acc + segLength(p0, p1, p0.b) * c.t;
}

export function isCCW(pts: Vec2[]): boolean {
  return polyArea(pts) > 0;
}

/** Reverse a path keeping bulges attached to the right segments. */
export function reversePath(points: PathPoint[], closed: boolean): PathPoint[] {
  const n = points.length;
  if (n === 0) return [];
  const out: PathPoint[] = [];
  if (closed) {
    for (let i = n - 1; i >= 0; i--) {
      const prev = points[(i - 1 + n) % n];
      out.push({ x: points[i].x, y: points[i].y, b: prev.b ? -prev.b : undefined });
    }
  } else {
    for (let i = n - 1; i >= 0; i--) {
      const prev = i > 0 ? points[i - 1] : undefined;
      out.push({ x: points[i].x, y: points[i].y, b: prev?.b ? -prev.b : undefined });
    }
  }
  return out;
}

export function ensureCCWPath(points: PathPoint[]): PathPoint[] {
  return pathSignedArea(points) < 0 ? reversePath(points, true) : points;
}

export function transformPath(points: PathPoint[], fn: (p: Vec2) => Vec2, mirror = false): PathPoint[] {
  return points.map((p) => {
    const q = fn(p);
    return { x: q.x, y: q.y, b: p.b ? (mirror ? -p.b : p.b) : undefined };
  });
}

export function rectPath(x0: number, y0: number, x1: number, y1: number): PathPoint[] {
  const ax = Math.min(x0, x1),
    bx = Math.max(x0, x1),
    ay = Math.min(y0, y1),
    by = Math.max(y0, y1);
  return [
    { x: ax, y: ay },
    { x: bx, y: ay },
    { x: bx, y: by },
    { x: ax, y: by },
  ];
}

/** Circle as 4 arc segments (bulge = tan(90°/4)). */
export function circlePath(cx: number, cy: number, r: number): PathPoint[] {
  const b = Math.tan(Math.PI / 8);
  return [
    { x: cx + r, y: cy, b },
    { x: cx, y: cy + r, b },
    { x: cx - r, y: cy, b },
    { x: cx, y: cy - r, b },
  ];
}

export function ellipsePath(cx: number, cy: number, rx: number, ry: number, n = 32): PathPoint[] {
  const out: PathPoint[] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    out.push({ x: cx + rx * Math.cos(a), y: cy + ry * Math.sin(a) });
  }
  return out;
}

export function regularPolygonPath(cx: number, cy: number, r: number, sides: number, rot = 0): PathPoint[] {
  const out: PathPoint[] = [];
  for (let i = 0; i < sides; i++) {
    const a = rot + (i / sides) * Math.PI * 2;
    out.push({ x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) });
  }
  return out;
}

/** Catmull-Rom smoothing of control points into a dense polyline (used by the curve tool). */
export function catmullRom(ctrl: Vec2[], closed: boolean, samplesPerSeg = 8): PathPoint[] {
  const n = ctrl.length;
  if (n < 3) return ctrl.map((p) => ({ x: p.x, y: p.y }));
  const out: PathPoint[] = [];
  const get = (i: number) => {
    if (closed) return ctrl[((i % n) + n) % n];
    return ctrl[Math.max(0, Math.min(n - 1, i))];
  };
  const segs = closed ? n : n - 1;
  for (let i = 0; i < segs; i++) {
    const p0 = get(i - 1),
      p1 = get(i),
      p2 = get(i + 1),
      p3 = get(i + 2);
    for (let k = 0; k < samplesPerSeg; k++) {
      const t = k / samplesPerSeg;
      const t2 = t * t,
        t3 = t2 * t;
      const x = 0.5 * (2 * p1.x + (-p0.x + p2.x) * t + (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 + (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3);
      const y = 0.5 * (2 * p1.y + (-p0.y + p2.y) * t + (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 + (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3);
      out.push({ x, y });
    }
  }
  if (!closed) out.push({ x: ctrl[n - 1].x, y: ctrl[n - 1].y });
  return out;
}

/** Simplify a polyline (Ramer–Douglas–Peucker). */
export function simplify(pts: Vec2[], tol: number): Vec2[] {
  if (pts.length < 3) return pts.slice();
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack: [number, number][] = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    let maxD = 0,
      idx = -1;
    for (let i = a + 1; i < b; i++) {
      const d = closestOnSegment(pts[i], pts[a], pts[b]).d;
      if (d > maxD) {
        maxD = d;
        idx = i;
      }
    }
    if (maxD > tol && idx > 0) {
      keep[idx] = 1;
      stack.push([a, idx], [idx, b]);
    }
  }
  return pts.filter((_, i) => keep[i]);
}

/** Intersection of segments ab and cd. */
export function segIntersect(a: Vec2, b: Vec2, c: Vec2, d: Vec2): { p: Vec2; t: number; u: number } | null {
  const r = sub(b, a),
    s = sub(d, c);
  const den = cross(r, s);
  if (Math.abs(den) < 1e-12) return null;
  const t = cross(sub(c, a), s) / den;
  const u = cross(sub(c, a), r) / den;
  if (t < 0 || t > 1 || u < 0 || u > 1) return null;
  return { p: add(a, mul(r, t)), t, u };
}

/** Intersections of an infinite line (through p with direction d) with a polygon, as parameters along d. */
export function lineCrossings(p: Vec2, d: Vec2, poly: Vec2[]): number[] {
  const out: number[] = [];
  const n = poly.length;
  for (let i = 0; i < n; i++) {
    const a = poly[i],
      b = poly[(i + 1) % n];
    const s = sub(b, a);
    const den = cross(d, s);
    if (Math.abs(den) < 1e-12) continue;
    const t = cross(sub(a, p), s) / den;
    const u = cross(sub(a, p), d) / den;
    if (u >= 0 && u < 1) out.push(t);
  }
  return out.sort((x, y) => x - y);
}
