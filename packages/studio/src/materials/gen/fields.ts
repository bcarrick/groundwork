// Whole-tile noise fields. Every field is tileable because each octave uses an integer number of
// lattice cells across the tile and wraps its lattice. Fields are computed once per material at the
// output resolution, one lattice cell at a time with hoisted gradients (much faster than calling a
// point-noise function per pixel).
import { mulberry32, hashString } from '../../lib/random';
import type { GenCtx } from './core';

/** fbm = plain fractal sum, turb = sum of |noise| (billowy), ridge = sum of (1-|noise|)^2 (sharp ridges). */
export type NoiseMode = 'fbm' | 'turb' | 'ridge';

const fade = (t: number): number => t * t * t * (t * (t * 6 - 15) + 10);

function addPerlinOctave(out: Float32Array, n: number, cx: number, cy: number, rnd: () => number, amp: number, mode: number): void {
  const G = cx * cy;
  const gx = new Float32Array(G);
  const gy = new Float32Array(G);
  for (let q = 0; q < G; q++) {
    const a = rnd() * Math.PI * 2;
    gx[q] = Math.cos(a);
    gy[q] = Math.sin(a);
  }
  // pixel -> lattice tables along x; cellEnd[c] = first pixel of cell c+1
  const tx = new Float32Array(n);
  const wx = new Float32Array(n);
  const cellEnd = new Int32Array(cx);
  for (let i = 0; i < n; i++) {
    const f = ((i + 0.5) * cx) / n;
    const i0 = Math.floor(f);
    tx[i] = f - i0;
    wx[i] = fade(f - i0);
    cellEnd[i0] = i + 1;
  }
  for (let c = 1; c < cx; c++) if (cellEnd[c] < cellEnd[c - 1]) cellEnd[c] = cellEnd[c - 1];
  const A = amp * 1.41;
  for (let j = 0; j < n; j++) {
    const f = ((j + 0.5) * cy) / n;
    const j0 = Math.floor(f);
    const r0 = (j0 % cy) * cx;
    const r1 = ((j0 + 1) % cy) * cx;
    const ty = f - j0;
    const ty1 = ty - 1;
    const wy = fade(ty);
    const row = j * n;
    let i = 0;
    for (let c = 0; c < cx; c++) {
      const end = cellEnd[c];
      if (end <= i) continue;
      const c1 = c + 1 === cx ? 0 : c + 1;
      const a = r0 + c,
        b = r0 + c1,
        cc = r1 + c,
        d = r1 + c1;
      const gax = gx[a],
        gbx = gx[b],
        gcx = gx[cc],
        gdx = gx[d];
      const ka = gy[a] * ty,
        kb = gy[b] * ty,
        kc = gy[cc] * ty1,
        kd = gy[d] * ty1;
      if (mode === 0) {
        for (; i < end; i++) {
          const t0 = tx[i],
            t1 = t0 - 1,
            w = wx[i];
          const v00 = gax * t0 + ka;
          const v0 = v00 + (gbx * t1 + kb - v00) * w;
          const v01 = gcx * t0 + kc;
          const v1 = v01 + (gdx * t1 + kd - v01) * w;
          out[row + i] += (v0 + (v1 - v0) * wy) * A;
        }
      } else {
        for (; i < end; i++) {
          const t0 = tx[i],
            t1 = t0 - 1,
            w = wx[i];
          const v00 = gax * t0 + ka;
          const v0 = v00 + (gbx * t1 + kb - v00) * w;
          const v01 = gcx * t0 + kc;
          const v1 = v01 + (gdx * t1 + kd - v01) * w;
          let v = (v0 + (v1 - v0) * wy) * 1.41;
          if (v < 0) v = -v;
          if (mode === 2) {
            v = 1 - v;
            v *= v;
          }
          out[row + i] += v * amp;
        }
      }
    }
  }
}

/**
 * Tileable Perlin fBm. `cx`,`cy` = lattice cells across the tile for the first octave (integers);
 * each further octave doubles them. Octaves whose cells exceed n/2 are skipped (sub-pixel detail).
 * Output is normalized to mean 0 / standard deviation 1.
 */
export function perlin(n: number, seed: number, cx: number, cy: number, octaves = 1, gain = 0.5, mode: NoiseMode = 'fbm'): Float32Array {
  const out = new Float32Array(n * n);
  const rnd = mulberry32(seed);
  const cap = Math.max(2, n >> 1);
  let ax = Math.max(1, Math.round(cx));
  let ay = Math.max(1, Math.round(cy));
  const m = mode === 'turb' ? 1 : mode === 'ridge' ? 2 : 0;
  let amp = 1;
  for (let o = 0; o < octaves; o++) {
    if (o > 0 && (ax > cap || ay > cap)) break;
    addPerlinOctave(out, n, Math.min(ax, cap), Math.min(ay, cap), rnd, amp, m);
    ax *= 2;
    ay *= 2;
    amp *= gain;
  }
  return normalize(out);
}

/** In-place normalization to mean 0, standard deviation 1 (statistics from a strided subsample). */
export function normalize(f: Float32Array): Float32Array {
  const N = f.length;
  const stride = N > 4096 ? 7 : 1;
  let s = 0,
    s2 = 0,
    c = 0;
  for (let k = 0; k < N; k += stride) {
    const v = f[k];
    s += v;
    s2 += v * v;
    c++;
  }
  const m = s / c;
  const sd = Math.sqrt(Math.max(1e-12, s2 / c - m * m));
  const inv = 1 / sd;
  for (let k = 0; k < N; k++) f[k] = (f[k] - m) * inv;
  return f;
}

/** Lattice cells across a tile of size S (m) for features of size `feature` (m), capped by resolution. */
export function cellsFor(S: number, feature: number, n: number): number {
  return Math.max(1, Math.min(Math.round(S / Math.max(1e-6, feature)), n >> 1));
}

const caches = new WeakMap<GenCtx, Map<string, Float32Array>>();

/**
 * Tileable fBm field with features of `size` meters (or [sizeX, sizeY] for anisotropic streaks),
 * normalized to mean 0 / sd 1. Identical requests within one material generation share a cached
 * field; callers that need independent patterns pass a distinct `tag` or sample with offsets.
 * Treat the returned array as read-only.
 */
export function field(ctx: GenCtx, size: number | readonly [number, number], octaves = 3, gain = 0.5, mode: NoiseMode = 'fbm', tag = ''): Float32Array {
  const sx = typeof size === 'number' ? size : size[0];
  const sy = typeof size === 'number' ? size : size[1];
  const cx = cellsFor(ctx.S, sx, ctx.n);
  const cy = cellsFor(ctx.S, sy, ctx.n);
  const key = `${cx}:${cy}:${octaves}:${gain}:${mode}:${tag}`;
  let cache = caches.get(ctx);
  if (!cache) {
    cache = new Map();
    caches.set(ctx, cache);
  }
  let f = cache.get(key);
  if (!f) {
    f = perlin(ctx.n, hashString(ctx.id + '|' + key), cx, cy, octaves, gain, mode);
    cache.set(key, f);
  }
  return f;
}

/** Per-pixel white noise in [-1,1] (deterministic, cached per material). */
export function whiteNoise(ctx: GenCtx, tag = ''): Float32Array {
  let cache = caches.get(ctx);
  if (!cache) {
    cache = new Map();
    caches.set(ctx, cache);
  }
  const key = 'white:' + tag;
  let f = cache.get(key);
  if (!f) {
    const n = ctx.n;
    f = new Float32Array(n * n);
    let h = hashString(ctx.id + key) | 1;
    for (let k = 0; k < f.length; k++) {
      // xorshift32
      h ^= h << 13;
      h ^= h >>> 17;
      h ^= h << 5;
      f[k] = (h >>> 0) * (2 / 4294967296) - 1;
    }
    cache.set(key, f);
  }
  return f;
}

// ------------------------------------------------------------------ Voronoi

export interface VoronoiSeeds {
  /** cells across the tile in x and y */
  cx: number;
  cy: number;
  /** seed position inside its cell (0..1) */
  ox: Float32Array;
  oy: Float32Array;
  /** group (merged stone) id per seed; groups are dense 0..groups-1 */
  group: Int32Array;
  groups: number;
}

/** Jittered-grid seeds. `merge` = probability to merge a cell into its right or lower neighbor. */
export function voronoiSeeds(cx: number, cy: number, jitter: number, seed: number, merge = 0): VoronoiSeeds {
  const rnd = mulberry32(seed);
  const N = cx * cy;
  const ox = new Float32Array(N);
  const oy = new Float32Array(N);
  for (let q = 0; q < N; q++) {
    ox[q] = 0.5 + (rnd() - 0.5) * jitter;
    oy[q] = 0.5 + (rnd() - 0.5) * jitter;
  }
  const parent = new Int32Array(N);
  for (let q = 0; q < N; q++) parent[q] = q;
  const find = (a: number): number => {
    while (parent[a] !== a) {
      parent[a] = parent[parent[a]];
      a = parent[a];
    }
    return a;
  };
  const size = new Int32Array(N).fill(1);
  if (merge > 0) {
    for (let j = 0; j < cy; j++)
      for (let i = 0; i < cx; i++) {
        if (rnd() >= merge) continue;
        const a = j * cx + i;
        const b = rnd() < 0.5 ? j * cx + ((i + 1) % cx) : ((j + 1) % cy) * cx + i;
        const ra = find(a),
          rb = find(b);
        if (ra === rb || size[ra] + size[rb] > 3) continue;
        parent[rb] = ra;
        size[ra] += size[rb];
      }
  }
  const group = new Int32Array(N);
  const remap = new Int32Array(N).fill(-1);
  let groups = 0;
  for (let q = 0; q < N; q++) {
    const r = find(q);
    if (remap[r] < 0) remap[r] = groups++;
    group[q] = remap[r];
  }
  return { cx, cy, ox, oy, group, groups };
}

export interface VoronoiOut {
  /** group id per pixel */
  id: Int32Array;
  /** distance to the nearest edge between different groups, in tile units (fraction of S) */
  edge: Float32Array;
  /** distance to the nearest seed, in tile units */
  f1: Float32Array;
}

/**
 * Per-pixel tileable Voronoi with exact edge distances (Inigo Quilez' two-pass method). Distances use
 * isotropic tile units, so rectangular cells (cx != cy) give stretched stones with uniform joints.
 * `warpX/warpY` (tile units, per pixel) displace the lookup for irregular outlines.
 */
export function voronoiPass(n: number, v: VoronoiSeeds, warpX: Float32Array | null, warpY: Float32Array | null): VoronoiOut {
  const N = n * n;
  const id = new Int32Array(N);
  const edge = new Float32Array(N);
  const f1 = new Float32Array(N);
  const { cx, cy, ox, oy, group } = v;
  const cw = 1 / cx,
    ch = 1 / cy;
  const diag = Math.sqrt(cw * cw + ch * ch);
  const rx = Math.max(1, Math.round(diag / cw));
  const ry = Math.max(1, Math.round(diag / ch));
  const NB = (2 * rx + 1) * (2 * ry + 1);
  // For every seed and neighbor offset: unit edge normal and half-distance (bisector offset), or a
  // sentinel when both belong to the same group (no edge).
  const S = cx * cy;
  const enx = new Float32Array(S * NB);
  const eny = new Float32Array(S * NB);
  const ec = new Float32Array(S * NB);
  for (let j = 0; j < cy; j++)
    for (let i = 0; i < cx; i++) {
      const q = j * cx + i;
      const ax = (i + ox[q]) * cw,
        ay = (j + oy[q]) * ch;
      let t = 0;
      for (let dj = -ry; dj <= ry; dj++)
        for (let di = -rx; di <= rx; di++, t++) {
          const ii = i + di,
            jj = j + dj;
          const wi = ((ii % cx) + cx) % cx,
            wj = ((jj % cy) + cy) % cy;
          const q2 = wj * cx + wi;
          const o = q * NB + t;
          const bx = (ii + ox[q2]) * cw,
            by = (jj + oy[q2]) * ch;
          const ex = bx - ax,
            ey = by - ay;
          const el = Math.sqrt(ex * ex + ey * ey);
          if (group[q2] === group[q] || el < 1e-9) {
            enx[o] = 0;
            eny[o] = 0;
            ec[o] = 1e9;
          } else {
            enx[o] = ex / el;
            eny[o] = ey / el;
            ec[o] = el * 0.5;
          }
        }
    }
  // absolute seed positions (tile units)
  const SX = new Float32Array(S),
    SY = new Float32Array(S);
  for (let j = 0; j < cy; j++)
    for (let i = 0; i < cx; i++) {
      const q = j * cx + i;
      SX[q] = (i + ox[q]) * cw;
      SY[q] = (j + oy[q]) * ch;
    }
  const nearest = (u: number, w: number): number => {
    const ci = Math.floor(u * cx);
    const cj = Math.floor(w * cy);
    let best = 1e9,
      bq = 0;
    for (let dj = -ry; dj <= ry; dj++) {
      let jj = cj + dj,
        shy = 0;
      if (jj < 0) {
        jj += cy;
        shy = -1;
      } else if (jj >= cy) {
        jj -= cy;
        shy = 1;
      }
      const rowq = jj * cx;
      for (let di = -rx; di <= rx; di++) {
        let ii = ci + di,
          shx = 0;
        if (ii < 0) {
          ii += cx;
          shx = -1;
        } else if (ii >= cx) {
          ii -= cx;
          shx = 1;
        }
        const q = rowq + ii;
        const dx = SX[q] + shx - u,
          dy = SY[q] + shy - w;
        const dd = dx * dx + dy * dy;
        if (dd < best) {
          best = dd;
          bq = q;
        }
      }
    }
    return bq;
  };
  const coordU = (i: number, k: number) => (i + 0.5) / n + (warpX ? warpX[k] : 0);
  const coordW = (j: number, k: number) => (j + 0.5) / n + (warpY ? warpY[k] : 0);
  // nearest seed on a coarse grid (every B pixels); a block whose four corners share a seed lies
  // entirely in that seed's (convex) cell, so its pixels skip the search
  const B = 4;
  const gb = Math.ceil(n / B);
  const grid = new Int32Array((gb + 1) * (gb + 1));
  for (let bj = 0; bj <= gb; bj++)
    for (let bi = 0; bi <= gb; bi++) {
      const i = (bi * B) % n,
        j = (bj * B) % n;
      const k = j * n + i;
      grid[bj * (gb + 1) + bi] = nearest(coordU(i, k) + (bi * B >= n ? 1 : 0), coordW(j, k) + (bj * B >= n ? 1 : 0));
    }
  for (let bj = 0; bj < gb; bj++)
    for (let bi = 0; bi < gb; bi++) {
      const g00 = grid[bj * (gb + 1) + bi];
      const uniform = g00 === grid[bj * (gb + 1) + bi + 1] && g00 === grid[(bj + 1) * (gb + 1) + bi] && g00 === grid[(bj + 1) * (gb + 1) + bi + 1] && (bi + 1) * B <= n && (bj + 1) * B <= n;
      const j1 = Math.min(n, (bj + 1) * B),
        i1 = Math.min(n, (bi + 1) * B);
      for (let j = bj * B; j < j1; j++)
        for (let i = bi * B; i < i1; i++) {
          const k = j * n + i;
          const u = coordU(i, k),
            w = coordW(j, k);
          const bq = uniform ? g00 : nearest(u, w);
          // seed position nearest to this pixel (unwrapped)
          const bx = SX[bq] + Math.round(u - SX[bq]);
          const by = SY[bq] + Math.round(w - SY[bq]);
          const pu = u - bx,
            pw = w - by;
          let md = 1e9;
          const base = bq * NB;
          for (let t = 0; t < NB; t++) {
            const o = base + t;
            const e = ec[o] - (pu * enx[o] + pw * eny[o]);
            if (e < md) md = e;
          }
          id[k] = group[bq];
          edge[k] = md;
          f1[k] = Math.sqrt(pu * pu + pw * pw);
        }
    }
  return { id, edge, f1 };
}
