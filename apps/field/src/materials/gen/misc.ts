// Profile surfaces (board-and-batten, standing seam metal, barrel tile, corrugated), woven fabric and
// tree bark. Roofing convention: courses run along U and "downhill" is +V (down the image, increasing
// canvas row); seams and barrels run along V.
import { Tex, Palette, hexToRgb, jitterRgb, clamp01, smoothstep, hashInt } from './core';
import type { GenCtx, PaletteInput } from './core';
import { field, whiteNoise, voronoiSeeds, voronoiPass, cellsFor } from './fields';

export interface ProfileParams {
  kind: 'batten' | 'seam' | 'barrel' | 'corrugated';
  colors: readonly PaletteInput[];
  vary?: number;
  /** panel / board / tile width (m) */
  period: number;
  /** course length for barrel tile (m) */
  course?: number;
  /** profile depth (mm) */
  depth?: number;
  finish?: 'paint' | 'metal' | 'galvanized' | 'clay' | 'wood';
  rough?: number;
}

export function genProfile(ctx: GenCtx, p: ProfileParams): Tex {
  const { n, S } = ctx;
  const N = n * n;
  const t = new Tex(n, S);
  const px = t.px;
  const pal = new Palette(p.colors);
  const rng = ctx.rng('profile');
  const cols = Math.max(1, Math.round(S / p.period));
  const P = S / cols;
  const rowsN = p.course ? Math.max(1, Math.round(S / p.course)) : 1;
  const L = S / rowsN;
  const vary = p.vary ?? 0.04;
  const tone: number[][] = [];
  for (let c = 0; c < cols * rowsN; c++) tone.push(jitterRgb(pal.pick(rng), rng, vary, vary * 0.4));
  const rough = t.ensureRough(1);
  const FN = field(ctx, 0.002, 2, 0.6);
  const ST = field(ctx, [0.003, 0.35], 2, 0.55);
  const LG = field(ctx, 0.3, 3, 0.5);
  const W = whiteNoise(ctx);
  const depth = p.depth ?? 20;
  const finish = p.finish ?? 'paint';
  let spangle: Int32Array | null = null;
  let spShade: Float32Array | null = null;
  if (finish === 'galvanized') {
    const c = cellsFor(S, 0.035, n);
    const seeds = voronoiSeeds(c, c, 0.9, ctx.seed('spg'));
    spangle = voronoiPass(n, seeds, null, null).id;
    spShade = new Float32Array(seeds.groups);
    for (let q = 0; q < seeds.groups; q++) spShade[q] = rng.normal() * 0.06;
  }
  for (let j = 0; j < n; j++) {
    const y = (j + 0.5) * px;
    const row = Math.floor(y / L);
    const v01 = (y - row * L) / L;
    for (let i = 0; i < n; i++) {
      const x = (i + 0.5) * px;
      const col = Math.floor(x / P) % cols;
      const u = (x - col * P) / P; // 0..1 across the panel
      const q = j * n + i;
      const c = tone[(row % rowsN) * cols + col];
      let h = 0,
        shade = 1;
      if (p.kind === 'batten') {
        // battens centered on the board joints (u = 0/1)
        const bw = Math.min(0.35, 0.065 / P) / 2;
        const du = Math.min(u, 1 - u);
        const inB = 1 - smoothstep(bw - 0.004 / P, bw, du);
        h = inB * depth;
        shade = 1 - (1 - inB) * 0.22 * (1 - smoothstep(bw, bw + 0.02 / P, du));
      } else if (p.kind === 'seam') {
        const sw = 0.012 / P;
        const du = Math.min(u, 1 - u);
        const rib = 1 - smoothstep(sw * 0.4, sw, du);
        const pencil = 0.25 * (1 - smoothstep(0, 0.006 / P, Math.abs(u - 0.33))) + 0.25 * (1 - smoothstep(0, 0.006 / P, Math.abs(u - 0.67)));
        h = rib * depth + pencil * 1.5 + LG[q] * 0.35;
        shade = 1 - 0.18 * (1 - rib) * (1 - smoothstep(sw, sw + 0.03 / P, du));
      } else if (p.kind === 'barrel') {
        const s = Math.cos(u * Math.PI * 2);
        h = depth * (0.5 + 0.5 * s) + v01 * 12;
        shade = (0.86 + 0.14 * (0.5 + 0.5 * s)) * (1 - 0.35 * Math.pow(1 - smoothstep(0, 0.18, v01), 2));
      } else {
        const s = Math.cos(u * Math.PI * 2);
        h = depth * 0.5 * s;
        shade = 0.92 + 0.08 * s;
      }
      let m = shade;
      if (finish === 'clay') {
        m *= 1 + FN[q] * 0.05 + LG[q] * 0.06 + W[q] * 0.02;
        h += FN[q] * 0.15;
        rough[q] = 0.95;
      } else if (finish === 'wood') {
        m *= 1 + ST[q] * 0.035 + FN[q] * 0.01;
        h += ST[q] * 0.12;
        rough[q] = 1;
      } else if (finish === 'galvanized' && spangle && spShade) {
        const sv = spShade[spangle[q]];
        m *= 1 + sv + ST[q] * 0.015;
        rough[q] = 0.8 + sv * 1.5;
      } else if (finish === 'metal') {
        m *= 1 + ST[q] * 0.012 + LG[q] * 0.015;
        rough[q] = 0.9 + 0.1 * clamp01(0.5 + ST[q] * 0.3);
      } else {
        m *= 1 + FN[q] * 0.008 + ST[q] * 0.01;
        h += ST[q] * 0.05;
        rough[q] = 0.95;
      }
      t.r[q] = c[0] * m;
      t.g[q] = c[1] * m;
      t.b[q] = c[2] * m;
      t.h[q] = h;
    }
  }
  const rf = p.rough ?? 1;
  for (let q = 0; q < N; q++) rough[q] = clamp01(rough[q] * rf);
  return t;
}

// ------------------------------------------------------------------ fabric

export interface FabricParams {
  /** warp thread colors (random per thread) */
  warp: readonly PaletteInput[];
  /** weft color (defaults to the warp average) */
  weft?: string;
  /** vertical stripes (bands across U): colors and widths (m), repeated to fill the tile */
  stripes?: { colors: readonly string[]; widths: readonly number[] };
  /** threads across the tile */
  threads: number;
  weave?: 'plain' | 'twill' | 'basket';
  slub?: number;
}

export function genFabric(ctx: GenCtx, p: FabricParams): Tex {
  const { n, S } = ctx;
  const t = new Tex(n, S);
  const T = Math.max(8, Math.round(p.threads));
  const pal = new Palette(p.warp);
  const rng = ctx.rng('fabric');
  const warpCol: number[][] = [];
  // stripe pattern scaled so it repeats exactly across the tile
  let stripeAt: ((u: number) => number) | null = null;
  const sCols = p.stripes ? p.stripes.colors.map(hexToRgb) : [];
  if (p.stripes && p.stripes.widths.length) {
    const ws = p.stripes.widths;
    const rep = ws.reduce((a, b) => a + b, 0);
    const reps = Math.max(1, Math.round(S / rep));
    const scale = S / (reps * rep);
    stripeAt = (x: number) => {
      let r = (x % (rep * scale)) / scale;
      for (let k = 0; k < ws.length; k++) {
        if (r < ws[k]) return k % sCols.length;
        r -= ws[k];
      }
      return 0;
    };
  }
  for (let k = 0; k < T; k++) {
    const base = stripeAt ? sCols[stripeAt(((k + 0.5) / T) * S)] : pal.pick(rng);
    warpCol.push(jitterRgb(base, rng, 0.035, 0.01));
  }
  const weftBase = p.weft ? hexToRgb(p.weft) : pal.average();
  const weftCol: number[][] = [];
  for (let k = 0; k < T; k++) weftCol.push(jitterRgb(weftBase, rng, 0.035, 0.01));
  const SL = field(ctx, [0.04, 0.004], 2, 0.5);
  const SLy = field(ctx, [0.004, 0.04], 2, 0.5, 'fbm', 'sly');
  const LG = field(ctx, 0.15, 3, 0.5);
  const slub = p.slub ?? 0.05;
  const weave = p.weave ?? 'plain';
  t.ensureRough(1);
  for (let j = 0; j < n; j++) {
    const fy = ((j + 0.5) * T) / n;
    const iy = Math.floor(fy) % T;
    const ty = fy - Math.floor(fy);
    for (let i = 0; i < n; i++) {
      const fx = ((i + 0.5) * T) / n;
      const ix = Math.floor(fx) % T;
      const tx = fx - Math.floor(fx);
      const q = j * n + i;
      let over: boolean;
      if (weave === 'twill') over = (ix + iy) % 4 < 2;
      else if (weave === 'basket') over = ((ix >> 1) + (iy >> 1)) % 2 === 0;
      else over = (ix + iy) % 2 === 0;
      const sx = Math.sin(tx * Math.PI),
        sy = Math.sin(ty * Math.PI);
      let c: number[], h: number, m: number;
      if (over) {
        c = warpCol[ix];
        h = 0.5 + 0.5 * sx * (0.6 + 0.4 * sy);
        m = 0.82 + 0.18 * sx + SL[q] * slub;
      } else {
        c = weftCol[iy];
        h = 0.5 + 0.5 * sy * (0.6 + 0.4 * sx);
        m = 0.82 + 0.18 * sy + SLy[q] * slub;
      }
      m *= 1 + LG[q] * 0.02;
      t.r[q] = c[0] * m;
      t.g[q] = c[1] * m;
      t.b[q] = c[2] * m;
      t.h[q] = h * 0.25;
    }
  }
  return t;
}

// ------------------------------------------------------------------ bark

export interface BarkParams {
  /** plate (ridge) color, furrow color */
  plate: string;
  furrow: string;
  colors?: readonly PaletteInput[];
  /** plate width / length (m); furrows run along V (up the trunk) */
  plateW: number;
  plateL: number;
  depth: number;
  lichen?: { color: string; amount: number };
  /** birch-style: smooth light bark with horizontal lenticels instead of plates */
  birch?: boolean;
}

export function genBark(ctx: GenCtx, p: BarkParams): Tex {
  const { n, S } = ctx;
  const N = n * n;
  const t = new Tex(n, S);
  const plate = hexToRgb(p.plate);
  const furrow = hexToRgb(p.furrow);
  const FN = field(ctx, 0.003, 2, 0.6);
  const LG = field(ctx, 0.12, 3, 0.5);
  const W = whiteNoise(ctx);
  t.ensureRough(1);
  if (p.birch) {
    const LEN = field(ctx, [0.03, 0.0025], 2, 0.5, 'ridge', 'len');
    const PATCH = field(ctx, 0.06, 4, 0.6, 'fbm', 'bpatch');
    for (let q = 0; q < N; q++) {
      let r = plate[0],
        g = plate[1],
        b = plate[2];
      const m0 = 1 + LG[q] * 0.04 + FN[q] * 0.02;
      const len = smoothstep(2.0, 2.8, LEN[q]);
      const pat = smoothstep(1.3, 1.7, PATCH[q]);
      const dark = Math.max(len * 0.85, pat * 0.9);
      r += (furrow[0] - r) * dark;
      g += (furrow[1] - g) * dark;
      b += (furrow[2] - b) * dark;
      t.r[q] = r * m0;
      t.g[q] = g * m0;
      t.b[q] = b * m0;
      t.h[q] = -dark * p.depth + FN[q] * 0.1;
    }
    return t;
  }
  const cx = cellsFor(S, p.plateW, n),
    cy = cellsFor(S, p.plateL, n);
  const seeds = voronoiSeeds(cx, cy, 0.85, ctx.seed('bark'));
  const WX = field(ctx, [0.05, 0.2], 3, 0.5, 'fbm', 'bwx');
  const amp = (p.plateW * 0.25) / S;
  const wx = new Float32Array(N),
    wy = new Float32Array(N);
  for (let q = 0; q < N; q++) wx[q] = WX[q] * amp;
  const v = voronoiPass(n, seeds, wx, wy);
  const RID = field(ctx, [0.006, 0.08], 3, 0.5, 'ridge', 'brid');
  const pal = p.colors ? new Palette(p.colors) : null;
  const seed = ctx.seed('btone');
  const fw = p.plateW * 0.42;
  for (let q = 0; q < N; q++) {
    const e = v.edge[q] * S;
    const pl = smoothstep(0, fw, e);
    const tone = ((hashInt(v.id[q], seed, 1, 2) % 1000) / 1000 - 0.5) * 0.18;
    let r = plate[0],
      g = plate[1],
      b = plate[2];
    if (pal) {
      const c = pal.colors[hashInt(v.id[q], seed, 5, 9) % pal.colors.length];
      r = (r + c[0]) / 2;
      g = (g + c[1]) / 2;
      b = (b + c[2]) / 2;
    }
    const m = (1 + tone + RID[q] * 0.05 + FN[q] * 0.04 + W[q] * 0.02) * (0.75 + 0.25 * pl);
    t.r[q] = (furrow[0] + (r - furrow[0]) * pl) * m;
    t.g[q] = (furrow[1] + (g - furrow[1]) * pl) * m;
    t.b[q] = (furrow[2] + (b - furrow[2]) * pl) * m;
    t.h[q] = p.depth * (Math.sqrt(pl) - 1) + RID[q] * 0.8 * pl + FN[q] * 0.3 + LG[q] * 0.5;
  }
  if (p.lichen) {
    const LI = field(ctx, 0.04, 4, 0.6, 'fbm', 'blichen');
    const lc = hexToRgb(p.lichen.color);
    const th = 1.6 - p.lichen.amount * 2;
    for (let q = 0; q < N; q++) {
      const s = smoothstep(th, th + 0.3, LI[q] + W[q] * 0.3) * 0.8;
      if (s <= 0) continue;
      t.r[q] += (lc[0] - t.r[q]) * s;
      t.g[q] += (lc[1] - t.g[q]) * s;
      t.b[q] += (lc[2] - t.b[q]) * s;
    }
  }
  return t;
}
