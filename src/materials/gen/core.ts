// Core buffers and helpers shared by every procedural material generator.
//
// Generators work on a `Tex`: float color channels (sRGB, 0..1), a height field in millimeters and an
// optional roughness channel. All coordinates are tile-relative and every pattern wraps, so the final
// canvases tile seamlessly. Conversion to canvases (color, Sobel normal map, roughness) happens once
// at the end in `texToTextures`.
import { Rng, hashString } from '../../lib/random';
import type { MaterialTextures } from '../types';

export type RGB = [number, number, number];

// ------------------------------------------------------------------ math

export const clamp = (x: number, a: number, b: number): number => (x < a ? a : x > b ? b : x);
export const clamp01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x);
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const fract = (x: number): number => x - Math.floor(x);

export function smoothstep(e0: number, e1: number, x: number): number {
  const t = clamp01((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
}

/** Shortest periodic difference for a period S (minimal image convention). */
export function wrapDelta(d: number, S: number): number {
  return d - S * Math.round(d / S);
}

export function wrapIndex(i: number, n: number): number {
  const r = i % n;
  return r < 0 ? r + n : r;
}

/** Integer hash -> float in [0,1). Used for per-pixel white noise and implicit cell ids. */
export function hash2(x: number, y: number, seed: number): number {
  let h = Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1) ^ seed;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

export function hashInt(a: number, b: number, c: number, d: number): number {
  let h = Math.imul(a | 0, 0x9e3779b1) ^ Math.imul(b | 0, 0x85ebca77) ^ Math.imul(c | 0, 0xc2b2ae3d) ^ Math.imul(d | 0, 0x27d4eb2f);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  h ^= h >>> 15;
  return h >>> 0;
}

// ------------------------------------------------------------------ color

export function hexToRgb(hex: string): RGB {
  let s = hex.trim();
  if (s.startsWith('#')) s = s.slice(1);
  if (s.length === 3) s = s[0] + s[0] + s[1] + s[1] + s[2] + s[2];
  const v = parseInt(s, 16);
  if (s.length !== 6 || !Number.isFinite(v)) return [0.6, 0.6, 0.6];
  return [((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255];
}

export function rgbToHex(c: RGB): string {
  const h = (x: number) => Math.round(clamp01(x) * 255).toString(16).padStart(2, '0');
  return '#' + h(c[0]) + h(c[1]) + h(c[2]);
}

export function mixRgb(a: RGB, b: RGB, t: number): RGB {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

export function scaleRgb(c: RGB, s: number): RGB {
  return [c[0] * s, c[1] * s, c[2] * s];
}

export function luma(c: RGB): number {
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}

/**
 * Random tonal variation of a color: `v` = lightness standard deviation, `hs` = hue/saturation
 * standard deviation (warm/cool shift + saturation change). Values are small fractions (0.02..0.15).
 */
export function jitterRgb(c: RGB, rng: Rng, v: number, hs: number): RGB {
  const l = 1 + rng.normal() * v;
  const w = rng.normal() * hs;
  const s = rng.normal() * hs * 1.5;
  const m = (c[0] + c[1] + c[2]) / 3;
  const r = (c[0] + (c[0] - m) * s) * (1 + w) * l;
  const g = (c[1] + (c[1] - m) * s) * (1 + w * 0.3) * l;
  const b = (c[2] + (c[2] - m) * s) * (1 - w) * l;
  return [clamp01(r), clamp01(g), clamp01(b)];
}

/** Palette entry: hex color, or [hex, weight]. */
export type PaletteInput = string | readonly [string, number];

export class Palette {
  readonly colors: RGB[] = [];
  readonly weights: number[] = [];
  private total = 0;
  constructor(entries: readonly PaletteInput[]) {
    for (const e of entries) {
      const hex = typeof e === 'string' ? e : e[0];
      const w = typeof e === 'string' ? 1 : e[1];
      this.colors.push(hexToRgb(hex));
      this.weights.push(w);
      this.total += w;
    }
    if (!this.colors.length) {
      this.colors.push([0.6, 0.6, 0.6]);
      this.weights.push(1);
      this.total = 1;
    }
  }
  pickIndex(rng: Rng): number {
    let x = rng.float() * this.total;
    for (let i = 0; i < this.weights.length; i++) {
      x -= this.weights[i];
      if (x < 0) return i;
    }
    return this.weights.length - 1;
  }
  pick(rng: Rng): RGB {
    const c = this.colors[this.pickIndex(rng)];
    return [c[0], c[1], c[2]];
  }
  average(): RGB {
    const a: RGB = [0, 0, 0];
    for (let i = 0; i < this.colors.length; i++) {
      const w = this.weights[i] / this.total;
      a[0] += this.colors[i][0] * w;
      a[1] += this.colors[i][1] * w;
      a[2] += this.colors[i][2] * w;
    }
    return a;
  }
}

// ------------------------------------------------------------------ texture buffers

export class Tex {
  readonly n: number;
  /** real-world tile size (m) */
  readonly S: number;
  /** pixels per meter */
  readonly k: number;
  /** meters per pixel */
  readonly px: number;
  readonly r: Float32Array;
  readonly g: Float32Array;
  readonly b: Float32Array;
  /** height field in millimeters */
  readonly h: Float32Array;
  /** optional roughness (0..1, multiplied with MaterialDef.roughness) */
  rough: Float32Array | null = null;

  constructor(n: number, S: number) {
    this.n = n;
    this.S = S;
    this.k = n / S;
    this.px = S / n;
    const N = n * n;
    this.r = new Float32Array(N);
    this.g = new Float32Array(N);
    this.b = new Float32Array(N);
    this.h = new Float32Array(N);
  }

  fill(c: RGB): void {
    this.r.fill(c[0]);
    this.g.fill(c[1]);
    this.b.fill(c[2]);
  }

  ensureRough(v = 1): Float32Array {
    if (!this.rough) {
      this.rough = new Float32Array(this.n * this.n);
      this.rough.fill(v);
    }
    return this.rough;
  }
}

/** Generator context: tile resolution/size and deterministic seeds derived from the material id. */
export interface GenCtx {
  readonly id: string;
  readonly n: number;
  readonly S: number;
  rng(tag: string): Rng;
  seed(tag: string): number;
}

export function makeCtx(id: string, n: number, S: number): GenCtx {
  return {
    id,
    n,
    S,
    rng: (tag: string) => new Rng(hashString(id + '#' + tag)),
    seed: (tag: string) => hashString(id + '#' + tag),
  };
}

// ------------------------------------------------------------------ canvas output

function newCanvas(n: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D; img: ImageData } {
  const canvas = document.createElement('canvas');
  canvas.width = n;
  canvas.height = n;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D canvas context unavailable');
  const img = ctx.createImageData(n, n);
  return { canvas, ctx, img };
}

/** Flat single-color canvas (fallback for unknown ids). */
export function solidCanvas(n: number, c: RGB): HTMLCanvasElement {
  const { canvas, ctx, img } = newCanvas(n);
  const d = img.data;
  const r = c[0] * 255,
    g = c[1] * 255,
    b = c[2] * 255;
  for (let o = 0; o < d.length; o += 4) {
    d[o] = r;
    d[o + 1] = g;
    d[o + 2] = b;
    d[o + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

function colorCanvas(t: Tex): HTMLCanvasElement {
  const { canvas, ctx, img } = newCanvas(t.n);
  const d = img.data;
  const R = t.r,
    G = t.g,
    B = t.b;
  const N = t.n * t.n;
  for (let k = 0, o = 0; k < N; k++, o += 4) {
    d[o] = R[k] * 255;
    d[o + 1] = G[k] * 255;
    d[o + 2] = B[k] * 255;
    d[o + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

function grayCanvas(f: Float32Array, n: number): HTMLCanvasElement {
  const { canvas, ctx, img } = newCanvas(n);
  const d = img.data;
  const N = n * n;
  for (let k = 0, o = 0; k < N; k++, o += 4) {
    const v = f[k] * 255;
    d[o] = v;
    d[o + 1] = v;
    d[o + 2] = v;
    d[o + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

/**
 * Tangent-space normal map from the height field (mm) with a wrapped 3x3 Sobel filter.
 * OpenGL convention: red = +X (right), green = +Y (up in the image, i.e. toward row 0).
 * Slopes are computed in real units (mm of height per mm of surface), so relief looks the same at
 * every resolution; `bump` scales the result.
 */
function normalCanvas(t: Tex, bump: number): HTMLCanvasElement {
  const n = t.n;
  const h = t.h;
  const { canvas, ctx, img } = newCanvas(n);
  const d = img.data;
  const s = bump / (8 * t.px * 1000);
  const prev = new Int32Array(n);
  const next = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    prev[i] = (i - 1 + n) % n;
    next[i] = (i + 1) % n;
  }
  for (let y = 0; y < n; y++) {
    const r0 = prev[y] * n,
      r1 = y * n,
      r2 = next[y] * n;
    for (let x = 0; x < n; x++) {
      const a = prev[x],
        b = next[x];
      const tl = h[r0 + a],
        tc = h[r0 + x],
        tr = h[r0 + b];
      const ml = h[r1 + a],
        mr = h[r1 + b];
      const bl = h[r2 + a],
        bc = h[r2 + x],
        br = h[r2 + b];
      const gx = tr + 2 * mr + br - (tl + 2 * ml + bl);
      const gy = bl + 2 * bc + br - (tl + 2 * tc + tr);
      const nx = -gx * s;
      const ny = gy * s;
      const inv = 1 / Math.sqrt(nx * nx + ny * ny + 1);
      const o = (r1 + x) * 4;
      d[o] = (nx * inv * 0.5 + 0.5) * 255;
      d[o + 1] = (ny * inv * 0.5 + 0.5) * 255;
      d[o + 2] = (inv * 0.5 + 0.5) * 255;
      d[o + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

export function texToTextures(t: Tex, opts: { normal: boolean; bump: number }): MaterialTextures {
  const out: MaterialTextures = { map: colorCanvas(t) };
  if (opts.normal) out.normal = normalCanvas(t, opts.bump);
  if (t.rough) out.rough = grayCanvas(t.rough, t.n);
  return out;
}

// ------------------------------------------------------------------ small raster helpers

/** Per-pixel offset sampling of a tileable field (integer offsets in [0, n)). */
export function sampleOff(f: Float32Array, n: number, i: number, j: number, ox: number, oy: number): number {
  let x = i + ox;
  if (x >= n) x -= n;
  let y = j + oy;
  if (y >= n) y -= n;
  return f[y * n + x];
}

/** Bilinear wrapped sampling of a tileable field at fractional pixel coordinates. */
export function sampleBilinear(f: Float32Array, n: number, x: number, y: number): number {
  x -= Math.floor(x / n) * n;
  y -= Math.floor(y / n) * n;
  let x0 = x | 0,
    y0 = y | 0;
  if (x0 >= n) x0 = n - 1;
  if (y0 >= n) y0 = n - 1;
  const tx = x - x0,
    ty = y - y0;
  const x1 = x0 + 1 === n ? 0 : x0 + 1;
  const y1 = y0 + 1 === n ? 0 : y0 + 1;
  const a = f[y0 * n + x0],
    b = f[y0 * n + x1],
    c = f[y1 * n + x0],
    d = f[y1 * n + x1];
  const top = a + (b - a) * tx;
  const bot = c + (d - c) * tx;
  return top + (bot - top) * ty;
}

/** Multiply all color channels of pixel k. */
export function mulPx(t: Tex, k: number, m: number): void {
  t.r[k] *= m;
  t.g[k] *= m;
  t.b[k] *= m;
}

/** Blend pixel k toward color c by amount a. */
export function blendPx(t: Tex, k: number, c: RGB, a: number): void {
  t.r[k] += (c[0] - t.r[k]) * a;
  t.g[k] += (c[1] - t.g[k]) * a;
  t.b[k] += (c[2] - t.b[k]) * a;
}
