// Polygon triangulation helpers.
import * as THREE from 'three';
import Delaunator from 'delaunator';
import type { Vec2 } from '../model/types';
import { boundsOf, closestOnSegment, polyArea, pointInPolygon } from './path';

export interface Tri2D {
  pts: Vec2[];
  idx: number[];
}

/** Ear-clipping triangulation of a polygon with holes (boundary vertices only). */
export function triangulateFlat(outer: Vec2[], holes: Vec2[][] = []): Tri2D {
  const o = polyArea(outer) < 0 ? outer.slice().reverse() : outer.slice();
  const hs = holes.filter((h) => h.length >= 3).map((h) => (polyArea(h) > 0 ? h.slice().reverse() : h.slice()));
  const contour = o.map((p) => new THREE.Vector2(p.x, p.y));
  const holeV = hs.map((h) => h.map((p) => new THREE.Vector2(p.x, p.y)));
  const faces = THREE.ShapeUtils.triangulateShape(contour, holeV);
  const pts: Vec2[] = [...o, ...hs.flat()];
  const idx: number[] = [];
  for (const f of faces) idx.push(f[0], f[1], f[2]);
  return { pts, idx };
}

function resample(ring: Vec2[], step: number): Vec2[] {
  const out: Vec2[] = [];
  const n = ring.length;
  for (let i = 0; i < n; i++) {
    const a = ring[i],
      b = ring[(i + 1) % n];
    const l = Math.hypot(b.x - a.x, b.y - a.y);
    const k = Math.max(1, Math.ceil(l / step));
    for (let j = 0; j < k; j++) out.push({ x: a.x + ((b.x - a.x) * j) / k, y: a.y + ((b.y - a.y) * j) / k });
  }
  return out;
}

/**
 * Dense triangulation with interior points every `spacing` meters, so the surface can bend to
 * follow the terrain. Boundary vertices are kept exactly.
 */
export function triangulateDense(outer: Vec2[], holes: Vec2[][], spacing: number): Tri2D {
  const rings = [outer, ...holes.filter((h) => h.length >= 3)];
  const pts: Vec2[] = [];
  for (const r of rings) pts.push(...resample(r, spacing * 0.5));
  const b = boundsOf(outer);
  const w = b.maxX - b.minX,
    h = b.maxY - b.minY;
  // keep the vertex count reasonable for very large shapes
  let s = spacing;
  while ((w / s) * (h / s) > 12000) s *= 1.5;
  const minD = s * 0.35;
  for (let y = b.minY + s * 0.5; y < b.maxY; y += s)
    for (let x = b.minX + s * 0.5; x < b.maxX; x += s) {
      const p = { x, y };
      if (!pointInPolygon(p, outer)) continue;
      let inHole = false;
      for (const hr of holes) if (hr.length >= 3 && pointInPolygon(p, hr)) inHole = true;
      if (inHole) continue;
      let near = false;
      for (const r of rings) {
        for (let i = 0; i < r.length && !near; i++) if (closestOnSegment(p, r[i], r[(i + 1) % r.length]).d < minD) near = true;
        if (near) break;
      }
      if (!near) pts.push(p);
    }
  if (pts.length < 3) return triangulateFlat(outer, holes);
  const coords = new Float64Array(pts.length * 2);
  pts.forEach((p, i) => {
    coords[i * 2] = p.x;
    coords[i * 2 + 1] = p.y;
  });
  let d: Delaunator<Float64Array>;
  try {
    d = new Delaunator(coords);
  } catch {
    return triangulateFlat(outer, holes);
  }
  const idx: number[] = [];
  const t = d.triangles;
  for (let i = 0; i < t.length; i += 3) {
    const a = pts[t[i]],
      bb = pts[t[i + 1]],
      c = pts[t[i + 2]];
    const cen = { x: (a.x + bb.x + c.x) / 3, y: (a.y + bb.y + c.y) / 3 };
    if (!pointInPolygon(cen, outer)) continue;
    let bad = false;
    for (const hr of holes) if (hr.length >= 3 && pointInPolygon(cen, hr)) bad = true;
    if (bad) continue;
    // ensure CCW winding in plan space
    const cr = (bb.x - a.x) * (c.y - a.y) - (bb.y - a.y) * (c.x - a.x);
    if (cr > 0) idx.push(t[i], t[i + 1], t[i + 2]);
    else idx.push(t[i], t[i + 2], t[i + 1]);
  }
  return { pts, idx };
}
