// 2D top-view plan symbols in landscape-architecture style.
// 'color' mode: foliage-tinted fills with soft outline and shading, flower accents.
// 'bw' mode: black line-work on white for construction plans.
// Detail scales with radius: tiny symbols draw a plain disc, medium symbols skip interior detail.
import type { PlantDef, PlantSymbol, PlantSymbolOptions } from './types';
import { Rng, hashString } from '../lib/random';

export const PLANT_SYMBOL_LABELS: Record<PlantSymbol, string> = {
  'canopy-scallop': 'Scalloped Canopy',
  'canopy-branch': 'Branching Canopy',
  'canopy-circle': 'Clean Circle Canopy',
  'conifer-star': 'Conifer Star',
  'palm-fronds': 'Palm Fronds',
  'shrub-cloud': 'Shrub Cloud',
  'shrub-dots': 'Stippled Shrub',
  'shrub-star': 'Spiky Shrub',
  'flower-burst': 'Flower Burst',
  'grass-tuft': 'Grass Tuft',
  'succulent-rosette': 'Succulent Rosette',
  'cactus-ribs': 'Cactus Ribs',
  'groundcover-hatch': 'Groundcover Hatch',
  'simple-circle': 'Simple Circle',
  'cross-circle': 'Circle with Cross',
};

type C = CanvasRenderingContext2D;
type RGB = [number, number, number];

function hex(h: string | undefined, fallback: RGB): RGB {
  if (!h || !/^#[0-9a-f]{6}$/i.test(h)) return fallback;
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function mixc(a: RGB, b: RGB, t: number): RGB {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}
function css(c: RGB, a = 1): string {
  return `rgba(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])},${a})`;
}
const WHITE: RGB = [255, 255, 255];
const BLACK: RGB = [0, 0, 0];

interface Pal {
  bw: boolean;
  base: RGB;
  line: string;
  detail: string;
  accent: string | null;
  lw: number;
}

const TREE_SYMBOLS = new Set<PlantSymbol>(['canopy-scallop', 'canopy-branch', 'canopy-circle', 'conifer-star', 'palm-fronds']);

export function drawPlantSymbol(ctx: C, def: PlantDef, cx: number, cy: number, radiusPx: number, opts: PlantSymbolOptions): void {
  const r = radiusPx;
  if (!(r > 0) || !Number.isFinite(r) || !Number.isFinite(cx) || !Number.isFinite(cy)) return;
  const style = opts.style ?? def.symbol;
  const bw = opts.mode === 'bw';
  const rng = new Rng(((opts.seed >>> 0) ^ hashString(def.id)) >>> 0);
  const base = hex(def.foliage, [90, 130, 70]);
  const flower = def.flower ? hex(def.flower, WHITE) : null;
  const pal: Pal = {
    bw,
    base,
    line: bw ? '#000000' : css(mixc(base, BLACK, 0.5), 0.9),
    detail: bw ? '#000000' : css(mixc(base, BLACK, 0.32), 0.75),
    accent: flower ? (bw ? '#000000' : css(flower, 1)) : null,
    lw: Math.max(0.6, Math.min(2.6, r * 0.035)),
  };

  ctx.save();
  ctx.translate(cx, cy);
  if (opts.rotation) ctx.rotate(opts.rotation);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  ctx.setLineDash([]);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  if (r < 5) {
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fillStyle = bw ? '#ffffff' : css(base, 0.95);
    ctx.fill();
    ctx.lineWidth = Math.max(0.5, r * 0.18);
    ctx.strokeStyle = pal.line;
    ctx.stroke();
  } else {
    const detail = r >= 14;
    if (!bw && TREE_SYMBOLS.has(style) && r >= 10) shadow(ctx, r);
    switch (style) {
      case 'canopy-scallop': canopyScallop(ctx, r, pal, rng, detail); break;
      case 'canopy-branch': canopyBranch(ctx, r, pal, rng, detail); break;
      case 'canopy-circle': canopyCircle(ctx, r, pal, detail); break;
      case 'conifer-star': coniferStar(ctx, r, pal, rng, detail); break;
      case 'palm-fronds': palmFronds(ctx, r, pal, rng, detail, def.form === 'fan-palm', def.form === 'banana'); break;
      case 'shrub-cloud': shrubCloud(ctx, r, pal, rng, detail); break;
      case 'shrub-dots': shrubDots(ctx, r, pal, rng, detail); break;
      case 'shrub-star': shrubStar(ctx, r, pal, rng, detail); break;
      case 'flower-burst': flowerBurst(ctx, r, pal, rng, detail); break;
      case 'grass-tuft': grassTuft(ctx, r, pal, rng, detail); break;
      case 'succulent-rosette': succulentRosette(ctx, r, pal, rng, detail); break;
      case 'cactus-ribs': cactusRibs(ctx, r, pal, rng, detail, def.form === 'paddle-cactus'); break;
      case 'groundcover-hatch': groundcoverHatch(ctx, r, pal, rng, detail); break;
      case 'cross-circle': simpleCircle(ctx, r, pal, true); break;
      case 'simple-circle':
      default: simpleCircle(ctx, r, pal, false); break;
    }
    // Flower accents on shrub-type symbols in color mode.
    const showyTree = def.category === 'ornamental-tree' || def.category === 'fruit-tree' || def.category === 'evergreen-tree';
    if (!bw && pal.accent && detail && (style === 'shrub-cloud' || style === 'shrub-dots' || (style === 'canopy-scallop' && showyTree) || style === 'groundcover-hatch' || style === 'grass-tuft')) {
      accents(ctx, r * (style === 'canopy-scallop' ? 0.8 : 0.75), pal.accent, rng, Math.round(Math.min(26, r / (style === 'canopy-scallop' ? 4 : 2.6))), Math.max(1.2, r * 0.05));
    }
  }

  if (opts.selected) {
    const rr = r + Math.max(3, r * 0.08);
    ctx.beginPath();
    ctx.arc(0, 0, rr, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(43,140,255,0.28)';
    ctx.lineWidth = Math.max(4, r * 0.06);
    ctx.stroke();
    ctx.strokeStyle = '#2b8cff';
    ctx.lineWidth = Math.max(1.5, Math.min(3, r * 0.025));
    ctx.stroke();
  }
  ctx.restore();
}

// ------------------------------------------------------------------ fills

function fillBody(ctx: C, r: number, p: Pal, alpha = 1) {
  if (p.bw) {
    ctx.fillStyle = '#ffffff';
  } else {
    const g = ctx.createRadialGradient(-r * 0.32, -r * 0.36, r * 0.05, 0, 0, r * 1.05);
    g.addColorStop(0, css(mixc(p.base, WHITE, 0.32), alpha));
    g.addColorStop(0.55, css(p.base, alpha));
    g.addColorStop(1, css(mixc(p.base, BLACK, 0.18), alpha));
    ctx.fillStyle = g;
  }
  ctx.fill();
}
function outline(ctx: C, p: Pal, k = 1) {
  ctx.strokeStyle = p.line;
  ctx.lineWidth = p.lw * k;
  ctx.stroke();
}
function shadow(ctx: C, r: number) {
  ctx.beginPath();
  ctx.arc(r * 0.07, r * 0.09, r * 0.98, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(0,0,0,0.16)';
  ctx.fill();
}
function accents(ctx: C, r: number, color: string, rng: Rng, n: number, size: number) {
  ctx.fillStyle = color;
  for (let i = 0; i < n; i++) {
    const a = rng.range(0, Math.PI * 2), d = r * Math.sqrt(rng.range(0.1, 1));
    ctx.beginPath();
    ctx.arc(Math.cos(a) * d, Math.sin(a) * d, size * rng.range(0.7, 1.2), 0, Math.PI * 2);
    ctx.fill();
  }
}
function centerDot(ctx: C, r: number, p: Pal) {
  ctx.beginPath();
  ctx.arc(0, 0, Math.max(1, r * 0.05), 0, Math.PI * 2);
  ctx.fillStyle = p.line;
  ctx.fill();
}

// ------------------------------------------------------------------ path builders

function scallopPath(ctx: C, r: number, n: number, depth: number, phase: number, rng: Rng) {
  ctx.beginPath();
  const inner = r * (1 - depth);
  for (let i = 0; i <= n; i++) {
    const a = phase + (i / n) * Math.PI * 2;
    const x = Math.cos(a) * inner, y = Math.sin(a) * inner;
    if (i === 0) ctx.moveTo(x, y);
    else {
      const am = phase + ((i - 0.5) / n) * Math.PI * 2;
      const bump = r * (1 + depth * rng.range(0.6, 1.1));
      ctx.quadraticCurveTo(Math.cos(am) * bump, Math.sin(am) * bump, x, y);
    }
  }
  ctx.closePath();
}
function starPath(ctx: C, rOut: number, rIn: number, n: number, phase: number, rng: Rng, jitter = 0.08) {
  ctx.beginPath();
  for (let i = 0; i < n * 2; i++) {
    const a = phase + (i / (n * 2)) * Math.PI * 2;
    const rr = (i % 2 === 0 ? rOut : rIn) * (1 - jitter * rng.float());
    const x = Math.cos(a) * rr, y = Math.sin(a) * rr;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
}
function wobblePath(ctx: C, r: number, amp: number, n: number, rng: Rng | [number, number]) {
  const [k, k2] = Array.isArray(rng) ? rng : [rng.range(0, 10), rng.range(0, 10)];
  const steps = Math.max(24, Math.min(96, Math.round(r * 1.5)));
  ctx.beginPath();
  for (let i = 0; i <= steps; i++) {
    const a = (i / steps) * Math.PI * 2;
    const rr = r * (1 - amp + amp * (0.5 + 0.3 * Math.sin(a * n + k) + 0.2 * Math.sin(a * (n + 3) + k2)));
    const x = Math.cos(a) * rr, y = Math.sin(a) * rr;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
}
function circlePath(ctx: C, r: number) {
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
}

// ------------------------------------------------------------------ styles

function canopyScallop(ctx: C, r: number, p: Pal, rng: Rng, detail: boolean) {
  const n = Math.max(7, Math.min(18, Math.round(r / 4.5) + rng.int(0, 2)));
  const phase = rng.range(0, Math.PI * 2);
  scallopPath(ctx, r, n, 0.11, phase, rng);
  fillBody(ctx, r, p);
  outline(ctx, p, 1.1);
  if (!detail) return;
  ctx.strokeStyle = p.detail;
  ctx.lineWidth = p.lw * 0.7;
  scallopPath(ctx, r * 0.62, Math.max(6, n - 4), 0.12, phase + 0.3, rng);
  if (!p.bw) {
    ctx.fillStyle = css(mixc(p.base, WHITE, 0.12), 0.35);
    ctx.fill();
  }
  ctx.stroke();
  const nb = rng.int(5, 7);
  for (let i = 0; i < nb; i++) {
    const a = phase + (i / nb) * Math.PI * 2 + rng.range(-0.2, 0.2);
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * r * 0.08, Math.sin(a) * r * 0.08);
    ctx.lineTo(Math.cos(a) * r * 0.4, Math.sin(a) * r * 0.4);
    ctx.stroke();
  }
  centerDot(ctx, r, p);
}

function canopyBranch(ctx: C, r: number, p: Pal, rng: Rng, detail: boolean) {
  wobblePath(ctx, r, 0.06, 7, rng);
  fillBody(ctx, r, p, p.bw ? 1 : 0.82);
  outline(ctx, p, 0.9);
  const nb = detail ? rng.int(5, 7) : 4;
  ctx.strokeStyle = p.detail;
  const branch = (x: number, y: number, a: number, len: number, w: number, depth: number) => {
    const ex = x + Math.cos(a) * len, ey = y + Math.sin(a) * len;
    ctx.lineWidth = w;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(ex, ey);
    ctx.stroke();
    if (depth > 0 && detail) {
      branch(ex, ey, a + rng.range(0.3, 0.6), len * 0.55, w * 0.65, depth - 1);
      branch(ex, ey, a - rng.range(0.3, 0.6), len * 0.55, w * 0.65, depth - 1);
    }
  };
  const phase = rng.range(0, Math.PI * 2);
  for (let i = 0; i < nb; i++) branch(0, 0, phase + (i / nb) * Math.PI * 2 + rng.range(-0.25, 0.25), r * 0.5, p.lw * 1.1, 2);
  centerDot(ctx, r, p);
}

function canopyCircle(ctx: C, r: number, p: Pal, detail: boolean) {
  circlePath(ctx, r);
  fillBody(ctx, r, p);
  outline(ctx, p, 1.3);
  if (!detail) return;
  circlePath(ctx, r * 0.8);
  ctx.strokeStyle = p.detail;
  ctx.lineWidth = p.lw * 0.6;
  ctx.stroke();
  const s = r * 0.12;
  ctx.beginPath();
  ctx.moveTo(-s, 0); ctx.lineTo(s, 0);
  ctx.moveTo(0, -s); ctx.lineTo(0, s);
  ctx.stroke();
}

function coniferStar(ctx: C, r: number, p: Pal, rng: Rng, detail: boolean) {
  const n = Math.max(10, Math.min(40, Math.round(r / 2.4)));
  const phase = rng.range(0, Math.PI * 2);
  starPath(ctx, r, r * 0.8, n, phase, rng, 0.06);
  fillBody(ctx, r, p);
  outline(ctx, p, 0.9);
  if (!detail) return;
  ctx.strokeStyle = p.detail;
  ctx.lineWidth = p.lw * 0.5;
  ctx.beginPath();
  for (let i = 0; i < n; i++) {
    const a = phase + (i / n) * Math.PI * 2;
    ctx.moveTo(Math.cos(a) * r * 0.1, Math.sin(a) * r * 0.1);
    ctx.lineTo(Math.cos(a) * r * 0.92, Math.sin(a) * r * 0.92);
  }
  ctx.stroke();
  starPath(ctx, r * 0.5, r * 0.4, Math.max(6, Math.round(n / 2)), phase + 0.1, rng, 0.05);
  ctx.stroke();
  centerDot(ctx, r, p);
}

function palmFronds(ctx: C, r: number, p: Pal, rng: Rng, detail: boolean, fan: boolean, broad: boolean) {
  const n = fan ? rng.int(10, 14) : rng.int(7, 11);
  const phase = rng.range(0, Math.PI * 2);
  if (!p.bw) {
    circlePath(ctx, r * 0.98);
    ctx.fillStyle = css(p.base, 0.12);
    ctx.fill();
  }
  for (let i = 0; i < n; i++) {
    const a = phase + (i / n) * Math.PI * 2 + rng.range(-0.12, 0.12);
    const len = r * rng.range(0.85, 1);
    ctx.save();
    ctx.rotate(a);
    ctx.beginPath();
    if (fan) {
      const half = Math.PI / n * 0.95;
      ctx.moveTo(r * 0.12, 0);
      ctx.lineTo(Math.cos(-half) * len, Math.sin(-half) * len);
      ctx.arc(0, 0, len, -half, half);
      ctx.closePath();
    } else {
      const w = len * (broad ? 0.22 : 0.13);
      ctx.moveTo(r * 0.08, 0);
      ctx.quadraticCurveTo(len * 0.5, -w * 2, len, 0);
      ctx.quadraticCurveTo(len * 0.5, w * 2, r * 0.08, 0);
      ctx.closePath();
    }
    fillBody(ctx, r, p);
    outline(ctx, p, 0.8);
    if (detail) {
      ctx.strokeStyle = p.detail;
      ctx.lineWidth = p.lw * 0.5;
      ctx.beginPath();
      if (fan) {
        for (let k = -2; k <= 2; k++) {
          const b = (k / 2.5) * (Math.PI / n);
          ctx.moveTo(r * 0.18, 0);
          ctx.lineTo(Math.cos(b) * len * 0.95, Math.sin(b) * len * 0.95);
        }
      } else {
        ctx.moveTo(r * 0.1, 0);
        ctx.lineTo(len * 0.97, 0);
        if (!broad) {
          const m = Math.max(3, Math.round(len / 6));
          for (let k = 1; k < m; k++) {
            const x = r * 0.1 + ((len - r * 0.1) * k) / m;
            const w = len * 0.13 * Math.sin((Math.PI * k) / m) * 1.6;
            ctx.moveTo(x, 0); ctx.lineTo(x + w * 0.6, -w);
            ctx.moveTo(x, 0); ctx.lineTo(x + w * 0.6, w);
          }
        }
      }
      ctx.stroke();
    }
    ctx.restore();
  }
  circlePath(ctx, Math.max(1.5, r * 0.1));
  ctx.fillStyle = p.bw ? '#ffffff' : css(mixc(p.base, [120, 90, 60], 0.6), 1);
  ctx.fill();
  outline(ctx, p, 0.8);
}

function shrubCloud(ctx: C, r: number, p: Pal, rng: Rng, detail: boolean) {
  const n = Math.max(6, Math.min(12, Math.round(r / 5) + rng.int(3, 5)));
  const phase = rng.range(0, Math.PI * 2);
  ctx.beginPath();
  const inner = r * 0.82;
  for (let i = 0; i <= n; i++) {
    const a = phase + (i / n) * Math.PI * 2;
    const x = Math.cos(a) * inner, y = Math.sin(a) * inner;
    if (i === 0) ctx.moveTo(x, y);
    else {
      const am = phase + ((i - 0.5) / n) * Math.PI * 2;
      const bump = r * rng.range(1.0, 1.12);
      ctx.quadraticCurveTo(Math.cos(am) * bump, Math.sin(am) * bump, x, y);
    }
  }
  ctx.closePath();
  fillBody(ctx, r, p);
  outline(ctx, p);
  if (!detail) return;
  ctx.strokeStyle = p.detail;
  ctx.lineWidth = p.lw * 0.6;
  const k = rng.int(3, 5);
  for (let i = 0; i < k; i++) {
    const a = rng.range(0, Math.PI * 2), d = r * rng.range(0.2, 0.5), s = r * rng.range(0.12, 0.2);
    ctx.beginPath();
    ctx.arc(Math.cos(a) * d, Math.sin(a) * d, s, a + 0.6, a + 2.6);
    ctx.stroke();
  }
}

function shrubDots(ctx: C, r: number, p: Pal, rng: Rng, detail: boolean) {
  wobblePath(ctx, r, 0.07, 9, rng);
  fillBody(ctx, r, p);
  outline(ctx, p);
  const n = detail ? Math.max(8, Math.min(160, Math.round((r * r) / 14))) : Math.round(r);
  ctx.fillStyle = p.detail;
  for (let i = 0; i < n; i++) {
    const a = rng.range(0, Math.PI * 2), d = r * 0.82 * Math.sqrt(rng.float());
    ctx.beginPath();
    ctx.arc(Math.cos(a) * d, Math.sin(a) * d, Math.max(0.5, p.lw * rng.range(0.45, 0.8)), 0, Math.PI * 2);
    ctx.fill();
  }
}

function shrubStar(ctx: C, r: number, p: Pal, rng: Rng, detail: boolean) {
  const n = rng.int(8, 13);
  const phase = rng.range(0, Math.PI * 2);
  starPath(ctx, r, r * 0.55, n, phase, rng, 0.12);
  fillBody(ctx, r, p);
  outline(ctx, p, 0.9);
  if (!detail) return;
  ctx.strokeStyle = p.detail;
  ctx.lineWidth = p.lw * 0.6;
  ctx.beginPath();
  for (let i = 0; i < n; i++) {
    const a = phase + (i / n) * Math.PI * 2;
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(a) * r * 0.85, Math.sin(a) * r * 0.85);
  }
  ctx.stroke();
}

function flowerBurst(ctx: C, r: number, p: Pal, rng: Rng, detail: boolean) {
  const n = rng.int(5, 8);
  const phase = rng.range(0, Math.PI * 2);
  const pr = r * 0.42, pd = r * 0.56;
  ctx.beginPath();
  for (let i = 0; i < n; i++) {
    const a = phase + (i / n) * Math.PI * 2;
    ctx.moveTo(Math.cos(a) * pd + pr, Math.sin(a) * pd);
    ctx.arc(Math.cos(a) * pd, Math.sin(a) * pd, pr, 0, Math.PI * 2);
  }
  ctx.moveTo(r * 0.55, 0);
  ctx.arc(0, 0, r * 0.55, 0, Math.PI * 2);
  fillBody(ctx, r, p);
  // Outline each petal lobe.
  ctx.strokeStyle = p.line;
  ctx.lineWidth = p.lw * 0.8;
  for (let i = 0; i < n; i++) {
    const a = phase + (i / n) * Math.PI * 2;
    ctx.beginPath();
    ctx.arc(Math.cos(a) * pd, Math.sin(a) * pd, pr, a - 1.9, a + 1.9);
    ctx.stroke();
  }
  circlePath(ctx, r * 0.24);
  ctx.fillStyle = p.bw ? '#ffffff' : p.accent ?? css(mixc(p.base, WHITE, 0.4));
  ctx.fill();
  outline(ctx, p, 0.8);
  if (detail && p.accent && !p.bw) accents(ctx, r * 0.8, p.accent, rng, Math.round(Math.min(18, r / 3)), Math.max(1.2, r * 0.05));
  if (detail && p.bw) {
    ctx.fillStyle = '#000000';
    accents(ctx, r * 0.18, '#000000', rng, 5, Math.max(0.6, p.lw * 0.5));
  }
}

function grassTuft(ctx: C, r: number, p: Pal, rng: Rng, detail: boolean) {
  circlePath(ctx, r * 0.95);
  if (p.bw) ctx.fillStyle = '#ffffff';
  else ctx.fillStyle = css(p.base, 0.3);
  ctx.fill();
  const n = detail ? Math.max(12, Math.min(44, Math.round(r * 0.9))) : 10;
  ctx.strokeStyle = p.bw ? '#000000' : css(mixc(p.base, BLACK, 0.25), 0.95);
  for (let i = 0; i < n; i++) {
    const a = rng.range(0, Math.PI * 2);
    const len = r * rng.range(0.6, 0.98);
    const bend = rng.range(-0.5, 0.5);
    const ex = Math.cos(a) * len, ey = Math.sin(a) * len;
    const mx = Math.cos(a + bend) * len * 0.55, my = Math.sin(a + bend) * len * 0.55;
    ctx.lineWidth = p.lw * rng.range(0.55, 0.9);
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * r * 0.05, Math.sin(a) * r * 0.05);
    ctx.quadraticCurveTo(mx, my, ex, ey);
    ctx.stroke();
  }
  circlePath(ctx, r * 0.95);
  ctx.strokeStyle = p.bw ? '#000000' : css(mixc(p.base, BLACK, 0.4), 0.5);
  ctx.lineWidth = p.lw * 0.6;
  ctx.stroke();
}

function lens(ctx: C, len: number, w: number) {
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.quadraticCurveTo(len * 0.45, -w, len, 0);
  ctx.quadraticCurveTo(len * 0.45, w, 0, 0);
  ctx.closePath();
}

function succulentRosette(ctx: C, r: number, p: Pal, rng: Rng, detail: boolean) {
  const rings = detail ? 3 : 2;
  const phase = rng.range(0, Math.PI * 2);
  for (let k = 0; k < rings; k++) {
    const rr = r * (1 - k * 0.3);
    const n = [9, 7, 5][k] + rng.int(0, 2);
    for (let i = 0; i < n; i++) {
      const a = phase + (i / n) * Math.PI * 2 + k * 0.4;
      ctx.save();
      ctx.rotate(a);
      lens(ctx, rr, ((Math.PI * 2 * rr) / n) * 0.42);
      if (p.bw) ctx.fillStyle = '#ffffff';
      else ctx.fillStyle = css(mixc(p.base, k === rings - 1 ? WHITE : BLACK, 0.1 + k * 0.08));
      ctx.fill();
      outline(ctx, p, 0.75);
      if (detail) {
        ctx.beginPath();
        ctx.moveTo(rr * 0.15, 0);
        ctx.lineTo(rr * 0.85, 0);
        ctx.strokeStyle = p.detail;
        ctx.lineWidth = p.lw * 0.4;
        ctx.stroke();
      }
      ctx.restore();
    }
  }
}

function cactusRibs(ctx: C, r: number, p: Pal, rng: Rng, detail: boolean, paddle: boolean) {
  if (paddle) {
    const n = rng.int(4, 6);
    for (let i = 0; i < n; i++) {
      const a = rng.range(0, Math.PI * 2), d = i === 0 ? 0 : r * rng.range(0.3, 0.55);
      ctx.save();
      ctx.translate(Math.cos(a) * d, Math.sin(a) * d);
      ctx.rotate(rng.range(0, Math.PI));
      ctx.beginPath();
      ctx.ellipse(0, 0, r * 0.42, r * 0.26, 0, 0, Math.PI * 2);
      fillBody(ctx, r * 0.5, p);
      outline(ctx, p, 0.8);
      if (detail) {
        ctx.fillStyle = p.detail;
        for (let k = 0; k < 6; k++) {
          ctx.beginPath();
          ctx.arc(rng.range(-0.3, 0.3) * r, rng.range(-0.17, 0.17) * r, Math.max(0.5, p.lw * 0.45), 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.restore();
    }
    return;
  }
  const n = Math.max(8, Math.min(22, Math.round(r / 2.2)));
  const phase = rng.range(0, Math.PI * 2);
  scallopPath(ctx, r, n, 0.05, phase, rng);
  fillBody(ctx, r, p);
  outline(ctx, p);
  ctx.strokeStyle = p.detail;
  ctx.lineWidth = p.lw * 0.6;
  ctx.beginPath();
  for (let i = 0; i < n; i++) {
    const a = phase + (i / n) * Math.PI * 2;
    ctx.moveTo(Math.cos(a) * r * 0.18, Math.sin(a) * r * 0.18);
    ctx.lineTo(Math.cos(a) * r * 0.92, Math.sin(a) * r * 0.92);
  }
  ctx.stroke();
  if (detail) {
    ctx.fillStyle = p.bw ? '#000000' : css(mixc(p.base, [240, 220, 150], 0.7));
    for (let i = 0; i < n; i++) {
      const a = phase + ((i + 0.5) / n) * Math.PI * 2;
      for (const d of [0.45, 0.75]) {
        ctx.beginPath();
        ctx.arc(Math.cos(a) * r * d, Math.sin(a) * r * d, Math.max(0.6, p.lw * 0.55), 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  circlePath(ctx, r * 0.18);
  ctx.fillStyle = p.bw ? '#ffffff' : css(mixc(p.base, WHITE, 0.35));
  ctx.fill();
  outline(ctx, p, 0.7);
}

function groundcoverHatch(ctx: C, r: number, p: Pal, rng: Rng, detail: boolean) {
  const ks: [number, number] = [rng.range(0, 10), rng.range(0, 10)];
  wobblePath(ctx, r, 0.16, 5, ks);
  fillBody(ctx, r, p, p.bw ? 1 : 0.85);
  ctx.save();
  ctx.clip();
  ctx.strokeStyle = p.detail;
  ctx.lineWidth = p.lw * 0.55;
  const step = Math.max(3, r * (detail ? 0.16 : 0.3));
  const ang = rng.range(0.6, 1.0);
  ctx.rotate(ang);
  ctx.beginPath();
  for (let x = -r * 1.2; x <= r * 1.2; x += step) {
    ctx.moveTo(x, -r * 1.2);
    ctx.lineTo(x, r * 1.2);
  }
  ctx.stroke();
  if (detail) {
    ctx.beginPath();
    for (let i = 0; i < Math.round(r / 2); i++) {
      const x = rng.range(-r, r), y = rng.range(-r, r), s = step * 0.35;
      ctx.moveTo(x - s, y);
      ctx.lineTo(x, y - s);
      ctx.lineTo(x + s, y);
    }
    ctx.stroke();
  }
  ctx.restore();
  wobblePath(ctx, r, 0.16, 5, ks);
  ctx.strokeStyle = p.line;
  ctx.lineWidth = p.lw * 0.8;
  ctx.setLineDash(p.bw ? [] : [Math.max(2, r * 0.08), Math.max(1.5, r * 0.04)]);
  ctx.stroke();
  ctx.setLineDash([]);
}

function simpleCircle(ctx: C, r: number, p: Pal, cross: boolean) {
  circlePath(ctx, r);
  fillBody(ctx, r, p);
  outline(ctx, p, 1.2);
  if (cross) {
    ctx.strokeStyle = p.line;
    ctx.lineWidth = p.lw * 0.8;
    ctx.beginPath();
    ctx.moveTo(-r, 0); ctx.lineTo(r, 0);
    ctx.moveTo(0, -r); ctx.lineTo(0, r);
    ctx.stroke();
  }
  centerDot(ctx, r, p);
}
