// Cross-section drawing along a section line.
import type { AnyObject, ItemObj, PlantObj, Project, SectionObj, Vec2 } from '../model/types';
import type { SiteModel } from '../model/site';
import { prepared, kitchenFootprint } from '../model/site';
import { pointInPolygon, tessellate, closestOnSegment } from '../geom/path';
import { getPlantDef } from '../plants/catalog';
import { getItemDef } from '../items/catalog';
import { materials } from '../three/materials';
import { fmtLen } from '../lib/units';

interface Span {
  s0: number;
  s1: number;
  top: (s: number) => number;
  bottom: (s: number) => number;
  color: string;
  label?: string;
  roof?: { peak: number; s0: number; s1: number };
}

export function drawSection(ctx: CanvasRenderingContext2D, size: { w: number; h: number }, sec: SectionObj, project: Project, site: SiteModel, opts: { dpi: number; exaggeration: number }) {
  const { w, h } = size;
  const a = sec.a,
    b = sec.b;
  const L = Math.hypot(b.x - a.x, b.y - a.y);
  if (L < 0.1) return;
  const ux = (b.x - a.x) / L,
    uy = (b.y - a.y) / L;
  const at = (s: number): Vec2 => ({ x: a.x + ux * s, y: a.y + uy * s });
  const N = Math.max(60, Math.ceil(L / 0.1));
  const terr: number[] = [];
  for (let i = 0; i <= N; i++) {
    const p = at((L * i) / N);
    terr.push(site.terrain.heightAt(p.x, p.y));
  }
  const spans: Span[] = [];
  const intervals = (inside: (p: Vec2) => boolean): [number, number][] => {
    const out: [number, number][] = [];
    let start = -1;
    for (let i = 0; i <= N; i++) {
      const s = (L * i) / N;
      const ins = inside(at(s));
      if (ins && start < 0) start = s;
      if ((!ins || i === N) && start >= 0) {
        out.push([start, ins ? s : s - L / N]);
        start = -1;
      }
    }
    return out;
  };
  const ground = (s: number) => {
    const p = at(s);
    return site.terrain.heightAt(p.x, p.y);
  };
  for (const o of project.objects) {
    if (o.hidden) continue;
    let pr: { outer: Vec2[]; holes: Vec2[][] } | null = null;
    let color = '#999';
    let top: ((s: number) => number) | null = null;
    let bottom: (s: number) => number = (s) => ground(s) - 0.1;
    let label = '';
    switch (o.type) {
      case 'hardscape': {
        pr = prepared(o);
        const isWater = !!o.water || o.kind === 'pool' || o.kind === 'spa' || o.kind === 'pond' || o.kind === 'stream';
        if (isWater) {
          const depth = o.water?.depth ?? (o.kind === 'pool' ? 1.5 : o.kind === 'spa' ? 0.9 : 0.7);
          const drop = o.water?.waterLevel ?? 0.14;
          color = o.water?.waterColor ?? '#2a9fd6';
          top = (s) => site.hardscapeTopAt(o, at(s).x, at(s).y) - drop;
          bottom = (s) => site.hardscapeTopAt(o, at(s).x, at(s).y) - depth;
          label = o.water?.kind ?? o.kind;
        } else {
          color = materials.colorOf(o.surface.id);
          top = (s) => site.hardscapeTopAt(o, at(s).x, at(s).y);
          bottom = (s) => Math.min(top!(s) - o.thickness, ground(s));
          label = o.kind;
        }
        break;
      }
      case 'deck':
        pr = prepared(o);
        color = materials.colorOf(o.boards.material.id);
        top = () => site.deckTop(o);
        bottom = () => site.deckTop(o) - 0.3;
        label = 'deck';
        break;
      case 'planter':
        pr = prepared(o);
        color = materials.colorOf(o.wall.id);
        top = (s) => site.planterTopAt(o, at(s).x, at(s).y);
        label = 'planter';
        break;
      case 'custom':
        pr = prepared(o);
        color = materials.colorOf(o.material.id);
        top = () => site.customBase(o) + o.height;
        bottom = () => site.customBase(o);
        break;
      case 'kitchen': {
        const fp = kitchenFootprint(o);
        if (fp) pr = fp;
        color = materials.colorOf(o.counter.id);
        top = () => site.kitchenBase(o) + o.height;
        label = 'kitchen';
        break;
      }
      case 'house': {
        pr = prepared(o);
        color = '#d8d4cc';
        const wallTop = site.houseFloor(o) + o.wallHeight;
        top = () => wallTop;
        bottom = (s) => ground(s) - 0.3;
        label = 'house';
        const ivs = intervals((p) => pointInPolygon(p, pr!.outer));
        for (const [s0, s1] of ivs) spans.push({ s0, s1, top: top!, bottom, color, label, roof: o.roof.style !== 'flat' && o.roof.style !== 'none' ? { peak: wallTop + ((s1 - s0) / 2) * o.roof.pitch, s0: s0 - o.roof.overhang, s1: s1 + o.roof.overhang } : undefined });
        continue;
      }
      case 'wall': {
        const pts = tessellate(o.points, o.closed);
        const hw = o.thickness / 2;
        const ivs = intervals((p) => {
          for (let i = 0; i < pts.length - 1; i++) if (closestOnSegment(p, pts[i], pts[i + 1]).d <= Math.max(hw, 0.06)) return true;
          return o.closed && pts.length > 2 && closestOnSegment(p, pts[pts.length - 1], pts[0]).d <= hw;
        });
        for (const [s0, s1] of ivs) spans.push({ s0, s1, top: (s) => site.wallBaseAt(o, at(s).x, at(s).y) + o.height, bottom: (s) => ground(s) - 0.3, color: o.kind === 'fence' ? o.fence.color : materials.colorOf(o.material.id), label: o.kind });
        continue;
      }
    }
    if (!pr || !top) continue;
    const prr = pr;
    for (const [s0, s1] of intervals((p) => pointInPolygon(p, prr.outer) && !prr.holes.some((hh) => pointInPolygon(p, hh)))) spans.push({ s0, s1, top, bottom, color, label });
  }
  // plants & items within view depth
  const near: { s: number; o: PlantObj | ItemObj; d: number }[] = [];
  for (const o of project.objects) {
    if (o.hidden || (o.type !== 'plant' && o.type !== 'item')) continue;
    const s = (o.x - a.x) * ux + (o.y - a.y) * uy;
    const d = Math.abs(-(o.x - a.x) * uy + (o.y - a.y) * ux);
    if (s >= 0 && s <= L && d <= sec.depth) near.push({ s, o, d });
  }
  near.sort((p, q) => q.d - p.d);
  // vertical range
  let zmin = Math.min(...terr) - 0.6,
    zmax = Math.max(...terr) + 1;
  for (const sp of spans) zmax = Math.max(zmax, sp.top((sp.s0 + sp.s1) / 2) + 0.3, sp.roof?.peak ?? -Infinity);
  for (const n of near) {
    const ht = n.o.type === 'plant' ? (getPlantDef(n.o.species)?.height ?? 1) * n.o.scale : (getItemDef(n.o.item)?.size[2] ?? 1) * n.o.scale;
    zmax = Math.max(zmax, ground(n.s) + ht + 0.3);
  }
  const ex = Math.max(0.5, opts.exaggeration || 1);
  const padL = opts.dpi * 0.5,
    padB = opts.dpi * 0.35,
    padT = opts.dpi * 0.3;
  const sx = (w - padL - opts.dpi * 0.2) / L;
  const sz = Math.min(sx * ex, (h - padB - padT) / (zmax - zmin));
  const X = (s: number) => padL + s * sx;
  const Y = (z: number) => h - padB - (z - zmin) * sz;
  const fs = opts.dpi * 0.1;
  ctx.save();
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, w, h);
  // elevation grid
  ctx.strokeStyle = '#e3e3e3';
  ctx.lineWidth = 1;
  ctx.font = `500 ${fs}px Inter, sans-serif`;
  ctx.fillStyle = '#555';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  const step = (zmax - zmin) > 6 ? 1 : 0.3048;
  for (let z = Math.ceil(zmin / step) * step; z <= zmax; z += step) {
    ctx.beginPath();
    ctx.moveTo(padL, Y(z));
    ctx.lineTo(w - opts.dpi * 0.2, Y(z));
    ctx.stroke();
    ctx.fillText(fmtLen(z, { short: true }), padL - 4, Y(z));
  }
  // plants/items behind (silhouettes)
  for (const n of near) {
    const g = ground(n.s);
    const x = X(n.s);
    if (n.o.type === 'plant') {
      const d = getPlantDef(n.o.species);
      const ht = (d?.height ?? 1) * n.o.scale,
        sp = (d?.spread ?? 1) * n.o.scale;
      ctx.globalAlpha = 0.55 + 0.4 * (1 - n.d / Math.max(0.01, sec.depth));
      const tree = ht > 2.5;
      if (tree) {
        ctx.strokeStyle = '#5b4636';
        ctx.lineWidth = Math.max(1.5, sx * 0.15);
        ctx.beginPath();
        ctx.moveTo(x, Y(g));
        ctx.lineTo(x, Y(g + ht * 0.45));
        ctx.stroke();
      }
      ctx.fillStyle = d?.foliage ?? '#4c7a36';
      ctx.strokeStyle = '#2d4a22';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.ellipse(x, Y(g + (tree ? ht * 0.62 : ht * 0.5)), (sp / 2) * sx, (tree ? ht * 0.4 : ht * 0.5) * sz, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.globalAlpha = 1;
    } else {
      const d = getItemDef(n.o.item);
      const ht = (d?.size[2] ?? 0.8) * n.o.scale,
        wd = (d?.size[0] ?? 0.6) * n.o.scale;
      const base = site.surfaceAt(n.o.x, n.o.y, n.o.id).h;
      ctx.strokeStyle = '#666';
      ctx.fillStyle = 'rgba(160,160,160,0.25)';
      ctx.fillRect(x - (wd / 2) * sx, Y(base + ht), wd * sx, ht * sz);
      ctx.strokeRect(x - (wd / 2) * sx, Y(base + ht), wd * sx, ht * sz);
    }
  }
  // terrain
  ctx.beginPath();
  ctx.moveTo(X(0), Y(zmin));
  for (let i = 0; i <= N; i++) ctx.lineTo(X((L * i) / N), Y(terr[i]));
  ctx.lineTo(X(L), Y(zmin));
  ctx.closePath();
  ctx.fillStyle = '#e9dcc6';
  ctx.fill();
  ctx.save();
  ctx.clip();
  ctx.strokeStyle = 'rgba(120,90,60,0.35)';
  for (let k = -h; k < w; k += opts.dpi * 0.08) {
    ctx.beginPath();
    ctx.moveTo(k, h);
    ctx.lineTo(k + h, 0);
    ctx.stroke();
  }
  ctx.restore();
  ctx.beginPath();
  for (let i = 0; i <= N; i++) {
    const x = X((L * i) / N),
      y = Y(terr[i]);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.strokeStyle = '#3d2b1a';
  ctx.lineWidth = Math.max(1.5, opts.dpi * 0.012);
  ctx.stroke();
  // cut objects
  for (const sp of spans) {
    const n = Math.max(2, Math.ceil(((sp.s1 - sp.s0) / L) * N));
    ctx.beginPath();
    for (let i = 0; i <= n; i++) {
      const s = sp.s0 + ((sp.s1 - sp.s0) * i) / n;
      if (i === 0) ctx.moveTo(X(s), Y(sp.top(s)));
      else ctx.lineTo(X(s), Y(sp.top(s)));
    }
    for (let i = n; i >= 0; i--) {
      const s = sp.s0 + ((sp.s1 - sp.s0) * i) / n;
      ctx.lineTo(X(s), Y(sp.bottom(s)));
    }
    ctx.closePath();
    ctx.fillStyle = sp.color;
    ctx.fill();
    ctx.strokeStyle = '#111';
    ctx.lineWidth = Math.max(1, opts.dpi * 0.01);
    ctx.stroke();
    if (sp.roof) {
      const t0 = sp.top(sp.s0);
      ctx.beginPath();
      ctx.moveTo(X(sp.roof.s0), Y(t0 - 0.2));
      ctx.lineTo(X((sp.s0 + sp.s1) / 2), Y(sp.roof.peak));
      ctx.lineTo(X(sp.roof.s1), Y(t0 - 0.2));
      ctx.fillStyle = '#6b6f75';
      ctx.fill();
      ctx.stroke();
    }
    if (sp.label && (sp.s1 - sp.s0) * sx > fs * 4) {
      const mid = (sp.s0 + sp.s1) / 2;
      ctx.fillStyle = '#111';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillText(`${sp.label} ${fmtLen(sp.top(mid), { short: true })}`, X(mid), Y(sp.top(mid)) - 3);
    }
  }
  ctx.textAlign = 'left';
  ctx.textBaseline = 'bottom';
  ctx.fillStyle = '#111';
  ctx.font = `700 ${fs * 1.3}px Inter, sans-serif`;
  ctx.fillText(`SECTION ${sec.label}–${sec.label}′${ex !== 1 ? `  (vertical ×${ex})` : ''}`, padL, h - 4);
  ctx.restore();
}
