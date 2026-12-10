// Construction page rendering.
import type { Page, PageBlock, PaperSize, Project, SectionObj } from '../model/types';
import type { SiteModel } from '../model/site';
import { drawPlan, getImage, type PlanView } from '../plan/render';
import { selectionBounds } from '../model/transform';
import { getPlantDef, getContainerSize } from '../plants/catalog';
import { drawPlantSymbol } from '../plants/symbols';
import { getItemDef } from '../items/catalog';
import { thumbs } from '../three/thumbs';
import { computeSmartData } from '../data/smartData';
import { fmtValue } from '../data/DataPanel';
import { FT, fmtLen } from '../lib/units';
import { drawSection } from './crossSection';
import { store } from '../app/store';

export const PAPER: Record<PaperSize, { label: string; w: number; h: number }> = {
  letter: { label: 'Letter 8.5×11"', w: 11, h: 8.5 },
  legal: { label: 'Legal 8.5×14"', w: 14, h: 8.5 },
  tabloid: { label: 'Tabloid 11×17"', w: 17, h: 11 },
  'arch-c': { label: 'ARCH C 18×24"', w: 24, h: 18 },
  'arch-d': { label: 'ARCH D 24×36"', w: 36, h: 24 },
  'arch-e': { label: 'ARCH E 36×48"', w: 48, h: 36 },
  a4: { label: 'A4', w: 11.69, h: 8.27 },
  a3: { label: 'A3', w: 16.54, h: 11.69 },
  a2: { label: 'A2', w: 23.39, h: 16.54 },
  a1: { label: 'A1', w: 33.11, h: 23.39 },
};

export function pageSize(p: Page): { w: number; h: number } {
  const s = PAPER[p.size];
  return p.orientation === 'landscape' ? { w: s.w, h: s.h } : { w: s.h, h: s.w };
}

/** Engineering scales: feet per inch (0 = fit). */
export const SCALES = [
  { v: 0, label: 'Fit to block' },
  { v: 4, label: '1/4" = 1\'' },
  { v: 8, label: '1/8" = 1\'' },
  { v: 10, label: '1" = 10\'' },
  { v: 16, label: '1/16" = 1\'' },
  { v: 20, label: '1" = 20\'' },
  { v: 30, label: '1" = 30\'' },
  { v: 40, label: '1" = 40\'' },
  { v: 50, label: '1" = 50\'' },
];

export function planViewFor(b: PageBlock, project: Project, dpi: number): PlanView {
  const w = b.w * dpi,
    h = b.h * dpi;
  const s = project.site;
  const bb = selectionBounds(project.objects.filter((o) => o.type !== 'markup' && o.type !== 'section' && !o.hidden)) ?? { minX: s.x, minY: s.y, maxX: s.x + s.width, maxY: s.y + s.depth };
  const minX = Math.min(bb.minX, s.x),
    minY = Math.min(bb.minY, s.y),
    maxX = Math.max(bb.maxX, s.x + s.width),
    maxY = Math.max(bb.maxY, s.y + s.depth);
  const scale = Number(b.props.scale ?? 0);
  const zoom = scale > 0 ? dpi / (scale * FT) : Math.min((w * 0.94) / (maxX - minX), (h * 0.94) / (maxY - minY));
  const cx = typeof b.props.cx === 'number' ? (b.props.cx as number) : (minX + maxX) / 2;
  const cy = typeof b.props.cy === 'number' ? (b.props.cy as number) : (minY + maxY) / 2;
  return { cx, cy, zoom, w, h };
}

export function scaleLabel(zoom: number, dpi: number): string {
  const ftPerIn = dpi / zoom / FT;
  const match = SCALES.find((s) => s.v && Math.abs(s.v - ftPerIn) < 0.05);
  return match ? match.label : `1" = ${ftPerIn.toFixed(1)}'`;
}

function text(ctx: CanvasRenderingContext2D, t: string, x: number, y: number, size: number, opts: { bold?: boolean; color?: string; align?: CanvasTextAlign; maxW?: number } = {}) {
  ctx.font = `${opts.bold ? 700 : 500} ${size}px Inter, system-ui, sans-serif`;
  ctx.fillStyle = opts.color ?? '#111';
  ctx.textAlign = opts.align ?? 'left';
  ctx.textBaseline = 'top';
  ctx.fillText(t, x, y, opts.maxW);
}

export function renderPage(ctx: CanvasRenderingContext2D, page: Page, project: Project, site: SiteModel, dpi: number, redraw?: () => void) {
  const { w, h } = pageSize(page);
  ctx.save();
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, w * dpi, h * dpi);
  ctx.strokeStyle = '#111';
  ctx.lineWidth = dpi * 0.02;
  ctx.strokeRect(0.25 * dpi, 0.25 * dpi, (w - 0.5) * dpi, (h - 0.5) * dpi);
  const planBlock = page.blocks.find((b) => b.kind === 'plan');
  const planView = planBlock ? planViewFor(planBlock, project, dpi) : null;
  const pageIndex = project.pages.indexOf(page);
  for (const b of page.blocks) {
    const x = b.x * dpi,
      y = b.y * dpi,
      bw = b.w * dpi,
      bh = b.h * dpi;
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, bw, bh);
    ctx.clip();
    ctx.translate(x, y);
    try {
      renderBlock(ctx, b, bw, bh, project, site, dpi, planView, pageIndex, redraw);
    } catch (e) {
      text(ctx, 'Block error', 6, 6, dpi * 0.12, { color: '#c00' });
    }
    ctx.restore();
    if (b.kind !== 'north' && b.kind !== 'scale') {
      ctx.strokeStyle = '#111';
      ctx.lineWidth = dpi * 0.012;
      ctx.strokeRect(x, y, bw, bh);
    }
  }
  ctx.restore();
}

function renderBlock(ctx: CanvasRenderingContext2D, b: PageBlock, bw: number, bh: number, project: Project, site: SiteModel, dpi: number, planView: PlanView | null, pageIndex: number, redraw?: () => void) {
  const fs = dpi * 0.11; // ~8pt
  const pad = dpi * 0.08;
  switch (b.kind) {
    case 'plan': {
      const v = planViewFor(b, project, dpi);
      const style = (b.props.style as string) === 'bw' ? 'bw' : 'color';
      drawPlan(
        ctx,
        v,
        project,
        site,
        {
          mode: style,
          textures: style === 'color',
          grid: false,
          contours: b.props.contours !== false,
          slopeMap: false,
          labels: b.props.showLabels !== false,
          dims: b.props.showDims ? 'all' : 'none',
          markup: true,
          stage: 'construction',
          selection: new Set(),
          hover: null,
          showSite: false,
          showBackground: b.props.background === true,
          hiddenTypes: new Set(),
          editor: false,
          textScale: dpi / 110,
          gridSize: FT,
        },
        redraw,
      );
      text(ctx, `SITE PLAN   SCALE: ${scaleLabel(v.zoom, dpi)}`, pad, bh - fs * 1.8, fs * 1.1, { bold: true });
      break;
    }
    case 'title': {
      const cfg = store.get().config;
      let yy = pad;
      if (cfg.logo) {
        const img = getImage(cfg.logo, redraw);
        if (img) {
          const lh = Math.min(bh * 0.18, dpi * 0.7);
          const lw = (img.naturalWidth / img.naturalHeight) * lh;
          ctx.drawImage(img, pad, yy, Math.min(lw, bw - pad * 2), lh);
          yy += lh + pad;
        }
      }
      text(ctx, project.info.company || cfg.company || 'Landscape Design', pad, yy, fs * 1.6, { bold: true, maxW: bw - pad * 2 });
      yy += fs * 2.4;
      ctx.fillStyle = '#111';
      ctx.fillRect(pad, yy, bw - pad * 2, dpi * 0.01);
      yy += fs;
      const rows: [string, string][] = [
        ['PROJECT', project.name],
        ['CLIENT', project.info.client],
        ['ADDRESS', project.info.address || project.site.address],
        ['DESIGNER', project.info.designer || cfg.designer],
        ['DATE', new Date().toLocaleDateString()],
        ['SHEET', `${pageIndex + 1} of ${project.pages.length}`],
      ];
      for (const [k, v] of rows) {
        text(ctx, k, pad, yy, fs * 0.8, { color: '#666', bold: true });
        yy += fs;
        text(ctx, v || '—', pad, yy, fs * 1.15, { maxW: bw - pad * 2 });
        yy += fs * 1.7;
      }
      if (project.info.notes) {
        text(ctx, 'NOTES', pad, yy, fs * 0.8, { color: '#666', bold: true });
        yy += fs;
        for (const line of project.info.notes.split('\n').slice(0, 6)) {
          text(ctx, line, pad, yy, fs, { maxW: bw - pad * 2 });
          yy += fs * 1.3;
        }
      }
      break;
    }
    case 'north': {
      const r = Math.min(bw, bh) * 0.38;
      ctx.translate(bw / 2, bh / 2);
      ctx.rotate((project.site.north * Math.PI) / 180);
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.strokeStyle = '#111';
      ctx.lineWidth = dpi * 0.012;
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, -r * 0.9);
      ctx.lineTo(r * 0.3, r * 0.4);
      ctx.lineTo(0, r * 0.15);
      ctx.closePath();
      ctx.fillStyle = '#111';
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(0, -r * 0.9);
      ctx.lineTo(-r * 0.3, r * 0.4);
      ctx.lineTo(0, r * 0.15);
      ctx.closePath();
      ctx.stroke();
      text(ctx, 'N', 0, -r * 0.6, r * 0.45, { bold: true, align: 'center', color: '#fff' });
      break;
    }
    case 'scale': {
      if (!planView) break;
      const ftPerIn = dpi / planView.zoom / FT;
      const nice = [5, 10, 20, 25, 40, 50, 100, 200].find((n) => (n / ftPerIn) * dpi <= bw * 0.85) ?? 5;
      const segs = 4;
      const total = (nice / ftPerIn) * dpi;
      const y0 = bh * 0.35;
      for (let i = 0; i < segs; i++) {
        ctx.fillStyle = i % 2 ? '#fff' : '#111';
        ctx.fillRect(pad + (total * i) / segs, y0, total / segs, dpi * 0.06);
      }
      ctx.strokeStyle = '#111';
      ctx.strokeRect(pad, y0, total, dpi * 0.06);
      text(ctx, '0', pad, y0 + dpi * 0.09, fs * 0.9, { align: 'center' });
      text(ctx, `${nice}'`, pad + total, y0 + dpi * 0.09, fs * 0.9, { align: 'center' });
      text(ctx, scaleLabel(planView.zoom, dpi), pad, y0 - fs * 1.3, fs * 0.9, { bold: true });
      break;
    }
    case 'plant-legend': {
      text(ctx, 'PLANT LEGEND', pad, pad, fs * 1.2, { bold: true });
      const groups = new Map<string, { sp: string; c: string; n: number; seed: number }>();
      for (const o of project.objects) if (o.type === 'plant' && !o.hidden) {
        const k = o.species + '|' + o.container;
        const g = groups.get(k);
        if (g) g.n++;
        else groups.set(k, { sp: o.species, c: o.container, n: 1, seed: o.seed });
      }
      const rowH = fs * 2.3;
      let yy = pad + fs * 2;
      text(ctx, 'QTY', bw - pad, yy - fs * 0.1, fs * 0.75, { bold: true, color: '#666', align: 'right' });
      yy += fs * 0.9;
      for (const g of [...groups.values()].sort((a, b) => (getPlantDef(a.sp)?.common ?? '').localeCompare(getPlantDef(b.sp)?.common ?? ''))) {
        if (yy + rowH > bh) break;
        const d = getPlantDef(g.sp);
        if (!d) continue;
        drawPlantSymbol(ctx, d, pad + rowH * 0.45, yy + rowH * 0.45, rowH * 0.42, { mode: (b.props.style as any) === 'color' ? 'color' : 'bw', seed: g.seed });
        text(ctx, d.common, pad + rowH, yy + fs * 0.1, fs, { bold: true, maxW: bw - rowH - pad * 4 });
        text(ctx, `${d.botanical} · ${getContainerSize(g.c)?.label ?? g.c}`, pad + rowH, yy + fs * 1.15, fs * 0.82, { color: '#444', maxW: bw - rowH - pad * 4 });
        text(ctx, String(g.n), bw - pad, yy + fs * 0.5, fs * 1.1, { bold: true, align: 'right' });
        yy += rowH;
      }
      if (!groups.size) text(ctx, 'No plants placed', pad, yy, fs, { color: '#777' });
      break;
    }
    case 'object-legend': {
      text(ctx, 'OBJECT LEGEND', pad, pad, fs * 1.2, { bold: true });
      const groups = new Map<string, number>();
      for (const o of project.objects) if (o.type === 'item' && !o.hidden) groups.set(o.item, (groups.get(o.item) ?? 0) + 1);
      const rowH = fs * 2.1;
      const cols = Math.max(1, Math.floor(bw / (dpi * 2.6)));
      const colW = (bw - pad * 2) / cols;
      let i = 0;
      for (const [id, n] of groups) {
        const col = i % cols,
          row = Math.floor(i / cols);
        const x0 = pad + col * colW,
          y0 = pad + fs * 2 + row * rowH;
        if (y0 + rowH > bh) break;
        const t = thumbs.get('item', id, 'persp', 128);
        if (t) ctx.drawImage(t, x0, y0, rowH * 0.95, rowH * 0.95);
        else {
          ctx.strokeStyle = '#999';
          ctx.strokeRect(x0, y0, rowH * 0.9, rowH * 0.9);
        }
        text(ctx, `${n} × ${getItemDef(id)?.name ?? id}`, x0 + rowH * 1.1, y0 + rowH * 0.3, fs, { maxW: colW - rowH * 1.3 });
        i++;
      }
      if (!groups.size) text(ctx, 'No objects placed', pad, pad + fs * 2, fs, { color: '#777' });
      break;
    }
    case 'data': {
      text(ctx, 'QUANTITIES', pad, pad, fs * 1.2, { bold: true });
      const data = computeSmartData(project, site);
      let yy = pad + fs * 2.2;
      for (const c of data.categories) {
        if (c.id === 'plants' || c.id === 'objects') continue;
        if (yy + fs * 3 > bh) break;
        text(ctx, c.label.toUpperCase(), pad, yy, fs * 0.9, { bold: true, color: '#2f5d3a' });
        yy += fs * 1.4;
        const cols = c.columns.slice(0, 4);
        const cw = (bw - pad * 2) * 0.55;
        const vw = ((bw - pad * 2) * 0.45) / cols.length;
        for (let k = 0; k < cols.length; k++) text(ctx, cols[k].label, pad + cw + vw * (k + 1), yy, fs * 0.75, { color: '#666', align: 'right', bold: true });
        yy += fs * 1.1;
        for (const r of c.rows) {
          if (yy + fs * 1.3 > bh) break;
          text(ctx, r.label, pad, yy, fs * 0.9, { maxW: cw - pad });
          for (let k = 0; k < cols.length; k++) text(ctx, fmtValue(r.values[cols[k].key]), pad + cw + vw * (k + 1), yy, fs * 0.9, { align: 'right', maxW: vw - 4 });
          yy += fs * 1.25;
        }
        yy += fs * 0.6;
      }
      break;
    }
    case 'text': {
      text(ctx, String(b.props.title ?? 'NOTES'), pad, pad, fs * 1.2, { bold: true });
      let yy = pad + fs * 2;
      for (const line of String(b.props.text ?? '').split('\n')) {
        text(ctx, line, pad, yy, fs, { maxW: bw - pad * 2 });
        yy += fs * 1.35;
      }
      break;
    }
    case 'image':
    case 'render': {
      const src = b.props.image as string | undefined;
      const img = src ? getImage(src, redraw) : null;
      if (img) {
        const s = Math.max(bw / img.naturalWidth, bh / img.naturalHeight);
        ctx.drawImage(img, (bw - img.naturalWidth * s) / 2, (bh - img.naturalHeight * s) / 2, img.naturalWidth * s, img.naturalHeight * s);
      } else {
        ctx.fillStyle = '#f1f3ef';
        ctx.fillRect(0, 0, bw, bh);
        text(ctx, b.kind === 'render' ? '3D view: select this block and click "Capture 3D view"' : 'Image: select this block to choose an image', bw / 2, bh / 2 - fs, fs, { align: 'center', color: '#777' });
      }
      break;
    }
    case 'section': {
      const sec = project.objects.find((o) => o.id === b.props.sectionId && o.type === 'section') as SectionObj | undefined ?? (project.objects.find((o) => o.type === 'section') as SectionObj | undefined);
      if (!sec) {
        text(ctx, 'Draw a cross-section line in Construction > Markup first', pad, pad, fs, { color: '#777' });
        break;
      }
      drawSection(ctx, { w: bw, h: bh }, sec, project, site, { dpi, exaggeration: Number(b.props.exaggeration ?? 1) });
      break;
    }
  }
  void fmtLen;
}

/** Render a page to a new canvas. */
export function pageCanvas(page: Page, project: Project, site: SiteModel, dpi: number): HTMLCanvasElement {
  const { w, h } = pageSize(page);
  const c = document.createElement('canvas');
  c.width = Math.round(w * dpi);
  c.height = Math.round(h * dpi);
  renderPage(c.getContext('2d')!, page, project, site, dpi);
  return c;
}
