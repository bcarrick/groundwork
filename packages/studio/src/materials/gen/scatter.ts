// Scatter generators: z-buffered stones (gravel, river rock, pebbles, exposed aggregate, rubber
// nuggets) and z-buffered strokes (grass blades, mulch shreds, pine needles, wood chips, clover).
// All positions are in meters and wrap around the tile; counts depend on area, not resolution, so
// every resolution shows the same layout.
import { Tex, Palette, hexToRgb, jitterRgb, clamp01, smoothstep } from './core';
import type { GenCtx, PaletteInput } from './core';
import { field, whiteNoise } from './fields';
import type { Rng } from '../../lib/random';

// ------------------------------------------------------------------ stones

export interface PebbleParams {
  colors: readonly PaletteInput[];
  vary?: number;
  hue?: number;
  /** stone diameter range (m) */
  size: readonly [number, number];
  /** total stone area / tile area (default 1.5) */
  coverage?: number;
  shape?: 'round' | 'angular' | 'flat';
  /** elongation range (default [1, 1.5]) */
  aspect?: readonly [number, number];
  /** dome height relative to radius (default 0.55) */
  height?: number;
  /** color between stones */
  bg: string;
  /** >1 biases toward small stones */
  sizeBias?: number;
  /** cement matrix covering the stone bases (exposed aggregate); level 0..1 of the mean dome height */
  matrix?: { color: string; level: number };
  /** speckle inside stones (granite chips) */
  speckle?: number;
  /** pits inside stones (lava rock) 0..1 */
  porous?: number;
  /** within-stone tonal variation */
  mottle?: number;
  /** stone roughness factor (glossy beach pebbles < 1) */
  gloss?: number;
  /** edge darkening of each stone (default 0.35) */
  ao?: number;
  rough?: number;
}

/** Draws stones into `t` using `zb` as z-buffer (mm). Returns nothing; colors/heights written in place. */
export function drawStones(ctx: GenCtx, t: Tex, zb: Float32Array, p: PebbleParams, rng: Rng, roughOut: Float32Array | null): void {
  const { n, S, k } = t;
  const pal = new Palette(p.colors);
  const cov = p.coverage ?? 1.5;
  const [dmin, dmax] = p.size;
  const bias = p.sizeBias ?? 1.6;
  const meanD = dmin + (dmax - dmin) / (1 + bias);
  const count = Math.round((cov * S * S) / (Math.PI * (meanD / 2) * (meanD / 2)));
  const asp = p.aspect ?? [1, 1.5];
  const hRel = p.height ?? 0.55;
  const shape = p.shape === 'angular' ? 1 : p.shape === 'flat' ? 2 : 0;
  const tone = field(ctx, Math.max(0.004, meanD * 0.6), 2, 0.5);
  const W = whiteNoise(ctx, 'stones');
  const mottle = p.mottle ?? 0.08;
  const speck = p.speckle ?? 0;
  const porous = p.porous ?? 0;
  const ao = p.ao ?? 0.35;
  const gloss = p.gloss ?? 1;
  const vary = p.vary ?? 0.1,
    hue = p.hue ?? 0.03;
  const NV = 7;
  const nx = new Float32Array(NV),
    ny = new Float32Array(NV),
    nr = new Float32Array(NV);
  for (let c = 0; c < count; c++) {
    const cx = rng.float() * n,
      cy = rng.float() * n;
    const d = dmin + (dmax - dmin) * Math.pow(rng.float(), bias);
    const a = rng.range(asp[0], asp[1]);
    const rx = Math.max(0.6, (d / 2) * Math.sqrt(a) * k);
    const ry = Math.max(0.6, (d / 2 / Math.sqrt(a)) * k);
    const ang = rng.float() * Math.PI;
    const ca = Math.cos(ang),
      sa = Math.sin(ang);
    const col = jitterRgb(pal.pick(rng), rng, vary, hue);
    const hmax = (d / 2) * 1000 * hRel * rng.range(0.7, 1.15);
    const z0 = -rng.float() * hmax * 0.45;
    const ox = Math.floor(rng.float() * n),
      oy = Math.floor(rng.float() * n);
    const tlx = rng.range(-0.25, 0.25),
      tly = rng.range(-0.25, 0.25);
    const rgh = gloss * rng.range(0.85, 1);
    let nv = 0;
    if (shape === 1) {
      nv = rng.int(5, NV);
      const base = rng.float() * Math.PI * 2;
      for (let v = 0; v < nv; v++) {
        const th = base + ((v + rng.range(-0.3, 0.3)) / nv) * Math.PI * 2;
        nx[v] = Math.cos(th);
        ny[v] = Math.sin(th);
        nr[v] = rng.range(0.72, 1);
      }
    }
    const ext = Math.max(rx, ry) + 1;
    const i0 = Math.floor(cx - ext),
      i1 = Math.ceil(cx + ext);
    const j0 = Math.floor(cy - ext),
      j1 = Math.ceil(cy + ext);
    for (let j = j0; j <= j1; j++) {
      const wj = j < 0 ? j + n : j >= n ? j - n : j;
      const dy = j + 0.5 - cy;
      for (let i = i0; i <= i1; i++) {
        const dx = i + 0.5 - cx;
        const lx = (dx * ca + dy * sa) / rx;
        const ly = (-dx * sa + dy * ca) / ry;
        let qd: number;
        if (shape === 1) {
          qd = 0;
          for (let v = 0; v < nv; v++) {
            const g = (lx * nx[v] + ly * ny[v]) / nr[v];
            if (g > qd) qd = g;
          }
        } else qd = Math.sqrt(lx * lx + ly * ly);
        if (qd >= 1) continue;
        let prof: number;
        if (shape === 1) prof = Math.min(1, (1 - qd) * 3.2) * 0.85 + (1 - qd) * 0.15;
        else if (shape === 2) prof = Math.sqrt(Math.max(0, 1 - qd * qd * qd * qd));
        else prof = Math.sqrt(1 - qd * qd);
        const z = z0 + hmax * (prof + (lx * tlx + ly * tly) * 0.3);
        const wi = i < 0 ? i + n : i >= n ? i - n : i;
        const q = wj * n + wi;
        if (z <= zb[q]) continue;
        zb[q] = z;
        let tx = wi + ox;
        if (tx >= n) tx -= n;
        let ty = wj + oy;
        if (ty >= n) ty -= n;
        let m = (1 + tone[ty * n + tx] * mottle) * (1 - ao * qd * qd * qd);
        if (speck > 0) {
          const wv = W[q];
          if (wv > 0.75) m *= 1 + speck * 0.9;
          else if (wv < -0.8) m *= 1 - speck * 0.7;
        }
        if (porous > 0 && W[q] > 1 - porous * 0.5) {
          m *= 0.45;
          zb[q] -= hmax * 0.25;
        }
        t.r[q] = col[0] * m;
        t.g[q] = col[1] * m;
        t.b[q] = col[2] * m;
        if (roughOut) roughOut[q] = rgh;
      }
    }
  }
}

export function genPebbles(ctx: GenCtx, p: PebbleParams): Tex {
  const { n, S } = ctx;
  const N = n * n;
  const t = new Tex(n, S);
  const bg = hexToRgb(p.bg);
  const F = field(ctx, 0.01, 3, 0.5);
  const zb = new Float32Array(N);
  const meanD = (p.size[0] + p.size[1]) / 2;
  const bgH = -(meanD / 2) * 1000 * (p.height ?? 0.55) * 0.5;
  for (let q = 0; q < N; q++) {
    const m = 1 + 0.18 * F[q];
    t.r[q] = bg[0] * m;
    t.g[q] = bg[1] * m;
    t.b[q] = bg[2] * m;
    zb[q] = bgH + F[q] * 0.3;
  }
  const rough = t.ensureRough(1);
  drawStones(ctx, t, zb, p, ctx.rng('stones'), rough);
  if (p.matrix) {
    const mc = hexToRgb(p.matrix.color);
    const level = bgH + (p.matrix.level * (meanD / 2) * 1000 * (p.height ?? 0.55) - bgH);
    const G = field(ctx, 0.0015, 2, 0.6);
    const W = whiteNoise(ctx, 'matrix');
    for (let q = 0; q < N; q++) {
      const lv = level + G[q] * 0.15;
      if (zb[q] < lv) {
        const m = 1 + 0.06 * G[q] + 0.05 * W[q];
        t.r[q] = mc[0] * m;
        t.g[q] = mc[1] * m;
        t.b[q] = mc[2] * m;
        zb[q] = lv;
        rough[q] = 1;
      } else if (zb[q] < lv + 0.6) {
        // cement film around the stone rims
        const s = 1 - (zb[q] - lv) / 0.6;
        t.r[q] += (mc[0] - t.r[q]) * s * 0.5;
        t.g[q] += (mc[1] - t.g[q]) * s * 0.5;
        t.b[q] += (mc[2] - t.b[q]) * s * 0.5;
      }
    }
  }
  t.h.set(zb);
  if (p.rough !== undefined) for (let q = 0; q < N; q++) rough[q] *= p.rough;
  return t;
}

// ------------------------------------------------------------------ strokes

export interface StrokeLayer {
  /** strokes per square meter */
  density: number;
  /** length and width ranges (m) */
  len: readonly [number, number];
  width: readonly [number, number];
  colors: readonly PaletteInput[];
  vary?: number;
  hue?: number;
  /** preferred direction (rad) and spread (rad, default PI = any direction) */
  angle?: number;
  spread?: number;
  /** lateral bend at mid-length, as a fraction of the length */
  bend?: number;
  /** tip taper 0..1 */
  taper?: number;
  /** base height range (mm) and rise from base to tip (mm) */
  z: readonly [number, number];
  rise?: number;
  /** darkening toward the base 0..1 */
  shade?: number;
  /** jagged width (shreds) 0..1 */
  jag?: number;
  /** draw three round leaflets instead of a blade (clover) */
  clover?: boolean;
  /** tint strokes with a large-scale field (lawn patchiness) 0..1 */
  patch?: number;
  patchColor?: string;
}

export interface StrokeParams {
  bg: string;
  bgColors?: readonly string[];
  layers: readonly StrokeLayer[];
  /** mowing stripes: alternating bands across V with this many stripe pairs per tile */
  stripes?: { count: number; amount: number };
  rough?: number;
}

/** Rasterizes one line segment of a stroke with per-pixel z test. */
function strokeSegment(
  t: Tex,
  zb: Float32Array,
  ax: number,
  ay: number,
  bx: number,
  by: number,
  t0: number,
  t1: number,
  w0: number,
  taper: number,
  zBase: number,
  rise: number,
  r: number,
  g: number,
  b: number,
  shade: number,
  jag: number,
  jagPhase: number,
): void {
  const n = t.n;
  const dx = bx - ax,
    dy = by - ay;
  const L2 = dx * dx + dy * dy;
  if (L2 < 1e-6) return;
  const invL2 = 1 / L2;
  const wmax = w0 * 0.5 + 0.75;
  const rej = (w0 * 0.5 * (1 + jag * 0.3) + 0.5) ** 2;
  const ymin = Math.floor(Math.min(ay, by) - wmax),
    ymax = Math.ceil(Math.max(ay, by) + wmax);
  for (let j = ymin; j <= ymax; j++) {
    const py = j + 0.5;
    // x range of the capsule on this row
    let xa: number, xb: number;
    if (Math.abs(dy) < 1e-6) {
      xa = Math.min(ax, bx);
      xb = Math.max(ax, bx);
    } else {
      let ta = (py - wmax - ay) / dy,
        tb = (py + wmax - ay) / dy;
      if (ta > tb) {
        const tmp = ta;
        ta = tb;
        tb = tmp;
      }
      ta = Math.max(0, ta);
      tb = Math.min(1, tb);
      if (ta > tb) continue;
      xa = Math.min(ax + dx * ta, ax + dx * tb);
      xb = Math.max(ax + dx * ta, ax + dx * tb);
    }
    const i0 = Math.floor(xa - wmax),
      i1 = Math.ceil(xb + wmax);
    const wj = ((j % n) + n) % n;
    for (let i = i0; i <= i1; i++) {
      const px = i + 0.5;
      let s = ((px - ax) * dx + (py - ay) * dy) * invL2;
      if (s < 0) s = 0;
      else if (s > 1) s = 1;
      const ex = ax + dx * s - px,
        ey = ay + dy * s - py;
      const d2 = ex * ex + ey * ey;
      if (d2 >= rej) continue;
      const dist = Math.sqrt(d2);
      const tg = t0 + (t1 - t0) * s;
      let hw = w0 * 0.5 * (1 - taper * tg * tg);
      if (jag > 0) hw *= 1 + jag * 0.3 * Math.sin(tg * 19 + jagPhase);
      const cov = clamp01(hw - dist + 0.5);
      if (cov <= 0) continue;
      const q = wj * n + (((i % n) + n) % n);
      const z = zBase + rise * tg - (dist / Math.max(0.5, hw)) * 0.15;
      if (z <= zb[q]) continue;
      const m = 1 - shade * (1 - tg);
      const a = cov;
      t.r[q] += (r * m - t.r[q]) * a;
      t.g[q] += (g * m - t.g[q]) * a;
      t.b[q] += (b * m - t.b[q]) * a;
      if (cov > 0.5) zb[q] = z;
    }
  }
}

function drawDisc(t: Tex, zb: Float32Array, cx: number, cy: number, rad: number, z: number, r: number, g: number, b: number): void {
  const n = t.n;
  const i0 = Math.floor(cx - rad - 1),
    i1 = Math.ceil(cx + rad + 1);
  const j0 = Math.floor(cy - rad - 1),
    j1 = Math.ceil(cy + rad + 1);
  for (let j = j0; j <= j1; j++) {
    const wj = ((j % n) + n) % n;
    const dy = j + 0.5 - cy;
    for (let i = i0; i <= i1; i++) {
      const dx = i + 0.5 - cx;
      const dist = Math.sqrt(dx * dx + dy * dy);
      const cov = clamp01(rad - dist + 0.5);
      if (cov <= 0) continue;
      const q = wj * n + (((i % n) + n) % n);
      const zz = z + (1 - dist / (rad + 0.5)) * 0.4;
      if (zz <= zb[q]) continue;
      const m = 0.8 + 0.2 * (1 - dist / (rad + 0.5));
      t.r[q] += (r * m - t.r[q]) * cov;
      t.g[q] += (g * m - t.g[q]) * cov;
      t.b[q] += (b * m - t.b[q]) * cov;
      if (cov > 0.5) zb[q] = zz;
    }
  }
}

/** Draw one stroke layer into t / zb. */
export function drawStrokes(ctx: GenCtx, t: Tex, zb: Float32Array, L: StrokeLayer, rng: Rng): void {
  const { n, S, k } = t;
  const pal = new Palette(L.colors);
  const count = Math.round(L.density * S * S);
  const spread = L.spread ?? Math.PI;
  const base = L.angle ?? 0;
  const vary = L.vary ?? 0.1,
    hue = L.hue ?? 0.04;
  const patch = L.patch ?? 0;
  const P = patch > 0 ? field(ctx, 0.25, 3, 0.55) : null;
  const pc = L.patchColor ? hexToRgb(L.patchColor) : ([0.6, 0.58, 0.3] as const);
  for (let c = 0; c < count; c++) {
    const cx = rng.float() * n,
      cy = rng.float() * n;
    const len = rng.range(L.len[0], L.len[1]) * k;
    const w = Math.max(0.6, rng.range(L.width[0], L.width[1]) * k);
    const ang = base + (rng.float() * 2 - 1) * spread;
    let col = jitterRgb(pal.pick(rng), rng, vary, hue);
    if (P) {
      const pv = P[(Math.floor(cy) % n) * n + (Math.floor(cx) % n)];
      const sm = smoothstep(0.3, 1.6, pv) * patch;
      col = [col[0] + (pc[0] - col[0]) * sm, col[1] + (pc[1] - col[1]) * sm, col[2] + (pc[2] - col[2]) * sm];
    }
    const z = rng.range(L.z[0], L.z[1]);
    const rise = L.rise ?? 0;
    if (L.clover) {
      const rad = w / 2;
      for (let lf = 0; lf < 3; lf++) {
        const th = ang + (lf * Math.PI * 2) / 3;
        const m = 0.92 + rng.float() * 0.16;
        drawDisc(t, zb, cx + Math.cos(th) * rad * 0.95, cy + Math.sin(th) * rad * 0.95, rad, z + rise, col[0] * m, col[1] * m, col[2] * m);
      }
      continue;
    }
    const dxu = Math.cos(ang),
      dyu = Math.sin(ang);
    const bend = (L.bend ?? 0) * len * (rng.float() * 2 - 1);
    const ex = cx + dxu * len,
      ey = cy + dyu * len;
    const mx = cx + dxu * len * 0.5 - dyu * bend,
      my = cy + dyu * len * 0.5 + dxu * bend;
    const jp = rng.float() * 6.28;
    const shade = L.shade ?? 0.3;
    const taper = L.taper ?? 0.7;
    const jag = L.jag ?? 0;
    if (Math.abs(bend) < 0.6) strokeSegment(t, zb, cx, cy, ex, ey, 0, 1, w, taper, z, rise, col[0], col[1], col[2], shade, jag, jp);
    else {
      strokeSegment(t, zb, cx, cy, mx, my, 0, 0.5, w, taper, z, rise, col[0], col[1], col[2], shade, jag, jp);
      strokeSegment(t, zb, mx, my, ex, ey, 0.5, 1, w, taper, z, rise, col[0], col[1], col[2], shade, jag, jp);
    }
  }
}

export function genStrokes(ctx: GenCtx, p: StrokeParams): Tex {
  const { n, S } = ctx;
  const N = n * n;
  const t = new Tex(n, S);
  const bg = hexToRgb(p.bg);
  const bgc = (p.bgColors ?? []).map(hexToRgb);
  const F = field(ctx, 0.02, 3, 0.5);
  const L = field(ctx, 0.15, 3, 0.5);
  const zb = new Float32Array(N);
  for (let q = 0; q < N; q++) {
    let r = bg[0],
      g = bg[1],
      b = bg[2];
    if (bgc.length) {
      const c1 = bgc[0];
      const s1 = smoothstep(0.2, 1.2, F[q]);
      r += (c1[0] - r) * s1;
      g += (c1[1] - g) * s1;
      b += (c1[2] - b) * s1;
      if (bgc.length > 1) {
        const c2 = bgc[1];
        const s2 = smoothstep(0.2, 1.2, -F[q]);
        r += (c2[0] - r) * s2;
        g += (c2[1] - g) * s2;
        b += (c2[2] - b) * s2;
      }
    }
    const m = 1 + 0.2 * F[q] + 0.08 * L[q];
    t.r[q] = r * m;
    t.g[q] = g * m;
    t.b[q] = b * m;
    zb[q] = F[q] * 0.4 - 1;
  }
  const rng = ctx.rng('strokes');
  for (const layer of p.layers) drawStrokes(ctx, t, zb, layer, rng);
  if (p.stripes) {
    const cnt = Math.max(1, Math.round(p.stripes.count));
    for (let j = 0; j < n; j++) {
      const v = Math.sin(((j + 0.5) / n) * Math.PI * 2 * cnt);
      const m = 1 + p.stripes.amount * smoothstep(-0.25, 0.25, v) - p.stripes.amount * 0.5;
      for (let i = 0; i < n; i++) {
        const q = j * n + i;
        t.r[q] *= m;
        t.g[q] *= m;
        t.b[q] *= m;
      }
    }
  }
  // subtle large-scale tonal variation over everything
  for (let q = 0; q < N; q++) {
    const m = 1 + 0.06 * L[q];
    t.r[q] *= m;
    t.g[q] *= m;
    t.b[q] *= m;
  }
  t.h.set(zb);
  if (p.rough !== undefined) t.ensureRough(p.rough);
  return t;
}
