// Plan-space hit testing and snapping.
import type { AnyObject, PathPoint, Vec2, StageId } from '../model/types';
import { closestOnSegment, distToPolyline, pathArea, pointInPolygon, segMid, tessellate, segCount, segAt, dist } from '../geom/path';
import { isClosedShape, pointRadius, hasPath } from '../model/transform';
import { stageOf, TYPE_LABELS } from '../model/defaults';
import { getPlantDef } from '../plants/catalog';
import { getItemDef } from '../items/catalog';
import { kitchenFootprint } from '../model/site';

function layerRank(o: AnyObject): number {
  switch (o.type) {
    case 'markup':
    case 'label':
    case 'measure':
      return 0;
    case 'item':
    case 'plant':
    case 'terrainPoint':
    case 'image3d':
      return 1;
    case 'stringLights':
    case 'guide':
    case 'section':
      return 2;
    case 'wall':
    case 'terrainLine':
    case 'kitchen':
    case 'stairs':
      return 3;
    case 'pergola':
      return 4;
    case 'custom':
    case 'planter':
      return 5;
    case 'deck':
    case 'hardscape':
      return 6;
    case 'house':
      return 7;
    case 'propertyLine':
      return 8;
    default:
      return 9;
  }
}

export function hitObject(o: AnyObject, p: Vec2, tol: number): number | null {
  // returns a "distance score" (lower = better), or null when missed
  switch (o.type) {
    case 'plant':
    case 'item':
    case 'terrainPoint':
    case 'image3d':
    case 'label': {
      const r = Math.max(pointRadius(o) * (o.type === 'plant' ? 0.8 : 1), tol);
      const d = Math.hypot(p.x - o.x, p.y - o.y);
      return d <= r ? d / r : null;
    }
    case 'stairs': {
      const dir = { x: Math.cos(o.rotation), y: Math.sin(o.rotation) };
      const rel = { x: p.x - o.x, y: p.y - o.y };
      const along = rel.x * dir.x + rel.y * dir.y;
      const across = -rel.x * dir.y + rel.y * dir.x;
      return along >= -tol && along <= o.steps * o.tread + tol && Math.abs(across) <= o.width / 2 + tol ? 0.5 : null;
    }
    case 'measure': {
      const r = closestOnSegment(p, o.a, o.b);
      return r.d <= tol ? r.d / tol : null;
    }
    case 'guide':
    case 'section': {
      const r = closestOnSegment(p, o.a, o.b);
      return r.d <= tol ? r.d / tol : null;
    }
    case 'kitchen': {
      const fp = kitchenFootprint(o);
      if (fp && pointInPolygon(p, fp.outer)) return 0.4;
      const d = distToPolyline(p, tessellate(o.points, false), false);
      return d <= tol ? d / tol : null;
    }
    case 'markup': {
      if (o.kind === 'text' || o.kind === 'symbol' || o.kind === 'sprinkler' || o.kind === 'irrigationValve') {
        const q = o.points[0];
        if (!q) return null;
        const r = Math.max(tol, (o.fontSize ?? 0.35) * (o.kind === 'text' ? Math.max(1.5, (o.text?.length ?? 4) * 0.35) : 1.4));
        const d = Math.hypot(p.x - q.x, p.y - q.y);
        return d <= r ? d / r : null;
      }
      const closed = isClosedShape(o);
      const pts = tessellate(o.points, closed);
      if (closed && pts.length >= 3 && pointInPolygon(p, pts) && o.fill) return 0.5;
      const d = distToPolyline(p, pts, closed);
      return d <= tol * 1.2 ? d / tol : null;
    }
  }
  if (!hasPath(o)) return null;
  const closed = isClosedShape(o);
  const pts = tessellate(o.points, closed);
  if (pts.length < 2) return null;
  const edgeD = distToPolyline(p, pts, closed);
  const thick = o.type === 'wall' ? o.thickness / 2 : 0;
  if (edgeD <= tol + thick) return 0.2 + edgeD / (tol + thick + 1e-6) * 0.3;
  if (closed && pts.length >= 3 && pointInPolygon(p, pts)) {
    if (o.type === 'propertyLine' || o.type === 'terrainLine') return null;
    // smaller shapes win
    const holes = 'holes' in o ? ((o as any).holes as PathPoint[][]) : [];
    for (const h of holes) if (pointInPolygon(p, tessellate(h, true))) return null;
    const a = pathArea(o.points);
    return 0.6 + Math.min(0.39, a / 2000);
  }
  return null;
}

/** Human-readable name for an object in layer lists, tooltips, and context menus. */
export function objectDisplayName(o: AnyObject): string {
  if (o.name && o.name.trim()) return o.name.trim();
  if (o.type === 'plant') return getPlantDef(o.species)?.common ?? 'Plant';
  if (o.type === 'item') return getItemDef(o.item)?.name ?? 'Object';
  if (o.type === 'hardscape') {
    const k = o.kind.charAt(0).toUpperCase() + o.kind.slice(1);
    return k;
  }
  if (o.type === 'wall') {
    const k = o.kind.charAt(0).toUpperCase() + o.kind.slice(1);
    return k === 'Retaining' ? 'Retaining Wall' : k;
  }
  return TYPE_LABELS[o.type] ?? o.type;
}

/** Return ALL visible objects under point `p`, ordered from top layer to bottom layer. */
export function hitTestAll(objects: AnyObject[], p: Vec2, tol: number, stage: StageId, hiddenTypes: string[] = []): string[] {
  const hits: { id: string; score: number }[] = [];
  const hidden = new Set(hiddenTypes);
  for (const o of objects) {
    if (o.hidden || hidden.has(o.type)) continue;
    const s = hitObject(o, p, tol);
    if (s === null) continue;
    const stageBonus = stageOf(o.type) === stage ? -10 : 0;
    const score = layerRank(o) + s + stageBonus;
    hits.push({ id: o.id, score });
  }
  hits.sort((a, b) => a.score - b.score);
  return hits.map((h) => h.id);
}

/** Hit test all objects; objects of the current stage win ties. */
export function hitTest(objects: AnyObject[], p: Vec2, tol: number, stage: StageId, hiddenTypes: string[] = []): string | null {
  return hitTestAll(objects, p, tol, stage, hiddenTypes)[0] ?? null;
}

export function objectsInRect(objects: AnyObject[], a: Vec2, b: Vec2, stage: StageId): string[] {
  const minX = Math.min(a.x, b.x),
    maxX = Math.max(a.x, b.x),
    minY = Math.min(a.y, b.y),
    maxY = Math.max(a.y, b.y);
  const inside = (q: Vec2) => q.x >= minX && q.x <= maxX && q.y >= minY && q.y <= maxY;
  const out: string[] = [];
  for (const o of objects) {
    if (o.hidden || o.locked) continue;
    let pts: Vec2[] = [];
    if (hasPath(o)) pts = o.points;
    else if ('x' in o) pts = [{ x: (o as any).x, y: (o as any).y }];
    else if (o.type === 'measure' || o.type === 'guide' || o.type === 'section') pts = [o.a, o.b];
    if (pts.length && pts.every(inside)) out.push(o.id);
  }
  return out;
}

// ------------------------------------------------------------------ snapping

export interface SnapResult {
  p: Vec2;
  kind: 'endpoint' | 'midpoint' | 'center' | 'edge' | 'grid' | 'angle' | 'guide' | 'intersection' | null;
  ref?: Vec2;
}

interface SnapCache {
  objs: AnyObject[];
  verts: { p: Vec2; id: string }[];
  mids: { p: Vec2; id: string }[];
  centers: { p: Vec2; id: string }[];
  segs: { a: Vec2; b: Vec2; id: string }[];
  guides: { a: Vec2; b: Vec2 }[];
}
let cache: SnapCache | null = null;

function buildCache(objs: AnyObject[]): SnapCache {
  const c: SnapCache = { objs, verts: [], mids: [], centers: [], segs: [], guides: [] };
  for (const o of objs) {
    if (o.hidden) continue;
    if (o.type === 'guide') {
      const dx = o.b.x - o.a.x,
        dy = o.b.y - o.a.y;
      const L = Math.hypot(dx, dy) || 1;
      const ext = 500;
      c.guides.push({ a: { x: o.a.x - (dx / L) * ext, y: o.a.y - (dy / L) * ext }, b: { x: o.a.x + (dx / L) * ext, y: o.a.y + (dy / L) * ext } });
      continue;
    }
    if (hasPath(o)) {
      const closed = isClosedShape(o);
      for (const p of o.points) c.verts.push({ p: { x: p.x, y: p.y }, id: o.id });
      const n = segCount(o.points, closed);
      for (let i = 0; i < n; i++) {
        const [a, b] = segAt(o.points, i);
        c.mids.push({ p: segMid(a, b, a.b), id: o.id });
      }
      const pts = tessellate(o.points, closed);
      for (let i = 0; i < (closed ? pts.length : pts.length - 1); i++) c.segs.push({ a: pts[i], b: pts[(i + 1) % pts.length], id: o.id });
      if ('holes' in o)
        for (const h of (o as any).holes as PathPoint[][]) {
          for (const p of h) c.verts.push({ p: { x: p.x, y: p.y }, id: o.id });
          const hp = tessellate(h, true);
          for (let i = 0; i < hp.length; i++) c.segs.push({ a: hp[i], b: hp[(i + 1) % hp.length], id: o.id });
        }
    } else if ('x' in o && typeof (o as any).x === 'number') {
      c.centers.push({ p: { x: (o as any).x, y: (o as any).y }, id: o.id });
    }
  }
  return c;
}

export interface SnapOptions {
  grid: number;
  snaps: { grid: boolean; endpoint: boolean; midpoint: boolean; edge: boolean; angle: boolean; guides: boolean; center: boolean };
  from?: Vec2 | null;
  shift?: boolean;
  excludeId?: string;
  /** extra points (e.g. the draft's own vertices) */
  extra?: Vec2[];
}

export function snapPoint(objects: AnyObject[], raw: Vec2, tol: number, o: SnapOptions): SnapResult {
  if (!cache || cache.objs !== objects) cache = buildCache(objects);
  const c = cache;
  const s = o.snaps;
  let best: SnapResult | null = null;
  let bestD = tol;
  const consider = (p: Vec2, kind: SnapResult['kind'], d: number) => {
    if (d < bestD) {
      bestD = d;
      best = { p: { x: p.x, y: p.y }, kind };
    }
  };
  if (s.endpoint) {
    for (const v of c.verts) if (v.id !== o.excludeId) consider(v.p, 'endpoint', dist(v.p, raw));
    for (const v of o.extra ?? []) consider(v, 'endpoint', dist(v, raw));
  }
  if (best) return best;
  if (s.midpoint) for (const v of c.mids) if (v.id !== o.excludeId) consider(v.p, 'midpoint', dist(v.p, raw) * 1.1);
  if (s.center) for (const v of c.centers) if (v.id !== o.excludeId) consider(v.p, 'center', dist(v.p, raw) * 1.1);
  if (best) return best;
  // angle lock relative to previous point
  let p = raw;
  let angleSnapped = false;
  if (o.from && (o.shift || s.angle)) {
    const dx = raw.x - o.from.x,
      dy = raw.y - o.from.y;
    const L = Math.hypot(dx, dy);
    if (L > 1e-6) {
      const a = Math.atan2(dy, dx);
      const stepA = o.shift ? Math.PI / 12 : Math.PI / 4;
      const sa = Math.round(a / stepA) * stepA;
      if (o.shift || Math.abs(sa - a) < (4 * Math.PI) / 180) {
        let len = L;
        if (s.grid && o.grid > 0) len = Math.max(o.grid, Math.round(L / o.grid) * o.grid);
        p = { x: o.from.x + Math.cos(sa) * len, y: o.from.y + Math.sin(sa) * len };
        angleSnapped = true;
      }
    }
  }
  if (angleSnapped) return { p, kind: 'angle', ref: o.from ?? undefined };
  if (s.edge) {
    for (const sg of c.segs) {
      if (sg.id === o.excludeId) continue;
      const r = closestOnSegment(raw, sg.a, sg.b);
      if (r.d < bestD * 0.8) {
        bestD = r.d / 0.8;
        best = { p: r.point, kind: 'edge' };
      }
    }
  }
  if (s.guides) {
    for (const g of c.guides) {
      const r = closestOnSegment(raw, g.a, g.b);
      if (r.d < bestD) {
        bestD = r.d;
        best = { p: r.point, kind: 'guide' };
      }
    }
  }
  if (best) return best;
  if (s.grid && o.grid > 0) {
    const g = o.grid;
    return { p: { x: Math.round(raw.x / g) * g, y: Math.round(raw.y / g) * g }, kind: 'grid' };
  }
  return { p: raw, kind: null };
}

export function invalidateSnapCache() {
  cache = null;
}
