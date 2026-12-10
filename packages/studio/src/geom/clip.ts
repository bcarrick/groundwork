// Polygon offsetting and boolean operations (Clipper).
import ClipperLib from 'clipper-lib';
import type { Vec2 } from '../model/types';
import { polyArea } from './path';

const SCALE = 10000;

type CPath = { X: number; Y: number }[];

function toC(pts: Vec2[]): CPath {
  return pts.map((p) => ({ X: Math.round(p.x * SCALE), Y: Math.round(p.y * SCALE) }));
}
function fromC(path: CPath): Vec2[] {
  return path.map((p) => ({ x: p.X / SCALE, y: p.Y / SCALE }));
}

export interface ExPoly {
  outer: Vec2[];
  holes: Vec2[][];
}

function treeToEx(tree: any): ExPoly[] {
  const ex = ClipperLib.JS.PolyTreeToExPolygons(tree) as { outer: CPath; holes: CPath[] }[];
  return ex.map((e) => ({ outer: fromC(e.outer), holes: e.holes.map(fromC) }));
}

/** Offset closed polygons (positive delta grows). Returns polygons with holes. */
export function offsetPolygons(polys: Vec2[][], delta: number, join: 'miter' | 'round' | 'square' = 'miter'): ExPoly[] {
  const co = new ClipperLib.ClipperOffset(4, 0.002 * SCALE);
  const jt = join === 'round' ? ClipperLib.JoinType.jtRound : join === 'square' ? ClipperLib.JoinType.jtSquare : ClipperLib.JoinType.jtMiter;
  for (const p of polys) if (p.length >= 3) co.AddPath(toC(p), jt, ClipperLib.EndType.etClosedPolygon);
  const tree = new ClipperLib.PolyTree();
  co.Execute(tree, delta * SCALE);
  return treeToEx(tree);
}

/** Offset a shape with holes (outer grows by delta, holes shrink by delta). */
export function offsetShape(outer: Vec2[], holes: Vec2[][], delta: number, join: 'miter' | 'round' | 'square' = 'miter'): ExPoly[] {
  const o = polyArea(outer) < 0 ? outer.slice().reverse() : outer;
  const hs = holes.map((h) => (polyArea(h) > 0 ? h.slice().reverse() : h));
  return offsetPolygons([o, ...hs], delta, join);
}

/** Thicken an open polyline into a polygon outline (walls, curbs, borders). */
export function thickenPolyline(pts: Vec2[], halfWidth: number, closed: boolean, join: 'miter' | 'round' | 'square' = 'miter', cap: 'butt' | 'square' | 'round' = 'butt'): ExPoly[] {
  if (pts.length < 2) return [];
  const co = new ClipperLib.ClipperOffset(4, 0.002 * SCALE);
  const jt = join === 'round' ? ClipperLib.JoinType.jtRound : join === 'square' ? ClipperLib.JoinType.jtSquare : ClipperLib.JoinType.jtMiter;
  const et = closed
    ? ClipperLib.EndType.etClosedLine
    : cap === 'round'
      ? ClipperLib.EndType.etOpenRound
      : cap === 'square'
        ? ClipperLib.EndType.etOpenSquare
        : ClipperLib.EndType.etOpenButt;
  co.AddPath(toC(pts), jt, et);
  const tree = new ClipperLib.PolyTree();
  co.Execute(tree, halfWidth * SCALE);
  return treeToEx(tree);
}

type Op = 'union' | 'difference' | 'intersection' | 'xor';

export function boolean(subject: Vec2[][], clip: Vec2[][], op: Op): ExPoly[] {
  const c = new ClipperLib.Clipper();
  for (const p of subject) if (p.length >= 3) c.AddPath(toC(p), ClipperLib.PolyType.ptSubject, true);
  for (const p of clip) if (p.length >= 3) c.AddPath(toC(p), ClipperLib.PolyType.ptClip, true);
  const ct =
    op === 'union'
      ? ClipperLib.ClipType.ctUnion
      : op === 'difference'
        ? ClipperLib.ClipType.ctDifference
        : op === 'intersection'
          ? ClipperLib.ClipType.ctIntersection
          : ClipperLib.ClipType.ctXor;
  const tree = new ClipperLib.PolyTree();
  c.Execute(ct, tree, ClipperLib.PolyFillType.pftEvenOdd, ClipperLib.PolyFillType.pftNonZero);
  return treeToEx(tree);
}

/** Clip open polylines by polygons, returning the pieces inside (or outside) the polygons. */
export function clipPolylines(lines: Vec2[][], polys: Vec2[][], keepInside = true): Vec2[][] {
  const c = new ClipperLib.Clipper();
  for (const l of lines) if (l.length >= 2) c.AddPath(toC(l), ClipperLib.PolyType.ptSubject, false);
  for (const p of polys) if (p.length >= 3) c.AddPath(toC(p), ClipperLib.PolyType.ptClip, true);
  const tree = new ClipperLib.PolyTree();
  c.Execute(keepInside ? ClipperLib.ClipType.ctIntersection : ClipperLib.ClipType.ctDifference, tree, ClipperLib.PolyFillType.pftEvenOdd, ClipperLib.PolyFillType.pftEvenOdd);
  const open = ClipperLib.Clipper.OpenPathsFromPolyTree(tree) as CPath[];
  return open.map(fromC);
}

/** Flatten ExPolys into a list of rings (outer then holes). */
export function exRings(ex: ExPoly[]): Vec2[][] {
  const out: Vec2[][] = [];
  for (const e of ex) {
    out.push(e.outer);
    for (const h of e.holes) out.push(h);
  }
  return out;
}

export function cleanPolygon(pts: Vec2[], tol = 0.001): Vec2[] {
  const c = ClipperLib.Clipper.CleanPolygon(toC(pts), tol * SCALE) as CPath;
  return fromC(c);
}
