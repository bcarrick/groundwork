// Unit layouts (pavers, bricks, stones, boards...) rasterized into a CellMap: for every pixel the id of
// the unit it belongs to and the signed distance (m) to that unit's edge (positive inside, negative in
// the joint). Every layout repeats exactly over the tile: rectangle patterns pick integer repeat counts
// and draw wrapped copies; per-pixel layouts (Voronoi, hex, fan) use periodic lattices.
import { Rng } from '../../lib/random';
import { hashInt } from './core';
import type { GenCtx } from './core';
import { perlin, cellsFor, voronoiSeeds, voronoiPass } from './fields';

export interface UnitInfo {
  /** center (m, may lie outside the tile; everything wraps) */
  cx: number;
  cy: number;
  /** half size (m) along the unit's local axes; 0 for implicit cells */
  hw: number;
  hh: number;
  /** angle of the local x axis (rad) */
  ang: number;
  /** continuous along x (deck boards / siding courses without butt joints) */
  cont: boolean;
  row: number;
  // appearance, filled by the shader
  r: number;
  g: number;
  b: number;
  r2: number;
  g2: number;
  b2: number;
  h0: number;
  tx: number;
  ty: number;
  ox: number;
  oy: number;
  rnd: number;
  rnd2: number;
  rough: number;
  // wood figure
  pb: number;
  pz: number;
  ph1: number;
  ph2: number;
  ringMul: number;
}

export function newUnit(cx: number, cy: number, hw: number, hh: number, ang = 0, row = -1, cont = false): UnitInfo {
  return {
    cx,
    cy,
    hw,
    hh,
    ang,
    cont,
    row,
    r: 0.5,
    g: 0.5,
    b: 0.5,
    r2: 0.5,
    g2: 0.5,
    b2: 0.5,
    h0: 0,
    tx: 0,
    ty: 0,
    ox: 0,
    oy: 0,
    rnd: 0,
    rnd2: 0,
    rough: 1,
    pb: 0,
    pz: 0.1,
    ph1: 0,
    ph2: 0,
    ringMul: 1,
  };
}

export class CellMap {
  readonly n: number;
  readonly S: number;
  readonly k: number;
  readonly px: number;
  readonly id: Int32Array;
  /** signed distance to the unit edge (m): > 0 inside the unit, < 0 inside the joint */
  readonly d: Float32Array;
  units: UnitInfo[] = [];

  constructor(n: number, S: number) {
    this.n = n;
    this.S = S;
    this.k = n / S;
    this.px = S / n;
    this.id = new Int32Array(n * n).fill(-1);
    this.d = new Float32Array(n * n).fill(-1);
  }

  /** Give every unit random field offsets (in pixels) and random numbers. */
  assignRandom(rng: Rng): void {
    for (const u of this.units) {
      u.ox = Math.floor(rng.float() * this.n);
      u.oy = Math.floor(rng.float() * this.n);
      u.rnd = rng.float();
      u.rnd2 = rng.float();
    }
  }

  /**
   * Rasterize all rectangle units (rounded corners, optional chipped edges from a tileable noise field
   * sampled with per-unit offsets). `margin` (m) = how far outside a unit distances are recorded.
   */
  rasterRects(round: number, margin: number, chip: Float32Array | null, chipAmp: number): void {
    for (let ui = 0; ui < this.units.length; ui++) this.rasterRect(ui, round, margin, chip, chipAmp);
  }

  private rasterRect(ui: number, round: number, margin: number, chip: Float32Array | null, chipAmp: number): void {
    const u = this.units[ui];
    const n = this.n,
      k = this.k;
    const c = Math.cos(u.ang),
      s = Math.sin(u.ang);
    const hw = u.hw,
      hh = u.hh;
    const r = Math.max(0, Math.min(round, hw, hh));
    const ihw = hw - r,
      ihh = hh - r;
    const pcx = u.cx * k - 0.5,
      pcy = u.cy * k - 0.5;
    const D = this.d,
      ID = this.id;
    let i0: number, i1: number;
    if (u.cont) {
      i0 = 0;
      i1 = n - 1;
    } else {
      const ex = (Math.abs(c) * hw + Math.abs(s) * hh + margin) * k;
      i0 = Math.ceil(pcx - ex);
      i1 = Math.floor(pcx + ex);
      if (i1 - i0 >= n) i1 = i0 + n - 1;
    }
    const ey = (Math.abs(s) * hw + Math.abs(c) * hh + margin) * k;
    const j0 = Math.ceil(pcy - ey);
    let j1 = Math.floor(pcy + ey);
    if (j1 - j0 >= n) j1 = j0 + n - 1;
    const ox = u.ox,
      oy = u.oy;
    for (let j = j0; j <= j1; j++) {
      const wj = ((j % n) + n) % n;
      const dy = (j - pcy) / k;
      const row = wj * n;
      let cj = wj + oy;
      if (cj >= n) cj -= n;
      const crow = cj * n;
      for (let i = i0; i <= i1; i++) {
        const wi = ((i % n) + n) % n;
        let sd: number;
        if (u.cont) {
          sd = hh - Math.abs(dy);
        } else {
          const dx = (i - pcx) / k;
          const lx = dx * c + dy * s;
          const ly = -dx * s + dy * c;
          const qx = (lx < 0 ? -lx : lx) - ihw;
          const qy = (ly < 0 ? -ly : ly) - ihh;
          const mx = qx > 0 ? qx : 0,
            my = qy > 0 ? qy : 0;
          const inner = qx > qy ? qx : qy;
          sd = r - Math.sqrt(mx * mx + my * my) - (inner < 0 ? inner : 0);
        }
        if (chip) {
          let ci = wi + ox;
          if (ci >= n) ci -= n;
          sd += chip[crow + ci] * chipAmp;
        }
        const idx = row + wi;
        if (sd > D[idx]) {
          D[idx] = sd;
          ID[idx] = ui;
        }
      }
    }
  }
}

// ------------------------------------------------------------------ rectangle layouts
// All sizes are modules (unit + joint) in meters; units are inset by half a joint on every side.

function fitCount(S: number, module: number, multiple = 1): number {
  const c = Math.max(multiple, Math.round(S / module / multiple) * multiple);
  return c;
}

/** Running bond (offset rows). `period` rows per offset repeat (2 for half bond, 3 for third bond...). */
export function layoutRunning(S: number, w: number, h: number, joint: number, offset = 0.5, period = 2, vertical = false): UnitInfo[] {
  const cols = fitCount(S, w);
  const rows = fitCount(S, h, period);
  const mw = S / cols,
    mh = S / rows;
  const out: UnitInfo[] = [];
  for (let r = 0; r < rows; r++) {
    const off = ((r * offset) % 1) * mw;
    for (let c = 0; c < cols; c++) {
      const x = (c + 0.5) * mw + off;
      const y = (r + 0.5) * mh;
      out.push(vertical ? newUnit(y, x, (mh - joint) / 2, (mw - joint) / 2, Math.PI / 2, c) : newUnit(x, y, (mw - joint) / 2, (mh - joint) / 2, 0, r));
    }
  }
  return out;
}

export function layoutStack(S: number, w: number, h: number, joint: number): UnitInfo[] {
  return layoutRunning(S, w, h, joint, 0, 1);
}

/**
 * Herringbone with 2:1 units of module width `w`. angle 90: units parallel/perpendicular to the tile
 * edges (repeat 4w); angle 45: the same pattern rotated 45 degrees (repeat 2*sqrt(2)*w).
 */
export function layoutHerringbone(S: number, w: number, joint: number, angle: 45 | 90): UnitInfo[] {
  const out: UnitInfo[] = [];
  if (angle === 90) {
    const m = Math.max(1, Math.round(S / (4 * w)));
    const W = S / (4 * m);
    const L = 2 * W;
    for (let a = 0; a < 4 * m; a++)
      for (let b = 0; b < m; b++) {
        const px = ((a + 4 * b) % (4 * m)) * W;
        const py = a * W;
        out.push(newUnit(px + W, py + W / 2, (L - joint) / 2, (W - joint) / 2, 0));
        out.push(newUnit(px + W / 2, py + 2 * W, (L - joint) / 2, (W - joint) / 2, Math.PI / 2));
      }
    return out;
  }
  const r2 = Math.SQRT2;
  const m = Math.max(1, Math.round(S / (2 * r2 * w)));
  const W = S / (2 * r2 * m);
  const L = 2 * W;
  const T = S;
  for (let b = 0; b < m; b++)
    for (let a = 0; a < 2 * m; a++) {
      // lattice point in rotated space: a*(sqrt2,0) + b*(2sqrt2,-2sqrt2), in units of W
      let px = (r2 * a + 2 * r2 * b) * W;
      let py = -2 * r2 * b * W;
      px = ((px % T) + T) % T;
      py = ((py % T) + T) % T;
      // brick centers: original offsets (1,0.5) and (0.5,2) rotated by -45 degrees
      out.push(newUnit(px + (1.5 / r2) * W, py + (-0.5 / r2) * W, (L - joint) / 2, (W - joint) / 2, -Math.PI / 4));
      out.push(newUnit(px + (2.5 / r2) * W, py + (1.5 / r2) * W, (L - joint) / 2, (W - joint) / 2, Math.PI / 4));
    }
  return out;
}

/** Basketweave: blocks of `per` side-by-side units (unit length = per * w), alternating direction. */
export function layoutBasketweave(S: number, w: number, joint: number, per = 2): UnitInfo[] {
  const B = per * w;
  const m = Math.max(1, Math.round(S / (2 * B)));
  const bs = S / (2 * m);
  const W = bs / per;
  const out: UnitInfo[] = [];
  for (let bj = 0; bj < 2 * m; bj++)
    for (let bi = 0; bi < 2 * m; bi++) {
      const x0 = bi * bs,
        y0 = bj * bs;
      const horiz = (bi + bj) % 2 === 0;
      for (let q = 0; q < per; q++) {
        if (horiz) out.push(newUnit(x0 + bs / 2, y0 + (q + 0.5) * W, (bs - joint) / 2, (W - joint) / 2, 0));
        else out.push(newUnit(x0 + (q + 0.5) * W, y0 + bs / 2, (bs - joint) / 2, (W - joint) / 2, Math.PI / 2));
      }
    }
  return out;
}

/**
 * Random rectangular ("ashlar", "French pattern", "pattern-cut") layout on a toroidal grid of cells of
 * size `grid`. `sizes` = allowed [w, h, weight] in grid cells. Rows are scanned from random start
 * columns and a few boundary-crossing pieces are seeded first, so no straight joint follows the tile
 * edges. Leftover holes fall back to smaller pieces (1x1 is always allowed as a last resort).
 */
export function layoutRandomRect(S: number, grid: number, sizes: readonly (readonly [number, number, number])[], joint: number, rng: Rng): UnitInfo[] {
  const n = Math.max(2, Math.round(S / grid));
  const g = S / n;
  const occ = new Int32Array(n * n).fill(-1);
  const wrap = (v: number) => ((v % n) + n) % n;
  const free = (x: number, y: number) => occ[wrap(y) * n + wrap(x)] < 0;
  const fits = (x: number, y: number, w: number, h: number): boolean => {
    if (w > n || h > n) return false;
    for (let b = 0; b < h; b++) for (let a = 0; a < w; a++) if (!free(x + a, y + b)) return false;
    return true;
  };
  const rects: [number, number, number, number][] = [];
  const place = (x: number, y: number, w: number, h: number) => {
    const idx = rects.length;
    rects.push([x, y, w, h]);
    for (let b = 0; b < h; b++) for (let a = 0; a < w; a++) occ[wrap(y + b) * n + wrap(x + a)] = idx;
  };
  const pickSize = (cands: (readonly [number, number, number])[]): readonly [number, number, number] | null => {
    let tot = 0;
    for (const c of cands) tot += c[2];
    if (tot <= 0) return null;
    let x = rng.float() * tot;
    for (const c of cands) {
      x -= c[2];
      if (x < 0) return c;
    }
    return cands[cands.length - 1];
  };
  // seed pieces that straddle the top edge
  for (let x = 0; x < n; ) {
    const s = pickSize(sizes.filter((c) => c[1] >= 2));
    if (!s) break;
    if (rng.chance(0.55) && fits(x, n - 1, s[0], s[1])) {
      const up = rng.int(1, s[1] - 1);
      if (fits(x, n - up, s[0], s[1])) place(x, n - up, s[0], s[1]);
    }
    x += s[0] + rng.int(0, 2);
  }
  const runRight = (x: number, y: number) => {
    let r = 0;
    while (r < n && free(x + r, y)) r++;
    return r;
  };
  const runDown = (x: number, y: number) => {
    let r = 0;
    while (r < n && free(x, y + r)) r++;
    return r;
  };
  for (let y = 0; y < n; y++) {
    const s0 = rng.int(0, n - 1);
    for (let t = 0; t < n; t++) {
      const x = (s0 + t) % n;
      if (!free(x, y)) continue;
      const run = runRight(x, y);
      const good: (readonly [number, number, number])[] = [];
      const ok: (readonly [number, number, number])[] = [];
      for (const c of sizes) {
        const [w, h] = c;
        if (w > run || !fits(x, y, w, h)) continue;
        ok.push(c);
        let bad = run - w === 1;
        for (let a = 0; a < w && !bad; a++) if (runDown(x + a, y) - h === 1) bad = true;
        if (!bad) good.push(c);
      }
      const s = pickSize(good.length ? good : ok);
      if (s) place(x, y, s[0], s[1]);
      else {
        // fallback: largest rectangle of size <= 2 that fits
        let placed = false;
        for (const [w, h] of [
          [2, 1],
          [1, 2],
          [1, 1],
        ] as const) {
          if (fits(x, y, w, h)) {
            place(x, y, w, h);
            placed = true;
            break;
          }
        }
        if (!placed) place(x, y, 1, 1);
      }
    }
  }
  return rects.map(([x, y, w, h]) => newUnit((x + w / 2) * g, (y + h / 2) * g, (w * g - joint) / 2, (h * g - joint) / 2, 0));
}

export interface CoursesOpts {
  /** fixed row height (m) */
  rowH?: number;
  /** random row heights chosen from this set (m) */
  rowSet?: readonly number[];
  /** random row heights in [min,max] (m) */
  rowRange?: readonly [number, number];
  /** unit length range (m); ignored for continuous rows */
  len?: readonly [number, number];
  continuous?: boolean;
  /** probability that a unit is split into two thinner stacked units */
  split?: number;
  /** minimum horizontal distance between butt joints of neighboring rows (m) */
  stagger?: number;
}

/** Courses of units with random lengths (decking, planks, ledgestone, ashlar walls, shingles...). */
export function layoutCourses(S: number, o: CoursesOpts, joint: number, rng: Rng): UnitInfo[] {
  const heights: number[] = [];
  if (o.rowSet || o.rowRange) {
    let sum = 0;
    while (sum < S - 1e-9) {
      const h = o.rowSet ? rng.pick(o.rowSet) : rng.range(o.rowRange![0], o.rowRange![1]);
      heights.push(h);
      sum += h;
    }
    // drop the last row if that gets closer to S
    if (heights.length > 2 && sum - S > heights[heights.length - 1] / 2) {
      sum -= heights.pop()!;
    }
    const sc = S / sum;
    for (let i = 0; i < heights.length; i++) heights[i] *= sc;
  } else {
    const rows = Math.max(1, Math.round(S / (o.rowH ?? S / 8)));
    for (let i = 0; i < rows; i++) heights.push(S / rows);
  }
  const out: UnitInfo[] = [];
  let y = 0;
  let prevJoints: number[] = [];
  const firstJoints: number[] = [];
  const minLen = o.len ? o.len[0] : S;
  const maxLen = o.len ? o.len[1] : S;
  for (let r = 0; r < heights.length; r++) {
    const h = heights[r];
    const cy = y + h / 2;
    if (o.continuous) {
      out.push(newUnit(S / 2, cy, S, (h - joint) / 2, 0, r, true));
      y += h;
      continue;
    }
    // random lengths summing to S
    const avg = (minLen + maxLen) / 2;
    const count = Math.max(1, Math.round(S / avg));
    const lens: number[] = [];
    let tot = 0;
    for (let i = 0; i < count; i++) {
      const l = rng.range(minLen, maxLen);
      lens.push(l);
      tot += l;
    }
    for (let i = 0; i < count; i++) lens[i] *= S / tot;
    // choose a phase that keeps butt joints away from the neighbors' joints
    const isLast = r === heights.length - 1;
    let bestPhase = rng.float() * S;
    let bestScore = -1;
    const tries = o.stagger ? 10 : 1;
    for (let t = 0; t < tries; t++) {
      const ph = t === 0 ? bestPhase : rng.float() * S;
      let score = 1e9;
      let x = ph;
      for (let i = 0; i < count; i++) {
        for (const pj of prevJoints) score = Math.min(score, circDist(x, pj, S));
        if (isLast) for (const fj of firstJoints) score = Math.min(score, circDist(x, fj, S));
        x += lens[i];
      }
      if (score > bestScore) {
        bestScore = score;
        bestPhase = ph;
      }
      if (o.stagger && score >= o.stagger) break;
    }
    const joints: number[] = [];
    let x = bestPhase;
    for (let i = 0; i < count; i++) {
      const L = lens[i];
      joints.push(x % S);
      if (o.split && rng.chance(o.split) && h > joint * 4) {
        const f = rng.range(0.35, 0.65);
        const h1 = h * f,
          h2 = h - h1;
        out.push(newUnit(x + L / 2, y + h1 / 2, (L - joint) / 2, (h1 - joint) / 2, 0, r));
        out.push(newUnit(x + L / 2, y + h1 + h2 / 2, (L - joint) / 2, (h2 - joint) / 2, 0, r));
      } else out.push(newUnit(x + L / 2, cy, (L - joint) / 2, (h - joint) / 2, 0, r));
      x += L;
    }
    if (r === 0) firstJoints.push(...joints);
    prevJoints = joints;
    y += h;
  }
  return out;
}

function circDist(a: number, b: number, S: number): number {
  const d = Math.abs(a - b) % S;
  return Math.min(d, S - d);
}

// ------------------------------------------------------------------ per-pixel layouts

export interface VoronoiLayoutOpts {
  /** cells across the tile (x, and optionally y for horizontally stretched stones) */
  cells: number;
  cellsY?: number;
  jitter?: number;
  /** probability of merging neighbor cells into bigger stones */
  merge?: number;
  /** outline warp amplitude (m) and feature size (m) */
  warp?: number;
  warpSize?: number;
}

/** Irregular stones (flagstone, fieldstone, rubble) from a warped tileable Voronoi diagram. */
export function layoutVoronoi(cm: CellMap, ctx: GenCtx, o: VoronoiLayoutOpts, joint: number): void {
  const { n, S } = cm;
  const cx = Math.max(1, Math.round(o.cells));
  const cy = Math.max(1, Math.round(o.cellsY ?? o.cells));
  const seeds = voronoiSeeds(cx, cy, o.jitter ?? 0.85, ctx.seed('vor'), o.merge ?? 0);
  let wx: Float32Array | null = null,
    wy: Float32Array | null = null;
  const warp = o.warp ?? 0;
  if (warp > 0) {
    const ws = o.warpSize ?? S / 6;
    const c = cellsFor(S, ws, n);
    wx = perlin(n, ctx.seed('vwx'), c, c, 3, 0.45);
    wy = perlin(n, ctx.seed('vwy'), c, c, 3, 0.45);
    const a = (warp / S) * 0.5;
    for (let q = 0; q < wx.length; q++) {
      wx[q] *= a;
      wy[q] *= a;
    }
  }
  const res = voronoiPass(n, seeds, wx, wy);
  const hj = joint / 2;
  for (let q = 0; q < n * n; q++) {
    cm.id[q] = res.id[q];
    cm.d[q] = res.edge[q] * S - hj;
  }
  // unit centers: first seed of each group
  const units: UnitInfo[] = new Array(seeds.groups);
  for (let j = 0; j < cy; j++)
    for (let i = 0; i < cx; i++) {
      const q = j * cx + i;
      const gidx = seeds.group[q];
      if (!units[gidx]) {
        const sx = ((i + seeds.ox[q]) / cx) * S;
        const sy = ((j + seeds.oy[q]) / cy) * S;
        units[gidx] = newUnit(sx, sy, S / cx / 2, S / cy / 2, 0);
      }
    }
  cm.units = units;
}

/** Regular hexagons (pointy top) with module (flat-to-flat incl. joint) `w`. */
export function layoutHex(cm: CellMap, w: number, joint: number): void {
  const { n, S } = cm;
  const cols = Math.max(1, Math.round(S / w));
  const wx = S / cols;
  const R = wx / Math.sqrt(3);
  const rows = Math.max(2, 2 * Math.round(S / (1.5 * R) / 2));
  const ry = S / rows;
  const sy = (1.5 * R) / ry; // squash factor to make the lattice regular in hex space
  const rin = wx / 2;
  const hj = joint / 2;
  const units: UnitInfo[] = [];
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) units.push(newUnit((c + 0.5 + (r & 1 ? 0.5 : 0)) * wx, (r + 0.5) * ry, rin, rin, 0, r));
  cm.units = units;
  const C30 = Math.sqrt(3) / 2;
  for (let j = 0; j < n; j++) {
    const y = ((j + 0.5) / n) * S;
    const yh = y * sy;
    const rr0 = Math.floor(yh / (1.5 * R) - 0.5);
    for (let i = 0; i < n; i++) {
      const x = ((i + 0.5) / n) * S;
      let best = 1e9,
        bdx = 0,
        bdy = 0,
        bid = 0;
      for (let rr = rr0 - 1; rr <= rr0 + 2; rr++) {
        const cyh = (rr + 0.5) * 1.5 * R;
        const xoff = rr & 1 ? 0.5 : 0;
        const cc0 = Math.floor(x / wx - xoff - 0.5);
        for (let cc = cc0; cc <= cc0 + 1; cc++) {
          const ccx = (cc + 0.5 + xoff) * wx;
          const dx = x - ccx,
            dy = yh - cyh;
          const dd = dx * dx + dy * dy;
          if (dd < best) {
            best = dd;
            bdx = dx;
            bdy = dy;
            const wr = ((rr % rows) + rows) % rows;
            const wc = ((cc % cols) + cols) % cols;
            bid = wr * cols + wc;
          }
        }
      }
      const ax = Math.abs(bdx);
      const a1 = Math.abs(bdx * 0.5 + bdy * C30);
      const a2 = Math.abs(bdx * 0.5 - bdy * C30);
      const m = Math.max(ax, a1, a2);
      const q = j * n + i;
      cm.id[q] = bid;
      cm.d[q] = rin - m - hj;
    }
  }
}

/** atan2 approximation (max error ~0.0015 rad), plenty for stone segmentation. */
function fastAtan2(y: number, x: number): number {
  const ax = Math.abs(x),
    ay = Math.abs(y);
  const mx = Math.max(ax, ay);
  if (mx === 0) return 0;
  const a = Math.min(ax, ay) / mx;
  const s = a * a;
  let r = ((-0.0464964749 * s + 0.15931422) * s - 0.327622764) * s * a + a;
  if (ay > ax) r = 1.57079637 - r;
  if (x < 0) r = 3.14159274 - r;
  return y < 0 ? -r : r;
}

/**
 * European fan / "Bogenpflaster": overlapping fans of concentric stone rings on the lattice
 * (2a,0),(a,a). Later rows (larger y) cover earlier ones. Stones get implicit ids hashed into a pool.
 */
export function layoutFan(cm: CellMap, radius: number, stone: number, joint: number, rng: Rng): void {
  const { n, S } = cm;
  const ratio = 0.6;
  const kf = Math.max(1, Math.round(S / (2 * ratio * radius)));
  const a = S / (2 * kf);
  const R = a / ratio;
  const rows = 2 * kf;
  const rings = Math.max(3, Math.round(R / stone));
  const ringW = R / rings;
  const stoneLen = ringW * 1.15;
  const POOL = 1024;
  const units: UnitInfo[] = [];
  for (let q = 0; q < POOL; q++) units.push(newUnit(rng.float() * S, rng.float() * S, stone / 2, stone / 2, 0));
  cm.units = units;
  const hj = joint / 2;
  const R2 = R * R;
  const TAU = Math.PI * 2;
  for (let j = 0; j < n; j++) {
    const y = ((j + 0.5) / n) * S;
    const rTop = Math.floor((y + R) / a);
    const rBot = Math.ceil((y - R) / a);
    for (let i = 0; i < n; i++) {
      const x = ((i + 0.5) / n) * S;
      const xa = x / a;
      let fi = 0,
        fj = 0,
        found = false;
      // topmost fan containing the pixel: highest row first, rightmost center within that row
      for (let rr = rTop; rr >= rBot; rr--) {
        const dy = y - rr * a;
        const h2 = R2 - dy * dy;
        if (h2 <= 0) continue;
        const half = Math.sqrt(h2) / a;
        const odd = rr & 1;
        const iiMax = Math.floor((xa + half - odd) / 2);
        if ((2 * iiMax + odd) * a > x - half * a) {
          fi = iiMax;
          fj = rr;
          found = true;
          break;
        }
      }
      const q = j * n + i;
      if (!found) {
        cm.id[q] = -1;
        cm.d[q] = -hj;
        continue;
      }
      const fdx = x - (2 * fi + (fj & 1)) * a;
      const fdy = y - fj * a;
      // distance to the rim of the fans lying on top: same row to the right, and the next rows
      let c2: number;
      {
        const dx = x - (2 * (fi + 1) + (fj & 1)) * a;
        c2 = dx * dx + fdy * fdy;
      }
      for (let rr = fj + 1; rr <= fj + 3; rr++) {
        const odd = rr & 1;
        const ii = Math.round((xa - odd) / 2);
        const dy = y - rr * a;
        const dx = x - (2 * ii + odd) * a;
        const e2 = dx * dx + dy * dy;
        if (e2 < c2) c2 = e2;
      }
      const cut = Math.sqrt(c2) - R;
      const rho = Math.sqrt(fdx * fdx + fdy * fdy);
      const ring = Math.min(rings - 1, Math.floor(rho / ringW));
      const dr = Math.min(rho - ring * ringW, (ring + 1) * ringW - rho, R - rho);
      const rm = (ring + 0.5) * ringW;
      const m = Math.max(3, Math.round((TAU * rm) / stoneLen));
      const wfi = ((fi % kf) + kf) % kf;
      const wfj = ((fj % rows) + rows) % rows;
      const off = (hashInt(wfi, wfj, ring, 77) % 1000) / 1000;
      const t = (fastAtan2(fdy, fdx) / TAU + 0.5) * m + off;
      const seg = Math.floor(t);
      const fr = t - seg;
      const darc = Math.min(fr, 1 - fr) * ((TAU * rho) / m);
      const segW = ((seg % m) + m) % m;
      cm.id[q] = hashInt(wfi, wfj, ring, segW) % POOL;
      cm.d[q] = Math.min(dr, darc, cut) - hj;
    }
  }
}
