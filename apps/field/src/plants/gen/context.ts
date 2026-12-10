// Per-build context: seeded RNG, seasonal appearance, material buckets, and shared foliage helpers.
import * as THREE from 'three';
import { Rng, hashString } from '../../lib/random';
import type { BuildPlantOptions, PlantDef, Season } from '../types';
import { getTraits, type Traits } from './traits';
import { MeshBuilder, type RGB, type V3, rgb, mix, mul, v3, card, blob } from './geo';
import { cellRect, flowerLayout, leafLayout } from './textures';

const SEASON_MONTHS: Record<Season, number[]> = {
  spring: [3, 4, 5],
  summer: [6, 7, 8],
  fall: [9, 10, 11],
  winter: [12, 1, 2],
};
const HERBACEOUS = new Set(['perennial', 'annual', 'fern', 'tropical', 'groundcover']);
const WOODY_FLOWERING = new Set(['ornamental-tree', 'shade-tree', 'fruit-tree', 'flowering-shrub', 'shrub', 'vine', 'evergreen-tree']);
const MIX_PALETTE = ['#f6f2f4', '#d8304a', '#8a4ab8', '#f2a0c0', '#f0a020', '#e86a3a'];

/** Ellipsoid used for canopy shading, normals, and bounds. */
export interface Env {
  c: V3;
  r: V3;
}

export function envDist(e: Env, p: V3): number {
  const x = (p.x - e.c.x) / e.r.x, y = (p.y - e.c.y) / e.r.y, z = (p.z - e.c.z) / e.r.z;
  return Math.sqrt(x * x + y * y + z * z);
}
export function envNormal(e: Env, p: V3): V3 {
  const n = v3((p.x - e.c.x) / (e.r.x * e.r.x), (p.y - e.c.y) / (e.r.y * e.r.y), (p.z - e.c.z) / (e.r.z * e.r.z));
  if (n.lengthSq() < 1e-10) n.set(0, 1, 0);
  return n.normalize();
}
/** Approximate ellipsoid surface area (Knud Thomsen). */
export function envArea(e: Env): number {
  const p = 1.6075, a = e.r.x, b = e.r.y, c = e.r.z;
  return 4 * Math.PI * Math.pow((Math.pow(a * b, p) + Math.pow(a * c, p) + Math.pow(b * c, p)) / 3, 1 / p);
}
const smooth = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export class Ctx {
  readonly tr: Traits;
  readonly rng: Rng;
  readonly hi: boolean;
  /** 1 at high quality, ~0.5 at low. */
  readonly q: number;
  readonly H: number;
  readonly S: number;
  readonly R: number;
  /** Current foliage color, or null when leafless (deciduous winter). */
  leaf: RGB | null = null;
  leaf2: RGB | null = null;
  /** Multiplier on leaf card counts (sparse leaves at spring bloom, marcescent winter leaves). */
  leafDensity = 1;
  bloom = false;
  flowerBase: RGB = [1, 1, 1];
  fruit: RGB | null = null;
  /** Herbaceous plant died back for winter. */
  dormant = false;
  /** Size multiplier for emerging spring growth / cut-back grasses / dormant remains. */
  sizeScale = 1;
  /** Grass seed heads visible (bloom or persistent in fall/winter). */
  plumes = false;
  readonly bark: RGB;
  private buckets = new Map<string, { b: MeshBuilder; name: string }>();

  constructor(readonly def: PlantDef, readonly opts: BuildPlantOptions, readonly season: Season) {
    this.tr = getTraits(def);
    this.rng = new Rng(((opts.seed >>> 0) ^ hashString(def.id)) >>> 0);
    this.hi = (opts.quality ?? 'high') === 'high';
    this.q = this.hi ? 1 : 0.5;
    this.H = Math.max(0.02, def.height);
    this.S = Math.max(0.02, def.spread);
    this.R = this.S / 2;
    this.bark = rgb(def.bark ?? '#6b5a4a');
    this.computeSeason();
  }

  private computeSeason() {
    const d = this.def, s = this.season;
    const months = SEASON_MONTHS[s];
    const fol = rgb(d.foliage);
    const fall = d.fall ? rgb(d.fall) : mix(fol, rgb('#c8a040'), 0.6);
    this.leaf2 = d.foliage2 ? rgb(d.foliage2) : null;
    this.bloom = !!d.flower && !!d.bloom && d.bloom.some((m) => months.includes(m));
    if (d.flower) this.flowerBase = rgb(d.flower);
    const isGrass = d.category === 'grass';
    const herb = HERBACEOUS.has(d.category) && !d.evergreen && d.form !== 'spreading-tree';
    this.leaf = fol;
    if (d.evergreen) {
      // unchanged foliage
    } else if (isGrass) {
      if (s === 'spring') { this.sizeScale = 0.4; this.leaf = mix(fol, rgb('#9ccc58'), 0.2); }
      else if (s === 'fall') this.leaf = mix(fol, fall, 0.75);
      else if (s === 'winter') { this.leaf = mix(fall, rgb('#c8b48a'), 0.65); this.leaf2 = null; }
    } else if (herb) {
      if (s === 'spring') {
        this.leaf = mix(fol, rgb('#a8d060'), 0.15);
        if (!this.bloom && d.bloom && d.bloom.every((m) => m >= 6)) this.sizeScale = 0.7;
      } else if (s === 'fall') this.leaf = mix(fol, fall, 0.45);
      else if (s === 'winter' && !this.bloom) {
        this.dormant = true;
        this.leaf = rgb('#8a7a58');
        this.leaf2 = null;
        this.sizeScale = 0.3;
      }
    } else {
      if (s === 'spring') {
        this.leaf = mix(fol, rgb('#a8d060'), 0.22);
        const early = this.bloom && WOODY_FLOWERING.has(d.category) && d.bloom!.every((m) => m >= 2 && m <= 4);
        if (early) this.leafDensity = 0.35;
      } else if (s === 'fall') {
        this.leaf = fall;
        this.leaf2 = null;
      } else if (s === 'winter') {
        this.leaf2 = null;
        if (this.tr.marcescent) { this.leaf = rgb('#8a6a42'); this.leafDensity = 0.14; }
        else this.leaf = null;
      }
    }
    if (this.dormant) this.bloom = false;
    if (isGrass && d.flower && d.bloom) {
      const last = Math.max(...d.bloom.map((m) => (m < 3 ? m + 12 : m)));
      this.plumes = this.bloom || ((s === 'fall' || s === 'winter') && last >= 8 && !d.evergreen);
    }
    const tr = this.tr;
    if (tr.fruit && tr.fruitSeasons.includes(s) && !this.dormant) this.fruit = rgb(tr.fruit);
  }

  bucket(key: string, name: string): MeshBuilder {
    let e = this.buckets.get(key);
    if (!e) {
      e = { b: new MeshBuilder(), name };
      this.buckets.set(key, e);
    }
    return e.b;
  }
  entries() {
    return [...this.buckets.entries()].map(([key, e]) => ({ key, ...e }));
  }

  get leafKey() {
    return 'leaf:' + this.tr.leaf;
  }
  get flowerKey() {
    return 'flower:' + this.tr.flower;
  }
  barkKey(kind?: string) {
    return 'bark:' + (kind ?? this.tr.bark);
  }

  leafCellRect(cell?: number): [number, number, number, number] {
    const l = leafLayout(this.tr.leaf);
    const cells = this.tr.leafCells;
    const c = cell ?? (cells ? this.rng.pick(cells) : this.rng.int(0, l.cols * l.rows - 1));
    return cellRect(l, c);
  }
  flowerCellRect(): [number, number, number, number] {
    const l = flowerLayout(this.tr.flower);
    const cells = this.tr.flowerCells;
    return cellRect(l, cells ? this.rng.pick(cells) : this.rng.int(0, l.cols * l.rows - 1));
  }

  /** Leaf tint for one card: base color with variation and occasional secondary color. */
  leafTint(): RGB {
    const base = this.leaf ?? rgb('#7a6a50');
    let c = base;
    if (this.leaf2 && this.rng.chance(0.28)) c = mix(base, this.leaf2, this.rng.range(0.6, 1));
    const k = this.rng.range(0.86, 1.12);
    const warm = this.rng.range(-0.05, 0.05);
    return [c[0] * k * (1 + warm), c[1] * k, c[2] * k * (1 - warm)];
  }
  flowerTint(): RGB {
    let c = this.flowerBase;
    if (this.tr.colorMix && this.rng.chance(0.6)) c = rgb(this.rng.pick(MIX_PALETTE));
    return mul(c, this.rng.range(0.9, 1.06));
  }

  /** One leaf (or flower) card, optionally crossed, shaded by the canopy envelope. */
  foliageCard(
    b: MeshBuilder,
    p: V3,
    facing: V3,
    upHint: V3,
    w: number,
    h: number,
    env: Env,
    cross: boolean,
    rect: [number, number, number, number],
    tint: RGB,
    aoStrength = 1,
  ) {
    const f = facing.clone().normalize();
    let u = upHint.clone().addScaledVector(f, -upHint.dot(f));
    if (u.lengthSq() < 1e-6) u = Math.abs(f.y) < 0.9 ? v3(0, 1, 0).addScaledVector(f, -f.y) : v3(1, 0, 0);
    u.normalize();
    const r = new THREE.Vector3().crossVectors(u, f).normalize();
    const col = (pt: V3) => {
      const d = envDist(env, pt);
      const rel = (pt.y - env.c.y) / env.r.y;
      const ao = 0.5 + 0.55 * smooth(0.2, 1.0, d) + 0.1 * Math.max(-1, Math.min(1, rel));
      const k = 1 - aoStrength + aoStrength * Math.max(0.42, Math.min(1.12, ao));
      return mul(tint, k);
    };
    const nrm = (pt: V3) => envNormal(env, pt).multiplyScalar(0.8).add(v3(0, 0.25, 0)).addScaledVector(f, 0.12).normalize();
    card(b, p, r.clone().multiplyScalar(w / 2), u.clone().multiplyScalar(h / 2), rect, col, nrm);
    if (cross) card(b, p, f.clone().multiplyScalar(w / 2), u.clone().multiplyScalar(h / 2), rect, col, nrm);
  }

  /**
   * Fill clumps with leaf cards. Returns sample points on the outer shell (for flowers/fruit).
   * Card size is chosen so N cards cover the envelope ~`cover` times.
   */
  fillClumps(clumps: { c: V3; r: number }[], env: Env, N: number, opts: { cross?: boolean; cover?: number; minY?: number; aspect?: number; upBias?: number; maxW?: number } = {}) {
    const rng = this.rng;
    const b = this.bucket(this.leafKey, 'foliage');
    const shell: { p: V3; n: V3 }[] = [];
    if (clumps.length === 0 || N <= 0) return shell;
    const w0 = Math.sqrt(((opts.cover ?? 2.4) * envArea(env)) / Math.max(1, N)) * Math.sqrt(this.tr.leafScale);
    const w = opts.maxW ? Math.min(opts.maxW, w0) : w0;
    const weights = clumps.map((c) => c.r * c.r * c.r);
    const tw = weights.reduce((a, x) => a + x, 0);
    const minY = opts.minY ?? 0.02;
    for (let ci = 0; ci < clumps.length; ci++) {
      const cl = clumps[ci];
      const n = Math.max(1, Math.round((N * weights[ci]) / tw));
      for (let i = 0; i < n; i++) {
        const dir = v3(rng.normal(), rng.normal(), rng.normal()).normalize();
        const rr = cl.r * (0.35 + 0.65 * Math.sqrt(rng.float()));
        const p = cl.c.clone().addScaledVector(dir, rr);
        const d = envDist(env, p);
        if (d > 1.08) p.sub(env.c).multiplyScalar(1.08 / d).add(env.c);
        if (p.y < minY + w * 0.3) p.y = minY + w * 0.3 * rng.range(0.8, 1.2);
        const out = p.clone().sub(cl.c).normalize().multiplyScalar(0.6).add(envNormal(env, p).multiplyScalar(0.5));
        const facing = out.clone().add(v3(rng.normal(), rng.normal(), rng.normal()).multiplyScalar(0.45)).normalize();
        const up = out.clone().add(v3(0, opts.upBias ?? 0.6, 0));
        const s = rng.range(0.8, 1.15);
        this.foliageCard(b, p, facing, up, w * s, w * s * (opts.aspect ?? 1), env, opts.cross ?? true, this.leafCellRect(), this.leafTint());
        if (envDist(env, p) > 0.78) shell.push({ p, n: envNormal(env, p) });
      }
    }
    return shell;
  }

  /** Flower cards at shell points. */
  addFlowers(pts: { p: V3; n: V3 }[], count: number, size: number, env: Env, o: { cross?: boolean; aspect?: number; up?: V3; push?: number } = {}) {
    if (!this.bloom || pts.length === 0 || count <= 0) return;
    const b = this.bucket(this.flowerKey, 'flowers');
    const rng = this.rng;
    const aspect = o.aspect ?? (this.tr.flower === 'spike' || this.tr.flower === 'plume' ? 3 : 1);
    for (let i = 0; i < count; i++) {
      const s = pts[rng.int(0, pts.length - 1)];
      const p = s.p.clone().addScaledVector(s.n, size * (o.push ?? 0.25)).add(v3(rng.normal(), rng.normal(), rng.normal()).multiplyScalar(size * 0.15));
      const sz = size * rng.range(0.8, 1.2);
      let facing: V3, up: V3;
      if (this.tr.hanging) {
        facing = v3(s.n.x, 0, s.n.z).normalize();
        up = v3(0, -1, 0);
        p.y -= sz * aspect * 0.5;
      } else if (aspect > 1.5) {
        facing = v3(s.n.x + rng.normal() * 0.3, 0, s.n.z + rng.normal() * 0.3).normalize();
        up = (o.up ?? v3(0, 1, 0)).clone().addScaledVector(s.n, 0.25);
        p.y += sz * aspect * 0.3;
      } else {
        facing = s.n.clone().add(v3(rng.normal(), rng.normal() + 0.4, rng.normal()).multiplyScalar(0.35)).normalize();
        up = v3(0, 1, 0).add(s.n);
      }
      this.foliageCard(b, p, facing, up, sz, sz * aspect, env, o.cross ?? aspect > 1.5, this.flowerCellRect(), this.flowerTint(), 0.35);
    }
  }

  /** Fruit or berries as small solid blobs at shell points. */
  addFruit(pts: { p: V3; n: V3 }[], count: number) {
    if (!this.fruit || pts.length === 0 || count <= 0) return;
    const b = this.bucket('solid', 'fruit');
    const rng = this.rng;
    const r = Math.max(0.018, this.tr.fruitSize * 0.6);
    const segs = this.hi ? 5 : 4;
    count = Math.min(count, this.hi ? 24 : 12);
    for (let i = 0; i < count; i++) {
      const s = pts[rng.int(0, pts.length - 1)];
      const p = s.p.clone().addScaledVector(s.n, r * 0.5);
      p.y -= r * 0.8;
      blob(b, p, v3(r, r * 1.08, r), mul(this.fruit, rng.range(0.85, 1.1)), segs, segs === 5 ? 3 : 2);
    }
  }
}
