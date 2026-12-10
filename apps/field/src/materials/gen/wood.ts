// Wood grain: growth rings from a simple log model (pith below the board surface gives flat-sawn
// "cathedral" arches), fine fibers, knots and weathering checks. Grain always runs along the unit's
// local x axis (texture U for boards and lumber).
import { Rng } from '../../lib/random';
import { Tex, hexToRgb, clamp01, smoothstep, sampleOff, sampleBilinear, fract, wrapDelta, Palette } from './core';
import type { GenCtx, PaletteInput, RGB } from './core';
import { field, whiteNoise } from './fields';
import type { UnitInfo } from './layouts';

export interface WoodSpec {
  /** latewood (dark ring) color */
  late: string;
  /** ring spacing (m) */
  ring?: number;
  /** latewood mix 0..1 */
  contrast?: number;
  /** fiber streak contrast */
  fiber?: number;
  /** 0 = straight grain, 1 = strong cathedral figure */
  figure?: number;
  /** knots per square meter */
  knots?: number;
  /** grain relief (mm) */
  relief?: number;
  /** weathering checks 0..1 */
  checks?: number;
  /** dark pore flecks 0..1 */
  pores?: number;
}

export interface WoodFields {
  fiber: Float32Array;
  warp: Float32Array;
  checks: Float32Array | null;
  white: Float32Array;
}

export function woodFields(ctx: GenCtx, w: WoodSpec): WoodFields {
  return {
    fiber: field(ctx, [0.35, 0.0011], 2, 0.5),
    warp: field(ctx, [0.25, 0.04], 3, 0.5),
    checks: w.checks ? field(ctx, [0.5, 0.004], 2, 0.4, 'ridge') : null,
    white: whiteNoise(ctx),
  };
}

interface Knot {
  a: number;
  b: number;
  r: number;
}

export interface WoodUnitExtra {
  knots: Knot[][];
  /** arch frequency along a (rad/m) per unit */
  ka: Float32Array;
}

/** Assign per-board grain parameters (pith offset/depth, phases, ring scale, knots). */
export function prepareWoodUnits(units: UnitInfo[], w: WoodSpec, S: number, rng: Rng): WoodUnitExtra {
  const figure = w.figure ?? 0.6;
  const knots: Knot[][] = [];
  const ka = new Float32Array(units.length);
  for (let q = 0; q < units.length; q++) {
    const u = units[q];
    const len = u.cont ? S : Math.max(0.05, u.hw * 2);
    const width = Math.max(0.02, u.hh * 2);
    u.pb = rng.range(-0.6, 0.6) * width + rng.range(-0.05, 0.05);
    u.pz = (0.012 + (1 - figure) * 0.25 + rng.float() * 0.06) * (0.6 + rng.float());
    u.ph1 = rng.float() * Math.PI * 2;
    u.ph2 = rng.float() * Math.PI * 2;
    u.ringMul = rng.range(0.75, 1.35);
    // arches: integer count per tile for continuous boards (keeps the grain periodic)
    const arches = u.cont ? Math.max(1, Math.round(S / rng.range(0.6, 1.1))) : 1;
    ka[q] = (Math.PI * 2 * arches) / len;
    const list: Knot[] = [];
    const expected = (w.knots ?? 0) * len * width;
    let count = Math.floor(expected) + (rng.chance(expected - Math.floor(expected)) ? 1 : 0);
    count = Math.min(count, 3);
    for (let c = 0; c < count; c++) list.push({ a: u.cont ? rng.float() * S : rng.range(-0.4, 0.4) * len, b: rng.range(-0.3, 0.3) * width, r: rng.range(0.006, 0.016) });
    knots.push(list);
  }
  return { knots, ka };
}

export interface WoodPassArgs {
  n: number;
  S: number;
  ids: Int32Array;
  mask: Uint8Array;
  la: Float32Array;
  lb: Float32Array;
  units: UnitInfo[];
  extra: WoodUnitExtra;
  ur: Float32Array;
  ug: Float32Array;
  ub: Float32Array;
  fh: Float32Array;
  rough: Float32Array | null;
  late: RGB;
  base: RGB;
}

/** Apply grain to every masked unit pixel (multiplies unit colors, adds relief). */
export function woodPass(a: WoodPassArgs, w: WoodSpec, F: WoodFields): void {
  const { n, S, ids, mask, la, lb, units, extra, ur, ug, ub, fh, rough } = a;
  const k = n / S;
  const ring = w.ring ?? 0.005;
  const contrast = w.contrast ?? 0.55;
  const fiberAmt = w.fiber ?? 0.08;
  const relief = w.relief ?? 0.15;
  const pores = w.pores ?? 0;
  const checks = w.checks ?? 0;
  const lr = a.late[0] / Math.max(0.02, a.base[0]);
  const lg = a.late[1] / Math.max(0.02, a.base[1]);
  const lbm = a.late[2] / Math.max(0.02, a.base[2]);
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const p = j * n + i;
      if (!mask[p]) continue;
      const u = units[ids[p]];
      const A = la[p],
        B = lb[p];
      const kaU = extra.ka[ids[p]];
      let wv: number, fv: number;
      if (u.cont || u.ang === 0) {
        wv = sampleOff(F.warp, n, i, j, u.ox, u.oy);
        fv = sampleOff(F.fiber, n, i, j, u.oy, u.ox);
      } else {
        wv = sampleBilinear(F.warp, n, A * k + u.ox, B * k + u.oy);
        fv = sampleBilinear(F.fiber, n, A * k + u.oy, B * k + u.ox);
      }
      const pb = u.pb + 0.012 * Math.sin(A * kaU + u.ph1);
      const pz = u.pz * (1 + 0.55 * Math.sin(A * kaU + u.ph2));
      const db = B - pb;
      let ph = Math.sqrt(db * db + pz * pz) / (ring * u.ringMul) + wv * 0.35;
      let dark = 0;
      const ks = extra.knots[ids[p]];
      for (let q = 0; q < ks.length; q++) {
        const kn = ks[q];
        const da = u.cont ? wrapDelta(A - kn.a, S) : A - kn.a;
        const dbk = B - kn.b;
        const d2 = (da * da) / 2.2 + dbk * dbk;
        const r2 = kn.r * kn.r;
        ph += (r2 * 3) / (d2 + r2 * 0.25);
        if (d2 < r2 * 4) dark = Math.max(dark, 1 - Math.sqrt(d2 / (r2 * 4)));
      }
      const f = fract(ph);
      const lw = smoothstep(0.5, 0.88, f) * (1 - smoothstep(0.9, 1.0, f));
      const m = lw * contrast;
      let cr = 1 + m * (lr - 1),
        cg = 1 + m * (lg - 1),
        cb = 1 + m * (lbm - 1);
      let mul = 1 + fv * fiberAmt;
      if (pores > 0) {
        const wn = F.white[p];
        if (wn > 0.82) mul *= 1 - pores * (wn - 0.82) * 4;
      }
      let hh = lw * relief + fv * relief * 0.4;
      if (dark > 0) {
        const kd = dark * dark;
        mul *= 1 - 0.55 * kd;
        cr *= 1 + 0.08 * kd;
        hh -= kd * 0.4;
      }
      if (F.checks && checks > 0) {
        const cv = sampleOff(F.checks, n, i, j, u.ox, u.oy);
        const c = smoothstep(2.2 - checks * 0.6, 3.0, cv);
        if (c > 0) {
          mul *= 1 - 0.55 * c;
          hh -= 0.6 * c;
        }
      }
      ur[p] *= cr * mul;
      ug[p] *= cg * mul;
      ub[p] *= cb * mul;
      fh[p] += hh;
      if (rough) rough[p] *= 1 - 0.12 * lw;
    }
  }
}

// ------------------------------------------------------------------ lumber (no gaps)

export interface LumberParams {
  colors: readonly PaletteInput[];
  wood: WoodSpec;
  /** paint over the wood (hex); grain shows faintly through */
  paint?: string;
  /** board-to-board tone variation hidden in long streaks */
  vary?: number;
  rough?: number;
}

/**
 * Continuous wood surface for posts, beams, rails and trim: grain along U, no board seams. Ring count
 * across the tile is an integer so the pattern repeats vertically too.
 */
export function genLumber(ctx: GenCtx, p: LumberParams): Tex {
  const { n, S } = ctx;
  const t = new Tex(n, S);
  const pal = new Palette(p.colors);
  const base = pal.average();
  const late = hexToRgb(p.wood.late);
  const ring = p.wood.ring ?? 0.004;
  const rings = Math.max(4, Math.round(S / ring));
  const fiber = field(ctx, [0.4, 0.0012], 2, 0.5);
  const warp = field(ctx, [0.3, 0.05], 3, 0.5);
  const tone = field(ctx, [0.6, 0.08], 3, 0.5);
  const brush = p.paint ? field(ctx, [0.12, 0.002], 2, 0.5) : null;
  const rng = ctx.rng('lumber');
  const waves = Math.max(1, Math.round(S / 0.7));
  const ph1 = rng.float() * 6.283,
    ph2 = rng.float() * 6.283;
  const contrast = p.wood.contrast ?? 0.5;
  const fiberAmt = p.wood.fiber ?? 0.08;
  const relief = p.wood.relief ?? 0.12;
  const vary = p.vary ?? 0.05;
  const paint = p.paint ? hexToRgb(p.paint) : null;
  const rough = t.ensureRough(p.rough ?? 1);
  const knotsPerTile = Math.min(4, Math.round((p.wood.knots ?? 0) * S * S));
  const knots: Knot[] = [];
  for (let q = 0; q < knotsPerTile; q++) knots.push({ a: rng.float() * S, b: rng.float() * S, r: rng.range(0.007, 0.016) });
  const TAU = Math.PI * 2;
  for (let j = 0; j < n; j++) {
    const B = (j + 0.5) * t.px;
    for (let i = 0; i < n; i++) {
      const A = (i + 0.5) * t.px;
      const q = j * n + i;
      const wv = warp[q];
      let ph = (B / S) * rings + 0.9 * Math.sin((A / S) * TAU * waves + ph1 + Math.sin((B / S) * TAU * 2 + ph2) * 1.5) + wv * 0.6;
      let dark = 0;
      for (const kn of knots) {
        const da = wrapDelta(A - kn.a, S),
          db = wrapDelta(B - kn.b, S);
        const d2 = (da * da) / 2.2 + db * db;
        const r2 = kn.r * kn.r;
        ph += (r2 * 3) / (d2 + r2 * 0.25);
        if (d2 < r2 * 4) dark = Math.max(dark, 1 - Math.sqrt(d2 / (r2 * 4)));
      }
      const f = fract(ph);
      const lw = smoothstep(0.5, 0.88, f) * (1 - smoothstep(0.9, 1.0, f));
      const m = lw * contrast;
      const tv = 1 + tone[q] * vary;
      const fm = 1 + fiber[q] * fiberAmt;
      let r = (base[0] + (late[0] - base[0]) * m) * tv * fm;
      let g = (base[1] + (late[1] - base[1]) * m) * tv * fm;
      let b = (base[2] + (late[2] - base[2]) * m) * tv * fm;
      let hh = lw * relief + fiber[q] * relief * 0.4;
      if (dark > 0) {
        const kd = dark * dark;
        r *= 1 - 0.5 * kd;
        g *= 1 - 0.55 * kd;
        b *= 1 - 0.6 * kd;
        hh -= 0.3 * kd;
      }
      if (paint && brush) {
        const bv = brush[q];
        const s = 1 - 0.035 * lw - 0.02 * dark + bv * 0.012 + fiber[q] * 0.008;
        r = paint[0] * s;
        g = paint[1] * s;
        b = paint[2] * s;
        hh = hh * 0.6 + bv * 0.05;
        rough[q] = (p.rough ?? 1) * (0.92 + 0.08 * clamp01(0.5 + bv * 0.3));
      } else rough[q] = (p.rough ?? 1) * (1 - 0.1 * lw);
      t.r[q] = r;
      t.g[q] = g;
      t.b[q] = b;
      t.h[q] = hh;
    }
  }
  return t;
}
