// Small noise toolkit: seeded value noise, tileable value noise, fBm, and Worley (cellular) noise.
import { mulberry32 } from './random';

export class ValueNoise2D {
  private perm: Uint16Array;
  private vals: Float32Array;
  constructor(seed = 1) {
    const rnd = mulberry32(seed);
    this.perm = new Uint16Array(512);
    this.vals = new Float32Array(256);
    const p = new Uint16Array(256);
    for (let i = 0; i < 256; i++) {
      p[i] = i;
      this.vals[i] = rnd();
    }
    for (let i = 255; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      const t = p[i];
      p[i] = p[j];
      p[j] = t;
    }
    for (let i = 0; i < 512; i++) this.perm[i] = p[i & 255];
  }
  private lattice(ix: number, iy: number): number {
    return this.vals[this.perm[(this.perm[ix & 255] + iy) & 511] & 255];
  }
  /** Smooth value noise in [0,1]. If `period` is set the noise tiles with that integer period. */
  noise(x: number, y: number, period = 0): number {
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    const fx = x - x0;
    const fy = y - y0;
    const sx = fx * fx * (3 - 2 * fx);
    const sy = fy * fy * (3 - 2 * fy);
    let ix0 = x0,
      iy0 = y0,
      ix1 = x0 + 1,
      iy1 = y0 + 1;
    if (period > 0) {
      ix0 = ((ix0 % period) + period) % period;
      iy0 = ((iy0 % period) + period) % period;
      ix1 = ((ix1 % period) + period) % period;
      iy1 = ((iy1 % period) + period) % period;
    }
    const a = this.lattice(ix0, iy0);
    const b = this.lattice(ix1, iy0);
    const c = this.lattice(ix0, iy1);
    const d = this.lattice(ix1, iy1);
    return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
  }
  /** Fractal Brownian motion in [0,1]. Tiles if `period` > 0 (period doubles each octave). */
  fbm(x: number, y: number, octaves = 4, period = 0, lacunarity = 2, gain = 0.5): number {
    let amp = 0.5;
    let freq = 1;
    let sum = 0;
    let norm = 0;
    for (let o = 0; o < octaves; o++) {
      sum += amp * this.noise(x * freq, y * freq, period > 0 ? period * freq : 0);
      norm += amp;
      amp *= gain;
      freq *= lacunarity;
    }
    return sum / norm;
  }
}

/**
 * Tileable Worley noise over a unit square with `cells` x `cells` feature points.
 * Returns [F1 distance, F2 distance, cell id] for point (u,v) in [0,1).
 */
export class Worley2D {
  private pts: Float32Array;
  constructor(public cells: number, seed = 1, jitter = 1) {
    const rnd = mulberry32(seed);
    this.pts = new Float32Array(cells * cells * 2);
    for (let j = 0; j < cells; j++)
      for (let i = 0; i < cells; i++) {
        const k = (j * cells + i) * 2;
        this.pts[k] = (i + 0.5 + (rnd() - 0.5) * jitter) / cells;
        this.pts[k + 1] = (j + 0.5 + (rnd() - 0.5) * jitter) / cells;
      }
  }
  sample(u: number, v: number): [number, number, number] {
    const n = this.cells;
    const ci = Math.floor(u * n);
    const cj = Math.floor(v * n);
    let f1 = 1e9,
      f2 = 1e9,
      id = 0;
    for (let dj = -2; dj <= 2; dj++)
      for (let di = -2; di <= 2; di++) {
        const ii = ci + di;
        const jj = cj + dj;
        const wi = ((ii % n) + n) % n;
        const wj = ((jj % n) + n) % n;
        const k = (wj * n + wi) * 2;
        const px = this.pts[k] + Math.floor(ii / n);
        const py = this.pts[k + 1] + Math.floor(jj / n);
        const dx = px - u;
        const dy = py - v;
        const d = Math.sqrt(dx * dx + dy * dy);
        if (d < f1) {
          f2 = f1;
          f1 = d;
          id = wj * n + wi;
        } else if (d < f2) f2 = d;
      }
    return [f1 * n, f2 * n, id];
  }
}
