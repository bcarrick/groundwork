// Shrubs, perennials, groundcovers, grasses, ferns, vines, and clipped forms (boxwood, hedge, topiary).
import * as THREE from 'three';
import { ValueNoise2D } from '../../lib/noise';
import { type Ctx, type Env } from './context';
import { type RGB, type V3, v3, mix, mul, rgb, tube, bezier, gridSurface, strip, dirFromAngles, randDir, card } from './geo';
import { cellRect, flowerLayout, leafLayout } from './textures';

const UP = v3(0, 1, 0);

function cardW(env: Env, N: number, cover = 2.4) {
  const a = 4 * Math.PI * ((env.r.x + env.r.y + env.r.z) / 3) ** 2;
  return Math.sqrt((cover * a) / Math.max(1, N));
}

function stemRadius(H: number) {
  return Math.min(0.05, Math.max(0.006, 0.006 + 0.012 * H));
}

/** Flower count/size per kind for shrub-like forms. */
function shrubFlowers(ctx: Ctx, shell: { p: V3; n: V3 }[], env: Env, N: number, w: number) {
  if (!ctx.bloom) return;
  const tr = ctx.tr, S = ctx.S, H = ctx.H;
  const k = tr.flower;
  const dens = tr.flowerDensity;
  if (k === 'ball' || k === 'trumpet') {
    const n = Math.round(Math.min(34, Math.max(8, 8 + 12 * S)) * dens * ctx.q);
    const size = (k === 'ball' ? Math.min(0.35, Math.max(0.08, S * 0.17)) : Math.min(0.2, Math.max(0.07, S * 0.09))) * tr.flowerScale;
    ctx.addFlowers(shell, n, size, env, { cross: k === 'ball' });
  } else if (k === 'spike' || k === 'plume') {
    const h = Math.min(0.4, Math.max(0.06, H * 0.16)) * tr.flowerScale;
    ctx.addFlowers(shell, Math.round(N * 0.3 * dens), h / 3, env, { aspect: 3 });
  } else {
    ctx.addFlowers(shell, Math.round(N * 0.45 * dens), w * 0.75 * tr.flowerScale, env);
  }
}

// ------------------------------------------------------------------ shrubs

export function buildShrub(ctx: Ctx) {
  const { rng, hi, def } = ctx;
  const H = ctx.H, R = ctx.R;
  const upright = def.form === 'upright-shrub';
  const env: Env = upright ? { c: v3(0, H * 0.56, 0), r: v3(R, H * 0.47, R) } : { c: v3(0, H * 0.47, 0), r: v3(R, H * 0.55, R) };
  const bark = ctx.bucket(ctx.barkKey(), 'trunk');
  const sr = stemRadius(H);
  const nC = hi ? 12 : 8;
  const anchors: { c: V3; r: number }[] = [];
  for (let i = 0; i < nC; i++) {
    const z = upright ? 1 - ((i + 0.5) / nC) * 1.4 : 1 - ((i + 0.5) / nC) * 1.25;
    const s = Math.sqrt(Math.max(0, 1 - z * z));
    const a = i * 2.39996 + rng.range(-0.3, 0.3);
    const d = v3(Math.cos(a) * s, z, Math.sin(a) * s);
    const c = env.c.clone().add(d.multiply(env.r).multiplyScalar(rng.range(0.45, 0.62)));
    c.y = Math.max(c.y, H * 0.15);
    anchors.push({ c, r: Math.min(R, H) * rng.range(0.42, 0.55) });
  }
  const nStems = hi ? 7 : 4;
  const stemCol = (t: number): RGB => mul(ctx.bark, 0.8 + 0.3 * t);
  for (let i = 0; i < nStems; i++) {
    const a = anchors[(i * 3) % anchors.length].c;
    const base = v3(rng.range(-1, 1) * R * 0.1, -0.02, rng.range(-1, 1) * R * 0.1);
    const mid = base.clone().lerp(a, 0.5).add(v3(0, H * 0.05, 0));
    tube(bark, [base, mid, a], [sr, sr * 0.7, sr * 0.35], hi ? 4 : 3, stemCol);
    if (ctx.leaf === null) {
      for (let k = 0; k < 3; k++) {
        const d = a.clone().sub(base).normalize().add(randDir(() => rng.float()).multiplyScalar(0.8)).normalize();
        tube(bark, [a, a.clone().addScaledVector(d, R * rng.range(0.3, 0.5))], [sr * 0.35, sr * 0.1], 3, stemCol);
      }
    }
  }
  const N = Math.round(Math.min(215, Math.max(120, 110 + 40 * (R + H / 2))) * ctx.q);
  const w = cardW(env, N);
  let shell: { p: V3; n: V3 }[] = [];
  if (ctx.leaf) shell = ctx.fillClumps(anchors, env, Math.round(N * ctx.leafDensity), { cover: 2.4 * ctx.leafDensity });
  else shell = anchors.map((a) => ({ p: a.c.clone().addScaledVector(a.c.clone().sub(env.c).normalize(), a.r * 0.8), n: a.c.clone().sub(env.c).normalize() }));
  shrubFlowers(ctx, shell, env, N, w);
  ctx.addFruit(shell, Math.round(Math.min(16, 8 + 5 * ctx.S) * ctx.q));
}

// ------------------------------------------------------------------ perennials

export function buildFlowerMound(ctx: Ctx) {
  const { rng, hi } = ctx;
  if (ctx.tr.leaf === 'bigleaf') return buildRosetteLeaves(ctx);
  const s = ctx.sizeScale;
  const H = ctx.H * s, R = ctx.R * (0.6 + 0.4 * s);
  const env: Env = { c: v3(0, H * 0.4, 0), r: v3(R, H * 0.62, R) };
  const nC = hi ? 9 : 6;
  const clumps: { c: V3; r: number }[] = [{ c: v3(0, H * 0.55, 0), r: Math.min(R, H) * 0.7 }];
  for (let i = 0; i < nC; i++) {
    const a = (i / nC) * Math.PI * 2 + rng.range(-0.3, 0.3);
    clumps.push({ c: v3(Math.cos(a) * R * 0.5, H * rng.range(0.3, 0.5), Math.sin(a) * R * 0.5), r: Math.min(R, H * 1.2) * rng.range(0.45, 0.6) });
  }
  const N = Math.round(Math.min(150, Math.max(60, 70 + 90 * R)) * ctx.q * (ctx.dormant ? 0.5 : 1));
  const shell = ctx.fillClumps(clumps, env, N, { minY: 0.005, maxW: Math.max(0.05, H * 0.75) });
  if (ctx.bloom) {
    const k = ctx.tr.flower;
    if (k === 'spike') {
      const h = Math.min(0.3, Math.max(0.05, ctx.H * 0.38)) * ctx.tr.flowerScale;
      const top = shell.filter((x) => x.n.y > 0.2);
      ctx.addFlowers(top.length ? top : shell, Math.round((hi ? 40 : 20) * ctx.tr.flowerDensity), h / 3, env, { aspect: 3, push: 0.1 });
    } else if (k === 'ball' || k === 'trumpet') {
      ctx.addFlowers(shell, Math.round((6 + 10 * ctx.S) * ctx.tr.flowerDensity * ctx.q), Math.min(0.2, Math.max(0.05, ctx.S * 0.15)) * ctx.tr.flowerScale, env, { cross: k === 'ball' });
    } else {
      ctx.addFlowers(shell.filter((x) => x.n.y > -0.2), Math.round(N * 0.5 * ctx.tr.flowerDensity), cardW(env, N) * 0.75 * ctx.tr.flowerScale, env);
    }
  }
}

/** Hosta-like rosette of large single leaves on petioles. */
function buildRosetteLeaves(ctx: Ctx) {
  const { rng, hi } = ctx;
  const s = ctx.sizeScale;
  const H = ctx.H * s, R = ctx.R * (0.6 + 0.4 * s);
  const b = ctx.bucket(ctx.leafKey, 'foliage');
  const env: Env = { c: v3(0, H * 0.35, 0), r: v3(R, H * 0.65, R) };
  const nL = Math.round((hi ? 22 : 12) * (ctx.dormant ? 0.5 : 1));
  const L = Math.sqrt(R * R + H * H) * 0.8;
  for (let i = 0; i < nL; i++) {
    const az = i * 2.39996 + rng.range(-0.2, 0.2);
    const outer = (i + 0.5) / nL;
    const horiz = v3(Math.cos(az), 0, Math.sin(az));
    const reach = R * (0.45 + 0.5 * outer) * rng.range(0.85, 1.05);
    const tipY = H * (0.95 - 0.55 * outer) * rng.range(0.85, 1.05);
    const p0 = v3(horiz.x * 0.02, 0.02, horiz.z * 0.02);
    const ctrl = horiz.clone().multiplyScalar(reach * 0.35).setY(tipY * 1.1);
    const end = horiz.clone().multiplyScalar(reach).setY(Math.max(0.03, tipY * 0.75));
    const pts = bezier(p0, ctrl, end, 3);
    const hw = pts.map(() => L * 0.3);
    const tint = ctx.leafTint();
    strip(b, pts, hw, ctx.leafCellRect(), (t) => mul(tint, 0.6 + 0.45 * t), {
      normalHint: UP,
      nrm: (p, n) => n.clone().add(v3(p.x, 0.6, p.z).normalize()).normalize(),
    });
  }
  if (ctx.bloom) {
    const fb = ctx.bucket(ctx.flowerKey, 'flowers');
    const n = hi ? 6 : 3;
    for (let i = 0; i < n; i++) {
      const a = rng.range(0, Math.PI * 2);
      const top = v3(Math.cos(a) * R * 0.25, ctx.H * rng.range(1.0, 1.15), Math.sin(a) * R * 0.25);
      tube(ctx.bucket('solid', 'stems'), [v3(0, 0, 0), top], [0.006, 0.004], 3, () => mul(ctx.leaf ?? [0.3, 0.4, 0.2], 0.8));
      const h = ctx.H * 0.4 * ctx.tr.flowerScale;
      ctx.foliageCard(fb, top.clone().add(v3(0, -h * 0.35, 0)), v3(Math.cos(a), 0, Math.sin(a)), UP, h / 3, h, env, true, ctx.flowerCellRect(), ctx.flowerTint(), 0.2);
    }
  }
}

export function buildTallFlower(ctx: Ctx) {
  const { rng, hi, tr } = ctx;
  const s = ctx.sizeScale;
  const H = ctx.H * s, R = ctx.R;
  const env: Env = { c: v3(0, H * 0.18, 0), r: v3(R * 0.8, Math.max(0.05, H * 0.28), R * 0.8) };
  const basal: { c: V3; r: number }[] = [];
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    basal.push({ c: v3(Math.cos(a) * R * 0.35, H * 0.14, Math.sin(a) * R * 0.35), r: Math.max(0.05, Math.min(R * 0.5, H * 0.25)) });
  }
  ctx.fillClumps(basal, env, Math.round((hi ? 55 : 28) * (ctx.dormant ? 0.5 : 1)), { minY: 0.005, cover: 2.6 });
  if (ctx.dormant) return;
  const nS = Math.max(4, Math.round(Math.min(28, 8 + 14 * ctx.S) * ctx.q));
  const sr = Math.min(0.02, 0.004 + 0.004 * H);
  const stemB = ctx.bucket('solid', 'stems');
  const leafB = ctx.bucket(ctx.leafKey, 'foliage');
  const flB = ctx.bucket(ctx.flowerKey, 'flowers');
  const stemCol = mul(ctx.leaf ?? rgb('#6a7a40'), 0.75);
  const envF: Env = { c: v3(0, H * 0.6, 0), r: v3(R, H * 0.5, R) };
  const k = tr.flower;
  const lw = Math.max(0.03, Math.min(0.2, H * 0.12)) * Math.sqrt(tr.leafScale);
  for (let i = 0; i < nS; i++) {
    const a = rng.range(0, Math.PI * 2), rr = R * 0.3 * Math.sqrt(rng.float());
    const base = v3(Math.cos(a) * rr, 0, Math.sin(a) * rr);
    const out = v3(Math.cos(a), 0, Math.sin(a));
    const spikeK = k === 'spike' || k === 'plume' ? 0.78 : 0.95;
    const top = base.clone().addScaledVector(out, R * rng.range(0.1, 0.45)).setY(H * rng.range(0.75, 1) * spikeK);
    const mid = base.clone().lerp(top, 0.5).addScaledVector(out, -R * 0.05);
    tube(stemB, [base, mid, top], [sr, sr * 0.8, sr * 0.6], 3, () => stemCol);
    if (ctx.leaf) {
      for (let j = 0; j < 2; j++) {
        const p = base.clone().lerp(top, rng.range(0.25, 0.6));
        const d = randDir(() => rng.float()).setY(0.3).normalize();
        ctx.foliageCard(leafB, p.clone().addScaledVector(d, lw * 0.4), d.clone().cross(UP).normalize(), d, lw * 0.6, lw, envF, false, ctx.leafCellRect(), ctx.leafTint(), 0.4);
      }
    }
    if (!ctx.bloom) continue;
    const tint = ctx.flowerTint();
    if (k === 'spike' || k === 'plume') {
      const h = Math.min(0.5, Math.max(0.06, ctx.H * 0.3)) * tr.flowerScale;
      ctx.foliageCard(flB, top.clone().add(v3(0, h * 0.25, 0)), out, UP.clone().addScaledVector(out, 0.1), h / 3, h, envF, true, ctx.flowerCellRect(), tint, 0.2);
    } else {
      const size = (k === 'daisy' ? 0.09 : k === 'trumpet' ? 0.16 : k === 'ball' ? 0.11 : 0.09) * tr.flowerScale * Math.min(1.4, Math.max(0.6, ctx.S / 0.6));
      const facing = out.clone().multiplyScalar(0.6).add(v3(0, 0.8, 0)).normalize();
      ctx.foliageCard(flB, top.clone().add(v3(0, size * 0.15, 0)), facing, UP, size, size, envF, k === 'ball', ctx.flowerCellRect(), tint, 0.15);
    }
  }
}

// ------------------------------------------------------------------ groundcover

export function buildGroundcover(ctx: Ctx) {
  const { rng, hi } = ctx;
  if (ctx.tr.leaf === 'grass') return buildGrass(ctx, true);
  const R = ctx.R, H = Math.max(0.03, ctx.H * (ctx.dormant ? 0.6 : 1));
  const noise = new ValueNoise2D((ctx.opts.seed ^ 0x9e37) >>> 0);
  const N = Math.round(Math.min(200, Math.max(50, 40 + 160 * R)) * ctx.q);
  const w = Math.sqrt((2.4 * Math.PI * R * R) / N) * Math.sqrt(ctx.tr.leafScale);
  const env: Env = { c: v3(0, H * 0.2, 0), r: v3(R, Math.max(0.05, H), R) };
  const b = ctx.bucket(ctx.leafKey, 'foliage');
  const shell: { p: V3; n: V3 }[] = [];
  for (let i = 0; i < N; i++) {
    const a = rng.range(0, Math.PI * 2);
    const edge = 0.78 + 0.3 * noise.noise(Math.cos(a) * 2 + 5, Math.sin(a) * 2 + 5);
    const rr = R * Math.sqrt(rng.float()) * edge;
    const p = v3(Math.cos(a) * rr, H * rng.range(0.3, 0.8) * (1 - 0.4 * (rr / R)) + Math.min(H * 0.3, w * 0.1), Math.sin(a) * rr);
    const tilt = Math.min(0.45, (H / w) * 0.4);
    const facing = v3(rng.normal() * tilt, 1, rng.normal() * tilt).normalize();
    const up = v3(Math.cos(a), 0, Math.sin(a));
    ctx.foliageCard(b, p, facing, up, w, w, env, rng.chance(0.25), ctx.leafCellRect(), ctx.leafTint(), 0.5);
    shell.push({ p, n: v3(0, 1, 0) });
  }
  if (ctx.bloom) ctx.addFlowers(shell, Math.round(N * 0.5 * ctx.tr.flowerDensity), w * 0.7 * ctx.tr.flowerScale, env, { cross: false, push: 0.05 });
  void hi;
}

// ------------------------------------------------------------------ grasses & ferns

export function buildGrass(ctx: Ctx, mat = false) {
  const { rng, hi, tr, def } = ctx;
  const habit = tr.grass;
  const s = ctx.sizeScale;
  const hasPlume = def.category === 'grass' && !!def.flower;
  const strapFlowers = habit === 'strap' && !!def.flower && !mat;
  const H = ctx.H * s;
  const Hf = H * (hasPlume ? 0.72 : strapFlowers ? 0.6 : 1);
  const R = ctx.R * (0.55 + 0.45 * s);
  const leafB = ctx.bucket(ctx.leafKey, 'foliage');
  const env: Env = { c: v3(0, Hf * 0.45, 0), r: v3(R, Math.max(0.05, Hf * 0.6), R) };
  const base0: Record<string, number> = { upright: 44, arching: 46, tuft: 52, strap: 26 };
  const centers: V3[] = [];
  if (mat) {
    const n = hi ? 9 : 5;
    for (let i = 0; i < n; i++) {
      const a = rng.range(0, Math.PI * 2), rr = ctx.R * 0.8 * Math.sqrt(rng.float());
      centers.push(v3(Math.cos(a) * rr, 0, Math.sin(a) * rr));
    }
  } else centers.push(v3());
  const perCenter = Math.max(6, Math.round((base0[habit] * ctx.q * (ctx.dormant ? 0.6 : 1)) / centers.length));
  const segs = mat ? 3 : hi ? 4 : 3;
  const crown = mat ? 0.03 : ctx.S * 0.12;
  const halfW = habit === 'strap' ? Math.min(0.04, Math.max(0.012, 0.01 + 0.02 * ctx.S)) : Math.min(0.06, Math.max(0.012, ctx.S * 0.045));
  const reachMax = mat ? Math.max(0.06, ctx.R * 0.35) : R;
  const hMax = mat ? Math.max(0.03, ctx.H) : Hf;
  const layout = leafLayout('grass');
  for (const c0 of centers) {
    for (let i = 0; i < perCenter; i++) {
      const a = rng.range(0, Math.PI * 2), rr = crown * Math.sqrt(rng.float());
      const base = c0.clone().add(v3(Math.cos(a) * rr, 0, Math.sin(a) * rr));
      const az = rng.range(0, Math.PI * 2);
      let th0: number, dth: number;
      if (habit === 'upright') { th0 = rng.range(0.03, 0.3); dth = rng.range(0.15, 0.45); }
      else if (habit === 'tuft') { th0 = rng.range(0.08, 1.3); dth = rng.range(0.15, 0.5); }
      else if (habit === 'strap') { th0 = rng.range(0.25, 0.95); dth = rng.range(0.5, 1.2); }
      else { th0 = rng.range(0.15, 0.85); dth = rng.range(0.7, 1.6); }
      const raw: V3[] = [v3()];
      for (let k = 1; k <= segs; k++) {
        const t = k / segs;
        const ang = Math.min(Math.PI * 0.85, th0 + dth * Math.pow(t, 1.5));
        raw.push(raw[k - 1].clone().add(dirFromAngles(az, ang).multiplyScalar(1 / segs)));
      }
      let maxY = 0.01, maxH = 0.01;
      for (const p of raw) { maxY = Math.max(maxY, p.y); maxH = Math.max(maxH, Math.hypot(p.x, p.z)); }
      const sc = Math.min((hMax * rng.range(0.7, 1.05)) / maxY, (reachMax * rng.range(0.8, 1.05)) / maxH);
      const pts = raw.map((p) => p.multiplyScalar(sc).add(base));
      const tint = ctx.leafTint();
      const tipK = ctx.season === 'fall' || ctx.season === 'winter' ? 1.2 : 1.05;
      const rect = cellRect(layout, habit === 'strap' ? 3 : rng.int(0, 2));
      const outward = v3(Math.cos(az), 0.8, Math.sin(az)).normalize();
      strip(leafB, pts, pts.map(() => halfW), rect, (t) => mul(tint, 0.55 + (tipK - 0.55) * t), {
        twist: rng.range(-0.7, 0.7),
        normalHint: outward,
        nrm: (_p, n) => n.clone().multiplyScalar(0.4).add(outward).normalize(),
      });
    }
  }
  if (mat) return;
  const flB = () => ctx.bucket(ctx.flowerKey, 'flowers');
  if (hasPlume && ctx.plumes) {
    const np = Math.round(({ upright: 24, arching: 16, tuft: 12, strap: 0 } as Record<string, number>)[habit] * ctx.q * tr.flowerDensity);
    const cloud = (tr.flowerCells ?? [0])[0] === 2;
    const straw = mix(ctx.flowerBase, rgb('#d8c8a0'), ctx.bloom ? 0.1 : 0.65);
    const b = flB();
    for (let i = 0; i < np; i++) {
      const a = rng.range(0, Math.PI * 2);
      const tilt = habit === 'upright' ? rng.range(0.02, 0.18) : rng.range(0.15, 0.5);
      const dir = dirFromAngles(a, tilt);
      const bottom = Hf * 0.35;
      const topY = H * rng.range(0.82, 1.0);
      const hgt = (topY - bottom) / Math.max(0.3, dir.y);
      const wdt = (hgt / 4) * (cloud ? 2.2 : 1) * tr.flowerScale;
      const center = v3(Math.cos(a) * ctx.S * 0.06, bottom, Math.sin(a) * ctx.S * 0.06).addScaledVector(dir, hgt / 2);
      ctx.foliageCard(b, center, v3(-Math.sin(a), 0, Math.cos(a)), dir, wdt, hgt, env, true, ctx.flowerCellRect(), mul(straw, rng.range(0.9, 1.08)), 0.15);
    }
  }
  if (strapFlowers && ctx.bloom) {
    const stemB = ctx.bucket('solid', 'stems');
    const n = hi ? 8 : 4;
    const k = tr.flower;
    const b = flB();
    for (let i = 0; i < n; i++) {
      const a = rng.range(0, Math.PI * 2);
      const out = v3(Math.cos(a), 0, Math.sin(a));
      const top = out.clone().multiplyScalar(R * rng.range(0.1, 0.35)).setY(H * rng.range(0.8, 1));
      tube(stemB, [v3(0, 0, 0), top], [0.006, 0.004], 3, () => mul(ctx.leaf ?? [0.3, 0.4, 0.2], 0.8));
      const tint = ctx.flowerTint();
      if (k === 'spike') {
        const h = Math.max(0.06, ctx.H * 0.3) * tr.flowerScale;
        ctx.foliageCard(b, top.clone().add(v3(0, -h * 0.3, 0)), out, UP, h / 3, h, env, true, ctx.flowerCellRect(), tint, 0.1);
      } else if (k === 'ball') {
        const sz = 0.16 * tr.flowerScale;
        ctx.foliageCard(b, top, out, UP, sz, sz, env, true, ctx.flowerCellRect(), tint, 0.1);
      } else {
        for (let j = 0; j < 2; j++) {
          const sz = 0.1 * tr.flowerScale;
          const d = out.clone().applyAxisAngle(UP, (j - 0.5) * 1.6).add(v3(0, 0.6, 0)).normalize();
          ctx.foliageCard(b, top.clone().addScaledVector(d, sz * 0.4), d, UP, sz, sz, env, false, ctx.flowerCellRect(), tint, 0.1);
        }
      }
    }
  }
}

export function buildFern(ctx: Ctx) {
  const { rng, hi, def } = ctx;
  const s = ctx.sizeScale;
  const H = ctx.H * s, R = ctx.R * (0.5 + 0.5 * s);
  const vase = /Matteuccia|Osmund|Asparagus/.test(def.botanical);
  const b = ctx.bucket(ctx.leafKey, 'foliage');
  const n = Math.round((hi ? 20 : 10) * (ctx.dormant ? 0.5 : 1));
  const segs = hi ? 6 : 4;
  for (let i = 0; i < n; i++) {
    const az = (i / n) * Math.PI * 2 + rng.range(-0.25, 0.25);
    const th0 = vase ? rng.range(0.2, 0.55) : rng.range(0.45, 1.15);
    const dth = vase ? rng.range(0.3, 0.7) : rng.range(0.5, 1.0);
    const raw: V3[] = [v3()];
    for (let k = 1; k <= segs; k++) {
      const t = k / segs;
      raw.push(raw[k - 1].clone().add(dirFromAngles(az, Math.min(2.6, th0 + dth * t * t)).multiplyScalar(1 / segs)));
    }
    let maxY = 0.01, maxR = 0.01;
    for (const p of raw) { maxY = Math.max(maxY, p.y); maxR = Math.max(maxR, Math.hypot(p.x, p.z)); }
    const sy = (H * rng.range(0.8, 1.0)) / maxY, sxz = (R * rng.range(0.8, 1.0)) / maxR;
    const pts = raw.map((p) => v3(p.x * sxz, p.y * sy, p.z * sxz).add(v3(Math.cos(az) * 0.02, 0.01, Math.sin(az) * 0.02)));
    const len = Math.hypot(H, R) * 0.9;
    const tint = ctx.leafTint();
    const outward = v3(Math.cos(az), 1, Math.sin(az)).normalize();
    strip(b, pts, pts.map(() => len * 0.17), ctx.leafCellRect(), (t) => mul(tint, 0.6 + 0.45 * t), {
      twist: rng.range(-0.4, 0.4),
      normalHint: outward,
      nrm: (_p, nn) => nn.clone().multiplyScalar(0.5).add(outward).normalize(),
    });
  }
}

// ------------------------------------------------------------------ vines

export function buildVine(ctx: Ctx) {
  const { rng, hi } = ctx;
  const H = ctx.H, W = ctx.S;
  const D = Math.min(0.35, W * 0.25);
  const env: Env = { c: v3(0, H * 0.55, 0), r: v3(W / 2, H * 0.5, Math.max(D, 0.3)) };
  const bark = ctx.bucket(ctx.barkKey(), 'trunk');
  const sr = Math.min(0.05, 0.01 + 0.004 * H);
  const lines: V3[][] = [];
  const nMain = hi ? 5 : 3;
  const col = (t: number): RGB => mul(ctx.bark, 0.85 + 0.25 * t);
  for (let i = 0; i < nMain; i++) {
    const xt = (i / (nMain - 1) - 0.5) * W * 0.85;
    const topY = H * rng.range(0.8, 1);
    const pts: V3[] = [];
    const n = hi ? 6 : 4;
    for (let k = 0; k < n; k++) {
      const t = k / (n - 1);
      pts.push(v3(xt * Math.pow(t, 0.7) + Math.sin(t * 7 + i) * W * 0.04, -0.02 + topY * t, Math.sin(t * 5 + i * 2) * D * 0.3));
    }
    tube(bark, pts, pts.map((_, k) => sr * (1 - 0.7 * (k / (n - 1)))), hi ? 4 : 3, col);
    lines.push(pts);
    for (let j = 0; j < 3; j++) {
      const t = rng.range(0.3, 0.85);
      const f = t * (n - 1), k = Math.min(n - 2, Math.floor(f));
      const q = pts[k].clone().lerp(pts[k + 1], f - k);
      const e = q.clone().add(v3(rng.range(-1, 1) * W * 0.25, H * rng.range(0.08, 0.2), rng.range(-1, 1) * D * 0.4));
      tube(bark, [q, e], [sr * 0.4, sr * 0.15], 3, col);
      lines.push([q, e]);
    }
  }
  let shell: { p: V3; n: V3 }[] = [];
  if (ctx.leaf) {
    const b = ctx.bucket(ctx.leafKey, 'foliage');
    const N = Math.round(Math.min(200, 120 + 15 * H * W * 0.5) * ctx.q * ctx.leafDensity);
    const w = Math.sqrt((2.2 * W * H * 0.8) / Math.max(1, N / ctx.leafDensity)) * Math.sqrt(ctx.tr.leafScale);
    for (let i = 0; i < N; i++) {
      const l = lines[rng.int(0, lines.length - 1)];
      const f = rng.float() * (l.length - 1), k = Math.min(l.length - 2, Math.floor(f));
      const p = l[k].clone().lerp(l[k + 1], f - k).add(v3(rng.normal() * w * 0.4, rng.normal() * w * 0.3, rng.normal() * D * 0.3));
      if (p.y < w * 0.55) p.y = w * 0.55;
      const zs = rng.chance(0.5) ? 1 : -1;
      const facing = v3(rng.normal() * 0.5, rng.normal() * 0.3 + 0.2, zs).normalize();
      ctx.foliageCard(b, p, facing, v3(rng.normal() * 0.4, 1, 0), w, w, env, true, ctx.leafCellRect(), ctx.leafTint());
      shell.push({ p, n: v3(0, 0.2, zs).normalize() });
    }
    if (ctx.bloom) ctx.addFlowers(shell, Math.round(N * 0.4 * ctx.tr.flowerDensity), w * 0.7 * ctx.tr.flowerScale, env);
  } else shell = lines.map((l) => ({ p: l[l.length - 1], n: v3(0, 0, 1) }));
  ctx.addFruit(shell, Math.round(12 * ctx.q));
}

// ------------------------------------------------------------------ clipped forms

const sp = (x: number, e: number) => Math.sign(x) * Math.pow(Math.abs(x), e);

export function buildClipped(ctx: Ctx) {
  const { rng, hi, def, tr } = ctx;
  const H = ctx.H, R = ctx.R;
  const nz = new ValueNoise2D((ctx.opts.seed ^ 0x2545) >>> 0);
  const n3 = (p: V3, f: number) => (nz.noise(p.x * f + 11, p.y * f) + nz.noise(p.y * f + 3, p.z * f + 5) + nz.noise(p.z * f + 7, p.x * f + 1)) / 3;
  const leaf = ctx.leaf ?? rgb('#6a6a40');
  const shellB = ctx.bucket('shell:' + tr.shell, 'foliage');
  const bark = ctx.bucket(ctx.barkKey(), 'trunk');
  const tile = 0.28;
  const env: Env = { c: v3(0, H / 2, 0), r: v3(R, H / 2, R) };
  const shade = (p: V3) => {
    const n = n3(p, 3);
    const yk = Math.min(1, Math.max(0, p.y / Math.max(0.2, H * 0.4)));
    return mul(leaf, (0.66 + 0.4 * n) * (0.55 + 0.45 * yk));
  };
  const many = def.tags?.includes('pompon');
  const segs = Math.round((hi ? 20 : 12) * (many ? 0.65 : 1)), rings = Math.round((hi ? 12 : 8) * (many ? 0.7 : 1));
  const fuzz: { p: V3; n: V3 }[] = [];
  const addEllipsoid = (c: V3, r: V3, amp: number, flat = true) => {
    const pos = (u: number, v: number) => {
      const th = u * Math.PI * 2, ph = -Math.PI / 2 + Math.PI * v;
      const d = v3(Math.cos(ph) * Math.cos(th), Math.sin(ph), Math.cos(ph) * Math.sin(th));
      const k = 1 + amp * ((n3(d, 1.6) - 0.5) * 2 + 0.4 * (n3(d, 5) - 0.5) * 2);
      const p = c.clone().add(d.multiply(r).multiplyScalar(k));
      if (flat && p.y < 0.02) p.y = 0.02;
      return p;
    };
    gridSurface(shellB, segs, rings, pos, shade, [Math.max(2, Math.round((2 * Math.PI * Math.max(r.x, r.z)) / tile)), Math.max(1, Math.round((Math.PI * r.y) / tile))]);
    const nf = Math.round((hi ? 40 : 16) * Math.min(1.5, Math.max(0.5, r.x / 0.5)));
    for (let i = 0; i < nf; i++) {
      const u = rng.float(), v = rng.range(0.3, 0.98);
      const p = pos(u, v);
      fuzz.push({ p, n: p.clone().sub(c).divide(r).normalize() });
    }
  };
  if (def.form === 'boxwood') {
    addEllipsoid(v3(0, H * 0.5, 0), v3(R, H * 0.52, R), 0.09);
  } else if (def.form === 'hedge-block') {
    const e = 0.32, Rz = R * 0.9;
    const pos = (u: number, v: number) => {
      const th = u * Math.PI * 2, ph = -Math.PI / 2 + Math.PI * v;
      const p = v3(R * sp(Math.cos(ph), e) * sp(Math.cos(th), e), H * 0.5 + H * 0.5 * sp(Math.sin(ph), e), Rz * sp(Math.cos(ph), e) * sp(Math.sin(th), e));
      const k = 1 + 0.035 * (n3(p, 2) - 0.5) * 2;
      p.x *= k; p.z *= k;
      p.y = Math.max(0.02, p.y * (1 + 0.02 * (n3(p, 3) - 0.5)));
      return p;
    };
    gridSurface(shellB, hi ? 24 : 14, hi ? 14 : 8, pos, shade, [Math.max(2, Math.round((4 * ctx.S) / tile)), Math.max(1, Math.round((H * 1.5) / tile))]);
    for (let i = 0; i < (hi ? 60 : 24); i++) {
      const u = rng.float(), v = rng.range(0.35, 0.97);
      const p = pos(u, v);
      const n = v > 0.85 ? v3(0, 1, 0) : v3(p.x / R, 0.2, p.z / Rz).normalize();
      fuzz.push({ p, n });
    }
  } else if (def.form === 'topiary-ball') {
    const pompon = def.tags?.includes('pompon');
    const balls: { c: V3; r: number }[] = [];
    if (pompon) {
      balls.push({ c: v3(0, H * 0.22, 0), r: R }, { c: v3(0, H * 0.58, 0), r: R * 0.72 }, { c: v3(0, H - R * 0.48, 0), r: R * 0.48 });
    } else if (H > ctx.S * 1.35) balls.push({ c: v3(0, H - R, 0), r: R });
    else balls.push({ c: v3(0, H / 2 + 0.01, 0), r: R });
    const topBall = balls[balls.length - 1];
    if (balls.length > 1 || topBall.c.y - topBall.r > 0.05)
      tube(bark, [v3(0, -0.05, 0), v3(0, topBall.c.y, 0)], [Math.max(0.02, R * 0.08), Math.max(0.015, R * 0.06)], hi ? 6 : 4, () => ctx.bark);
    for (const bl of balls) addEllipsoid(bl.c, v3(bl.r, balls.length === 1 && H <= ctx.S * 1.35 ? H / 2 : bl.r, bl.r), 0.025, bl === balls[0]);
  } else if (def.form === 'topiary-cone') {
    const y0 = 0.05;
    const pos = (u: number, v: number) => {
      const th = u * Math.PI * 2;
      const r = R * Math.pow(1 - v, 0.95) * (1 + 0.06 * Math.sin(Math.PI * v)) * Math.min(1, 0.6 + v * 8);
      const p = v3(Math.cos(th) * r, y0 + (H - y0) * v, Math.sin(th) * r);
      const k = 1 + 0.05 * (n3(p, 3) - 0.5) * 2;
      p.x *= k; p.z *= k;
      return p;
    };
    tube(bark, [v3(0, -0.05, 0), v3(0, y0 + 0.1, 0)], [R * 0.1, R * 0.08], 5, () => ctx.bark);
    gridSurface(shellB, segs, rings, pos, shade, [Math.max(2, Math.round((2 * Math.PI * R) / tile)), Math.max(1, Math.round(H / tile))]);
    for (let i = 0; i < (hi ? 36 : 14); i++) {
      const u = rng.float(), v = rng.range(0.05, 0.95);
      const p = pos(u, v);
      fuzz.push({ p, n: v3(Math.cos(u * Math.PI * 2), R / H, Math.sin(u * Math.PI * 2)).normalize() });
    }
  } else {
    // spiral
    const turns = 3.5, M = hi ? 46 : 28;
    const path: V3[] = [], radii: number[] = [];
    for (let i = 0; i < M; i++) {
      const t = i / (M - 1);
      const ang = t * turns * Math.PI * 2;
      const rh = R * 0.5 * (1 - 0.6 * t);
      path.push(v3(Math.cos(ang) * rh, 0.15 + (H - 0.15 - R * 0.25) * t, Math.sin(ang) * rh));
      radii.push(R * 0.48 * (1 - 0.6 * t) + 0.02);
    }
    tube(bark, [v3(0, -0.05, 0), v3(0, H * 0.98, 0)], [Math.max(0.015, R * 0.07), 0.01], 5, () => ctx.bark);
    tube(shellB, path, radii, hi ? 8 : 6, (t, a) => shade(path[Math.round(t * (M - 1))].clone().add(v3(Math.cos(a), 0, Math.sin(a)).multiplyScalar(0.1))), { uRepeat: 3, capEnd: true });
    for (let i = 0; i < (hi ? 36 : 14); i++) {
      const k = rng.int(0, M - 1);
      const p = path[k];
      const n = v3(p.x, rng.range(-0.3, 0.6), p.z).normalize();
      fuzz.push({ p: p.clone().addScaledVector(n, radii[k] * 0.95), n });
    }
  }
  const lb = ctx.bucket(ctx.leafKey, 'foliage2');
  const fw = Math.min(0.4, Math.max(0.06, R * (def.form.startsWith('topiary') ? 0.22 : 0.26)));
  for (const f of fuzz) {
    const tang = new THREE.Vector3().crossVectors(f.n, randDir(() => rng.float())).normalize();
    ctx.foliageCard(lb, f.p.clone().addScaledVector(f.n, -fw * 0.1), tang, f.n, fw, fw * 0.8, env, true, ctx.leafCellRect(), mul(ctx.leafTint(), 0.95), 0.3);
  }
  if (ctx.bloom && fuzz.length) {
    const fl = flowerLayout(tr.flower);
    void fl;
    ctx.addFlowers(fuzz, Math.round(fuzz.length * 0.8 * tr.flowerDensity), fw * 0.6, env);
  }
  ctx.addFruit(fuzz, Math.round(12 * ctx.q));
  void card;
}
