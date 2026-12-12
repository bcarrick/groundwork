// Roads, as Landscape Logics for Mac draws them (RoadSpec.swift there): a centerline with lanes, shoulders, an optional
// curb and sidewalk, and lane markings. A road is a driveway-kind hardscape whose outline is the paved area and
// whose `road` field keeps the settings, so the same object opens in either app.
import type { HardscapeObj, PathPoint, RoadSpec, Vec2 } from './types';
import { newHardscape } from './defaults';
import { tessellate } from '../geom/path';
import { thickenPolyline, type ExPoly } from '../geom/clip';

export function newRoadSpec(centerline: PathPoint[]): RoadSpec {
  return { centerline, laneCount: 2, laneWidth: 3.1, shoulder: 0.35, sidewalk: 1.45, curb: true, marking: 'dashed', crosswalk: false };
}

/** Paved width: lanes plus a shoulder each side. */
export function pavementWidth(r: RoadSpec): number {
  return Math.max(1, Math.min(8, r.laneCount)) * Math.max(0.7, r.laneWidth) + 2 * Math.max(0, r.shoulder);
}

/** The paved area (or wider, by `extra` each side, for curb and sidewalk): the centerline thickened with round joins. */
export function roadOutline(r: RoadSpec, extra = 0): ExPoly[] {
  const path = tessellate(r.centerline, false);
  if (path.length < 2) return [];
  return thickenPolyline(path, (pavementWidth(r) + Math.max(0, extra) * 2) / 2, false, 'round', 'butt');
}

/** Lane stripes (2 m dashes every 5 m, solid or double lines) and crosswalk bars, as rectangles. */
export function roadMarkings(r: RoadSpec): Vec2[][] {
  const path = tessellate(r.centerline, false);
  if (path.length < 2) return [];
  const lanes = Math.min(8, Math.max(1, r.laneCount));
  const offsets: number[] = [];
  for (let i = 1; i < lanes; i++) {
    const off = (i - lanes / 2) * r.laneWidth;
    if (r.marking === 'double' && off === 0) offsets.push(-0.13, 0.13);
    else offsets.push(off);
  }
  const out: Vec2[][] = [];
  let distance = 0;
  for (let k = 0; k + 1 < path.length; k++) {
    const a = path[k],
      b = path[k + 1];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len <= 0.01) continue;
    const u = { x: (b.x - a.x) / len, y: (b.y - a.y) / len };
    const n = { x: -u.y, y: u.x };
    const p = (along: number, across: number) => ({ x: a.x + u.x * along + n.x * across, y: a.y + u.y * along + n.y * across });
    const stripe = (from: number, to: number, left: number, width: number) => [p(from, left - width / 2), p(to, left - width / 2), p(to, left + width / 2), p(from, left + width / 2)];
    if (r.marking !== 'none') {
      for (const off of offsets) {
        if (r.marking === 'dashed') {
          // Same phase as the Mac (Swift's truncatingRemainder keeps the sign, like JavaScript's %).
          for (let start = -(distance % 5); start < len; start += 5) {
            const lo = Math.max(0, start),
              hi = Math.min(len, start + 2);
            if (hi > lo) out.push(stripe(lo, hi, off, 0.1));
          }
        } else out.push(stripe(0, len, off, 0.1));
      }
    }
    if (r.crosswalk && k + 1 === path.length - 1 && len >= 3) {
      for (let off = (-lanes * r.laneWidth) / 2 + 0.28; off < (lanes * r.laneWidth) / 2; off += 0.63) out.push(stripe(len - 2.8, len - 0.35, off, 0.32));
    }
    distance += len;
  }
  return out;
}

/** The road's hardscape outline: the largest paved piece (a road that crosses itself still has one main area). */
function pavedOutline(r: RoadSpec): PathPoint[] | null {
  const area = (ring: Vec2[]) => Math.abs(ring.reduce((s, q, i) => s + (q.x * ring[(i + 1) % ring.length].y - ring[(i + 1) % ring.length].x * q.y), 0) / 2);
  const shapes = roadOutline(r);
  if (!shapes.length) return null;
  const main = shapes.reduce((best, s) => (area(s.outer) > area(best.outer) ? s : best));
  return main.outer.map((q) => ({ x: q.x, y: q.y }));
}

/** A new road from a clicked centerline, as Landscape Logics for Mac makes one (Factory.road). */
export function newRoad(centerline: PathPoint[]): HardscapeObj | null {
  const spec = newRoadSpec(centerline.map((q) => ({ x: q.x, y: q.y, b: q.b })));
  const points = pavedOutline(spec);
  if (!points) return null;
  const h = newHardscape(points, 'driveway');
  h.name = 'Road';
  h.height = 0.025;
  h.surface = { id: 'asphalt' };
  h.road = spec;
  return h;
}

/** The road with changed settings: its outline follows. */
export function withRoad(h: HardscapeObj, road: RoadSpec): HardscapeObj {
  const points = pavedOutline(road);
  return points ? { ...h, road, points } : h;
}
