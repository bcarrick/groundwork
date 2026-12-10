// Geometric transforms applied to objects (move / rotate / mirror / scale) and shape queries.
import type { AnyObject, PathPoint, Vec2 } from './types';
import { boundsOf, tessellate, rotate, type Bounds, pathCentroid } from '../geom/path';
import { getItemDef } from '../items/catalog';
import { getPlantDef } from '../plants/catalog';

type Draftish = AnyObject;

function mapPts(pts: PathPoint[], f: (p: Vec2) => Vec2, mirror = false) {
  for (const p of pts) {
    const q = f(p);
    p.x = q.x;
    p.y = q.y;
    if (mirror && p.b) p.b = -p.b;
  }
}

/** Apply a point mapping to every coordinate of an object (mutates; use inside immer drafts). */
export function mapObject(o: Draftish, f: (p: Vec2) => Vec2, rot = 0, mirror = false) {
  if ('points' in o && Array.isArray((o as any).points)) mapPts((o as any).points, f, mirror);
  if ('holes' in o && Array.isArray((o as any).holes)) for (const h of (o as any).holes) mapPts(h, f, mirror);
  switch (o.type) {
    case 'plant':
    case 'item':
    case 'label':
    case 'image3d':
    case 'terrainPoint':
    case 'stairs': {
      const q = f(o);
      o.x = q.x;
      o.y = q.y;
      if ('rotation' in o) (o as any).rotation = mirror ? Math.PI - (o as any).rotation + rot : (o as any).rotation + rot;
      break;
    }
    case 'measure': {
      const a = f(o.a),
        b = f(o.b);
      o.a.x = a.x;
      o.a.y = a.y;
      o.b.x = b.x;
      o.b.y = b.y;
      break;
    }
    case 'guide':
    case 'section': {
      const a = f(o.a),
        b = f(o.b);
      o.a = a;
      o.b = b;
      break;
    }
    case 'hardscape':
      for (const l of o.scoring.lines) {
        const a = f(l.a),
          b = f(l.b);
        l.a = a;
        l.b = b;
      }
      o.scoring.gridAngle += (rot * 180) / Math.PI;
      if (rot) o.surface.rot = (o.surface.rot ?? 0) + (rot * 180) / Math.PI;
      break;
    case 'deck':
      o.boards.angle += (rot * 180) / Math.PI;
      break;
    case 'pergola':
      o.angle += (rot * 180) / Math.PI;
      break;
  }
}

export function translateObject(o: Draftish, dx: number, dy: number) {
  mapObject(o, (p) => ({ x: p.x + dx, y: p.y + dy }));
}

export function rotateObject(o: Draftish, ang: number, c: Vec2) {
  mapObject(o, (p) => rotate(p, ang, c), ang);
}

export function mirrorObject(o: Draftish, axis: 'x' | 'y', c: Vec2) {
  mapObject(o, (p) => (axis === 'x' ? { x: 2 * c.x - p.x, y: p.y } : { x: p.x, y: 2 * c.y - p.y }), 0, true);
  if ('points' in o && Array.isArray((o as any).points) && (o as any).points.length > 2) {
    // keep winding direction: reverse order (bulges already negated)
    const pts = (o as any).points as PathPoint[];
    const closed = (o as any).closed !== false;
    if (closed) {
      const n = pts.length;
      const rev: PathPoint[] = [];
      for (let i = n - 1; i >= 0; i--) {
        const prev = pts[(i - 1 + n) % n];
        rev.push({ x: pts[i].x, y: pts[i].y, b: prev.b ? -prev.b : undefined });
      }
      (o as any).points = rev;
    }
  }
}

export function scaleObject(o: Draftish, s: number, c: Vec2) {
  mapObject(o, (p) => ({ x: c.x + (p.x - c.x) * s, y: c.y + (p.y - c.y) * s }));
  if (o.type === 'plant' || o.type === 'item') o.scale *= s;
}

/** Plan footprint radius for point-like objects. */
export function pointRadius(o: AnyObject): number {
  if (o.type === 'plant') {
    const d = getPlantDef(o.species);
    return ((d?.spread ?? 1) / 2) * o.scale;
  }
  if (o.type === 'item') {
    const d = getItemDef(o.item);
    return d ? (Math.max(d.size[0], d.size[1]) / 2) * o.scale : 0.4;
  }
  if (o.type === 'label') return o.size * Math.max(1, o.text.length * 0.3);
  if (o.type === 'terrainPoint') return 0.3;
  if (o.type === 'image3d') return o.width / 2;
  if (o.type === 'stairs') return Math.max(o.width, o.steps * o.tread) / 2;
  return 0.3;
}

export function objectBounds(o: AnyObject): Bounds | null {
  if ('points' in o && Array.isArray((o as any).points) && (o as any).points.length) {
    const closed = (o as any).closed !== false && o.type !== 'kitchen' && o.type !== 'stringLights';
    const pts = tessellate((o as any).points, closed);
    const b = boundsOf(pts);
    if (o.type === 'wall') {
      const t = o.thickness / 2 + (o.cap.enabled ? o.cap.overhang : 0);
      return { minX: b.minX - t, minY: b.minY - t, maxX: b.maxX + t, maxY: b.maxY + t };
    }
    if (o.type === 'kitchen') {
      const t = o.depth + 0.1;
      return { minX: b.minX - t, minY: b.minY - t, maxX: b.maxX + t, maxY: b.maxY + t };
    }
    return b;
  }
  switch (o.type) {
    case 'plant':
    case 'item':
    case 'label':
    case 'terrainPoint':
    case 'image3d': {
      const r = pointRadius(o);
      return { minX: o.x - r, minY: o.y - r, maxX: o.x + r, maxY: o.y + r };
    }
    case 'stairs': {
      const dir = { x: Math.cos(o.rotation), y: Math.sin(o.rotation) };
      const perp = { x: -dir.y, y: dir.x };
      const run = o.steps * o.tread;
      const pts = [
        { x: o.x + perp.x * o.width * 0.5, y: o.y + perp.y * o.width * 0.5 },
        { x: o.x - perp.x * o.width * 0.5, y: o.y - perp.y * o.width * 0.5 },
        { x: o.x - perp.x * o.width * 0.5 + dir.x * run, y: o.y - perp.y * o.width * 0.5 + dir.y * run },
        { x: o.x + perp.x * o.width * 0.5 + dir.x * run, y: o.y + perp.y * o.width * 0.5 + dir.y * run },
      ];
      return boundsOf(pts);
    }
    case 'measure':
      return boundsOf([o.a, o.b]);
    case 'guide':
    case 'section':
      return boundsOf([o.a, o.b]);
  }
  return null;
}

export function objectCenter(o: AnyObject): Vec2 {
  if ('x' in o && 'y' in o && typeof (o as any).x === 'number') return { x: (o as any).x, y: (o as any).y };
  if ('points' in o && Array.isArray((o as any).points) && (o as any).points.length) {
    const closed = (o as any).closed !== false && o.type !== 'kitchen' && o.type !== 'stringLights';
    return pathCentroid((o as any).points, closed);
  }
  const b = objectBounds(o);
  return b ? { x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 } : { x: 0, y: 0 };
}

export function selectionBounds(objs: AnyObject[]): Bounds | null {
  let r: Bounds | null = null;
  for (const o of objs) {
    const b = objectBounds(o);
    if (!b) continue;
    r = r ? { minX: Math.min(r.minX, b.minX), minY: Math.min(r.minY, b.minY), maxX: Math.max(r.maxX, b.maxX), maxY: Math.max(r.maxY, b.maxY) } : b;
  }
  return r;
}

/** Whether an object type is defined by a closed shape path. */
export function isClosedShape(o: AnyObject): boolean {
  switch (o.type) {
    case 'house':
    case 'hardscape':
    case 'deck':
    case 'planter':
    case 'custom':
    case 'pergola':
      return true;
    case 'wall':
    case 'terrainLine':
    case 'propertyLine':
      return o.closed;
    case 'markup':
      return o.kind === 'rect' || o.kind === 'circle' || o.kind === 'cloud';
    default:
      return false;
  }
}

export function hasPath(o: AnyObject): o is Extract<AnyObject, { points: PathPoint[] }> {
  return 'points' in o && Array.isArray((o as any).points);
}
