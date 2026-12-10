// Loose ground: soil, dirt, clay, sand, decomposed granite. Fine grain + clods / cracks / ripples,
// optional small stones and organic bits drawn with the scatter helpers.
import { Tex, Palette, hexToRgb, clamp01, smoothstep, hashInt } from './core';
import type { GenCtx, PaletteInput } from './core';
import { field, whiteNoise, voronoiSeeds, voronoiPass, cellsFor } from './fields';
import { drawStones, drawStrokes } from './scatter';
import type { StrokeLayer } from './scatter';
import { specksPass } from './units';
import type { SpeckSpec } from './units';

export interface GroundParams {
  base: string;
  /** colors blended in by soft patches */
  colors?: readonly string[];
  mottle?: number;
  mottleSize?: number;
  /** fine grain relief (mm) and color contrast */
  grain?: number;
  grainColor?: number;
  /** grains / specks of other colors */
  specks?: readonly SpeckSpec[];
  /** soil clods: cell size (m), relief (mm) */
  clods?: { size: number; height: number };
  /** dried-mud cracks: plate size (m), crack width (m), depth (mm) */
  cracks?: { size: number; width: number; depth: number; color?: string };
  /** wind ripples: spacing (m), height (mm), direction (rad) */
  ripples?: { spacing: number; height: number; dir?: number };
  /** small stones */
  stones?: { coverage: number; size: readonly [number, number]; colors: readonly PaletteInput[] };
  /** twigs / organic bits */
  bits?: StrokeLayer;
  rough?: number;
}

export function genGround(ctx: GenCtx, p: GroundParams): Tex {
  const { n, S } = ctx;
  const N = n * n;
  const t = new Tex(n, S);
  const base = hexToRgb(p.base);
  const cols = (p.colors ?? []).map(hexToRgb);
  const LG = field(ctx, p.mottleSize ?? 0.3, 4, 0.55);
  const MD = field(ctx, 0.05, 3, 0.5);
  const FN = field(ctx, 0.0015, 2, 0.6);
  const W = whiteNoise(ctx);
  const mottle = p.mottle ?? 0.1;
  const grain = p.grain ?? 0.25;
  const gc = p.grainColor ?? 0.12;
  for (let q = 0; q < N; q++) {
    let r = base[0],
      g = base[1],
      b = base[2];
    for (let c = 0; c < cols.length; c++) {
      const v = c === 0 ? LG[q] : c === 1 ? -LG[q] : MD[q];
      const sm = smoothstep(0.5, 1.8, v) * 0.45;
      r += (cols[c][0] - r) * sm;
      g += (cols[c][1] - g) * sm;
      b += (cols[c][2] - b) * sm;
    }
    const v = FN[q] * 0.6 + W[q] * 0.5;
    const m = (1 + mottle * (0.65 * LG[q] + 0.35 * MD[q])) * (1 + v * gc);
    t.r[q] = r * m;
    t.g[q] = g * m;
    t.b[q] = b * m;
    t.h[q] = v * grain + MD[q] * grain * 0.8 + LG[q] * 0.6;
  }
  if (p.clods) {
    const c = cellsFor(S, p.clods.size, n);
    const seeds = voronoiSeeds(c, c, 0.95, ctx.seed('clods'));
    const v = voronoiPass(n, seeds, null, null);
    const cell = S / c;
    const seed = ctx.seed('clodtone');
    for (let q = 0; q < N; q++) {
      const e = clamp01((v.edge[q] * S) / (cell * 0.45));
      const dome = Math.sqrt(e * (2 - e));
      const tone = ((hashInt(v.id[q], seed, 3, 7) % 1000) / 1000 - 0.5) * 0.16;
      t.h[q] += dome * p.clods.height;
      const m = 1 + tone + (dome - 0.6) * 0.14;
      t.r[q] *= m;
      t.g[q] *= m;
      t.b[q] *= m;
    }
  }
  if (p.cracks) {
    const C = p.cracks;
    const c = cellsFor(S, C.size, n);
    const seeds = voronoiSeeds(c, c, 0.9, ctx.seed('cracks'));
    const WX = field(ctx, C.size * 0.5, 3, 0.5, 'fbm', 'cwx');
    const WY = field(ctx, C.size * 0.5, 3, 0.5, 'fbm', 'cwy');
    const amp = (C.size * 0.12) / S;
    const wx = new Float32Array(N),
      wy = new Float32Array(N);
    for (let q = 0; q < N; q++) {
      wx[q] = WX[q] * amp;
      wy[q] = WY[q] * amp;
    }
    const v = voronoiPass(n, seeds, wx, wy);
    const cc = C.color ? hexToRgb(C.color) : null;
    for (let q = 0; q < N; q++) {
      const d = v.edge[q] * S;
      const w = C.width * (0.6 + 0.5 * (FN[q] * 0.5 + 0.5));
      const cr = 1 - smoothstep(w * 0.3, w, d);
      const curl = smoothstep(0, C.size * 0.25, d);
      t.h[q] += -C.depth * cr + (1 - curl) * 0.6 * (1 - cr);
      if (cr > 0) {
        const m = 1 - 0.55 * cr;
        if (cc) {
          t.r[q] += (cc[0] - t.r[q]) * cr * 0.7;
          t.g[q] += (cc[1] - t.g[q]) * cr * 0.7;
          t.b[q] += (cc[2] - t.b[q]) * cr * 0.7;
        }
        t.r[q] *= m;
        t.g[q] *= m;
        t.b[q] *= m;
      } else {
        const m = 1 + (1 - curl) * 0.05;
        t.r[q] *= m;
        t.g[q] *= m;
        t.b[q] *= m;
      }
    }
  }
  if (p.ripples) {
    const R = p.ripples;
    const dir = R.dir ?? 0.35;
    const kx = Math.round((S * Math.cos(dir)) / R.spacing);
    const ky = Math.round((S * Math.sin(dir)) / R.spacing);
    const WP = field(ctx, R.spacing * 4, 3, 0.5, 'fbm', 'ripw');
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) {
        const q = j * n + i;
        const ph = (kx * (i + 0.5) + ky * (j + 0.5)) / n + WP[q] * 0.6;
        const f = ph - Math.floor(ph);
        // asymmetric ripple: gentle stoss slope, steep lee face
        const hgt = f < 0.75 ? f / 0.75 : 1 - (f - 0.75) / 0.25;
        const s = smoothstep(0, 1, hgt);
        t.h[q] += (s - 0.5) * R.height;
        const m = 1 + (s - 0.5) * 0.05;
        t.r[q] *= m;
        t.g[q] *= m;
        t.b[q] *= m;
      }
  }
  if (p.specks) specksPass(ctx, t, null, t.r, t.g, t.b, t.h, p.specks);
  if (p.stones || p.bits) {
    const zb = new Float32Array(N);
    zb.set(t.h);
    if (p.stones) {
      const rough = null;
      drawStones(ctx, t, zb, { colors: p.stones.colors, size: p.stones.size, coverage: p.stones.coverage, bg: p.base, shape: 'round', height: 0.45, sizeBias: 2.2, vary: 0.12 }, ctx.rng('gstones'), rough);
    }
    if (p.bits) drawStrokes(ctx, t, zb, p.bits, ctx.rng('gbits'));
    t.h.set(zb);
  }
  if (p.rough !== undefined) t.ensureRough(p.rough);
  return t;
}

// ------------------------------------------------------------------ polished / natural stone slabs

export interface VeinSpec {
  color: string;
  /** vein darkness / opacity 0..1 */
  amount: number;
  /** line width (fraction of the vein spacing, ~0.02..0.15) */
  width: number;
  /** approximate vein spacing (m) */
  spacing: number;
  /** turbulence (radians of warp) */
  turb: number;
  /** direction (rad) */
  dir?: number;
}

export interface SlabParams {
  base: string;
  /** soft color clouds */
  colors?: readonly PaletteInput[];
  cloud?: number;
  cloudSize?: number;
  crystals?: { colors: readonly string[]; coverage: readonly number[]; size: number };
  veins?: readonly VeinSpec[];
  specks?: readonly SpeckSpec[];
  /** rock relief (mm) and feature size (m), for boulders */
  relief?: number;
  reliefSize?: number;
  /** cracks for boulders 0..1 */
  cracks?: number;
  lichen?: { color: string; amount: number };
  rough?: number;
  roughVary?: number;
}

export function genSlab(ctx: GenCtx, p: SlabParams): Tex {
  const { n, S } = ctx;
  const N = n * n;
  const t = new Tex(n, S);
  const base = hexToRgb(p.base);
  const pal = p.colors ? new Palette(p.colors) : null;
  const CL = field(ctx, p.cloudSize ?? 0.2, 4, 0.55);
  const W = whiteNoise(ctx);
  const rough = t.ensureRough(1);
  const cloud = p.cloud ?? 0.06;
  for (let q = 0; q < N; q++) {
    let r = base[0],
      g = base[1],
      b = base[2];
    if (pal) {
      const c = pal.colors[0];
      const sm = smoothstep(0.2, 1.5, CL[q]) * 0.6;
      r += (c[0] - r) * sm;
      g += (c[1] - g) * sm;
      b += (c[2] - b) * sm;
      if (pal.colors.length > 1) {
        const c2 = pal.colors[1];
        const s2 = smoothstep(0.2, 1.5, -CL[q]) * 0.6;
        r += (c2[0] - r) * s2;
        g += (c2[1] - g) * s2;
        b += (c2[2] - b) * s2;
      }
    }
    const m = 1 + cloud * CL[q] + W[q] * 0.012;
    t.r[q] = r * m;
    t.g[q] = g * m;
    t.b[q] = b * m;
    rough[q] = 1 - (p.roughVary ?? 0.08) * (0.5 + 0.5 * CL[q]);
  }
  if (p.crystals) {
    const cr = p.crystals;
    for (let m = 0; m < cr.colors.length; m++) {
      const X = field(ctx, cr.size, 2, 0.5, 'fbm', 'scrys' + m);
      const cc = hexToRgb(cr.colors[m]);
      const th = upperQuantileLocal(cr.coverage[m] ?? 0.1);
      for (let q = 0; q < N; q++) {
        const v = X[q] + W[q] * 0.3;
        const s = smoothstep(th, th + 0.2, v);
        if (s <= 0) continue;
        t.r[q] += (cc[0] - t.r[q]) * s;
        t.g[q] += (cc[1] - t.g[q]) * s;
        t.b[q] += (cc[2] - t.b[q]) * s;
        t.h[q] += s * 0.02;
      }
    }
  }
  if (p.veins) {
    let vi = 0;
    for (const V of p.veins) {
      const dir = V.dir ?? 0.6 + vi * 0.9;
      const kx = Math.round((S * Math.cos(dir)) / V.spacing);
      const ky = Math.round((S * Math.sin(dir)) / V.spacing);
      const T1 = field(ctx, V.spacing * 1.2, 5, 0.55, 'fbm', 'vt' + vi);
      const T2 = field(ctx, V.spacing * 0.3, 3, 0.5, 'fbm', 'vu' + vi);
      const vc = hexToRgb(V.color);
      for (let j = 0; j < n; j++)
        for (let i = 0; i < n; i++) {
          const q = j * n + i;
          const ph = ((kx * (i + 0.5) + ky * (j + 0.5)) / n) * Math.PI + V.turb * (T1[q] + 0.35 * T2[q]);
          const sv = Math.abs(Math.sin(ph));
          const line = 1 - smoothstep(V.width * 0.25, V.width, sv);
          if (line <= 0) continue;
          const a = line * V.amount * (0.65 + 0.35 * smoothstep(-1, 1, T2[q]));
          t.r[q] += (vc[0] - t.r[q]) * a;
          t.g[q] += (vc[1] - t.g[q]) * a;
          t.b[q] += (vc[2] - t.b[q]) * a;
          t.h[q] -= a * 0.03;
        }
      vi++;
    }
  }
  if (p.specks) specksPass(ctx, t, null, t.r, t.g, t.b, t.h, p.specks);
  if (p.relief) {
    const rs = p.reliefSize ?? 0.12;
    const RL = field(ctx, rs, 5, 0.55, 'fbm', 'relief');
    const RR = field(ctx, rs * 0.6, 4, 0.5, 'ridge', 'reliefr');
    const FN = field(ctx, 0.003, 2, 0.6);
    for (let q = 0; q < N; q++) {
      const hh = p.relief * (RL[q] * 0.8 + RR[q] * 0.5) + FN[q] * 0.35 + W[q] * 0.1;
      t.h[q] += hh;
      const m = 1 + RL[q] * 0.06 + RR[q] * 0.05;
      t.r[q] *= m;
      t.g[q] *= m;
      t.b[q] *= m;
    }
    if (p.cracks) {
      const CR = field(ctx, rs * 1.5, 3, 0.5, 'ridge', 'cracks');
      const th = 2.4 - p.cracks * 0.8;
      for (let q = 0; q < N; q++) {
        const c = smoothstep(th, th + 0.5, CR[q]);
        if (c <= 0) continue;
        t.h[q] -= c * p.relief * 0.8;
        const m = 1 - 0.45 * c;
        t.r[q] *= m;
        t.g[q] *= m;
        t.b[q] *= m;
      }
    }
  }
  if (p.lichen) {
    const LI = field(ctx, 0.06, 4, 0.6, 'fbm', 'slichen');
    const lc = hexToRgb(p.lichen.color);
    const th = upperQuantileLocal(p.lichen.amount);
    for (let q = 0; q < N; q++) {
      const s = smoothstep(th, th + 0.3, LI[q] + W[q] * 0.35) * 0.85;
      if (s <= 0) continue;
      t.r[q] += (lc[0] - t.r[q]) * s;
      t.g[q] += (lc[1] - t.g[q]) * s;
      t.b[q] += (lc[2] - t.b[q]) * s;
      t.h[q] += s * 0.3;
      rough[q] = 1;
    }
  }
  const rf = p.rough ?? 1;
  for (let q = 0; q < N; q++) rough[q] = clamp01(rough[q] * rf);
  return t;
}

function upperQuantileLocal(p: number): number {
  if (p > 0.5) return -upperQuantileLocal(1 - p);
  const t = Math.sqrt(-2 * Math.log(Math.max(1e-6, p)));
  return t - (2.515517 + 0.802853 * t + 0.010328 * t * t) / (1 + 1.432788 * t + 0.189269 * t * t + 0.001308 * t * t * t);
}
