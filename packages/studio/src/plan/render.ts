// 2D plan renderer (Canvas 2D). Used by the editor plan view, construction pages, and exports.
import type { AnyObject, MarkupObj, PathPoint, Project, StageId, Vec2, MatRef, HouseObj, WallObj } from '../model/types';
import type { SiteModel } from '../model/site';
import { kitchenFootprint, prepared } from '../model/site';
import { arcInfo, pathArea, pathCentroid, pathLength, segAt, segCount, segLength, segMid, tessellate, closestOnSegment, dist, polyArea } from '../geom/path';
import { thickenPolyline, offsetShape } from '../geom/clip';
import { roadOutline, roadMarkings } from '../model/road';
import { planSymbols, type PlanSymbol } from '../model/library';
import { contours, type TerrainField } from '../terrain/terrain';
import { materials } from '../three/materials';
import { getPlantDef } from '../plants/catalog';
import { drawPlantSymbol } from '../plants/symbols';
import { getItemDef } from '../items/catalog';
import { thumbs } from '../three/thumbs';
import { fmtArea, fmtLen, fmtBearing, fmtSmall, FT, getUnits } from '../lib/units';
import { pointRadius, isClosedShape } from '../model/transform';
import { pergolaPosts } from '../three/builders/structures';
import { computeSiteCompliance } from '../analysis/siteMetrics';
import { computeSunMap, computeDrainage, type SunMapSeason } from '../analysis/siteAnalysis';

export interface PlanView {
  cx: number;
  cy: number;
  /** pixels per meter */
  zoom: number;
  w: number;
  h: number;
}

export interface PlanStyle {
  mode: 'color' | 'bw';
  textures: boolean;
  grid: boolean;
  contours: boolean;
  slopeMap: boolean;
  labels: boolean;
  dims: 'none' | 'selected' | 'all';
  markup: boolean;
  stage: StageId;
  selection: Set<string>;
  hover: string | null;
  showSite: boolean;
  showBackground: boolean;
  hiddenTypes: Set<string>;
  editor: boolean;
  /** multiplier for text and line widths (page output uses > 1) */
  textScale: number;
  gridSize: number;
  sub?: { vertex?: number; edge?: number } | null;
  showSetbacks?: boolean;
  showDrainage?: boolean;
  showSunMap?: boolean;
  sunMapSeason?: SunMapSeason;
}

export const W2S = (v: PlanView, x: number, y: number): [number, number] => [(x - v.cx) * v.zoom + v.w / 2, v.h / 2 - (y - v.cy) * v.zoom];
export const S2W = (v: PlanView, sx: number, sy: number): Vec2 => ({ x: (sx - v.w / 2) / v.zoom + v.cx, y: (v.h / 2 - sy) / v.zoom + v.cy });

function pathTo(ctx: CanvasRenderingContext2D, v: PlanView, pts: PathPoint[], closed: boolean) {
  if (!pts.length) return;
  const [x0, y0] = W2S(v, pts[0].x, pts[0].y);
  ctx.moveTo(x0, y0);
  const n = segCount(pts, closed);
  for (let i = 0; i < n; i++) {
    const [a, b] = segAt(pts, i);
    const arc = arcInfo(a, b, a.b);
    if (arc) {
      const [cx, cy] = W2S(v, arc.center.x, arc.center.y);
      // screen y is flipped -> angles negate, direction flips
      ctx.arc(cx, cy, arc.r * v.zoom, -arc.a0, -(arc.a0 + arc.sweep), arc.sweep > 0);
    } else {
      const [x, y] = W2S(v, b.x, b.y);
      ctx.lineTo(x, y);
    }
  }
  if (closed) ctx.closePath();
}

function polyTo(ctx: CanvasRenderingContext2D, v: PlanView, pts: Vec2[], closed = true) {
  if (!pts.length) return;
  const [x0, y0] = W2S(v, pts[0].x, pts[0].y);
  ctx.moveTo(x0, y0);
  for (let i = 1; i < pts.length; i++) {
    const [x, y] = W2S(v, pts[i].x, pts[i].y);
    ctx.lineTo(x, y);
  }
  if (closed) ctx.closePath();
}

const patternCache = new Map<string, CanvasPattern | null>();
let patternCtx: CanvasRenderingContext2D | null = null;
function materialFill(ctx: CanvasRenderingContext2D, v: PlanView, ref: MatRef | undefined, style: PlanStyle, fallback?: string): string | CanvasPattern {
  const id = ref?.id ?? 'concrete-smooth';
  const flat = ref?.tint ? mixHex(materials.colorOf(id), ref.tint, 0.5) : materials.colorOf(id);
  if (style.mode === 'bw') return '#ffffff';
  if (!style.textures) return fallback ?? flat;
  const key = id;
  let pat = patternCache.get(key);
  if (pat === undefined) {
    const c = materials.canvasFor(id, 128);
    if (!patternCtx) patternCtx = document.createElement('canvas').getContext('2d');
    pat = c && patternCtx ? patternCtx.createPattern(c, 'repeat') : null;
    patternCache.set(key, pat);
  }
  if (!pat) return flat;
  const size = materials.sizeOf(id) * (ref?.scale ?? 1);
  const s = (size * v.zoom) / 128;
  const [ox, oy] = W2S(v, 0, 0);
  const rot = (-(ref?.rot ?? 0) * Math.PI) / 180;
  const m = new DOMMatrix().translateSelf(ox, oy).rotateSelf((rot * 180) / Math.PI).scaleSelf(s, s);
  pat.setTransform(m);
  return pat;
}

export function clearPatternCache() {
  patternCache.clear();
}

function mixHex(a: string, b: string, t: number): string {
  const pa = parseInt(a.slice(1), 16),
    pb = parseInt(b.slice(1), 16);
  const r = Math.round(((pa >> 16) & 255) * (1 - t) + ((pb >> 16) & 255) * t);
  const g = Math.round(((pa >> 8) & 255) * (1 - t) + ((pb >> 8) & 255) * t);
  const bl = Math.round((pa & 255) * (1 - t) + (pb & 255) * t);
  return '#' + ((1 << 24) | (r << 16) | (g << 8) | bl).toString(16).slice(1);
}

const contourCache = new WeakMap<TerrainField, Map<number, ReturnType<typeof contours>>>();
function getContours(f: TerrainField, interval: number) {
  let m = contourCache.get(f);
  if (!m) {
    m = new Map();
    contourCache.set(f, m);
  }
  let c = m.get(interval);
  if (!c) {
    c = contours(f, interval);
    m.set(interval, c);
  }
  return c;
}

const bgImages = new Map<string, HTMLImageElement>();
export function getImage(src: string, onload?: () => void): HTMLImageElement | null {
  let img = bgImages.get(src);
  if (!img) {
    img = new Image();
    img.onload = () => onload?.();
    img.src = src;
    bgImages.set(src, img);
  }
  return img.complete && img.naturalWidth ? img : null;
}

let slopeCanvas: { field: TerrainField; canvas: HTMLCanvasElement } | null = null;
function slopeOverlay(f: TerrainField): HTMLCanvasElement {
  if (slopeCanvas && slopeCanvas.field === f) return slopeCanvas.canvas;
  const g = f.grid;
  const c = document.createElement('canvas');
  c.width = g.nx;
  c.height = g.ny;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(g.nx, g.ny);
  for (let j = 0; j < g.ny; j++)
    for (let i = 0; i < g.nx; i++) {
      const x = f.xAt(i),
        y = f.yAt(j);
      const s = f.slopeAt(x, y) * 100; // percent
      // green (flat) -> yellow (5%) -> orange (15%) -> red (33%+)
      let r = 60,
        gg = 170,
        b = 80;
      if (s < 2) [r, gg, b] = [70, 160, 220];
      else if (s < 5) [r, gg, b] = [90, 190, 90];
      else if (s < 10) [r, gg, b] = [220, 210, 70];
      else if (s < 20) [r, gg, b] = [240, 150, 50];
      else [r, gg, b] = [220, 60, 50];
      const k = ((g.ny - 1 - j) * g.nx + i) * 4;
      img.data[k] = r;
      img.data[k + 1] = gg;
      img.data[k + 2] = b;
      img.data[k + 3] = 120;
    }
  ctx.putImageData(img, 0, 0);
  slopeCanvas = { field: f, canvas: c };
  return c;
}

function drawGrid(ctx: CanvasRenderingContext2D, v: PlanView, style: PlanStyle) {
  const metric = getUnits() === 'metric';
  const minor = metric ? 0.5 : FT;
  const major = metric ? 5 : 10 * FT;
  const tl = S2W(v, 0, 0),
    br = S2W(v, v.w, v.h);
  const draw = (step: number, color: string, width: number) => {
    if (step * v.zoom < 7) return;
    ctx.beginPath();
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    for (let x = Math.floor(tl.x / step) * step; x <= br.x; x += step) {
      const [sx] = W2S(v, x, 0);
      ctx.moveTo(Math.round(sx) + 0.5, 0);
      ctx.lineTo(Math.round(sx) + 0.5, v.h);
    }
    for (let y = Math.floor(br.y / step) * step; y <= tl.y; y += step) {
      const [, sy] = W2S(v, 0, y);
      ctx.moveTo(0, Math.round(sy) + 0.5);
      ctx.lineTo(v.w, Math.round(sy) + 0.5);
    }
    ctx.stroke();
  };
  draw(minor, style.mode === 'bw' ? 'rgba(0,0,0,0.05)' : 'rgba(255,255,255,0.16)', 1);
  draw(major, style.mode === 'bw' ? 'rgba(0,0,0,0.12)' : 'rgba(255,255,255,0.32)', 1);
}

function label(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, style: PlanStyle, opts: { size?: number; color?: string; bg?: string; bold?: boolean; rot?: number; align?: CanvasTextAlign } = {}) {
  const size = (opts.size ?? 11) * style.textScale;
  ctx.save();
  ctx.translate(x, y);
  if (opts.rot) ctx.rotate(opts.rot);
  ctx.font = `${opts.bold ? 600 : 500} ${size}px Inter, system-ui, sans-serif`;
  ctx.textAlign = opts.align ?? 'center';
  ctx.textBaseline = 'middle';
  if (opts.bg) {
    const w = ctx.measureText(text).width;
    ctx.fillStyle = opts.bg;
    const pad = 3 * style.textScale;
    const ax = opts.align === 'left' ? 0 : opts.align === 'right' ? -w : -w / 2;
    ctx.beginPath();
    ctx.roundRect(ax - pad, -size * 0.65, w + pad * 2, size * 1.3, 3 * style.textScale);
    ctx.fill();
  }
  ctx.fillStyle = opts.color ?? '#1d2a1f';
  ctx.fillText(text, 0, 0);
  ctx.restore();
}

function edgeLabels(ctx: CanvasRenderingContext2D, v: PlanView, pts: PathPoint[], closed: boolean, style: PlanStyle, offsetPx = 12) {
  const n = segCount(pts, closed);
  const ccw = closed ? polyArea(tessellate(pts, true)) > 0 : true;
  for (let i = 0; i < n; i++) {
    const [a, b] = segAt(pts, i);
    const L = segLength(a, b, a.b);
    if (L * v.zoom < 28) continue;
    const m = segMid(a, b, a.b);
    const dx = b.x - a.x,
      dy = b.y - a.y;
    const l = Math.hypot(dx, dy) || 1;
    // outward normal in plan (right of travel for CCW)
    let nx = dy / l,
      ny = -dx / l;
    if (!ccw) {
      nx = -nx;
      ny = -ny;
    }
    const [sx, sy] = W2S(v, m.x, m.y);
    let rot = -Math.atan2(dy, dx);
    if (rot > Math.PI / 2) rot -= Math.PI;
    if (rot < -Math.PI / 2) rot += Math.PI;
    label(ctx, fmtLen(L), sx + nx * offsetPx * style.textScale, sy - ny * offsetPx * style.textScale, style, { size: 10.5, color: style.mode === 'bw' ? '#000' : '#0b2a4a', bg: style.mode === 'bw' ? undefined : 'rgba(255,255,255,0.85)', rot });
  }
}

function strokeOutline(ctx: CanvasRenderingContext2D, style: PlanStyle, color: string, width = 1.2) {
  ctx.strokeStyle = style.mode === 'bw' ? '#111' : color;
  ctx.lineWidth = width * style.textScale;
  ctx.stroke();
}

function hatch(ctx: CanvasRenderingContext2D, v: PlanView, kind: 'pavers' | 'deck' | 'dots' | 'diag' | 'brick', angleDeg = 0) {
  // b/w construction hatches clipped to the current path
  ctx.save();
  ctx.clip();
  ctx.strokeStyle = 'rgba(0,0,0,0.35)';
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.lineWidth = 0.6;
  const step = kind === 'deck' ? 0.15 * v.zoom : kind === 'pavers' ? 0.3 * v.zoom : 0.25 * v.zoom;
  if (step < 3) {
    ctx.restore();
    return;
  }
  ctx.translate(v.w / 2, v.h / 2);
  ctx.rotate((-angleDeg * Math.PI) / 180);
  const R = Math.hypot(v.w, v.h);
  ctx.beginPath();
  if (kind === 'dots') {
    for (let y = -R; y < R; y += step)
      for (let x = -R; x < R; x += step) {
        ctx.moveTo(x + ((y / step) % 2) * step * 0.5 + 0.8, y);
        ctx.arc(x + ((y / step) % 2) * step * 0.5, y, 0.8, 0, Math.PI * 2);
      }
    ctx.fill();
  } else {
    for (let y = -R; y < R; y += step) {
      ctx.moveTo(-R, y);
      ctx.lineTo(R, y);
    }
    if (kind === 'pavers' || kind === 'brick')
      for (let x = -R; x < R; x += step * (kind === 'brick' ? 2 : 1)) {
        ctx.moveTo(x, -R);
        ctx.lineTo(x, R);
      }
    if (kind === 'diag')
      for (let x = -R; x < R; x += step) {
        ctx.moveTo(x, -R);
        ctx.lineTo(x + R, R);
      }
    ctx.stroke();
  }
  ctx.restore();
}

function bwHatchFor(id: string): 'pavers' | 'deck' | 'dots' | 'diag' | 'brick' {
  if (id.includes('deck') || id.includes('composite')) return 'deck';
  if (id.includes('gravel') || id.includes('mulch') || id.includes('rock') || id.includes('dg') || id.includes('soil') || id.includes('straw')) return 'dots';
  if (id.includes('brick')) return 'brick';
  if (id.includes('paver') || id.includes('tile') || id.includes('travertine') || id.includes('bluestone')) return 'pavers';
  return 'diag';
}

// ------------------------------------------------------------------ object drawing

function drawShapeFill(ctx: CanvasRenderingContext2D, v: PlanView, pts: PathPoint[], holes: PathPoint[][], ref: MatRef, style: PlanStyle, outline: string, width = 1.2, alpha = 1) {
  ctx.beginPath();
  pathTo(ctx, v, pts, true);
  for (const h of holes) pathTo(ctx, v, h, true);
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = materialFill(ctx, v, ref, style);
  ctx.fill('evenodd');
  ctx.restore();
  if (style.mode === 'bw') {
    ctx.beginPath();
    pathTo(ctx, v, pts, true);
    for (const h of holes) pathTo(ctx, v, h, true);
    hatch(ctx, v, bwHatchFor(ref.id), ref.rot ?? 0);
  }
  ctx.beginPath();
  pathTo(ctx, v, pts, true);
  for (const h of holes) pathTo(ctx, v, h, true);
  strokeOutline(ctx, style, outline, width);
}

function drawHouse(ctx: CanvasRenderingContext2D, v: PlanView, o: HouseObj, style: PlanStyle) {
  const pr = prepared(o);
  const eave = o.roof.overhang > 0 && o.roof.style !== 'none' ? offsetShape(pr.outer, [], o.roof.overhang)[0]?.outer ?? pr.outer : pr.outer;
  // roof plan
  ctx.beginPath();
  polyTo(ctx, v, eave);
  ctx.fillStyle = materialFill(ctx, v, { ...o.roofMat, rot: 0 }, style);
  ctx.fill();
  if (style.mode === 'bw') {
    ctx.beginPath();
    polyTo(ctx, v, eave);
    hatch(ctx, v, 'diag', 45);
  }
  ctx.beginPath();
  polyTo(ctx, v, eave);
  strokeOutline(ctx, style, '#3b3f44', 1.4);
  // ridge/hip lines approximation: lines from vertices toward the centroid for hip roofs
  if (o.roof.style === 'hip' || o.roof.style === 'gable') {
    const lines = roofLines(o);
    ctx.beginPath();
    for (const [a, b] of lines) {
      const [x0, y0] = W2S(v, a.x, a.y),
        [x1, y1] = W2S(v, b.x, b.y);
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
    }
    ctx.strokeStyle = style.mode === 'bw' ? '#222' : 'rgba(255,255,255,0.75)';
    ctx.lineWidth = 1.2 * style.textScale;
    ctx.stroke();
  }
  // walls (dashed outline under eaves)
  ctx.beginPath();
  pathTo(ctx, v, o.points, true);
  ctx.setLineDash([6 * style.textScale, 4 * style.textScale]);
  strokeOutline(ctx, style, '#1f2328', 1.6);
  ctx.setLineDash([]);
  // openings
  const n = o.points.length;
  for (const op of o.openings) {
    const a = o.points[op.edge % n],
      b = o.points[(op.edge + 1) % n];
    const L = dist(a, b) || 1;
    const ux = (b.x - a.x) / L,
      uy = (b.y - a.y) / L;
    const c = { x: a.x + ux * op.offset, y: a.y + uy * op.offset };
    const p0 = { x: c.x - (ux * op.width) / 2, y: c.y - (uy * op.width) / 2 };
    const p1 = { x: c.x + (ux * op.width) / 2, y: c.y + (uy * op.width) / 2 };
    const [x0, y0] = W2S(v, p0.x, p0.y),
      [x1, y1] = W2S(v, p1.x, p1.y);
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.strokeStyle = op.kind === 'window' || op.kind === 'picture' ? '#4dabf7' : op.kind === 'garage' ? '#868e96' : '#e8590c';
    ctx.lineWidth = 4 * style.textScale;
    ctx.stroke();
  }
}

const roofLineCache = new WeakMap<object, [Vec2, Vec2][]>();
function roofLines(o: HouseObj): [Vec2, Vec2][] {
  let r = roofLineCache.get(o);
  if (r) return r;
  r = [];
  const pr = prepared(o);
  const ring = pr.outer;
  // simple approximation for display: rectangles get a ridge; others radiate to centroid
  if (ring.length === 4) {
    const e0 = dist(ring[0], ring[1]),
      e1 = dist(ring[1], ring[2]);
    const longFirst = e0 >= e1;
    const half = (longFirst ? e1 : e0) / 2;
    const A = longFirst ? ring[0] : ring[1],
      B = longFirst ? ring[1] : ring[2],
      C = longFirst ? ring[2] : ring[3],
      D = longFirst ? ring[3] : ring[0];
    const ux = (B.x - A.x) / dist(A, B),
      uy = (B.y - A.y) / dist(A, B);
    const m0 = { x: (A.x + D.x) / 2, y: (A.y + D.y) / 2 },
      m1 = { x: (B.x + C.x) / 2, y: (B.y + C.y) / 2 };
    const gable = o.roof.style === 'gable';
    const r0 = gable ? m0 : { x: m0.x + ux * half, y: m0.y + uy * half };
    const r1 = gable ? m1 : { x: m1.x - ux * half, y: m1.y - uy * half };
    r.push([r0, r1]);
    if (!gable) r.push([A, r0], [D, r0], [B, r1], [C, r1]);
  } else {
    const c = pr.centroid;
    for (const p of ring) r.push([p, c]);
  }
  roofLineCache.set(o, r);
  return r;
}

function drawWall(ctx: CanvasRenderingContext2D, v: PlanView, o: WallObj, style: PlanStyle) {
  const pts = tessellate(o.points, o.closed);
  if (pts.length < 2) return;
  const isFence = o.kind === 'fence' || o.kind === 'railing';
  if (o.kind === 'hedge') {
    const ex = thickenPolyline(pts, o.thickness / 2, o.closed, 'round', 'round');
    ctx.beginPath();
    for (const e of ex) {
      polyTo(ctx, v, e.outer);
      for (const h of e.holes) polyTo(ctx, v, h);
    }
    ctx.fillStyle = style.mode === 'bw' ? '#fff' : '#4f7d38';
    ctx.fill('evenodd');
    strokeOutline(ctx, style, '#2c4d1f', 1.2);
    return;
  }
  const half = isFence ? Math.max(o.thickness, 0.06) / 2 : o.thickness / 2 + (o.cap.enabled ? o.cap.overhang : 0);
  const ex = thickenPolyline(pts, half, o.closed, 'miter', 'butt');
  ctx.beginPath();
  for (const e of ex) {
    polyTo(ctx, v, e.outer);
    for (const h of e.holes) polyTo(ctx, v, h);
  }
  ctx.fillStyle = isFence ? (style.mode === 'bw' ? '#fff' : o.fence.color) : materialFill(ctx, v, o.cap.enabled ? o.cap.material : o.material, style);
  ctx.fill('evenodd');
  if (style.mode === 'bw' && !isFence) hatch(ctx, v, 'diag', 45);
  ctx.beginPath();
  for (const e of ex) {
    polyTo(ctx, v, e.outer);
    for (const h of e.holes) polyTo(ctx, v, h);
  }
  strokeOutline(ctx, style, isFence ? '#3d3127' : '#3a3a3a', isFence ? 1 : 1.2);
  // posts / pillars
  if (isFence || o.pillars.enabled) {
    const spacing = o.pillars.enabled ? o.pillars.spacing : o.fence.postSpacing;
    const size = o.pillars.enabled ? o.pillars.width : o.fence.postSize * 1.4;
    const total = pathLength(o.points, o.closed);
    const n = Math.max(1, Math.round(total / spacing));
    ctx.fillStyle = style.mode === 'bw' ? '#111' : isFence ? '#4a3a2c' : materials.colorOf(o.pillars.material.id);
    const flat = tessellate(o.points, o.closed);
    const cum: number[] = [0];
    const P = o.closed ? [...flat, flat[0]] : flat;
    for (let i = 1; i < P.length; i++) cum.push(cum[i - 1] + dist(P[i], P[i - 1]));
    for (let k = 0; k <= n; k++) {
      const d = (total * k) / n;
      let i = 1;
      while (i < cum.length - 1 && cum[i] < d) i++;
      const f = (d - cum[i - 1]) / (cum[i] - cum[i - 1] || 1);
      const p = { x: P[i - 1].x + (P[i].x - P[i - 1].x) * f, y: P[i - 1].y + (P[i].y - P[i - 1].y) * f };
      const [sx, sy] = W2S(v, p.x, p.y);
      const s = Math.max(3, size * v.zoom);
      ctx.fillRect(sx - s / 2, sy - s / 2, s, s);
    }
  }
  // gates: swing arcs
  for (const g of o.gates) {
    const flat = tessellate(o.points, o.closed);
    const P = o.closed ? [...flat, flat[0]] : flat;
    let acc = 0;
    for (let i = 1; i < P.length; i++) {
      const L = dist(P[i], P[i - 1]);
      if (g.position >= acc && g.position <= acc + L) {
        const ux = (P[i].x - P[i - 1].x) / L,
          uy = (P[i].y - P[i - 1].y) / L;
        const a = { x: P[i - 1].x + ux * (g.position - acc - g.width / 2), y: P[i - 1].y + uy * (g.position - acc - g.width / 2) };
        const [sx, sy] = W2S(v, a.x, a.y);
        ctx.save();
        ctx.beginPath();
        ctx.fillStyle = style.mode === 'bw' ? '#fff' : '#f8f9fa';
        // clear gap
        const b = { x: a.x + ux * g.width, y: a.y + uy * g.width };
        const [bx, by] = W2S(v, b.x, b.y);
        ctx.lineWidth = Math.max(3, o.thickness * v.zoom + 2);
        ctx.strokeStyle = style.mode === 'bw' ? '#fff' : 'rgba(240,240,235,0.95)';
        ctx.moveTo(sx, sy);
        ctx.lineTo(bx, by);
        ctx.stroke();
        if (g.style !== 'opening') {
          ctx.beginPath();
          ctx.lineWidth = 1 * style.textScale;
          ctx.setLineDash([3, 3]);
          ctx.strokeStyle = '#555';
          const leaves = g.style === 'double' ? 2 : 1;
          const lw = (g.width / leaves) * v.zoom;
          const ang = -Math.atan2(uy, ux);
          ctx.arc(sx, sy, lw, ang, ang - Math.PI / 2, true);
          if (leaves === 2) {
            ctx.moveTo(bx, by);
            ctx.arc(bx, by, lw, ang + Math.PI, ang + Math.PI / 2, false);
          }
          ctx.stroke();
          ctx.setLineDash([]);
        }
        ctx.restore();
        break;
      }
      acc += L;
    }
  }
}

function drawPlant(ctx: CanvasRenderingContext2D, v: PlanView, o: Extract<AnyObject, { type: 'plant' }>, style: PlanStyle) {
  const def = getPlantDef(o.species);
  const r = pointRadius(o);
  const [sx, sy] = W2S(v, o.x, o.y);
  const rp = Math.max(2.5, r * v.zoom);
  if (sx + rp < 0 || sy + rp < 0 || sx - rp > v.w || sy - rp > v.h) return;
  if (def) {
    try {
      drawPlantSymbol(ctx, def, sx, sy, rp, { style: (o.symbol as any) || undefined, mode: style.mode, seed: o.seed, rotation: -o.rotation, selected: false });
      return;
    } catch {
      /* fall through */
    }
  }
  ctx.beginPath();
  ctx.arc(sx, sy, rp, 0, Math.PI * 2);
  ctx.fillStyle = style.mode === 'bw' ? '#fff' : '#5c8f3e';
  ctx.fill();
  strokeOutline(ctx, style, '#2f4f24', 1);
}

function drawItem(ctx: CanvasRenderingContext2D, v: PlanView, o: Extract<AnyObject, { type: 'item' }>, style: PlanStyle) {
  const def = getItemDef(o.item);
  const w = (def?.size[0] ?? 0.6) * o.scale,
    d = (def?.size[1] ?? 0.6) * o.scale;
  const [sx, sy] = W2S(v, o.x, o.y);
  const pw = Math.max(4, w * v.zoom),
    pd = Math.max(4, d * v.zoom);
  if (sx + pw < 0 || sy + pd < 0 || sx - pw > v.w || sy - pd > v.h) return;
  ctx.save();
  ctx.translate(sx, sy);
  ctx.rotate(-o.rotation);
  const icon = style.mode === 'color' ? thumbs.get('item', o.item, 'top', Math.min(256, Math.max(64, Math.ceil(Math.max(pw, pd) * 1.2 / 32) * 32)), Object.keys(o.colors).length ? o.colors : undefined) : null;
  if (icon) {
    const s = Math.max(pw, pd);
    ctx.drawImage(icon, -s / 2, -s / 2, s, s);
  } else {
    ctx.beginPath();
    ctx.roundRect(-pw / 2, -pd / 2, pw, pd, Math.min(pw, pd) * 0.15);
    ctx.fillStyle = style.mode === 'bw' ? '#fff' : 'rgba(250,250,245,0.85)';
    ctx.fill();
    ctx.strokeStyle = '#333';
    ctx.lineWidth = 1 * style.textScale;
    ctx.stroke();
    if (def?.light) {
      ctx.beginPath();
      ctx.arc(0, 0, Math.min(pw, pd) * 0.3, 0, Math.PI * 2);
      ctx.fillStyle = '#ffd43b';
      ctx.fill();
    }
  }
  ctx.restore();
}

function drawMarkup(ctx: CanvasRenderingContext2D, v: PlanView, o: MarkupObj, style: PlanStyle, layerColor: string, layerDash: string) {
  const color = style.mode === 'bw' && o.kind !== 'line' ? '#111' : o.color ?? layerColor;
  const ts = style.textScale;
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = (o.width ?? 1.5) * ts;
  const dash = o.dash ?? layerDash;
  ctx.setLineDash(dash === 'dash' ? [8 * ts, 5 * ts] : dash === 'dot' ? [2 * ts, 4 * ts] : dash === 'dashdot' ? [9 * ts, 4 * ts, 2 * ts, 4 * ts] : []);
  const fsPx = Math.max(9 * ts, (o.fontSize ?? 0.3) * v.zoom);
  switch (o.kind) {
    case 'line':
    case 'arrow': {
      ctx.beginPath();
      pathTo(ctx, v, o.points, false);
      ctx.stroke();
      if (o.lineLabel) {
        const flat = tessellate(o.points, false);
        let acc = 0;
        const spacing = Math.max(80 * ts, 0);
        for (let i = 1; i < flat.length; i++) {
          const [x0, y0] = W2S(v, flat[i - 1].x, flat[i - 1].y),
            [x1, y1] = W2S(v, flat[i].x, flat[i].y);
          const L = Math.hypot(x1 - x0, y1 - y0);
          for (let s = spacing / 2 - acc; s < L; s += spacing) {
            const f = s / L;
            const x = x0 + (x1 - x0) * f,
              y = y0 + (y1 - y0) * f;
            ctx.setLineDash([]);
            label(ctx, o.lineLabel, x, y, style, { size: 9, color, bg: '#ffffff', bold: true });
          }
          acc = (acc + L) % spacing;
        }
      }
      break;
    }
    case 'rect':
    case 'circle':
      ctx.beginPath();
      pathTo(ctx, v, o.points, true);
      if (o.fill) {
        ctx.globalAlpha = 0.25;
        ctx.fillStyle = o.fill;
        ctx.fill();
        ctx.globalAlpha = 1;
      }
      ctx.stroke();
      break;
    case 'cloud': {
      ctx.setLineDash([]);
      const flat = tessellate(o.points, true);
      ctx.beginPath();
      const bump = Math.max(8 * ts, 0.3 * v.zoom);
      for (let i = 0; i < flat.length; i++) {
        const a = flat[i],
          b = flat[(i + 1) % flat.length];
        const [x0, y0] = W2S(v, a.x, a.y),
          [x1, y1] = W2S(v, b.x, b.y);
        const L = Math.hypot(x1 - x0, y1 - y0);
        const n = Math.max(1, Math.round(L / bump));
        for (let k = 0; k < n; k++) {
          const xa = x0 + ((x1 - x0) * k) / n,
            ya = y0 + ((y1 - y0) * k) / n;
          const xb = x0 + ((x1 - x0) * (k + 1)) / n,
            yb = y0 + ((y1 - y0) * (k + 1)) / n;
          const mx = (xa + xb) / 2,
            my = (ya + yb) / 2;
          const r = Math.hypot(xb - xa, yb - ya) / 2;
          const ang = Math.atan2(yb - ya, xb - xa);
          ctx.moveTo(xa, ya);
          ctx.arc(mx, my, r, ang + Math.PI, ang, false);
        }
      }
      ctx.stroke();
      break;
    }
    case 'text': {
      const [sx, sy] = W2S(v, o.points[0].x, o.points[0].y);
      ctx.setLineDash([]);
      const lines = (o.text ?? '').split('\n');
      ctx.font = `500 ${fsPx}px Inter, system-ui, sans-serif`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      lines.forEach((l, i) => ctx.fillText(l, sx, sy + i * fsPx * 1.2));
      break;
    }
    case 'callout': {
      if (o.points.length < 2) break;
      const [ax, ay] = W2S(v, o.points[0].x, o.points[0].y),
        [bx, by] = W2S(v, o.points[1].x, o.points[1].y);
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
      ctx.stroke();
      // arrow head
      const ang = Math.atan2(ay - by, ax - bx);
      const hl = 9 * ts;
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(ax - Math.cos(ang - 0.4) * hl, ay - Math.sin(ang - 0.4) * hl);
      ctx.lineTo(ax - Math.cos(ang + 0.4) * hl, ay - Math.sin(ang + 0.4) * hl);
      ctx.closePath();
      ctx.fill();
      const text = o.text ?? '';
      ctx.font = `500 ${fsPx}px Inter, system-ui, sans-serif`;
      const lines = text.split('\n');
      const tw = Math.max(...lines.map((l) => ctx.measureText(l).width)) + 10 * ts;
      const th = lines.length * fsPx * 1.25 + 6 * ts;
      const left = bx >= ax;
      const x0 = left ? bx : bx - tw;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(x0, by - th / 2, tw, th);
      ctx.strokeRect(x0, by - th / 2, tw, th);
      ctx.fillStyle = color;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      lines.forEach((l, i) => ctx.fillText(l, x0 + 5 * ts, by - th / 2 + 3 * ts + fsPx * 0.62 + i * fsPx * 1.25));
      break;
    }
    case 'dimension': {
      if (o.points.length < 2) break;
      const a = o.points[0],
        b = o.points[1];
      const c = o.points[2] ?? b;
      const L = dist(a, b);
      const ux = (b.x - a.x) / (L || 1),
        uy = (b.y - a.y) / (L || 1);
      const nx = -uy,
        ny = ux;
      const off = (c.x - a.x) * nx + (c.y - a.y) * ny;
      const a2 = { x: a.x + nx * off, y: a.y + ny * off },
        b2 = { x: b.x + nx * off, y: b.y + ny * off };
      const [ax, ay] = W2S(v, a.x, a.y),
        [bx, by] = W2S(v, b.x, b.y),
        [a2x, a2y] = W2S(v, a2.x, a2.y),
        [b2x, b2y] = W2S(v, b2.x, b2.y);
      ctx.setLineDash([]);
      ctx.lineWidth = 1 * ts;
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(a2x, a2y);
      ctx.moveTo(bx, by);
      ctx.lineTo(b2x, b2y);
      ctx.moveTo(a2x, a2y);
      ctx.lineTo(b2x, b2y);
      ctx.stroke();
      // ticks
      const tk = 5 * ts;
      for (const [x, y] of [
        [a2x, a2y],
        [b2x, b2y],
      ]) {
        ctx.beginPath();
        ctx.moveTo(x - tk, y + tk);
        ctx.lineTo(x + tk, y - tk);
        ctx.stroke();
      }
      let rot = Math.atan2(b2y - a2y, b2x - a2x);
      if (rot > Math.PI / 2) rot -= Math.PI;
      if (rot < -Math.PI / 2) rot += Math.PI;
      const txt = (o.text ? o.text + ': ' : '') + fmtLen(L);
      label(ctx, txt, (a2x + b2x) / 2, (a2y + b2y) / 2, style, { size: 10.5, color, bg: '#ffffff', rot, bold: true });
      break;
    }
    case 'symbol': {
      const [sx, sy] = W2S(v, o.points[0].x, o.points[0].y);
      ctx.setLineDash([]);
      const lib = o.symbolID ? currentSymbols.find((s) => s.id === o.symbolID) : undefined;
      if (lib) {
        // A design library symbol, drawn from its paths at `size` wide (Landscape Logics for Mac draws it the same).
        const w = o.size ?? 0.9;
        ctx.beginPath();
        for (const path of lib.paths) {
          path.forEach((q, i) => {
            const [x, y] = W2S(v, o.points[0].x + w * q.x, o.points[0].y + w * q.y);
            if (i) ctx.lineTo(x, y);
            else ctx.moveTo(x, y);
          });
        }
        ctx.strokeStyle = color;
        ctx.stroke();
        break;
      }
      drawSymbol(ctx, o.symbol ?? 'outlet', sx, sy, Math.max(8 * ts, (o.fontSize ?? 0.3) * v.zoom), color);
      break;
    }
    case 'irrigationPipe': {
      ctx.beginPath();
      pathTo(ctx, v, o.points, false);
      ctx.stroke();
      const tag = [o.lineLabel ?? 'IR', o.pipeSize].filter(Boolean).join(' ');
      if (tag) {
        const flat = tessellate(o.points, false);
        let acc = 0;
        const spacing = Math.max(80 * ts, 0);
        for (let i = 1; i < flat.length; i++) {
          const [x0, y0] = W2S(v, flat[i - 1].x, flat[i - 1].y),
            [x1, y1] = W2S(v, flat[i].x, flat[i].y);
          const L = Math.hypot(x1 - x0, y1 - y0);
          for (let s = spacing / 2 - acc; s < L; s += spacing) {
            const f = s / L;
            ctx.setLineDash([]);
            label(ctx, tag, x0 + (x1 - x0) * f, y0 + (y1 - y0) * f, style, { size: 9, color, bg: '#ffffff', bold: true });
          }
          acc = (acc + L) % spacing;
        }
      }
      break;
    }
    case 'sprinkler': {
      if (!o.points.length) break;
      const [sx, sy] = W2S(v, o.points[0].x, o.points[0].y);
      const radPx = Math.max(6 * ts, (o.radius ?? 3.6) * v.zoom);
      const bearing = ((o.bearing ?? 0) * Math.PI) / 180;
      const sweep = Math.min(360, Math.max(10, o.sweep ?? 360));
      const sweepRad = (sweep * Math.PI) / 180;
      ctx.setLineDash([5 * ts, 4 * ts]);
      ctx.beginPath();
      if (sweep >= 359) {
        ctx.arc(sx, sy, radPx, 0, Math.PI * 2);
      } else {
        ctx.moveTo(sx, sy);
        // screen y is flipped -> negate angles and draw counter-clockwise
        ctx.arc(sx, sy, radPx, -bearing, -(bearing + sweepRad), true);
        ctx.closePath();
      }
      if (style.mode !== 'bw') {
        ctx.save();
        ctx.globalAlpha = 0.14;
        ctx.fillStyle = color;
        ctx.fill();
        ctx.restore();
      }
      ctx.lineWidth = 1.1 * ts;
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.arc(sx, sy, Math.max(4 * ts, 0.14 * v.zoom), 0, Math.PI * 2);
      ctx.fillStyle = style.mode === 'bw' ? '#ffffff' : color;
      ctx.fill();
      ctx.stroke();
      break;
    }
    case 'irrigationValve': {
      if (!o.points.length) break;
      const [sx, sy] = W2S(v, o.points[0].x, o.points[0].y);
      const sz = Math.max(10 * ts, 0.35 * v.zoom);
      ctx.setLineDash([]);
      ctx.fillStyle = style.mode === 'bw' ? '#ffffff' : '#e6f4ea';
      ctx.fillRect(sx - sz / 2, sy - sz / 2, sz, sz);
      ctx.strokeRect(sx - sz / 2, sy - sz / 2, sz, sz);
      label(ctx, o.text || o.zone || 'V', sx, sy, style, { size: 9, color, bold: true });
      break;
    }
  }
  ctx.restore();
}

export const MARKUP_SYMBOLS: { id: string; label: string }[] = [
  { id: 'outlet', label: 'GFCI Outlet' },
  { id: 'switch', label: 'Light Switch' },
  { id: 'jbox', label: 'Junction Box' },
  { id: 'transformer', label: 'Low-Voltage Transformer' },
  { id: 'spigot', label: 'Hose Bib' },
  { id: 'valve', label: 'Irrigation Valve' },
  { id: 'head-spray', label: 'Spray Head' },
  { id: 'head-rotor', label: 'Rotor Head' },
  { id: 'drip', label: 'Drip Emitter' },
  { id: 'drain', label: 'Drain Inlet' },
  { id: 'gas-stub', label: 'Gas Stub' },
  { id: 'meter', label: 'Meter' },
  { id: 'cleanout', label: 'Cleanout' },
  { id: 'tree-protect', label: 'Tree Protection' },
  { id: 'benchmark', label: 'Benchmark' },
];

export function drawSymbol(ctx: CanvasRenderingContext2D, id: string, x: number, y: number, s: number, color: string) {
  ctx.save();
  ctx.translate(x, y);
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = Math.max(1, s * 0.08);
  const r = s / 2;
  const circle = (rr = r) => {
    ctx.beginPath();
    ctx.arc(0, 0, rr, 0, Math.PI * 2);
    ctx.stroke();
  };
  const text = (t: string, sz = s * 0.45) => {
    ctx.font = `700 ${sz}px Inter, system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(t, 0, 0);
  };
  switch (id) {
    case 'outlet':
      circle();
      ctx.beginPath();
      ctx.moveTo(-r * 0.3, -r * 0.35);
      ctx.lineTo(-r * 0.3, r * 0.35);
      ctx.moveTo(r * 0.3, -r * 0.35);
      ctx.lineTo(r * 0.3, r * 0.35);
      ctx.stroke();
      break;
    case 'switch':
      text('S', s * 0.7);
      break;
    case 'jbox':
      ctx.strokeRect(-r * 0.8, -r * 0.8, r * 1.6, r * 1.6);
      text('J');
      break;
    case 'transformer':
      ctx.strokeRect(-r, -r * 0.7, r * 2, r * 1.4);
      text('T');
      break;
    case 'spigot':
      circle(r * 0.6);
      ctx.beginPath();
      ctx.moveTo(0, -r * 0.6);
      ctx.lineTo(0, -r * 1.1);
      ctx.moveTo(-r * 0.4, -r * 1.1);
      ctx.lineTo(r * 0.4, -r * 1.1);
      ctx.stroke();
      break;
    case 'valve':
      ctx.beginPath();
      ctx.moveTo(-r, -r * 0.6);
      ctx.lineTo(r, r * 0.6);
      ctx.lineTo(r, -r * 0.6);
      ctx.lineTo(-r, r * 0.6);
      ctx.closePath();
      ctx.stroke();
      break;
    case 'head-spray':
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.35, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 0.25;
      ctx.beginPath();
      ctx.arc(0, 0, r * 1.6, 0, Math.PI * 2);
      ctx.fill();
      break;
    case 'head-rotor':
      ctx.beginPath();
      ctx.moveTo(0, -r * 0.6);
      ctx.lineTo(r * 0.55, r * 0.4);
      ctx.lineTo(-r * 0.55, r * 0.4);
      ctx.closePath();
      ctx.fill();
      ctx.globalAlpha = 0.18;
      ctx.beginPath();
      ctx.arc(0, 0, r * 2.4, 0, Math.PI * 2);
      ctx.fill();
      break;
    case 'drip':
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.3, 0, Math.PI * 2);
      ctx.fill();
      circle(r * 0.7);
      break;
    case 'drain':
      ctx.strokeRect(-r * 0.8, -r * 0.8, r * 1.6, r * 1.6);
      ctx.beginPath();
      for (let k = -2; k <= 2; k++) {
        ctx.moveTo(k * r * 0.3, -r * 0.6);
        ctx.lineTo(k * r * 0.3, r * 0.6);
      }
      ctx.stroke();
      break;
    case 'gas-stub':
      circle();
      text('G');
      break;
    case 'meter':
      circle();
      text('M');
      break;
    case 'cleanout':
      circle(r * 0.7);
      text('CO', s * 0.32);
      break;
    case 'tree-protect':
      ctx.setLineDash([4, 3]);
      circle(r * 1.4);
      break;
    case 'benchmark':
      ctx.beginPath();
      ctx.moveTo(0, -r);
      ctx.lineTo(r * 0.87, r * 0.5);
      ctx.lineTo(-r * 0.87, r * 0.5);
      ctx.closePath();
      ctx.stroke();
      text('BM', s * 0.28);
      break;
    case 'ref-a':
    case 'ref-b':
      circle();
      text(id === 'ref-a' ? 'A' : 'B');
      break;
    default:
      circle();
  }
  ctx.restore();
}

/** Draw the plan. */
/** The project's CAD symbols (built in and from its libraries), for drawing symbol markup this frame. */
let currentSymbols: PlanSymbol[] = [];

export function drawPlan(ctx: CanvasRenderingContext2D, v: PlanView, project: Project, site: SiteModel, rawStyle: PlanStyle, redraw?: () => void) {
  currentSymbols = planSymbols(project);
  const appearance = project.planAppearance?.style ?? 'standard';
  const style: PlanStyle =
    appearance === 'cad'
      ? { ...rawStyle, mode: 'bw', textures: false }
      : appearance === 'color-wash'
        ? { ...rawStyle, mode: 'color', textures: false }
        : rawStyle;
  const ts = style.textScale;
  ctx.save();
  // background
  ctx.fillStyle = style.mode === 'bw' ? '#ffffff' : '#dfe5d8';
  ctx.fillRect(0, 0, v.w, v.h);
  const s = project.site;
  const [sx0, sy0] = W2S(v, s.x, s.y + s.depth);
  const [sx1, sy1] = W2S(v, s.x + s.width, s.y);
  if (style.mode === 'color') {
    // terrain base fill over the whole view (terrain extends beyond the site)
    ctx.fillStyle = materialFill(ctx, v, project.terrain.material, style, '#7fa35b');
    ctx.fillRect(0, 0, v.w, v.h);
    ctx.fillStyle = 'rgba(255,255,255,0.18)';
    // dim outside of the site
    ctx.beginPath();
    ctx.rect(0, 0, v.w, v.h);
    ctx.rect(sx0, sy0, sx1 - sx0, sy1 - sy0);
    ctx.fill('evenodd');
  }
  // background image
  const bg = project.background;
  if (bg && bg.visible && style.showBackground) {
    const img = getImage(bg.image, redraw);
    if (img) {
      const [bx, by] = W2S(v, bg.x, bg.y);
      ctx.save();
      ctx.globalAlpha = bg.opacity;
      ctx.translate(bx, by);
      ctx.rotate((-bg.rotation * Math.PI) / 180);
      ctx.drawImage(img, 0, 0, img.naturalWidth * bg.scale * v.zoom, img.naturalHeight * bg.scale * v.zoom);
      ctx.restore();
    }
  }
  // terrain paint
  if (style.mode === 'color')
    for (const st of project.terrain.paint) {
      if (st.material === '__erase__') continue;
      ctx.save();
      ctx.globalAlpha = Math.min(1, st.strength + 0.15);
      ctx.fillStyle = materialFill(ctx, v, { id: st.material }, style);
      ctx.beginPath();
      for (const p of st.points) {
        const [x, y] = W2S(v, p[0], p[1]);
        ctx.moveTo(x + st.radius * v.zoom, y);
        ctx.arc(x, y, st.radius * v.zoom * 0.85, 0, Math.PI * 2);
      }
      ctx.fill();
      ctx.restore();
    }
  const field = site.terrain;
  if (style.slopeMap) {
    const c = slopeOverlay(field);
    const g = field.grid;
    const [ox, oy] = W2S(v, g.x0, g.y0 + (g.ny - 1) * g.step);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(c, ox, oy, (g.nx - 1) * g.step * v.zoom, (g.ny - 1) * g.step * v.zoom);
  }
  const sunMap = style.showSunMap ? computeSunMap(project, site, style.sunMapSeason ?? 'summer') : null;
  if (sunMap) {
    const [ox, oy] = W2S(v, sunMap.x0, sunMap.y0 + sunMap.h);
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(sunMap.canvas, ox, oy, sunMap.w * v.zoom, sunMap.h * v.zoom);
    ctx.restore();
  }
  if (style.grid) drawGrid(ctx, v, style);
  if (style.contours) {
    const metric = getUnits() === 'metric';
    const interval = metric ? 0.25 : FT;
    const cs = getContours(field, interval);
    for (const c of cs) {
      const major = Math.abs(Math.round(c.level / interval) % 5) === 0;
      ctx.beginPath();
      for (const [a, b] of c.segs) {
        const [x0, y0] = W2S(v, a.x, a.y),
          [x1, y1] = W2S(v, b.x, b.y);
        ctx.moveTo(x0, y0);
        ctx.lineTo(x1, y1);
      }
      ctx.strokeStyle = style.mode === 'bw' ? (major ? 'rgba(0,0,0,0.55)' : 'rgba(0,0,0,0.25)') : major ? 'rgba(90,55,20,0.75)' : 'rgba(90,55,20,0.35)';
      ctx.lineWidth = (major ? 1.3 : 0.8) * ts;
      ctx.setLineDash(major ? [] : [4 * ts, 3 * ts]);
      ctx.stroke();
      ctx.setLineDash([]);
      if (major && c.segs.length > 4) {
        const sg = c.segs[Math.floor(c.segs.length / 2)];
        const [lx, ly] = W2S(v, sg[0].x, sg[0].y);
        label(ctx, fmtLen(c.level, { short: true }), lx, ly, style, { size: 9, color: '#5a3714', bg: 'rgba(255,255,255,0.7)' });
      }
    }
  }
  // site boundary
  if (style.showSite) {
    ctx.strokeStyle = style.mode === 'bw' ? 'rgba(0,0,0,0.3)' : 'rgba(255,255,255,0.6)';
    ctx.setLineDash([10 * ts, 6 * ts]);
    ctx.lineWidth = 1.2 * ts;
    ctx.strokeRect(sx0, sy0, sx1 - sx0, sy1 - sy0);
    ctx.setLineDash([]);
  }

  const objs = project.objects.filter((o) => !o.hidden && !style.hiddenTypes.has(o.type));
  const order: Record<string, number> = {
    hardscape: 1,
    planter: 3,
    deck: 4,
    custom: 5,
    kitchen: 6,
    stairs: 6.5,
    wall: 7,
    house: 8,
    pergola: 9,
    plant: 10,
    item: 11,
    stringLights: 12,
    image3d: 12.5,
    label: 13,
    propertyLine: 14,
    terrainLine: 15,
    terrainPoint: 15.5,
    guide: 16,
    section: 17,
    measure: 18,
    markup: 19,
  };
  const sorted = objs.slice().sort((a, b) => {
    const d = (order[a.type] ?? 0) - (order[b.type] ?? 0);
    if (d !== 0) return d;
    if (a.type === 'hardscape' && b.type === 'hardscape') {
      const fa = a.kind === 'lawn' || a.kind === 'bed' || a.kind === 'gravel' ? 0 : 1;
      const fb = b.kind === 'lawn' || b.kind === 'bed' || b.kind === 'gravel' ? 0 : 1;
      if (fa !== fb) return fa - fb;
      return a.height - b.height;
    }
    if (a.type === 'plant' && b.type === 'plant') return pointRadius(b) - pointRadius(a);
    return 0;
  });
  const layerMap = new Map(project.layers.map((l) => [l.id, l]));
  for (const o of sorted) {
    try {
      drawObject(ctx, v, o, style, site, layerMap);
    } catch (e) {
      // keep drawing other objects
    }
  }
  // labels (area / height) and dimensions
  for (const o of sorted) {
    const sel = style.selection.has(o.id);
    if (style.dims === 'all' || (style.dims === 'selected' && sel)) {
      if ('points' in o && Array.isArray((o as any).points) && o.type !== 'markup' && o.type !== 'stringLights' && o.type !== 'terrainLine') edgeLabels(ctx, v, (o as any).points, isClosedShape(o), style);
    }
    if (style.labels && (o.type === 'hardscape' || o.type === 'deck' || o.type === 'planter') && (sel || style.dims === 'all' || !style.editor)) {
      const c = prepared(o).centroid;
      const [cx, cy] = W2S(v, c.x, c.y);
      const area = pathArea(o.points, (o as any).holes ?? []);
      if (area * v.zoom * v.zoom > 1600) {
        const hTxt = o.type === 'deck' ? `${fmtSmall(o.height)} deck` : o.type === 'planter' ? `${fmtSmall(o.height)} planter` : o.followTerrain ? '' : `@ ${fmtSmall(o.height)}`;
        label(ctx, fmtArea(area), cx, cy - 7 * ts, style, { size: 10.5, bold: true, color: style.mode === 'bw' ? '#000' : '#1b2b1b', bg: 'rgba(255,255,255,0.78)' });
        if (hTxt) label(ctx, hTxt, cx, cy + 8 * ts, style, { size: 9.5, color: '#333', bg: 'rgba(255,255,255,0.7)' });
      }
    }
  }
  // Analytical overlays: Setback Envelope, Drainage Flow Arrows & Sun Conflict Badges
  if (style.showSetbacks) {
    const comp = computeSiteCompliance(project);
    if (comp.setbackRing && comp.setbackRing.length >= 3) {
      ctx.save();
      ctx.beginPath();
      polyTo(ctx, v, comp.setbackRing, true);
      ctx.fillStyle = 'rgba(245, 159, 0, 0.04)';
      ctx.fill();
      ctx.strokeStyle = style.mode === 'bw' ? '#333' : '#f59f00';
      ctx.lineWidth = 1.6 * ts;
      ctx.setLineDash([8 * ts, 5 * ts]);
      ctx.stroke();
      ctx.setLineDash([]);
      // Label along top edge of buildable envelope
      const topPt = comp.setbackRing.reduce((best, p) => (p.y > best.y ? p : best), comp.setbackRing[0]);
      const [lx, ly] = W2S(v, (comp.setbackRing[0].x + comp.setbackRing[1].x) / 2, topPt.y);
      label(ctx, 'SETBACK ENVELOPE', lx, ly - 10 * ts, style, {
        size: 9,
        bold: true,
        color: '#b45309',
        bg: 'rgba(255,251,235,0.9)',
      });
      // Highlight encroaching objects in red
      if (comp.violations.length) {
        const badIds = new Set(comp.violations.map((vi) => vi.id));
        for (const o of sorted) {
          if (!badIds.has(o.id)) continue;
          if (!('points' in o) || !Array.isArray((o as any).points)) continue;
          ctx.beginPath();
          pathTo(ctx, v, (o as any).points, isClosedShape(o));
          ctx.strokeStyle = '#e03131';
          ctx.lineWidth = 2.6 * ts;
          ctx.setLineDash([6 * ts, 4 * ts]);
          ctx.stroke();
          ctx.setLineDash([]);
          const c = prepared(o as any).centroid;
          const [vx, vy] = W2S(v, c.x, c.y);
          label(ctx, 'SETBACK VIOLATION', vx, vy, style, {
            size: 9.5,
            bold: true,
            color: '#fff',
            bg: 'rgba(224,49,49,0.92)',
          });
        }
      }
      ctx.restore();
    }
  }

  if (style.showDrainage) {
    const drain = computeDrainage(project, site);
    ctx.save();
    for (const ar of drain.arrows) {
      if (ar.pts.length < 2) continue;
      const pct = ar.slope * 100;
      const col = pct >= 10 ? '#e8590c' : pct >= 4 ? '#1971c2' : '#0ca678';
      ctx.beginPath();
      const [x0, y0] = W2S(v, ar.pts[0].x, ar.pts[0].y);
      ctx.moveTo(x0, y0);
      for (let k = 1; k < ar.pts.length; k++) {
        const [xk, yk] = W2S(v, ar.pts[k].x, ar.pts[k].y);
        ctx.lineTo(xk, yk);
      }
      ctx.strokeStyle = col;
      ctx.lineWidth = Math.min(2.6, 1.3 + pct * 0.08) * ts;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.stroke();
      // Arrowhead at end
      const pPrev = ar.pts[ar.pts.length - 2];
      const pEnd = ar.pts[ar.pts.length - 1];
      const [ax0, ay0] = W2S(v, pPrev.x, pPrev.y);
      const [ax1, ay1] = W2S(v, pEnd.x, pEnd.y);
      const ang = Math.atan2(ay1 - ay0, ax1 - ax0);
      const head = 6.5 * ts;
      ctx.beginPath();
      ctx.moveTo(ax1, ay1);
      ctx.lineTo(ax1 - head * Math.cos(ang - 0.45), ay1 - head * Math.sin(ang - 0.45));
      ctx.lineTo(ax1 - head * Math.cos(ang + 0.45), ay1 - head * Math.sin(ang + 0.45));
      ctx.closePath();
      ctx.fillStyle = col;
      ctx.fill();
    }
    for (const ls of drain.lowSpots) {
      const [lx, ly] = W2S(v, ls.x, ls.y);
      ctx.beginPath();
      ctx.arc(lx, ly, 12 * ts, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(25, 113, 194, 0.22)';
      ctx.fill();
      ctx.strokeStyle = '#1971c2';
      ctx.lineWidth = 1.6 * ts;
      ctx.setLineDash([4 * ts, 3 * ts]);
      ctx.stroke();
      ctx.setLineDash([]);
      label(ctx, 'Low spot', lx, ly - 17 * ts, style, { size: 9, bold: true, color: '#fff', bg: 'rgba(25,113,194,0.9)' });
    }
    for (const fw of drain.foundationWarnings) {
      const [fx, fy] = W2S(v, fw.x, fw.y);
      const r = 7 * ts;
      ctx.beginPath();
      ctx.moveTo(fx, fy - r);
      ctx.lineTo(fx + r, fy);
      ctx.lineTo(fx, fy + r);
      ctx.lineTo(fx - r, fy);
      ctx.closePath();
      ctx.fillStyle = '#e03131';
      ctx.fill();
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 1.3 * ts;
      ctx.stroke();
      label(ctx, `${fw.slopePct}% → house`, fx, fy - 14 * ts, style, { size: 8.5, bold: true, color: '#fff', bg: 'rgba(224,49,49,0.92)' });
    }
    ctx.restore();
  }

  if (sunMap && sunMap.conflicts.length) {
    ctx.save();
    for (const cf of sunMap.conflicts) {
      const [cx, cy] = W2S(v, cf.x, cf.y);
      const bg = cf.reason === 'too-shady' ? '#364fc7' : '#d9480f';
      ctx.beginPath();
      ctx.arc(cx, cy, 8 * ts, 0, Math.PI * 2);
      ctx.fillStyle = bg;
      ctx.fill();
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 1.5 * ts;
      ctx.stroke();
      label(ctx, '!', cx, cy, style, { size: 10, bold: true, color: '#fff' });
      if (v.zoom >= 14) {
        label(ctx, `${cf.actualHours.toFixed(1)}h · ${cf.reason === 'too-shady' ? 'Too shady' : 'Too sunny'}`, cx, cy - 15 * ts, style, {
          size: 8.5,
          bold: true,
          color: '#fff',
          bg,
        });
      }
    }
    ctx.restore();
  }

  // selection & hover highlight
  if (style.editor) {
    for (const o of sorted) {
      const sel = style.selection.has(o.id);
      const hov = style.hover === o.id;
      if (!sel && !hov) continue;
      ctx.save();
      ctx.strokeStyle = sel ? '#1c7ed6' : 'rgba(28,126,214,0.55)';
      ctx.lineWidth = sel ? 2.4 : 1.8;
      if (o.type === 'plant' || o.type === 'item' || o.type === 'label' || o.type === 'terrainPoint' || o.type === 'image3d') {
        const r = Math.max(6, pointRadius(o) * v.zoom);
        const [x, y] = W2S(v, o.x, o.y);
        ctx.beginPath();
        ctx.arc(x, y, r + 3, 0, Math.PI * 2);
        ctx.stroke();
      } else if ('points' in o && Array.isArray((o as any).points)) {
        ctx.beginPath();
        if (o.type === 'kitchen') {
          const fp = kitchenFootprint(o);
          if (fp) polyTo(ctx, v, fp.outer);
        } else pathTo(ctx, v, (o as any).points, isClosedShape(o));
        ctx.stroke();
      } else if (o.type === 'stairs') {
        const dir = { x: Math.cos(o.rotation), y: Math.sin(o.rotation) };
        const perp = { x: -dir.y, y: dir.x };
        const run = o.steps * o.tread;
        ctx.beginPath();
        polyTo(ctx, v, [
          { x: o.x + perp.x * o.width * 0.5, y: o.y + perp.y * o.width * 0.5 },
          { x: o.x - perp.x * o.width * 0.5, y: o.y - perp.y * o.width * 0.5 },
          { x: o.x - perp.x * o.width * 0.5 + dir.x * run, y: o.y - perp.y * o.width * 0.5 + dir.y * run },
          { x: o.x + perp.x * o.width * 0.5 + dir.x * run, y: o.y + perp.y * o.width * 0.5 + dir.y * run },
        ]);
        ctx.stroke();
      } else if (o.type === 'measure' || o.type === 'guide' || o.type === 'section') {
        const [x0, y0] = W2S(v, o.a.x, o.a.y),
          [x1, y1] = W2S(v, o.b.x, o.b.y);
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.lineTo(x1, y1);
        ctx.stroke();
      }
      ctx.restore();
    }
  }
  ctx.restore();
}

function drawObject(ctx: CanvasRenderingContext2D, v: PlanView, o: AnyObject, style: PlanStyle, site: SiteModel, layers: Map<string, Project['layers'][number]>) {
  const ts = style.textScale;
  switch (o.type) {
    case 'hardscape': {
      if (o.road) {
        // Roads, as Landscape Logics for Mac draws them: sidewalk band, paved area, then the lane stripes.
        const fillRings = (rings: Vec2[][], fill: string | CanvasPattern) => {
          ctx.beginPath();
          for (const r of rings) pathTo(ctx, v, r, true);
          ctx.fillStyle = fill;
          ctx.fill('evenodd');
        };
        if (o.road.sidewalk > 0) {
          const walk = roadOutline(o.road, o.road.sidewalk);
          fillRings(walk.flatMap((e) => [e.outer, ...e.holes]), style.mode === 'bw' ? '#ffffff' : '#b8b4a9');
          ctx.beginPath();
          for (const e of walk) pathTo(ctx, v, e.outer, true);
          strokeOutline(ctx, style, '#8f8a7e', 1);
        }
        const paved = roadOutline(o.road);
        fillRings(paved.flatMap((e) => [e.outer, ...e.holes]), materialFill(ctx, v, o.surface, style));
        ctx.beginPath();
        for (const e of paved) pathTo(ctx, v, e.outer, true);
        strokeOutline(ctx, style, '#3a3a3a', 1.2);
        if (style.mode !== 'bw') fillRings(roadMarkings(o.road), '#e5ce71');
        break;
      }
      const lawn = o.kind === 'lawn';
      const isWater = !!o.water || o.kind === 'pool' || o.kind === 'spa' || o.kind === 'pond' || o.kind === 'stream';
      const waterColor = o.water?.waterColor ?? (o.kind === 'pond' || o.kind === 'stream' ? '#3a7f7c' : '#3ba8dc');
      const fillForSurface = () =>
        isWater
          ? style.mode === 'bw'
            ? '#ffffff'
            : mixHex(waterColor, '#d8f3ff', 0.28)
          : materialFill(ctx, v, o.surface, style);
      if (o.coping.enabled) {
        // coping band (outer) then surface inside
        const pr = prepared(o);
        const outer = o.coping.lip > 0 ? offsetShape(pr.outer, pr.holes, o.coping.lip) : [{ outer: pr.outer, holes: pr.holes }];
        ctx.beginPath();
        for (const e of outer) {
          polyTo(ctx, v, e.outer);
          for (const h of e.holes) polyTo(ctx, v, h);
        }
        ctx.fillStyle = materialFill(ctx, v, o.coping.material, style);
        ctx.fill('evenodd');
        strokeOutline(ctx, style, '#4a4a42', 1.2);
        const inner = offsetShape(pr.outer, pr.holes, -o.coping.width);
        for (const e of inner) {
          ctx.beginPath();
          polyTo(ctx, v, e.outer);
          for (const h of e.holes) polyTo(ctx, v, h);
          ctx.fillStyle = fillForSurface();
          ctx.fill('evenodd');
          if (style.mode === 'bw') {
            ctx.beginPath();
            polyTo(ctx, v, e.outer);
            for (const h of e.holes) polyTo(ctx, v, h);
            hatch(ctx, v, isWater ? 'deck' : bwHatchFor(o.surface.id), o.surface.rot ?? 0);
          }
          ctx.beginPath();
          polyTo(ctx, v, e.outer);
          for (const h of e.holes) polyTo(ctx, v, h);
          strokeOutline(ctx, style, isWater ? '#1c6ea4' : 'rgba(60,60,50,0.6)', isWater ? 1.1 : 0.8);
        }
      } else if (isWater) {
        ctx.beginPath();
        pathTo(ctx, v, o.points, true);
        for (const h of o.holes) pathTo(ctx, v, h, true);
        ctx.fillStyle = fillForSurface();
        ctx.fill('evenodd');
        if (style.mode === 'bw') hatch(ctx, v, 'deck', 0);
        strokeOutline(ctx, style, '#1c6ea4', 1.4);
      } else drawShapeFill(ctx, v, o.points, o.holes, o.surface, style, lawn ? 'rgba(40,80,30,0.5)' : '#4a4a42', lawn ? 0.8 : 1.2);
      // score lines
      if (o.scoring.lines.length || o.scoring.grid > 0.3) {
        ctx.save();
        ctx.beginPath();
        pathTo(ctx, v, o.points, true);
        ctx.clip();
        ctx.strokeStyle = 'rgba(40,40,40,0.55)';
        ctx.lineWidth = 0.8 * ts;
        ctx.beginPath();
        for (const l of o.scoring.lines) {
          const [x0, y0] = W2S(v, l.a.x, l.a.y),
            [x1, y1] = W2S(v, l.b.x, l.b.y);
          ctx.moveTo(x0, y0);
          ctx.lineTo(x1, y1);
        }
        if (o.scoring.grid > 0.3) {
          const pr = prepared(o);
          const b = pr.bounds;
          const cx = (b.minX + b.maxX) / 2,
            cy = (b.minY + b.maxY) / 2;
          const R = Math.hypot(b.maxX - b.minX, b.maxY - b.minY) / 2 + 1;
          const a = (o.scoring.gridAngle * Math.PI) / 180;
          const ux = Math.cos(a),
            uy = Math.sin(a);
          for (let k = -Math.ceil(R / o.scoring.grid); k <= Math.ceil(R / o.scoring.grid); k++) {
            const off = k * o.scoring.grid;
            for (const [px, py, qx, qy] of [
              [cx - uy * off - ux * R, cy + ux * off - uy * R, cx - uy * off + ux * R, cy + ux * off + uy * R],
              [cx + ux * off + uy * R, cy + uy * off - ux * R, cx + ux * off - uy * R, cy + uy * off + ux * R],
            ]) {
              const [x0, y0] = W2S(v, px, py),
                [x1, y1] = W2S(v, qx, qy);
              ctx.moveTo(x0, y0);
              ctx.lineTo(x1, y1);
            }
          }
        }
        ctx.stroke();
        ctx.restore();
      }
      break;
    }
    case 'deck': {
      drawShapeFill(ctx, v, o.points, o.holes, { ...o.boards.material, rot: o.boards.angle }, style, '#5a4630', 1.4);
      if (o.boards.pictureFrame) {
        const pr = prepared(o);
        const inner = offsetShape(pr.outer, pr.holes, -o.boards.width);
        ctx.beginPath();
        for (const e of inner) polyTo(ctx, v, e.outer);
        strokeOutline(ctx, style, 'rgba(60,45,30,0.6)', 0.8);
      }
      // stairs
      for (const st of o.stairs) {
        const n = o.points.length;
        const a = o.points[st.edge % n],
          b = o.points[(st.edge + 1) % n];
        const L = dist(a, b) || 1;
        const ux = (b.x - a.x) / L,
          uy = (b.y - a.y) / L;
        const pr = prepared(o);
        const mid = { x: a.x + ux * st.offset, y: a.y + uy * st.offset };
        let nx = uy,
          ny = -ux;
        const test = { x: mid.x + nx * 0.05, y: mid.y + ny * 0.05 };
        let inside = false;
        const ring = pr.outer;
        for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
          const p = ring[i],
            q = ring[j];
          if (p.y > test.y !== q.y > test.y && test.x < ((q.x - p.x) * (test.y - p.y)) / (q.y - p.y) + p.x) inside = !inside;
        }
        if (inside) {
          nx = -nx;
          ny = -ny;
        }
        const risers = Math.max(1, Math.ceil(o.height / 0.19));
        const run = risers * 0.28;
        ctx.beginPath();
        for (let k = 0; k <= risers; k++) {
          const d = (run * k) / risers;
          const p0 = { x: mid.x - (ux * st.width) / 2 + nx * d, y: mid.y - (uy * st.width) / 2 + ny * d };
          const p1 = { x: mid.x + (ux * st.width) / 2 + nx * d, y: mid.y + (uy * st.width) / 2 + ny * d };
          const [x0, y0] = W2S(v, p0.x, p0.y),
            [x1, y1] = W2S(v, p1.x, p1.y);
          ctx.moveTo(x0, y0);
          ctx.lineTo(x1, y1);
        }
        ctx.fillStyle = materialFill(ctx, v, o.boards.material, style);
        strokeOutline(ctx, style, '#5a4630', 1);
      }
      break;
    }
    case 'planter': {
      const pr = prepared(o);
      drawShapeFill(ctx, v, o.points, o.holes, o.cap.enabled ? o.cap.material : o.wall, style, '#4a4a42', 1.2);
      const inner = offsetShape(pr.outer, pr.holes, -o.wallThickness);
      for (const e of inner) {
        ctx.beginPath();
        polyTo(ctx, v, e.outer);
        for (const h of e.holes) polyTo(ctx, v, h);
        ctx.fillStyle = materialFill(ctx, v, o.fill, style);
        ctx.fill('evenodd');
        if (style.mode === 'bw') {
          ctx.beginPath();
          polyTo(ctx, v, e.outer);
          hatch(ctx, v, 'dots');
        }
        ctx.beginPath();
        polyTo(ctx, v, e.outer);
        strokeOutline(ctx, style, '#4a4a42', 0.8);
      }
      break;
    }
    case 'custom':
      drawShapeFill(ctx, v, o.points, o.holes, o.material, style, '#3d3d3d', 1.2);
      break;
    case 'kitchen': {
      const fp = kitchenFootprint(o);
      if (fp) {
        const ct = offsetShape(fp.outer, [], o.overhang)[0]?.outer ?? fp.outer;
        ctx.beginPath();
        polyTo(ctx, v, ct);
        ctx.fillStyle = materialFill(ctx, v, o.counter, style);
        ctx.fill();
        strokeOutline(ctx, style, '#222', 1.4);
      }
      break;
    }
    case 'stairs': {
      const dir = { x: Math.cos(o.rotation), y: Math.sin(o.rotation) };
      const perp = { x: -dir.y, y: dir.x };
      ctx.beginPath();
      for (let k = 0; k < o.steps; k++) {
        const d0 = k * o.tread;
        const pts = [
          { x: o.x + perp.x * o.width * 0.5 + dir.x * d0, y: o.y + perp.y * o.width * 0.5 + dir.y * d0 },
          { x: o.x - perp.x * o.width * 0.5 + dir.x * d0, y: o.y - perp.y * o.width * 0.5 + dir.y * d0 },
          { x: o.x - perp.x * o.width * 0.5 + dir.x * (d0 + o.tread), y: o.y - perp.y * o.width * 0.5 + dir.y * (d0 + o.tread) },
          { x: o.x + perp.x * o.width * 0.5 + dir.x * (d0 + o.tread), y: o.y + perp.y * o.width * 0.5 + dir.y * (d0 + o.tread) },
        ];
        polyTo(ctx, v, pts);
      }
      ctx.fillStyle = materialFill(ctx, v, o.material, style);
      ctx.fill();
      strokeOutline(ctx, style, '#333', 1);
      // arrow (down)
      const a = { x: o.x, y: o.y },
        b = { x: o.x + dir.x * o.steps * o.tread * 0.9, y: o.y + dir.y * o.steps * o.tread * 0.9 };
      const [x0, y0] = W2S(v, a.x, a.y),
        [x1, y1] = W2S(v, b.x, b.y);
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      const ang = Math.atan2(y1 - y0, x1 - x0);
      ctx.lineTo(x1 - Math.cos(ang - 0.5) * 8 * ts, y1 - Math.sin(ang - 0.5) * 8 * ts);
      ctx.moveTo(x1, y1);
      ctx.lineTo(x1 - Math.cos(ang + 0.5) * 8 * ts, y1 - Math.sin(ang + 0.5) * 8 * ts);
      ctx.strokeStyle = '#222';
      ctx.lineWidth = 1.2 * ts;
      ctx.stroke();
      break;
    }
    case 'wall':
      drawWall(ctx, v, o, style);
      break;
    case 'house':
      drawHouse(ctx, v, o, style);
      break;
    case 'pergola': {
      const pr = prepared(o);
      ctx.beginPath();
      polyTo(ctx, v, pr.outer);
      ctx.fillStyle = style.mode === 'bw' ? 'rgba(0,0,0,0.03)' : 'rgba(120,80,40,0.12)';
      ctx.fill();
      strokeOutline(ctx, style, '#6b4a2b', 1.2);
      // rafters
      ctx.save();
      ctx.beginPath();
      polyTo(ctx, v, offsetShape(pr.outer, [], o.rafters.overhang)[0]?.outer ?? pr.outer);
      ctx.clip();
      const a = (o.angle * Math.PI) / 180;
      const R = { x: Math.cos(a), y: Math.sin(a) };
      const B = { x: -R.y, y: R.x };
      const b = pr.bounds;
      const c = { x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 };
      const big = Math.hypot(b.maxX - b.minX, b.maxY - b.minY) + 2;
      ctx.beginPath();
      for (let d = -big / 2; d <= big / 2; d += o.rafters.spacing) {
        const p0 = { x: c.x + B.x * d - R.x * big, y: c.y + B.y * d - R.y * big };
        const p1 = { x: c.x + B.x * d + R.x * big, y: c.y + B.y * d + R.y * big };
        const [x0, y0] = W2S(v, p0.x, p0.y),
          [x1, y1] = W2S(v, p1.x, p1.y);
        ctx.moveTo(x0, y0);
        ctx.lineTo(x1, y1);
      }
      ctx.strokeStyle = style.mode === 'bw' ? 'rgba(0,0,0,0.45)' : 'rgba(110,70,35,0.8)';
      ctx.lineWidth = Math.max(1, o.rafters.width * v.zoom);
      ctx.stroke();
      ctx.restore();
      ctx.fillStyle = style.mode === 'bw' ? '#111' : '#5b3d22';
      for (const p of pergolaPosts(o)) {
        const [x, y] = W2S(v, p.x, p.y);
        const s2 = Math.max(4, o.posts.size * v.zoom);
        ctx.fillRect(x - s2 / 2, y - s2 / 2, s2, s2);
      }
      break;
    }
    case 'plant':
      drawPlant(ctx, v, o, style);
      break;
    case 'item':
      drawItem(ctx, v, o, style);
      break;
    case 'stringLights': {
      ctx.beginPath();
      pathTo(ctx, v, o.points, false);
      ctx.strokeStyle = '#333';
      ctx.lineWidth = 1 * ts;
      ctx.setLineDash([2 * ts, 3 * ts]);
      ctx.stroke();
      ctx.setLineDash([]);
      const flat = tessellate(o.points, false);
      ctx.fillStyle = '#fcc419';
      for (let i = 1; i < flat.length; i++) {
        const L = dist(flat[i - 1], flat[i]);
        const n = Math.max(1, Math.floor(L / o.spacing));
        for (let k = 0; k <= n; k++) {
          const f = (k + 0.5) / (n + 1);
          const [x, y] = W2S(v, flat[i - 1].x + (flat[i].x - flat[i - 1].x) * f, flat[i - 1].y + (flat[i].y - flat[i - 1].y) * f);
          ctx.beginPath();
          ctx.arc(x, y, 2.5 * ts, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      break;
    }
    case 'image3d': {
      const [x, y] = W2S(v, o.x, o.y);
      const dx = Math.cos(o.rotation) * o.width * 0.5 * v.zoom,
        dy = Math.sin(o.rotation) * o.width * 0.5 * v.zoom;
      ctx.beginPath();
      ctx.moveTo(x - dx, y + dy);
      ctx.lineTo(x + dx, y - dy);
      ctx.strokeStyle = '#7048e8';
      ctx.lineWidth = 3 * ts;
      ctx.stroke();
      break;
    }
    case 'label': {
      const [x, y] = W2S(v, o.x, o.y);
      label(ctx, o.text, x, y, style, { size: Math.max(9, o.size * v.zoom) / ts, color: style.mode === 'bw' ? '#000' : o.color, bold: true, rot: -o.rotation });
      break;
    }
    case 'propertyLine': {
      ctx.beginPath();
      pathTo(ctx, v, o.points, o.closed);
      ctx.strokeStyle = style.mode === 'bw' ? '#000' : '#e8590c';
      ctx.lineWidth = 2 * ts;
      ctx.setLineDash([16 * ts, 4 * ts, 3 * ts, 4 * ts]);
      ctx.stroke();
      ctx.setLineDash([]);
      if (o.setback > 0 && o.closed) {
        const ex = offsetShape(tessellate(o.points, true), [], -o.setback);
        ctx.beginPath();
        for (const e of ex) polyTo(ctx, v, e.outer);
        ctx.strokeStyle = 'rgba(232,89,12,0.6)';
        ctx.lineWidth = 1 * ts;
        ctx.setLineDash([5 * ts, 5 * ts]);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      if (o.showBearings) {
        const n = segCount(o.points, o.closed);
        for (let i = 0; i < n; i++) {
          const [a, b] = segAt(o.points, i);
          const m = segMid(a, b, a.b);
          const [sx, sy] = W2S(v, m.x, m.y);
          let rot = -Math.atan2(b.y - a.y, b.x - a.x);
          if (rot > Math.PI / 2) rot -= Math.PI;
          if (rot < -Math.PI / 2) rot += Math.PI;
          const L = segLength(a, b, a.b);
          if (L * v.zoom < 40) continue;
          label(ctx, `${fmtBearing(b.x - a.x, b.y - a.y, 0)}  ${fmtLen(L, { precision: 2 })}`, sx, sy - 10 * ts, style, { size: 9.5, color: style.mode === 'bw' ? '#000' : '#a33f0b', bg: 'rgba(255,255,255,0.8)', rot });
        }
      }
      break;
    }
    case 'terrainLine': {
      if (!style.editor && style.stage !== 'terrain') break;
      ctx.beginPath();
      pathTo(ctx, v, o.points, o.closed);
      ctx.strokeStyle = '#8a4b14';
      ctx.lineWidth = 2.2 * ts;
      ctx.stroke();
      const m = o.points[0];
      if (m) {
        const [x, y] = W2S(v, m.x, m.y);
        label(ctx, fmtLen(o.elevation), x, y - 12, style, { size: 10, color: '#fff', bg: 'rgba(138,75,20,0.9)', bold: true });
      }
      break;
    }
    case 'terrainPoint': {
      const [x, y] = W2S(v, o.x, o.y);
      ctx.beginPath();
      ctx.arc(x, y, 5 * ts, 0, Math.PI * 2);
      ctx.fillStyle = '#8a4b14';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(x, y, o.radius * v.zoom, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(138,75,20,0.35)';
      ctx.setLineDash([4, 4]);
      ctx.stroke();
      ctx.setLineDash([]);
      label(ctx, fmtLen(o.elevation), x, y - 14, style, { size: 10, color: '#fff', bg: 'rgba(138,75,20,0.9)', bold: true });
      break;
    }
    case 'guide': {
      if (!style.editor) break;
      const dx = o.b.x - o.a.x,
        dy = o.b.y - o.a.y;
      const L = Math.hypot(dx, dy) || 1;
      const ext = 1000;
      const [x0, y0] = W2S(v, o.a.x - (dx / L) * ext, o.a.y - (dy / L) * ext),
        [x1, y1] = W2S(v, o.a.x + (dx / L) * ext, o.a.y + (dy / L) * ext);
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.strokeStyle = 'rgba(214,51,108,0.7)';
      ctx.setLineDash([6, 4]);
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.setLineDash([]);
      break;
    }
    case 'section': {
      const [x0, y0] = W2S(v, o.a.x, o.a.y),
        [x1, y1] = W2S(v, o.b.x, o.b.y);
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.strokeStyle = '#c2255c';
      ctx.lineWidth = 2 * ts;
      ctx.setLineDash([14 * ts, 4 * ts, 3 * ts, 4 * ts]);
      ctx.stroke();
      ctx.setLineDash([]);
      for (const [x, y] of [
        [x0, y0],
        [x1, y1],
      ]) {
        ctx.beginPath();
        ctx.arc(x, y, 10 * ts, 0, Math.PI * 2);
        ctx.fillStyle = '#c2255c';
        ctx.fill();
        label(ctx, o.label, x, y, style, { size: 11, color: '#fff', bold: true });
      }
      break;
    }
    case 'measure': {
      const [x0, y0] = W2S(v, o.a.x, o.a.y),
        [x1, y1] = W2S(v, o.b.x, o.b.y);
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.strokeStyle = '#e8590c';
      ctx.lineWidth = 1.5 * ts;
      ctx.stroke();
      const d3 = Math.hypot(o.b.x - o.a.x, o.b.y - o.a.y, o.b.z - o.a.z);
      label(ctx, `${fmtLen(d3)} (↕${fmtLen(Math.abs(o.b.z - o.a.z))})`, (x0 + x1) / 2, (y0 + y1) / 2 - 10, style, { size: 10, color: '#fff', bg: 'rgba(232,89,12,0.9)', bold: true });
      break;
    }
    case 'markup': {
      const layer = layers.get(o.layer);
      if (!style.markup || (layer && !layer.visible)) break;
      drawMarkup(ctx, v, o, style, layer?.color ?? '#333', layer?.dash ?? 'solid');
      break;
    }
  }
  void closestOnSegment;
  void pathCentroid;
}
