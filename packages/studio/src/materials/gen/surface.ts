// Continuous surfaces without units: concrete finishes, asphalt, stucco, paint, metal, glass.
import { Tex, hexToRgb, clamp01, smoothstep } from './core';
import type { GenCtx } from './core';
import { field, whiteNoise, voronoiSeeds, voronoiPass, cellsFor } from './fields';
import { specksPass, upperQuantile } from './units';
import type { SpeckSpec } from './units';

export type SurfaceFinish = 'broom' | 'smooth' | 'trowel' | 'salt' | 'polished' | 'sand' | 'lace' | 'knockdown' | 'asphalt' | 'paint' | 'sandblast';

export interface SurfaceParams {
  base: string;
  /** secondary colors blended in by large soft patches */
  colors?: readonly string[];
  /** tonal mottling strength (default 0.06) and patch size (m) */
  mottle?: number;
  mottleSize?: number;
  finish: SurfaceFinish;
  /** relief multiplier for the finish (default 1) */
  relief?: number;
  specks?: readonly SpeckSpec[];
  /** tooled control joints every `spacing` m (fit to the tile) */
  joints?: { spacing: number; width: number; depth: number; color?: string };
  /** dark stains / weathering patches amount 0..1 */
  stains?: number;
  rough?: number;
  roughVary?: number;
}

export function genSurface(ctx: GenCtx, p: SurfaceParams): Tex {
  const { n, S } = ctx;
  const N = n * n;
  const t = new Tex(n, S);
  const px = t.px;
  const base = hexToRgb(p.base);
  const cols = (p.colors ?? []).map(hexToRgb);
  const mottle = (p.mottle ?? 0.06) * 0.6;
  const LG = field(ctx, p.mottleSize ?? 0.35, 4, 0.55);
  const MD = field(ctx, 0.06, 3, 0.5);
  const FN = field(ctx, 0.0018, 2, 0.6);
  const W = whiteNoise(ctx);
  const rough = t.ensureRough(1);
  const rv = p.roughVary ?? 0.08;
  const relief = p.relief ?? 1;
  // base color + mottling
  for (let q = 0; q < N; q++) {
    let r = base[0],
      g = base[1],
      b = base[2];
    for (let c = 0; c < cols.length; c++) {
      const v = c === 0 ? LG[q] : c === 1 ? -LG[q] : MD[q];
      const sm = smoothstep(0.6, 2.0, v) * 0.35;
      r += (cols[c][0] - r) * sm;
      g += (cols[c][1] - g) * sm;
      b += (cols[c][2] - b) * sm;
    }
    const m = 1 + mottle * (0.7 * LG[q] + 0.3 * MD[q]);
    t.r[q] = r * m;
    t.g[q] = g * m;
    t.b[q] = b * m;
    rough[q] = 1 - rv * (0.5 + 0.5 * MD[q]);
  }
  const f = p.finish;
  if (f === 'broom') {
    const ST = field(ctx, [0.5, 0.0016], 2, 0.6);
    const WP = field(ctx, 0.4, 2, 0.5);
    const bands = Math.max(1, Math.round(S / 0.6));
    const shift = 0.012 * t.k;
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) {
        const q = j * n + i;
        let jj = j + Math.round(WP[q] * shift);
        jj = ((jj % n) + n) % n;
        const v = ST[jj * n + i] * 0.8 + W[q] * 0.25;
        const band = Math.sin((j / n) * Math.PI * 2 * bands + WP[q]) * 0.015;
        t.h[q] = (v * 0.3 + FN[q] * 0.08) * relief;
        const m = 1 + v * 0.035 + band + FN[q] * 0.015;
        t.r[q] *= m;
        t.g[q] *= m;
        t.b[q] *= m;
        rough[q] *= 1 - 0.04 * v;
      }
  } else if (f === 'smooth' || f === 'trowel' || f === 'polished') {
    const TR = field(ctx, 0.18, 3, 0.5, 'ridge');
    const polished = f === 'polished';
    for (let q = 0; q < N; q++) {
      const sw = TR[q];
      t.h[q] = (MD[q] * 0.06 + FN[q] * (polished ? 0.005 : 0.025)) * relief;
      const m = 1 + sw * (f === 'trowel' ? 0.035 : 0.018) + FN[q] * 0.01 + W[q] * 0.006;
      t.r[q] *= m;
      t.g[q] *= m;
      t.b[q] *= m;
      rough[q] *= 1 - (f === 'trowel' ? 0.18 : 0.1) * clamp01(sw * 0.5 + 0.3);
    }
  } else if (f === 'salt' || f === 'sandblast') {
    for (let q = 0; q < N; q++) {
      t.h[q] = (FN[q] * (f === 'sandblast' ? 0.12 : 0.04) + W[q] * (f === 'sandblast' ? 0.06 : 0.01)) * relief;
      const m = 1 + FN[q] * 0.02 + W[q] * (f === 'sandblast' ? 0.03 : 0.008);
      t.r[q] *= m;
      t.g[q] *= m;
      t.b[q] *= m;
    }
  } else if (f === 'sand') {
    for (let q = 0; q < N; q++) {
      const v = FN[q] * 0.75 + W[q] * 0.45;
      t.h[q] = (v * 0.3 + MD[q] * 0.1) * relief;
      const m = 1 + v * 0.04;
      t.r[q] *= m;
      t.g[q] *= m;
      t.b[q] *= m;
    }
  } else if (f === 'lace' || f === 'knockdown') {
    const BL = field(ctx, f === 'lace' ? 0.07 : 0.05, 4, 0.55, 'fbm', 'blobs');
    const th = f === 'lace' ? 0.35 : -0.1;
    for (let q = 0; q < N; q++) {
      const v = BL[q] + FN[q] * 0.15;
      const s = smoothstep(th, th + 0.12, v);
      const sand = FN[q] * 0.75 + W[q] * 0.4;
      t.h[q] = (s * (f === 'lace' ? 1.1 : 0.6) + sand * (0.12 + 0.1 * (1 - s)) + s * MD[q] * 0.08) * relief;
      const m = 1 + s * 0.04 + sand * 0.03;
      t.r[q] *= m;
      t.g[q] *= m;
      t.b[q] *= m;
      rough[q] *= 1 - 0.12 * s;
    }
  } else if (f === 'asphalt') {
    for (let q = 0; q < N; q++) {
      const v = FN[q] * 0.7 + W[q] * 0.5;
      t.h[q] = v * 0.35 * relief + MD[q] * 0.15;
      const m = 1 + v * 0.06;
      t.r[q] *= m;
      t.g[q] *= m;
      t.b[q] *= m;
    }
  } else if (f === 'paint') {
    const OP = field(ctx, 0.004, 2, 0.5);
    for (let q = 0; q < N; q++) {
      t.h[q] = OP[q] * 0.02 * relief;
      const m = 1 + OP[q] * 0.006 + W[q] * 0.004;
      t.r[q] *= m;
      t.g[q] *= m;
      t.b[q] *= m;
    }
  }
  if (p.specks) {
    const ones = new Uint8Array(N).fill(1);
    specksPass(ctx, t, ones, t.r, t.g, t.b, t.h, p.specks);
  }
  if (p.stains) {
    const SN = field(ctx, 0.3, 4, 0.6, 'fbm', 'stains');
    const th = upperQuantile(p.stains);
    for (let q = 0; q < N; q++) {
      const s = smoothstep(th - 0.3, th + 0.8, SN[q] + FN[q] * 0.2) * 0.22;
      if (s <= 0) continue;
      const m = 1 - s;
      t.r[q] *= m;
      t.g[q] *= m;
      t.b[q] *= m * 1.01;
    }
  }
  if (p.joints) {
    const J = p.joints;
    const cnt = Math.max(1, Math.round(S / J.spacing));
    const sp = S / cnt;
    const hw = J.width / 2;
    const jc = J.color ? hexToRgb(J.color) : null;
    for (let j = 0; j < n; j++) {
      const y = (j + 0.5) * px;
      const dyl = Math.abs(y - Math.round(y / sp) * sp);
      for (let i = 0; i < n; i++) {
        const x = (i + 0.5) * px;
        const dxl = Math.abs(x - Math.round(x / sp) * sp);
        const d = Math.min(dxl, dyl);
        if (d > hw + 2 * px) continue;
        const q = j * n + i;
        const e = clamp01(1 - d / Math.max(hw, px * 0.7));
        const groove = Math.sin(e * 1.5708);
        t.h[q] -= J.depth * groove;
        const m = 1 - 0.28 * groove;
        if (jc) {
          t.r[q] += (jc[0] - t.r[q]) * groove;
          t.g[q] += (jc[1] - t.g[q]) * groove;
          t.b[q] += (jc[2] - t.b[q]) * groove;
        }
        t.r[q] *= m;
        t.g[q] *= m;
        t.b[q] *= m;
        // tooled margin: a smoother troweled band beside the joint
        const band = clamp01(1 - (d - hw) / 0.03);
        rough[q] *= 1 - 0.12 * band;
      }
    }
  }
  const rf = p.rough ?? 1;
  for (let q = 0; q < N; q++) rough[q] = clamp01(rough[q] * rf);
  return t;
}

// ------------------------------------------------------------------ metal

export interface MetalParams {
  base: string;
  colors?: readonly string[];
  finish: 'brushed' | 'powder' | 'galvanized' | 'patina' | 'rust' | 'hammered' | 'smooth';
  /** secondary patina / oxidation color and coverage */
  patina?: { color: string; amount: number };
  rough?: number;
}

export function genMetal(ctx: GenCtx, p: MetalParams): Tex {
  const { n, S } = ctx;
  const N = n * n;
  const t = new Tex(n, S);
  const base = hexToRgb(p.base);
  const cols = (p.colors ?? []).map(hexToRgb);
  const rough = t.ensureRough(1);
  const LG = field(ctx, 0.25, 4, 0.55);
  const FN = field(ctx, 0.002, 2, 0.55);
  const W = whiteNoise(ctx);
  for (let q = 0; q < N; q++) {
    const m = 1 + 0.03 * LG[q];
    t.r[q] = base[0] * m;
    t.g[q] = base[1] * m;
    t.b[q] = base[2] * m;
  }
  const f = p.finish;
  if (f === 'brushed') {
    const BR = field(ctx, [0.6, 0.0008], 2, 0.6);
    const BR2 = field(ctx, [0.15, 0.003], 2, 0.5);
    for (let q = 0; q < N; q++) {
      const v = BR[q] * 0.7 + BR2[q] * 0.3 + W[q] * 0.15;
      const m = 1 + v * 0.045;
      t.r[q] *= m;
      t.g[q] *= m;
      t.b[q] *= m;
      t.h[q] = v * 0.01;
      rough[q] = 0.85 + 0.15 * clamp01(0.5 + v * 0.35);
    }
  } else if (f === 'powder' || f === 'smooth') {
    const OP = field(ctx, 0.003, 2, 0.5);
    for (let q = 0; q < N; q++) {
      const m = 1 + OP[q] * 0.008 + W[q] * 0.004;
      t.r[q] *= m;
      t.g[q] *= m;
      t.b[q] *= m;
      t.h[q] = OP[q] * (f === 'powder' ? 0.025 : 0.004);
      rough[q] = 0.92 + 0.08 * clamp01(0.5 + OP[q] * 0.3);
    }
  } else if (f === 'hammered') {
    const seeds = voronoiSeeds(cellsFor(S, 0.012, n), cellsFor(S, 0.012, n), 0.9, ctx.seed('hammer'));
    const v = voronoiPass(n, seeds, null, null);
    const cellPx = S / seeds.cx;
    for (let q = 0; q < N; q++) {
      const d = (v.f1[q] * S) / cellPx;
      t.h[q] = -(1 - d * d) * 0.25;
      const m = 1 + (d - 0.5) * 0.06;
      t.r[q] *= m;
      t.g[q] *= m;
      t.b[q] *= m;
      rough[q] = 0.85 + 0.15 * d;
    }
  } else if (f === 'galvanized') {
    const cells = cellsFor(S, 0.03, n);
    const seeds = voronoiSeeds(cells, cells, 0.9, ctx.seed('spangle'));
    const v = voronoiPass(n, seeds, null, null);
    const shade = new Float32Array(seeds.groups);
    const rng = ctx.rng('spangle');
    for (let c = 0; c < shade.length; c++) shade[c] = rng.normal() * 0.07;
    const DN = field(ctx, [0.01, 0.003], 2, 0.5);
    for (let q = 0; q < N; q++) {
      const s = shade[v.id[q]];
      const e = smoothstep(0, 0.004, v.edge[q] * S);
      const m = 1 + s + DN[q] * 0.025 * (1 + s * 4) - (1 - e) * 0.05;
      t.r[q] *= m;
      t.g[q] *= m;
      t.b[q] *= m;
      t.h[q] = s * 0.05 + DN[q] * 0.01;
      rough[q] = 0.8 + s * 1.2 + 0.1 * (1 - e);
    }
  } else if (f === 'rust' || f === 'patina') {
    const MD = field(ctx, 0.05, 4, 0.6);
    const DR = field(ctx, [0.02, 0.4], 3, 0.5);
    for (let q = 0; q < N; q++) {
      let r = t.r[q],
        g = t.g[q],
        b = t.b[q];
      for (let c = 0; c < cols.length; c++) {
        const vv = c === 0 ? MD[q] : c === 1 ? -MD[q] + LG[q] * 0.5 : DR[q];
        const sm = smoothstep(0.2, 1.4, vv + FN[q] * 0.3) * 0.75;
        r += (cols[c][0] - r) * sm;
        g += (cols[c][1] - g) * sm;
        b += (cols[c][2] - b) * sm;
      }
      const v = FN[q] * 0.6 + W[q] * 0.4;
      const m = 1 + v * 0.07 + DR[q] * 0.04;
      t.r[q] = r * m;
      t.g[q] = g * m;
      t.b[q] = b * m;
      t.h[q] = v * 0.12 + MD[q] * 0.08;
      rough[q] = 0.9 + 0.1 * clamp01(0.5 + v * 0.3);
    }
  }
  if (p.patina) {
    const PT = field(ctx, 0.08, 4, 0.6, 'fbm', 'patina');
    const pc = hexToRgb(p.patina.color);
    const th = upperQuantile(p.patina.amount);
    for (let q = 0; q < N; q++) {
      const s = smoothstep(th - 0.3, th + 0.5, PT[q] + W[q] * 0.2) * 0.85;
      if (s <= 0) continue;
      t.r[q] += (pc[0] - t.r[q]) * s;
      t.g[q] += (pc[1] - t.g[q]) * s;
      t.b[q] += (pc[2] - t.b[q]) * s;
      rough[q] += (1 - rough[q]) * s;
    }
  }
  const rf = p.rough ?? 1;
  for (let q = 0; q < N; q++) rough[q] = clamp01(rough[q] * rf);
  return t;
}

// ------------------------------------------------------------------ glass

export interface GlassParams {
  base: string;
  frosted?: boolean;
}

export function genGlass(ctx: GenCtx, p: GlassParams): Tex {
  const { n, S } = ctx;
  const N = n * n;
  const t = new Tex(n, S);
  const base = hexToRgb(p.base);
  const LG = field(ctx, 0.4, 3, 0.5);
  const FN = p.frosted ? field(ctx, 0.0015, 2, 0.6) : null;
  const W = whiteNoise(ctx);
  const rough = t.ensureRough(1);
  for (let q = 0; q < N; q++) {
    let m = 1 + LG[q] * 0.012;
    if (FN) m += FN[q] * 0.025 + W[q] * 0.015;
    t.r[q] = base[0] * m;
    t.g[q] = base[1] * m;
    t.b[q] = base[2] * m;
    t.h[q] = FN ? FN[q] * 0.03 + W[q] * 0.01 : LG[q] * 0.01;
    rough[q] = FN ? 0.85 + 0.15 * clamp01(0.5 + FN[q] * 0.3) : 1;
  }
  return t;
}
