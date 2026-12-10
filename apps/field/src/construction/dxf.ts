// AutoCAD DXF export (R12 ASCII, feet) and import (via dxf-parser).
import DxfParser from 'dxf-parser';
import type { AnyObject, PathPoint, Project } from '../model/types';
import { tessellate, segCount } from '../geom/path';
import { isClosedShape } from '../model/transform';
import { kitchenFootprint } from '../model/site';
import { newMarkup, newHardscape } from '../model/defaults';
import { getPlantDef } from '../plants/catalog';
import { getItemDef } from '../items/catalog';
import { contours } from '../terrain/terrain';
import { store } from '../app/store';
import { FT, IN } from '../lib/units';

const LAYERS: [string, number][] = [
  ['PROPERTY', 1],
  ['HOUSE', 8],
  ['HARDSCAPE', 33],
  ['DECK', 42],
  ['WALLS', 9],
  ['FENCE', 34],
  ['PLANTERS', 52],
  ['STRUCTURES', 30],
  ['PLANTS', 3],
  ['OBJECTS', 5],
  ['CONTOURS', 23],
  ['WATER', 140],
  ['IRRIGATION', 3],
  ['MARKUP', 7],
  ['TEXT', 7],
  ['DIMENSIONS', 4],
];

class DxfWriter {
  out: string[] = [];
  g(code: number, v: string | number) {
    this.out.push(String(code), typeof v === 'number' ? (Number.isInteger(v) ? String(v) : v.toFixed(6)) : v);
  }
}

/** Export the plan as DXF (units: feet). */
export function exportDXF(project: Project): string {
  const w = new DxfWriter();
  const s = (m: number) => m / FT;
  w.g(0, 'SECTION');
  w.g(2, 'HEADER');
  w.g(9, '$ACADVER');
  w.g(1, 'AC1009');
  w.g(9, '$INSUNITS');
  w.g(70, 2);
  w.g(0, 'ENDSEC');
  w.g(0, 'SECTION');
  w.g(2, 'TABLES');
  w.g(0, 'TABLE');
  w.g(2, 'LAYER');
  w.g(70, LAYERS.length);
  for (const [name, color] of LAYERS) {
    w.g(0, 'LAYER');
    w.g(2, name);
    w.g(70, 0);
    w.g(62, color);
    w.g(6, 'CONTINUOUS');
  }
  w.g(0, 'ENDTAB');
  w.g(0, 'ENDSEC');
  w.g(0, 'SECTION');
  w.g(2, 'ENTITIES');
  const poly = (layer: string, pts: PathPoint[], closed: boolean) => {
    if (pts.length < 2) return;
    w.g(0, 'POLYLINE');
    w.g(8, layer);
    w.g(66, 1);
    w.g(70, closed ? 1 : 0);
    w.g(10, 0);
    w.g(20, 0);
    w.g(30, 0);
    const n = segCount(pts, closed);
    pts.forEach((p, i) => {
      w.g(0, 'VERTEX');
      w.g(8, layer);
      w.g(10, s(p.x));
      w.g(20, s(p.y));
      w.g(30, 0);
      if (p.b && i < n) w.g(42, p.b);
    });
    w.g(0, 'SEQEND');
  };
  const line = (layer: string, a: { x: number; y: number }, b: { x: number; y: number }) => {
    w.g(0, 'LINE');
    w.g(8, layer);
    w.g(10, s(a.x));
    w.g(20, s(a.y));
    w.g(30, 0);
    w.g(11, s(b.x));
    w.g(21, s(b.y));
    w.g(31, 0);
  };
  const circle = (layer: string, c: { x: number; y: number }, r: number) => {
    w.g(0, 'CIRCLE');
    w.g(8, layer);
    w.g(10, s(c.x));
    w.g(20, s(c.y));
    w.g(30, 0);
    w.g(40, s(r));
  };
  const text = (layer: string, p: { x: number; y: number }, h: number, t: string) => {
    w.g(0, 'TEXT');
    w.g(8, layer);
    w.g(10, s(p.x));
    w.g(20, s(p.y));
    w.g(30, 0);
    w.g(40, s(h));
    w.g(1, t.replace(/\n/g, ' '));
  };
  const layerFor = (o: AnyObject) =>
    ({ propertyLine: 'PROPERTY', house: 'HOUSE', hardscape: 'HARDSCAPE', deck: 'DECK', planter: 'PLANTERS', custom: 'STRUCTURES', pergola: 'STRUCTURES', kitchen: 'STRUCTURES', stairs: 'HARDSCAPE', terrainLine: 'CONTOURS' } as Record<string, string>)[o.type] ?? 'MARKUP';
  for (const o of project.objects) {
    if (o.hidden) continue;
    if (o.type === 'wall') {
      poly(o.kind === 'fence' || o.kind === 'railing' ? 'FENCE' : 'WALLS', o.points, o.closed);
      continue;
    }
    if (o.type === 'kitchen') {
      const fp = kitchenFootprint(o);
      if (fp) poly('STRUCTURES', fp.outer, true);
      continue;
    }
    if (o.type === 'plant') {
      const d = getPlantDef(o.species);
      circle('PLANTS', o, ((d?.spread ?? 1) / 2) * o.scale);
      continue;
    }
    if (o.type === 'item') {
      const d = getItemDef(o.item);
      const hw = ((d?.size[0] ?? 0.6) / 2) * o.scale,
        hd = ((d?.size[1] ?? 0.6) / 2) * o.scale;
      const c = Math.cos(o.rotation),
        sn = Math.sin(o.rotation);
      const corner = (x: number, y: number) => ({ x: o.x + x * c - y * sn, y: o.y + x * sn + y * c });
      poly('OBJECTS', [corner(-hw, -hd), corner(hw, -hd), corner(hw, hd), corner(-hw, hd)], true);
      continue;
    }
    if (o.type === 'label') {
      text('TEXT', o, o.size, o.text);
      continue;
    }
    if (o.type === 'markup') {
      if (o.kind === 'irrigationPipe') {
        poly('IRRIGATION', o.points, false);
        if (o.points.length >= 2) {
          const mid = o.points[Math.floor(o.points.length / 2)];
          text('IRRIGATION', mid, 0.22, [o.lineLabel ?? 'IR', o.pipeSize, o.zone].filter(Boolean).join(' '));
        }
      } else if (o.kind === 'sprinkler' && o.points.length >= 1) {
        const p = o.points[0];
        circle('IRRIGATION', p, 0.12);
        const rad = o.radius ?? 3.6;
        const sweep = o.sweep ?? 360;
        if (sweep >= 359) {
          circle('IRRIGATION', p, rad);
        } else {
          const a0 = ((o.bearing ?? 0) * Math.PI) / 180;
          const a1 = a0 + (sweep * Math.PI) / 180;
          w.g(0, 'ARC');
          w.g(8, 'IRRIGATION');
          w.g(10, s(p.x));
          w.g(20, s(p.y));
          w.g(30, 0);
          w.g(40, s(rad));
          w.g(50, ((a0 * 180) / Math.PI + 360) % 360);
          w.g(51, ((a1 * 180) / Math.PI + 360) % 360);
          line('IRRIGATION', p, { x: p.x + Math.cos(a0) * rad, y: p.y + Math.sin(a0) * rad });
          line('IRRIGATION', p, { x: p.x + Math.cos(a1) * rad, y: p.y + Math.sin(a1) * rad });
        }
      } else if (o.kind === 'irrigationValve' && o.points.length >= 1) {
        const p = o.points[0];
        const r = 0.18;
        poly('IRRIGATION', [{ x: p.x - r, y: p.y - r }, { x: p.x + r, y: p.y - r }, { x: p.x + r, y: p.y + r }, { x: p.x - r, y: p.y + r }], true);
        text('IRRIGATION', { x: p.x + r + 0.1, y: p.y }, 0.22, o.text || o.zone || 'VALVE');
      } else if (o.kind === 'text' || o.kind === 'symbol') text('TEXT', o.points[0], o.fontSize ?? 0.3, o.text ?? o.symbol ?? '');
      else if (o.kind === 'dimension' && o.points.length >= 2) {
        line('DIMENSIONS', o.points[0], o.points[1]);
        const L = Math.hypot(o.points[1].x - o.points[0].x, o.points[1].y - o.points[0].y);
        text('DIMENSIONS', { x: (o.points[0].x + o.points[1].x) / 2, y: (o.points[0].y + o.points[1].y) / 2 }, 0.25, `${(L / FT).toFixed(2)}'`);
      } else if (o.kind === 'callout' && o.points.length >= 2) {
        line('TEXT', o.points[0], o.points[1]);
        text('TEXT', o.points[1], o.fontSize ?? 0.3, o.text ?? '');
      } else poly('MARKUP', o.points, isClosedShape(o));
      continue;
    }
    if (o.type === 'hardscape' && (o.water || o.kind === 'pool' || o.kind === 'spa' || o.kind === 'pond' || o.kind === 'stream')) {
      poly('WATER', o.points, true);
      for (const h of o.holes ?? []) poly('WATER', h, true);
      continue;
    }
    if ('points' in o && Array.isArray((o as any).points)) {
      const closed = isClosedShape(o);
      poly(layerFor(o), (o as any).points, closed);
      for (const h of (o as any).holes ?? []) poly(layerFor(o), h, true);
    }
  }
  // contours
  try {
    const f = store.site().terrain;
    for (const c of contours(f, FT)) for (const [a, b] of c.segs) line('CONTOURS', a, b);
  } catch {
    /* no terrain */
  }
  w.g(0, 'ENDSEC');
  w.g(0, 'EOF');
  return w.out.join('\n');
}

/** Import DXF entities as markup linework or hardscape shapes, centered on `center`. */
export function importDXF(text: string, opts: { units: 'in' | 'ft' | 'm' | 'mm'; as: 'markup' | 'hardscape'; layer: string; center: { x: number; y: number } }): AnyObject[] {
  const parser = new DxfParser();
  const dxf = parser.parseSync(text) as any;
  if (!dxf || !dxf.entities) throw new Error('No entities found');
  const k = opts.units === 'in' ? IN : opts.units === 'ft' ? FT : opts.units === 'mm' ? 0.001 : 1;
  const shapes: { pts: PathPoint[]; closed: boolean }[] = [];
  const texts: { p: { x: number; y: number }; t: string; h: number }[] = [];
  for (const e of dxf.entities) {
    switch (e.type) {
      case 'LINE':
        shapes.push({ pts: e.vertices.map((v: any) => ({ x: v.x, y: v.y })), closed: false });
        break;
      case 'LWPOLYLINE':
      case 'POLYLINE':
        shapes.push({ pts: e.vertices.map((v: any) => ({ x: v.x, y: v.y, b: v.bulge || undefined })), closed: !!e.shape || !!(e.closed) });
        break;
      case 'CIRCLE': {
        const b = Math.tan(Math.PI / 8);
        const { x, y } = e.center,
          r = e.radius;
        shapes.push({ pts: [{ x: x + r, y, b }, { x, y: y + r, b }, { x: x - r, y, b }, { x, y: y - r, b }], closed: true });
        break;
      }
      case 'ARC': {
        let a0 = e.startAngle,
          a1 = e.endAngle;
        if (Math.abs(a0) > 2 * Math.PI + 0.01 || Math.abs(a1) > 2 * Math.PI + 0.01) {
          a0 = (a0 * Math.PI) / 180;
          a1 = (a1 * Math.PI) / 180;
        }
        let sweep = a1 - a0;
        if (sweep <= 0) sweep += Math.PI * 2;
        const { x, y } = e.center,
          r = e.radius;
        shapes.push({ pts: [{ x: x + r * Math.cos(a0), y: y + r * Math.sin(a0), b: Math.tan(sweep / 4) }, { x: x + r * Math.cos(a0 + sweep), y: y + r * Math.sin(a0 + sweep) }], closed: false });
        break;
      }
      case 'TEXT':
      case 'MTEXT': {
        const p = e.startPoint ?? e.position;
        if (p) texts.push({ p: { x: p.x, y: p.y }, t: String(e.text ?? '').replace(/\\P/g, '\n').replace(/\{|\}|\\[A-Za-z][^;]*;/g, ''), h: e.textHeight ?? e.height ?? 1 });
        break;
      }
    }
  }
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  for (const s of shapes)
    for (const p of s.pts) {
      minX = Math.min(minX, p.x);
      minY = Math.min(minY, p.y);
      maxX = Math.max(maxX, p.x);
      maxY = Math.max(maxY, p.y);
    }
  if (!isFinite(minX)) throw new Error('No supported geometry (lines, polylines, arcs, circles)');
  const cx = (minX + maxX) / 2,
    cy = (minY + maxY) / 2;
  const tr = (p: { x: number; y: number; b?: number }) => ({ x: (p.x - cx) * k + opts.center.x, y: (p.y - cy) * k + opts.center.y, b: p.b });
  const out: AnyObject[] = [];
  for (const s of shapes) {
    const pts = s.pts.map(tr);
    if (opts.as === 'hardscape' && s.closed && pts.length >= 3) {
      const h = newHardscape(pts, 'other');
      h.coping.enabled = false;
      out.push(h);
    } else out.push(newMarkup(s.closed ? 'rect' : 'line', opts.layer, pts, { color: '#5f3dc4', dash: 'solid', width: 1 }));
  }
  for (const t of texts) out.push(newMarkup('text', 'text', [tr(t.p)], { text: t.t, fontSize: t.h * k }));
  void tessellate;
  return out;
}
