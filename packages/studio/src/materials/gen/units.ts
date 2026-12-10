// "units" generator: anything made of discrete pieces with joints between them (pavers, brick, tile,
// cut and natural stone, wall stone, blocks, stamped concrete, deck boards, butcher block).
// Pipeline: layout -> CellMap -> joint pass -> unit base color/height -> face features -> bevel/AO/AA.
import { Tex, Palette, hexToRgb, jitterRgb, clamp01, smoothstep, wrapDelta, mixRgb } from './core';
import type { GenCtx, PaletteInput, RGB } from './core';
import { field, whiteNoise } from './fields';
import {
  CellMap,
  layoutRunning,
  layoutStack,
  layoutHerringbone,
  layoutBasketweave,
  layoutRandomRect,
  layoutCourses,
  layoutVoronoi,
  layoutHex,
  layoutFan,
} from './layouts';
import type { CoursesOpts, VoronoiLayoutOpts, UnitInfo } from './layouts';
import { woodFields, prepareWoodUnits, woodPass } from './wood';
import type { WoodSpec } from './wood';

export type LayoutSpec =
  | { type: 'running'; w: number; h: number; offset?: number; period?: number; vertical?: boolean }
  | { type: 'stack'; w: number; h: number }
  | { type: 'herringbone'; w: number; angle: 45 | 90 }
  | { type: 'basketweave'; w: number; per?: number }
  | { type: 'random'; grid: number; sizes: readonly (readonly [number, number, number])[] }
  | ({ type: 'courses' } & CoursesOpts)
  | { type: 'hex'; w: number }
  | { type: 'fan'; radius: number; stone: number }
  | ({ type: 'voronoi' } & VoronoiLayoutOpts);

export type JointKind = 'sand' | 'mortar' | 'gap' | 'groove' | 'grass' | 'gravel';

export interface SpeckSpec {
  color: string;
  /** specks per square meter */
  density: number;
  /** diameter range (m) */
  size: readonly [number, number];
  /** height change (mm), negative for pits */
  depth?: number;
  /** also draw in joints */
  joints?: boolean;
  /** opacity 0..1 (default 0.9) */
  alpha?: number;
}

export interface MotifSpec {
  kind: 'talavera' | 'encaustic' | 'star';
  colors: readonly string[];
}

export interface FaceSpec {
  /** fine grain relief (mm) */
  grain?: number;
  grainSize?: number;
  /** color contrast of the grain (default 0.05) */
  grainColor?: number;
  /** low-frequency undulation (mm) */
  bumps?: number;
  bumpSize?: number;
  /** natural cleft terraces (mm) */
  cleft?: number;
  cleftSize?: number;
  /** split-face / rock-face ridged relief (mm) */
  split?: number;
  splitSize?: number;
  /** iron/rust staining patches */
  rust?: { color: string; amount: number; size?: number; strength?: number };
  /** holes (travertine, CMU, salt finish) */
  pits?: { density: number; size: readonly [number, number]; depth: number; color?: string; stretch?: number };
  /** veining / bedding bands along the unit's long axis */
  bands?: { color: string; amount: number; freq: number; sharp?: number; warp?: number };
  /** mineral crystals (granite) */
  crystals?: { colors: readonly string[]; coverage: readonly number[]; size: number };
  wood?: WoodSpec;
  motif?: MotifSpec;
  /** glazed tile: subtle waviness + per-tile sheen gradient */
  glaze?: number;
  /** lichen / moss patches */
  lichen?: { color: string; amount: number; size?: number };
  /** sawn striations (mm) */
  striation?: number;
  /** split-wood grooves running along V (shakes), mm */
  grooves?: number;
}

export interface WashSpec {
  color: string;
  /** coverage 0..1 */
  amount: number;
  size?: number;
  strength?: number;
  joints?: boolean;
}

export interface UnitsParams {
  layout: LayoutSpec;
  /** joint width (m) */
  joint: number;
  jointColor: string;
  /** joint depth below the unit face (mm) */
  jointDepth?: number;
  jointKind?: JointKind;
  jointColors?: readonly string[];
  colors: readonly PaletteInput[];
  /** per-unit lightness variation (sd) */
  vary?: number;
  /** per-unit hue/saturation variation */
  hue?: number;
  /** two-color streaking inside each unit (multi-color blends) 0..1 */
  blend?: number;
  blendSize?: number;
  /** tonal mottling inside units */
  mottle?: number;
  mottleSize?: number;
  /** edge bevel/chamfer width (m) */
  bevel?: number;
  bevelShape?: 'round' | 'chamfer';
  /** corner radius (m) */
  round?: number;
  /** edge irregularity amplitude (m) and feature size (m) */
  chip?: number;
  chipSize?: number;
  /** face doming (mm) */
  crown?: number;
  crownWidth?: number;
  /** random per-unit height offset and tilt (mm) */
  tilt?: number;
  /** edge darkening 0..1 */
  ao?: number;
  aoWidth?: number;
  face?: FaceSpec;
  specks?: readonly SpeckSpec[];
  /** face roughness factor (0..1) */
  rough?: number;
  roughVary?: number;
  jointRough?: number;
  wash?: WashSpec;
  /** darker brick ends 0..1 */
  flash?: number;
  /** lighter worn edges 0..1 */
  edgeWear?: number;
  /**
   * Overlapping courses (siding, shingles, shakes): each unit's surface ramps up toward its bottom
   * edge (+V, "downhill" = down the image) and a shadow is baked under the course above.
   * thick = ramp height (mm), cove = dutch-lap cove depth (mm).
   */
  lap?: { thick: number; shadow?: number; cove?: number };
}

/** Inverse of the upper tail of a standard normal (threshold so that P(X > z) = p). */
export function upperQuantile(p: number): number {
  if (p > 0.5) return -upperQuantile(1 - p);
  const pp = Math.max(1e-6, p);
  const t = Math.sqrt(-2 * Math.log(pp));
  return t - (2.515517 + 0.802853 * t + 0.010328 * t * t) / (1 + 1.432788 * t + 0.189269 * t * t + 0.001308 * t * t * t);
}

// shared field scales (identical requests are cached, features sample them with different offsets)
const MID = 0.07;
const LARGE = 0.13;
const FINE = 0.002;
const SMALL = 0.02;

function buildCells(ctx: GenCtx, p: UnitsParams): CellMap {
  const { n, S } = ctx;
  const cm = new CellMap(n, S);
  const L = p.layout;
  const rng = ctx.rng('layout');
  const joint = p.joint;
  let rects: UnitInfo[] | null = null;
  switch (L.type) {
    case 'running':
      rects = layoutRunning(S, L.w, L.h, joint, L.offset ?? 0.5, L.period ?? 2, L.vertical ?? false);
      break;
    case 'stack':
      rects = layoutStack(S, L.w, L.h, joint);
      break;
    case 'herringbone':
      rects = layoutHerringbone(S, L.w, joint, L.angle);
      break;
    case 'basketweave':
      rects = layoutBasketweave(S, L.w, joint, L.per ?? 2);
      break;
    case 'random':
      rects = layoutRandomRect(S, L.grid, L.sizes, joint, rng);
      break;
    case 'courses':
      rects = layoutCourses(S, L, joint, rng);
      break;
    case 'hex':
      layoutHex(cm, L.w, joint);
      break;
    case 'fan':
      layoutFan(cm, L.radius, L.stone, joint, rng);
      break;
    case 'voronoi':
      layoutVoronoi(cm, ctx, L, joint);
      break;
  }
  if (rects) cm.units = rects;
  cm.assignRandom(ctx.rng('unitrand'));
  if (rects) {
    const chip = p.chip ?? 0;
    const chipField = chip > 0 ? field(ctx, p.chipSize ?? SMALL, 3, 0.5) : null;
    cm.rasterRects(p.round ?? 0.002, joint / 2 + 3 * cm.px + chip * 2, chipField, chip);
  }
  return cm;
}

/** Working state shared by the passes. */
interface US {
  ctx: GenCtx;
  p: UnitsParams;
  n: number;
  S: number;
  N: number;
  px: number;
  t: Tex;
  units: UnitInfo[];
  ID: Int32Array;
  D: Float32Array;
  mask: Uint8Array;
  UR: Float32Array;
  UG: Float32Array;
  UB: Float32Array;
  UH: Float32Array;
  FH: Float32Array;
  LA: Float32Array | null;
  LB: Float32Array | null;
  ROUGH: Float32Array;
  W: Float32Array;
  palAvg: RGB;
}

export function genUnits(ctx: GenCtx, p: UnitsParams): Tex {
  const { n, S } = ctx;
  const N = n * n;
  const t = new Tex(n, S);
  const cm = buildCells(ctx, p);
  const face = p.face ?? {};
  const pal = new Palette(p.colors);
  const needLocal = !!(face.wood || face.bands || face.motif || face.glaze || p.tilt || p.flash || p.lap);
  const s: US = {
    ctx,
    p,
    n,
    S,
    N,
    px: t.px,
    t,
    units: cm.units,
    ID: cm.id,
    D: cm.d,
    mask: new Uint8Array(N),
    UR: new Float32Array(N),
    UG: new Float32Array(N),
    UB: new Float32Array(N),
    UH: new Float32Array(N),
    FH: new Float32Array(N),
    LA: needLocal ? new Float32Array(N) : null,
    LB: needLocal ? new Float32Array(N) : null,
    ROUGH: t.ensureRough(1),
    W: whiteNoise(ctx),
    palAvg: pal.average(),
  };
  assignLooks(s, pal);
  jointPass(s);
  basePass(s);
  if (face.grain) grainPass(s, face.grain, face.grainSize ?? FINE, face.grainColor ?? 0.05);
  if (face.bumps) bumpsPass(s, face.bumps, face.bumpSize ?? MID);
  if (face.cleft) cleftPass(s, face.cleft, face.cleftSize ?? LARGE);
  if (face.split) splitPass(s, face.split, face.splitSize ?? 0.035);
  if (face.rust) rustPass(s, face.rust, face.cleftSize ?? LARGE);
  if (face.bands) bandsPass(s, face.bands);
  if (face.crystals) crystalsPass(s, face.crystals);
  if (face.striation) striationPass(s, face.striation);
  if (face.grooves) groovesPass(s, face.grooves);
  if (face.wood && s.LA && s.LB) {
    const wf = woodFields(ctx, face.wood);
    const extra = prepareWoodUnits(s.units, face.wood, S, ctx.rng('woodunits'));
    woodPass({ n, S, ids: s.ID, mask: s.mask, la: s.LA, lb: s.LB, units: s.units, extra, ur: s.UR, ug: s.UG, ub: s.UB, fh: s.FH, rough: s.ROUGH, late: hexToRgb(face.wood.late), base: s.palAvg }, face.wood, wf);
  }
  if (face.motif) motifPass(s, face.motif);
  if (face.glaze) glazePass(s, face.glaze);
  if (face.lichen) lichenPass(s, face.lichen);
  if (p.flash) flashPass(s, p.flash);
  if (face.pits) pitsPass(s, face.pits);
  if (p.specks) specksPass(ctx, t, s.mask, s.UR, s.UG, s.UB, s.FH, p.specks);
  if (p.wash) washPass(s, p.wash);
  combinePass(s);
  return t;
}

function assignLooks(s: US, pal: Palette): void {
  const { p, units } = s;
  const look = s.ctx.rng('look');
  const vary = p.vary ?? 0.06;
  const hue = p.hue ?? 0.02;
  const tilt = p.tilt ?? 0;
  for (const u of units) {
    const c = jitterRgb(pal.pick(look), look, vary, hue);
    u.r = c[0];
    u.g = c[1];
    u.b = c[2];
    const c2 = jitterRgb(pal.pick(look), look, vary, hue);
    u.r2 = c2[0];
    u.g2 = c2[1];
    u.b2 = c2[2];
    u.h0 = look.normal() * tilt * 0.5;
    const span = Math.max(0.04, Math.min(u.hw || 0.1, u.hh || 0.1) * 2);
    u.tx = (look.normal() * tilt * 0.5) / span;
    u.ty = (look.normal() * tilt * 0.5) / span;
    u.rough = 1 - look.float() * (p.roughVary ?? 0.1);
  }
}

function jointPass(s: US): void {
  const { p, t, D, N, ctx } = s;
  const hj = Math.max(p.joint / 2, s.px);
  const depth = p.jointDepth ?? 4;
  const kind: JointKind = p.jointKind ?? 'sand';
  const jc = hexToRgb(p.jointColor);
  const JN = field(ctx, FINE, 2, 0.6);
  const JM = field(ctx, SMALL, 3, 0.5);
  const jcols = (p.jointColors ?? []).map(hexToRgb);
  const jc2 = jcols[0] ?? mixRgb(jc, [0.2, 0.3, 0.12], 0.5);
  const jc3 = jcols[1] ?? mixRgb(jc, [0, 0, 0], 0.4);
  const K = kind === 'sand' ? 0 : kind === 'mortar' ? 1 : kind === 'gap' ? 2 : kind === 'groove' ? 3 : kind === 'grass' ? 4 : 5;
  // joint values are only needed in joints, bevels and antialiased edges
  const need = Math.max(p.bevel ?? 0.003, s.px) + s.px;
  const washJoints = !!p.wash && p.wash.joints !== false;
  for (let q = 0; q < N; q++) {
    if (D[q] > need && !washJoints) continue;
    const e = clamp01(-D[q] / hj);
    const jn = JN[q],
      jm = JM[q];
    let r = jc[0],
      g = jc[1],
      b = jc[2],
      h = -depth;
    if (K === 0) {
      const m = 1 + 0.16 * jn + 0.07 * jm;
      r *= m;
      g *= m;
      b *= m;
      h = -depth * smoothstep(0, 0.35, e) + 0.35 * jn;
    } else if (K === 1) {
      const m = 1 + 0.06 * jn + 0.05 * jm - 0.08 * (1 - e);
      r *= m;
      g *= m;
      b *= m;
      h = -depth * (0.55 + 0.45 * Math.sin(e * 1.5708)) + 0.12 * jn;
    } else if (K === 2) {
      const m = 1 + 0.12 * jn;
      r *= m;
      g *= m;
      b *= m;
      h = -depth * smoothstep(0, 0.5, e);
    } else if (K === 3) {
      const m = 1 + 0.05 * jn + 0.05 * jm;
      r *= m;
      g *= m;
      b *= m;
      h = -depth * Math.sin(e * 1.5708) + 0.1 * jn;
    } else if (K === 4) {
      const sm = smoothstep(-1, 1, jm + jn * 0.5);
      const m = 1 + 0.3 * jn;
      r = (jc[0] + (jc2[0] - jc[0]) * sm) * m;
      g = (jc[1] + (jc2[1] - jc[1]) * sm) * m;
      b = (jc[2] + (jc2[2] - jc[2]) * sm) * m;
      if (jn < -1.1) {
        r *= 0.55;
        g *= 0.6;
        b *= 0.55;
      }
      h = -depth * 0.6 * smoothstep(0, 0.4, e) + 0.9 * jn;
    } else {
      const c = jn > 0.4 ? jc2 : jn < -0.6 ? jc3 : jc;
      const m = 1 + 0.12 * jm;
      r = c[0] * m;
      g = c[1] * m;
      b = c[2] * m;
      h = -depth * smoothstep(0, 0.4, e) + Math.max(0, jn) * 1.6;
    }
    t.r[q] = r;
    t.g[q] = g;
    t.b[q] = b;
    t.h[q] = h;
  }
}

function basePass(s: US): void {
  const { p, n, S, px, units, ID, D, mask, UR, UG, UB, UH, LA, LB, ROUGH } = s;
  const blend = p.blend ?? 0;
  const BL = blend > 0 ? field(s.ctx, p.blendSize ?? MID, 3, 0.55) : null;
  const mottle = p.mottle ?? 0.05;
  const MO = mottle > 0 ? field(s.ctx, p.mottleSize ?? MID, 3, 0.55) : null;
  const crown = p.crown ?? 0;
  const tilt = p.tilt ?? 0;
  const lap = p.lap;
  const faceRough = p.rough ?? 1;
  const jointRough = p.jointRough ?? 1;
  const n1 = n - 1;
  const UC = new Float32Array(units.length),
    US_ = new Float32Array(units.length);
  for (let q = 0; q < units.length; q++) {
    UC[q] = Math.cos(units[q].ang);
    US_[q] = Math.sin(units[q].ang);
  }
  for (let j = 0; j < n; j++) {
    const y = (j + 0.5) * px;
    for (let i = 0; i < n; i++) {
      const q = j * n + i;
      const id = ID[q];
      if (id < 0 || D[q] <= -px) {
        ROUGH[q] = jointRough;
        continue;
      }
      mask[q] = 1;
      const u = units[id];
      let r = u.r,
        g = u.g,
        b = u.b;
      if (BL) {
        let x = i + u.ox;
        if (x >= n) x -= n;
        let yy = j + u.oy;
        if (yy >= n) yy -= n;
        const sm = smoothstep(-0.7, 0.7, BL[yy * n + x]) * blend;
        r += (u.r2 - r) * sm;
        g += (u.g2 - g) * sm;
        b += (u.b2 - b) * sm;
      }
      if (MO) {
        let x = i + u.oy;
        if (x >= n) x -= n;
        let yy = j + n1 - u.ox;
        if (yy >= n) yy -= n;
        const m = 1 + mottle * MO[yy * n + x];
        r *= m;
        g *= m;
        b *= m;
      }
      UR[q] = r;
      UG[q] = g;
      UB[q] = b;
      let h = u.h0;
      if (LA && LB) {
        const x = (i + 0.5) * px;
        let la: number, lb: number;
        if (u.cont) {
          la = x;
          lb = wrapDelta(y - u.cy, S);
        } else {
          const c = UC[id],
            sn = US_[id];
          const dx = wrapDelta(x - u.cx, S),
            dy = wrapDelta(y - u.cy, S);
          la = dx * c + dy * sn;
          lb = -dx * sn + dy * c;
        }
        LA[q] = la;
        LB[q] = lb;
        if (tilt) h += u.cont ? u.ty * lb : u.tx * la + u.ty * lb;
        if (lap) {
          const v01 = clamp01((lb + u.hh) / Math.max(1e-4, 2 * u.hh));
          h += lap.thick * v01;
          if (lap.cove && v01 < 0.35) h -= lap.cove * Math.sin((v01 / 0.35) * Math.PI);
          const sh = 1 - smoothstep(0, 0.3, v01);
          const m = 1 - (lap.shadow ?? 0.3) * sh * sh;
          r *= m;
          g *= m;
          b *= m;
          UR[q] = r;
          UG[q] = g;
          UB[q] = b;
        }
      }
      if (crown) {
        const cw = p.crownWidth ?? Math.max(0.01, Math.min(u.hw || 0.05, u.hh || 0.05));
        const c = clamp01(D[q] / cw);
        h += crown * Math.sqrt(c * (2 - c));
      }
      UH[q] = h;
      ROUGH[q] = faceRough * u.rough;
    }
  }
}

function grainPass(s: US, amp: number, size: number, gc: number): void {
  const { N, mask, UR, UG, UB, FH, ROUGH, W } = s;
  const G = field(s.ctx, size, 2, 0.6);
  for (let q = 0; q < N; q++) {
    if (!mask[q]) continue;
    const v = G[q] * 0.8 + W[q] * 0.35;
    FH[q] += v * amp;
    const m = 1 + v * gc;
    UR[q] *= m;
    UG[q] *= m;
    UB[q] *= m;
    ROUGH[q] *= 1 - 0.04 * v;
  }
}

function bumpsPass(s: US, amp: number, size: number): void {
  const { n, mask, units, ID, UR, UG, UB, FH } = s;
  const B = field(s.ctx, size, 3, 0.55);
  const n1 = n - 1;
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const q = j * n + i;
      if (!mask[q]) continue;
      const u = units[ID[q]];
      let x = i + n1 - u.ox;
      if (x >= n) x -= n;
      let y = j + u.oy;
      if (y >= n) y -= n;
      const v = B[y * n + x];
      FH[q] += v * amp;
      const m = 1 + v * 0.025;
      UR[q] *= m;
      UG[q] *= m;
      UB[q] *= m;
    }
}

function cleftPass(s: US, amp: number, size: number): void {
  const { n, mask, units, ID, UR, UG, UB, FH, ROUGH } = s;
  const C = field(s.ctx, size, 4, 0.55);
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const q = j * n + i;
      if (!mask[q]) continue;
      const u = units[ID[q]];
      let x = i + u.ox;
      if (x >= n) x -= n;
      let y = j + u.oy;
      if (y >= n) y -= n;
      const v = C[y * n + x];
      const sv = v * 1.3;
      const fl = Math.floor(sv);
      const step = fl + smoothstep(0.7, 1, sv - fl);
      FH[q] += amp * (0.45 * v + 0.55 * step);
      const m = 1 + 0.045 * step + 0.02 * v;
      UR[q] *= m;
      UG[q] *= m;
      UB[q] *= m;
      ROUGH[q] *= 1 - 0.05 * clamp01(step * 0.5);
    }
}

function splitPass(s: US, amp: number, size: number): void {
  const { n, mask, units, ID, UR, UG, UB, FH } = s;
  const SP = field(s.ctx, size, 4, 0.55, 'ridge');
  const SF = field(s.ctx, size * 2.5, 3, 0.5);
  const n1 = n - 1;
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const q = j * n + i;
      if (!mask[q]) continue;
      const u = units[ID[q]];
      let x = i + u.ox;
      if (x >= n) x -= n;
      let y = j + u.oy;
      if (y >= n) y -= n;
      let x2 = i + u.oy;
      if (x2 >= n) x2 -= n;
      let y2 = j + n1 - u.ox;
      if (y2 >= n) y2 -= n;
      const a = SP[y * n + x];
      const b = SF[y2 * n + x2];
      FH[q] += amp * (0.55 * a + 0.6 * b);
      const m = 1 + 0.05 * a + 0.03 * b;
      UR[q] *= m;
      UG[q] *= m;
      UB[q] *= m;
    }
}

function rustPass(s: US, rust: NonNullable<FaceSpec['rust']>, defSize: number): void {
  const { n, mask, units, ID, UR, UG, UB, W, palAvg } = s;
  const R = field(s.ctx, rust.size ?? defSize, 4, 0.55);
  const rc = hexToRgb(rust.color);
  const th = upperQuantile(rust.amount);
  const st = rust.strength ?? 0.6;
  const n1 = n - 1;
  const ar = rc[0] / Math.max(0.05, palAvg[0]),
    ag = rc[1] / Math.max(0.05, palAvg[1]),
    ab = rc[2] / Math.max(0.05, palAvg[2]);
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const q = j * n + i;
      if (!mask[q]) continue;
      const u = units[ID[q]];
      let x = i + n1 - u.oy;
      if (x >= n) x -= n;
      let y = j + u.ox;
      if (y >= n) y -= n;
      const v = R[y * n + x] + W[q] * 0.15;
      const sm = smoothstep(th - 0.4, th + 0.6, v) * st;
      if (sm <= 0) continue;
      // tint toward the stain color while keeping the stone's own tonal variation
      UR[q] += (UR[q] * ar - UR[q]) * sm;
      UG[q] += (UG[q] * ag - UG[q]) * sm;
      UB[q] += (UB[q] * ab - UB[q]) * sm;
    }
}

function bandsPass(s: US, bd: NonNullable<FaceSpec['bands']>): void {
  const { n, mask, units, ID, UR, UG, UB, FH, LB } = s;
  if (!LB) return;
  const bc = hexToRgb(bd.color);
  const WV = field(s.ctx, MID, 3, 0.55);
  const sharp = bd.sharp ?? 3;
  const n1 = n - 1;
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const q = j * n + i;
      if (!mask[q]) continue;
      const u = units[ID[q]];
      let x = i + u.ox;
      if (x >= n) x -= n;
      let y = j + n1 - u.oy;
      if (y >= n) y -= n;
      const wv = WV[y * n + x];
      const f = bd.freq * (0.7 + u.rnd * 0.6);
      const ph = LB[q] * f * 6.2832 + wv * (bd.warp ?? 1.2) + u.rnd2 * 6.2832;
      const sm = Math.pow(0.5 + 0.5 * Math.sin(ph), sharp) * bd.amount * (0.6 + 0.4 * u.rnd);
      UR[q] += (bc[0] - UR[q]) * sm;
      UG[q] += (bc[1] - UG[q]) * sm;
      UB[q] += (bc[2] - UB[q]) * sm;
      FH[q] -= sm * 0.15;
    }
}

function crystalsPass(s: US, cr: NonNullable<FaceSpec['crystals']>): void {
  const { N, mask, UR, UG, UB, FH, W } = s;
  for (let m = 0; m < cr.colors.length; m++) {
    const X = field(s.ctx, cr.size, 2, 0.5, 'fbm', 'crys' + m);
    const cc = hexToRgb(cr.colors[m]);
    const th = upperQuantile(cr.coverage[m] ?? 0.1);
    for (let q = 0; q < N; q++) {
      if (!mask[q]) continue;
      const v = X[q] + W[q] * 0.25;
      const sm = smoothstep(th, th + 0.25, v);
      if (sm <= 0) continue;
      UR[q] += (cc[0] - UR[q]) * sm;
      UG[q] += (cc[1] - UG[q]) * sm;
      UB[q] += (cc[2] - UB[q]) * sm;
      FH[q] += sm * 0.08;
    }
  }
}

function striationPass(s: US, amp: number): void {
  const { n, mask, units, ID, UR, UG, UB, FH } = s;
  const ST = field(s.ctx, [0.25, 0.0016], 2, 0.5);
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const q = j * n + i;
      if (!mask[q]) continue;
      const u = units[ID[q]];
      let x = i + u.ox;
      if (x >= n) x -= n;
      let y = j + u.oy;
      if (y >= n) y -= n;
      const v = ST[y * n + x];
      FH[q] += v * amp;
      const m = 1 + v * 0.018;
      UR[q] *= m;
      UG[q] *= m;
      UB[q] *= m;
    }
}

function groovesPass(s: US, amp: number): void {
  const { n, mask, units, ID, UR, UG, UB, FH } = s;
  const GV = field(s.ctx, [0.004, 0.2], 3, 0.55);
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const q = j * n + i;
      if (!mask[q]) continue;
      const u = units[ID[q]];
      let x = i + u.ox;
      if (x >= n) x -= n;
      let y = j + u.oy;
      if (y >= n) y -= n;
      const v = GV[y * n + x];
      FH[q] += v * amp;
      const m = 1 + v * 0.07;
      UR[q] *= m;
      UG[q] *= m;
      UB[q] *= m;
    }
}

function glazePass(s: US, glaze: number): void {
  const { n, mask, units, ID, UR, UG, UB, FH, LA, LB } = s;
  if (!LA || !LB) return;
  const GZ = field(s.ctx, MID, 3, 0.55);
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const q = j * n + i;
      if (!mask[q]) continue;
      const u = units[ID[q]];
      const gx = (u.rnd - 0.5) * 2,
        gy = (u.rnd2 - 0.5) * 2;
      const sx = LA[q] / Math.max(0.01, u.hw),
        sy = LB[q] / Math.max(0.01, u.hh);
      const m = 1 + (gx * sx + gy * sy) * 0.035 * glaze;
      UR[q] *= m;
      UG[q] *= m;
      UB[q] *= m;
      let x = i + u.oy;
      if (x >= n) x -= n;
      let y = j + u.oy;
      if (y >= n) y -= n;
      FH[q] += GZ[y * n + x] * 0.12 * glaze;
    }
}

function lichenPass(s: US, li: NonNullable<FaceSpec['lichen']>): void {
  const { N, mask, UR, UG, UB, FH, W } = s;
  const LI = field(s.ctx, li.size ?? MID, 4, 0.6, 'fbm', 'lichen');
  const lc = hexToRgb(li.color);
  const th = upperQuantile(li.amount);
  for (let q = 0; q < N; q++) {
    if (!mask[q]) continue;
    const v = LI[q] + W[q] * 0.35;
    const sm = smoothstep(th, th + 0.35, v) * 0.85;
    if (sm <= 0) continue;
    UR[q] += (lc[0] - UR[q]) * sm;
    UG[q] += (lc[1] - UG[q]) * sm;
    UB[q] += (lc[2] - UB[q]) * sm;
    FH[q] += sm * 0.2;
  }
}

function flashPass(s: US, flash: number): void {
  const { N, mask, units, ID, UR, UG, UB, LA } = s;
  if (!LA) return;
  for (let q = 0; q < N; q++) {
    if (!mask[q]) continue;
    const u = units[ID[q]];
    if (u.rnd2 < 0.35) continue;
    const e = smoothstep(0.45, 1.05, Math.abs(LA[q]) / Math.max(0.01, u.hw));
    const f = 1 - e * flash * (u.rnd2 - 0.35) * 1.4;
    UR[q] *= f;
    UG[q] *= f * 0.97;
    UB[q] *= f * 0.97;
  }
}

function washPass(s: US, ws: WashSpec): void {
  const { N, mask, UR, UG, UB, t, W } = s;
  const WA = field(s.ctx, ws.size ?? LARGE, 4, 0.6, 'fbm', 'wash');
  const JN = field(s.ctx, FINE, 2, 0.6);
  const wc = hexToRgb(ws.color);
  const th = upperQuantile(ws.amount);
  const st = ws.strength ?? 0.85;
  const joints = ws.joints !== false;
  for (let q = 0; q < N; q++) {
    const v = WA[q] + JN[q] * 0.35 + W[q] * 0.15;
    const sm = smoothstep(th - 0.5, th + 0.5, v) * st;
    if (sm <= 0) continue;
    if (mask[q]) {
      UR[q] += (wc[0] - UR[q]) * sm;
      UG[q] += (wc[1] - UG[q]) * sm;
      UB[q] += (wc[2] - UB[q]) * sm;
    }
    if (joints) {
      t.r[q] += (wc[0] - t.r[q]) * sm;
      t.g[q] += (wc[1] - t.g[q]) * sm;
      t.b[q] += (wc[2] - t.b[q]) * sm;
    }
  }
}

function combinePass(s: US): void {
  const { p, N, px, D, mask, UR, UG, UB, UH, FH, ROUGH, W, t } = s;
  const bevel = Math.max(p.bevel ?? 0.003, px * 0.75);
  const chamfer = p.bevelShape === 'chamfer';
  const ao = p.ao ?? 0.25;
  const aoW = Math.max(p.aoWidth ?? bevel * 2, px * 2);
  const wear = p.edgeWear ?? 0;
  const wearW = Math.max(bevel * 2.5, px * 3);
  const jointRough = p.jointRough ?? 1;
  const invBevel = 1 / bevel;
  const deep = Math.max(bevel, aoW * 1.2, wear > 0 ? wearW : 0, px);
  for (let q = 0; q < N; q++) {
    if (!mask[q]) {
      ROUGH[q] = clamp01(ROUGH[q]);
      continue;
    }
    const d = D[q];
    if (d > deep) {
      t.h[q] = UH[q] + FH[q];
      t.r[q] = UR[q];
      t.g[q] = UG[q];
      t.b[q] = UB[q];
      ROUGH[q] = clamp01(ROUGH[q]);
      continue;
    }
    const tt = clamp01(d * invBevel);
    const prof = chamfer ? tt : Math.sin(tt * 1.5708);
    const hf = UH[q] + FH[q] * Math.min(1, tt * 1.5 + 0.25);
    const hjv = t.h[q];
    t.h[q] = hjv + prof * (hf - hjv);
    let r = UR[q],
      g = UG[q],
      b = UB[q];
    if (wear > 0) {
      const w = (1 - smoothstep(0, wearW, d)) * wear * (0.6 + 0.4 * W[q]);
      r += (Math.min(1, r * 1.35 + 0.05) - r) * w;
      g += (Math.min(1, g * 1.35 + 0.05) - g) * w;
      b += (Math.min(1, b * 1.35 + 0.05) - b) * w;
    }
    const m = 1 - ao * (1 - smoothstep(0, aoW, d));
    r *= m;
    g *= m;
    b *= m;
    const cov = clamp01(d / px + 0.5);
    if (cov < 1) {
      t.r[q] += (r - t.r[q]) * cov;
      t.g[q] += (g - t.g[q]) * cov;
      t.b[q] += (b - t.b[q]) * cov;
      ROUGH[q] = clamp01(jointRough + (ROUGH[q] - jointRough) * cov);
    } else {
      t.r[q] = r;
      t.g[q] = g;
      t.b[q] = b;
      ROUGH[q] = clamp01(ROUGH[q]);
    }
  }
}

// ------------------------------------------------------------------ helper passes

function pitsPass(s: US, pits: NonNullable<FaceSpec['pits']>): void {
  const { t, mask, UR, UG, UB, FH } = s;
  const { n, S, k } = t;
  const rng = s.ctx.rng('pits');
  const count = Math.round(pits.density * S * S);
  const pc = pits.color ? hexToRgb(pits.color) : null;
  const stretch = pits.stretch ?? 1;
  for (let c = 0; c < count; c++) {
    const cx = rng.float() * n,
      cy = rng.float() * n;
    const rr = rng.range(pits.size[0], pits.size[1]) * 0.5 * k;
    const ry = Math.max(0.5, rr / Math.sqrt(stretch));
    const rx = Math.max(0.5, rr * Math.sqrt(stretch));
    const i0 = Math.floor(cx - rx),
      i1 = Math.ceil(cx + rx);
    const j0 = Math.floor(cy - ry),
      j1 = Math.ceil(cy + ry);
    const depth = pits.depth * rng.range(0.5, 1.2);
    for (let j = j0; j <= j1; j++) {
      const wj = ((j % n) + n) % n;
      const dy = (j + 0.5 - cy) / ry;
      for (let i = i0; i <= i1; i++) {
        const dx = (i + 0.5 - cx) / rx;
        const d2 = dx * dx + dy * dy;
        if (d2 >= 1) continue;
        const q = wj * n + (((i % n) + n) % n);
        if (!mask[q]) continue;
        const sm = 1 - d2;
        FH[q] -= depth * Math.sqrt(sm);
        if (pc) {
          const a = Math.min(1, sm * 2.2) * 0.85;
          UR[q] += (pc[0] - UR[q]) * a;
          UG[q] += (pc[1] - UG[q]) * a;
          UB[q] += (pc[2] - UB[q]) * a;
        } else {
          const m = 1 - 0.4 * Math.min(1, sm * 2);
          UR[q] *= m;
          UG[q] *= m;
          UB[q] *= m;
        }
      }
    }
  }
}

/** Small colored dots (aggregate, iron spots, mica...) drawn over units (and joints if requested). */
export function specksPass(
  ctx: GenCtx,
  t: Tex,
  mask: Uint8Array | null,
  UR: Float32Array,
  UG: Float32Array,
  UB: Float32Array,
  FH: Float32Array,
  specks: readonly SpeckSpec[],
): void {
  const { n, S, k } = t;
  const rng = ctx.rng('specks');
  for (const sp of specks) {
    const col = hexToRgb(sp.color);
    const count = Math.round(sp.density * S * S);
    const alpha = sp.alpha ?? 0.9;
    for (let c = 0; c < count; c++) {
      const cx = rng.float() * n,
        cy = rng.float() * n;
      const rad = Math.max(0.35, rng.range(sp.size[0], sp.size[1]) * 0.5 * k);
      const cj = jitterRgb(col, rng, 0.08, 0.02);
      const i0 = Math.floor(cx - rad - 0.5),
        i1 = Math.ceil(cx + rad + 0.5);
      const j0 = Math.floor(cy - rad - 0.5),
        j1 = Math.ceil(cy + rad + 0.5);
      for (let j = j0; j <= j1; j++) {
        const wj = ((j % n) + n) % n;
        const dy = j + 0.5 - cy;
        for (let i = i0; i <= i1; i++) {
          const dx = i + 0.5 - cx;
          const dist = Math.sqrt(dx * dx + dy * dy);
          const cov = clamp01(rad + 0.5 - dist);
          if (cov <= 0) continue;
          const q = wj * n + (((i % n) + n) % n);
          const a = cov * alpha;
          if (mask === null || mask[q]) {
            UR[q] += (cj[0] - UR[q]) * a;
            UG[q] += (cj[1] - UG[q]) * a;
            UB[q] += (cj[2] - UB[q]) * a;
            if (sp.depth) FH[q] += sp.depth * cov * (1 - dist / (rad + 0.5));
          } else if (sp.joints) {
            t.r[q] += (cj[0] - t.r[q]) * a;
            t.g[q] += (cj[1] - t.g[q]) * a;
            t.b[q] += (cj[2] - t.b[q]) * a;
            if (sp.depth) t.h[q] += sp.depth * cov;
          }
        }
      }
    }
  }
}

// motif accumulator (module scope avoids allocating closures per pixel)
let mCol: RGB | null = null;
let mA = 0;
function put(c: RGB, w: number): void {
  if (w > 0 && w >= mA * 0.5) {
    mCol = c;
    if (w > mA) mA = w;
  }
}
const mEdge = (x: number): number => clamp01(0.5 - x / 0.035);

/** Painted tile motifs in unit-local normalized coordinates. */
function motifPass(s: US, motif: MotifSpec): void {
  const { N, mask, ID, units, LA, LB, UR, UG, UB, FH } = s;
  if (!LA || !LB) return;
  const warp = field(s.ctx, SMALL, 3, 0.5);
  const cols: RGB[] = motif.colors.map(hexToRgb);
  const c1: RGB = cols[0] ?? [0.1, 0.2, 0.5];
  const c2: RGB = cols[1] ?? [0.85, 0.65, 0.2];
  const c3: RGB = cols[2] ?? [0.2, 0.45, 0.3];
  const kind = motif.kind === 'talavera' ? 0 : motif.kind === 'encaustic' ? 1 : 2;
  for (let q = 0; q < N; q++) {
    if (!mask[q]) continue;
    const un = units[ID[q]];
    const wv = warp[q] * 0.012;
    let u = LA[q] / Math.max(0.01, un.hw) + wv;
    let v = LB[q] / Math.max(0.01, un.hh) - wv;
    const rot = Math.floor(un.rnd * 4);
    for (let r = 0; r < rot; r++) {
      const tmp = u;
      u = -v;
      v = tmp;
    }
    const au = Math.abs(u),
      av = Math.abs(v);
    const r = Math.sqrt(u * u + v * v);
    mCol = null;
    mA = 0;
    if (kind === 0) {
      const th = Math.atan2(v, u);
      const dc = Math.sqrt((1 - au) * (1 - au) + (1 - av) * (1 - av));
      const mx = Math.max(au, av);
      put(c1, mEdge(mx - 0.93) * (1 - mEdge(mx - 0.965)));
      put(c2, mEdge(Math.abs(dc - 0.42) - 0.055));
      put(c1, mEdge(dc - 0.26));
      put(c3, mEdge(Math.abs(r - 0.6) - 0.035));
      put(c1, mEdge(r - (0.38 + 0.16 * Math.cos(4 * th))));
      put(c2, mEdge(r - 0.15));
      if (r > 0.66 && r < 0.9) put(c3, mEdge(Math.abs(au - av) - 0.09 * (1 - Math.abs(r - 0.78) / 0.12)));
    } else if (kind === 1) {
      const dia = au + av;
      put(c1, mEdge(Math.abs(Math.sqrt((au - 1) * (au - 1) + (av - 1) * (av - 1)) - 0.62) - 0.11));
      put(c1, mEdge(dia - 0.62));
      put(c2, mEdge(dia - 0.3));
    } else {
      const st = Math.max(au, av) * 0.8 + (au + av) * 0.38;
      put(c1, mEdge(st - 0.75));
      put(c2, mEdge(st - 0.45));
      put(c3, mEdge(Math.sqrt((1 - au) * (1 - au) + (1 - av) * (1 - av)) - 0.3));
    }
    const cc = mCol as RGB | null;
    if (cc !== null && mA > 0) {
      const aa = Math.min(1, mA) * 0.92;
      const tone = (UR[q] + UG[q] + UB[q]) / Math.max(0.01, un.r + un.g + un.b);
      UR[q] += (cc[0] * tone - UR[q]) * aa;
      UG[q] += (cc[1] * tone - UG[q]) * aa;
      UB[q] += (cc[2] * tone - UB[q]) * aa;
      FH[q] += aa * 0.03;
    }
  }
}
