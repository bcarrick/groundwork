// Succulent and cactus generators: spiky, rosette, yucca, barrel, columnar, and paddle cactus.
// Solid geometry (no alpha) with vertex-colored ribs and leaves.
import * as THREE from 'three';
import { type Ctx, type Env } from './context';
import { type RGB, type V3, v3, mix, mul, rgb, tube, bezier, gridSurface, strip, thickLeaf, dirFromAngles, blob } from './geo';

const UP = v3(0, 1, 0);

/** Leaf path bending downward (away from vertical) by `bend` radians over its length. */
function bentPath(base: V3, az: number, elev: number, bend: number, len: number, segs: number): V3[] {
  const pts = [base.clone()];
  for (let i = 1; i <= segs; i++) {
    const t = i / segs;
    const d = dirFromAngles(az, Math.min(Math.PI * 0.97, elev + bend * t * t));
    pts.push(pts[i - 1].clone().addScaledVector(d, len / segs));
  }
  return pts;
}

/** Scale a path (about its base) so it fits within height h and reach r. */
function fitPath(pts: V3[], h: number, r: number): V3[] {
  const b = pts[0];
  let my = 1e-3, mr = 1e-3;
  for (const p of pts) {
    my = Math.max(my, p.y - b.y);
    mr = Math.max(mr, Math.hypot(p.x - b.x, p.z - b.z));
  }
  const s = Math.min(h / my, r / mr);
  return pts.map((p) => p.clone().sub(b).multiplyScalar(s).add(b));
}

function flowerSpike(ctx: Ctx, top: V3, h: number, env: Env, out: V3) {
  ctx.foliageCard(ctx.bucket(ctx.flowerKey, 'flowers'), top.clone().add(v3(0, -h * 0.3, 0)), out, UP, h / 3, h, env, true, ctx.flowerCellRect(), ctx.flowerTint(), 0.1);
}

export function buildSpiky(ctx: Ctx) {
  const { rng, hi, tr } = ctx;
  const H = ctx.H, R = ctx.R, S = ctx.S;
  const style = tr.leafStyle ?? 'agave';
  const leaf = ctx.leaf ?? rgb('#7a7050');
  const leaf2 = ctx.leaf2 ?? rgb('#3a2a24');
  const env: Env = { c: v3(0, H * 0.4, 0), r: v3(R, H * 0.6, R) };
  const P: Record<string, { n: number; w: number; thick: boolean; e0: number; e1: number; bend: number; cup: number }> = {
    agave: { n: 28, w: S * 0.085, thick: true, e0: 0.15, e1: 1.35, bend: 0.25, cup: 0.35 },
    aloe: { n: 18, w: S * 0.1, thick: true, e0: 0.2, e1: 1.2, bend: 0.6, cup: 0.25 },
    strap: { n: 28, w: Math.min(0.07, Math.max(0.03, S * 0.05)), thick: false, e0: 0.05, e1: 0.7, bend: 0.7, cup: 0 },
    sword: { n: 12, w: Math.min(0.045, S * 0.08), thick: false, e0: 0.0, e1: 0.28, bend: 0.06, cup: 0 },
    vase: { n: 16, w: S * 0.08, thick: false, e0: 0.25, e1: 0.95, bend: 0.8, cup: 0 },
    cane: { n: 14, w: 0.03, thick: true, e0: 0.08, e1: 0.45, bend: 0.05, cup: 0 },
  };
  const p = P[style] ?? P.agave;
  const n = Math.round(p.n * (hi ? 1 : 0.6));
  const segs = hi ? 5 : 3;
  const solid = ctx.bucket(p.thick ? 'solid' : 'solid-ds', 'foliage');
  const tips: { p: V3; n: V3 }[] = [];
  for (let k = 0; k < n; k++) {
    const frac = (k + 0.5) / n;
    const az = k * 2.39996 + rng.range(-0.15, 0.15);
    const elev = p.e0 + (p.e1 - p.e0) * Math.pow(frac, 0.8) + rng.range(-0.08, 0.08);
    const raw = bentPath(v3(Math.cos(az) * R * 0.03, 0.01, Math.sin(az) * R * 0.03), az, elev, p.bend * rng.range(0.7, 1.3), 1, segs);
    const pts = fitPath(raw, H * rng.range(0.75, 1) * (style === 'cane' ? 1 : 0.4 + 0.6 * (1 - frac * 0.5)), R * rng.range(0.85, 1));
    const hw = pts.map((_, i) => {
      const t = i / segs;
      return i === segs ? 0.0005 : p.w * Math.pow(1 - t, 0.8) * (0.85 + 0.35 * Math.sin(Math.PI * t)) * (style === 'cane' ? 0.5 : 1);
    });
    const stripe = style === 'strap' && ctx.leaf2 && k % 2 === 1;
    const base = stripe ? leaf2 : leaf;
    const col = (t: number): RGB => {
      let c = mul(base, 0.7 + 0.4 * t);
      if (style === 'agave' && t > 0.9) c = mix(c, leaf2, (t - 0.9) * 8);
      if (style === 'sword' && ctx.leaf2) c = mix(c, ctx.leaf2, 0.25 * Math.abs(Math.sin(t * 20)));
      return c;
    };
    if (p.thick) thickLeaf(solid, pts, hw, hw.map((w) => w * (style === 'cane' ? 2 : 0.55)), p.cup, col);
    else strip(solid, pts, hw, [0, 0, 1, 1], (t) => col(t), { normalHint: UP });
    tips.push({ p: pts[pts.length - 1], n: dirFromAngles(az, elev) });
  }
  if (ctx.bloom) {
    if (style === 'cane') {
      for (const t of tips) if (rng.chance(0.7)) flowerSpike(ctx, t.p.clone().add(v3(0, 0.12, 0)), 0.25, env, t.n);
    } else if (style === 'vase') {
      const sz = Math.max(0.12, S * 0.3);
      ctx.foliageCard(ctx.bucket(ctx.flowerKey, 'flowers'), v3(0, H * 0.75, 0), v3(1, 0.3, 0), UP, sz, sz, env, true, ctx.flowerCellRect(), ctx.flowerTint(), 0.1);
    } else {
      const ns = hi ? 3 : 2;
      const stemB = ctx.bucket('solid', 'foliage');
      for (let i = 0; i < ns; i++) {
        const a = rng.range(0, Math.PI * 2);
        const top = v3(Math.cos(a) * R * 0.3, H * rng.range(1.3, 1.6), Math.sin(a) * R * 0.3);
        tube(stemB, [v3(0, 0.05, 0), top], [0.012, 0.007], 4, () => mul(leaf, 0.8));
        flowerSpike(ctx, top, H * 0.5, env, v3(Math.cos(a), 0, Math.sin(a)));
      }
    }
  }
}

export function buildRosette(ctx: Ctx) {
  const { rng, hi, def } = ctx;
  const H = ctx.H, R = ctx.R;
  const name = def.botanical;
  const leaf = ctx.leaf ?? rgb('#7a7050');
  const tipC = ctx.leaf2;
  const solid = ctx.bucket('solid', 'foliage');
  const env: Env = { c: v3(0, H * 0.4, 0), r: v3(R, Math.max(0.05, H * 0.6), R) };
  const tall = H > ctx.S * 0.9;
  const ros: { c: V3; r: number; n: number; flat: boolean }[] = [];
  if (tall) {
    // Aeonium-like: branching stems with flat rosettes on top.
    const bark = ctx.bucket(ctx.barkKey('smooth'), 'trunk');
    const k = rng.int(3, 5);
    for (let i = 0; i < k; i++) {
      const a = (i / k) * Math.PI * 2 + rng.range(-0.3, 0.3);
      const top = v3(Math.cos(a) * R * rng.range(0.3, 0.7), H * rng.range(0.6, 0.92), Math.sin(a) * R * rng.range(0.3, 0.7));
      const mid = v3(top.x * 0.3, top.y * 0.45, top.z * 0.3);
      tube(bark, [v3(0, -0.02, 0), mid, top], [0.03, 0.022, 0.018], hi ? 5 : 4, () => ctx.bark);
      ros.push({ c: top, r: Math.min(R * 0.42, 0.14), n: 24, flat: true });
    }
  } else {
    const isSemp = /Sempervivum/.test(name), isAgave = /Agave/.test(name);
    ros.push({ c: v3(0, 0.01, 0), r: R * (isSemp ? 0.55 : 0.85), n: isAgave ? 34 : 32, flat: !isAgave });
    const pups = isSemp ? rng.int(4, 6) : rng.int(1, isAgave ? 3 : 2);
    for (let i = 0; i < pups; i++) {
      const a = (i / pups) * Math.PI * 2 + rng.range(-0.4, 0.4);
      const d = R * rng.range(0.6, 0.85);
      ros.push({ c: v3(Math.cos(a) * d, 0.01, Math.sin(a) * d), r: R * rng.range(0.2, 0.35), n: 12, flat: !isAgave });
    }
  }
  const segs = hi ? 3 : 2;
  const budget = Math.floor((hi ? 950 : 420) / (segs * 8));
  const total = ros.reduce((s, r) => s + r.n, 0);
  const scale = Math.min(1, budget / total);
  const wk = /parryi/.test(name) ? 0.34 : /attenuata/.test(name) ? 0.3 : /Sempervivum/.test(name) ? 0.28 : 0.38;
  const leaves: { pts: V3[]; hw: number[]; frac: number; base: number }[] = [];
  for (const r of ros) {
    const n = Math.max(6, Math.round(r.n * scale));
    for (let k = 0; k < n; k++) {
      const frac = (k + 0.5) / n;
      const az = k * 2.39996 + rng.range(-0.1, 0.1);
      const elev = 0.12 + (r.flat ? 1.38 : 1.15) * Math.pow(frac, 0.8);
      const len = r.r * (0.45 + 0.55 * frac);
      const base = r.c.clone().add(v3(Math.cos(az) * r.r * 0.05 * frac, 0, Math.sin(az) * r.r * 0.05 * frac));
      const d = dirFromAngles(az, elev);
      const end = base.clone().addScaledVector(d, len).add(v3(0, len * 0.12 * frac, 0));
      const pts = bezier(base, base.clone().addScaledVector(d, len * 0.55), end, segs);
      const W = len * wk;
      const hw = pts.map((_, i) => {
        const t = i / segs;
        return i === segs ? W * 0.08 : W * Math.pow(Math.sin(Math.PI * (0.18 + 0.62 * t)), 0.7);
      });
      leaves.push({ pts, hw, frac, base: r.c.y });
    }
  }
  // Stretch low rosettes vertically so the tallest leaf reaches the catalog height.
  let maxY = 1e-3;
  for (const l of leaves) for (const p of l.pts) maxY = Math.max(maxY, p.y - l.base);
  const ys = tall ? 1 : Math.max(1, Math.min(3, (H * 0.95) / maxY));
  for (const l of leaves) {
    const pts = l.pts.map((p) => v3(p.x, l.base + (p.y - l.base) * ys, p.z));
    const frac = l.frac;
    thickLeaf(solid, pts, l.hw, l.hw.map((w) => w * 0.45), 0.2, (t) => {
      let c = mul(leaf, 0.75 + 0.35 * t) as RGB;
      if (tipC && t > 0.6) c = mix(c, tipC, (t - 0.6) * 1.6);
      return mul(c, 0.85 + 0.25 * (1 - frac));
    });
  }
  if (ctx.bloom) {
    const fb = ctx.bucket(ctx.flowerKey, 'flowers');
    const stemB = ctx.bucket('solid', 'foliage');
    for (let i = 0; i < (hi ? 3 : 2); i++) {
      const r = ros[i % ros.length];
      const a = rng.range(0, Math.PI * 2);
      const out = v3(Math.cos(a), 0, Math.sin(a));
      const top = r.c.clone().addScaledVector(out, r.r * 1.1).add(v3(0, Math.max(0.12, r.r * 1.6), 0));
      tube(stemB, bezier(r.c, r.c.clone().add(v3(0, r.r * 1.4, 0)), top, 3), [0.006, 0.005, 0.004, 0.003], 3, () => mul(leaf, 0.85));
      const sz = Math.max(0.06, r.r * 0.8);
      ctx.foliageCard(fb, top, out, UP, sz, sz, env, true, ctx.flowerCellRect(), ctx.flowerTint(), 0.1);
    }
  }
}

export function buildYucca(ctx: Ctx) {
  const { rng, hi, def } = ctx;
  const H = ctx.H, R = ctx.R;
  const name = def.botanical;
  const leaf = ctx.leaf ?? rgb('#7a7050');
  const leafB = ctx.bucket('solid-ds', 'foliage');
  const bark = ctx.bucket(ctx.barkKey(), 'trunk');
  const env: Env = { c: v3(0, H * 0.5, 0), r: v3(R, H * 0.5, R) };
  const q = hi ? 1 : 0.55;
  const bcol = (t: number): RGB => mul(ctx.bark, 0.75 + 0.3 * t);
  const rosette = (c: V3, rr: number, n: number, w0: number, e0: number, e1: number, bend: number, color: (k: number) => RGB) => {
    const segs = hi ? 3 : 2;
    for (let k = 0; k < n; k++) {
      const frac = (k + 0.5) / n;
      const az = k * 2.39996 + rng.range(-0.2, 0.2);
      const elev = e0 + (e1 - e0) * frac + rng.range(-0.1, 0.1);
      const pts = bentPath(c, az, elev, bend * rng.range(0.7, 1.3), rr * rng.range(0.75, 1.05), segs);
      const tint = color(k);
      strip(leafB, pts, pts.map((_, i) => (i === segs ? 0.0005 : w0 * (1 - Math.pow(i / segs, 1.5) * 0.85))), [0, 0, 1, 1], (t) => mul(tint, 0.7 + 0.4 * t), { normalHint: dirFromAngles(az, elev).add(UP) });
    }
  };
  const plain = () => mul(leaf, rng.range(0.88, 1.1));
  const stalk = (h: number, kind: 'spike' | 'ball') => {
    const a = rng.range(0, Math.PI * 2);
    const top = v3(Math.cos(a) * R * 0.15, h, Math.sin(a) * R * 0.15);
    tube(ctx.bucket('solid', 'stems'), [v3(0, 0.05, 0), top], [0.015, 0.008], 4, () => mul(leaf, 0.75));
    const fh = h * 0.35;
    ctx.foliageCard(ctx.bucket(ctx.flowerKey, 'flowers'), top.clone().add(v3(0, -fh * 0.35, 0)), v3(Math.cos(a), 0, Math.sin(a)), UP, kind === 'spike' ? fh / 3 : fh * 0.7, fh, env, true, ctx.flowerCellRect(), ctx.flowerTint(), 0.1);
  };
  if (/Hesperaloe/.test(name)) {
    rosette(v3(0, 0.01, 0), Math.hypot(R, H * 0.6) * 0.9, Math.round(40 * q), 0.012, 0.1, 0.9, 0.7, plain);
    if (ctx.bloom) for (let i = 0; i < Math.round(8 * q); i++) stalk(H * rng.range(0.8, 1), 'spike');
  } else if (/filamentosa|Dasylirion/.test(name)) {
    const sph = /Dasylirion/.test(name);
    rosette(v3(0, sph ? H * 0.25 : 0.01, 0), Math.hypot(R, H * 0.5) * 0.85, Math.round((sph ? 70 : 36) * q), sph ? 0.01 : 0.022, sph ? 0.05 : 0.1, sph ? 2.2 : 1.3, 0.2, plain);
    if (ctx.bloom) stalk(sph ? H * 1.6 : H, sph ? 'spike' : 'ball');
  } else if (/rostrata/.test(name)) {
    const rr = R * 0.95;
    const top = H - rr;
    tube(bark, [v3(0, -0.05, 0), v3(rng.range(-0.05, 0.05), top * 0.5, 0), v3(0, top, 0)], [0.14, 0.12, 0.11], hi ? 7 : 5, bcol);
    rosette(v3(0, top, 0), rr, Math.round(70 * q), 0.009, 0.0, 2.5, 0.15, () => mul(leaf, rng.range(0.9, 1.1)));
    if (ctx.bloom) stalk(H * 1.3, 'ball');
  } else if (/Beaucarnea/.test(name)) {
    const baseR = Math.min(0.5, R * 0.45);
    gridSurface(bark, hi ? 12 : 8, hi ? 6 : 4, (u, v) => {
      const r = baseR * Math.max(0.2, Math.sin(Math.PI * (0.25 + 0.75 * v)));
      return v3(Math.cos(u * Math.PI * 2) * r, v * baseR * 1.3 - 0.03, Math.sin(u * Math.PI * 2) * r);
    }, () => ctx.bark, [2, 1]);
    const top = H * 0.72;
    tube(bark, [v3(0, baseR, 0), v3(0.05, top * 0.7, 0), v3(0, top, 0)], [baseR * 0.3, 0.07, 0.05], hi ? 6 : 4, bcol);
    rosette(v3(0, top, 0), R * 1.1, Math.round(50 * q), 0.008, 0.3, 1.4, 1.6, plain);
  } else if (/fruticosa/.test(name)) {
    const k = rng.int(2, 4);
    for (let i = 0; i < k; i++) {
      const a = (i / k) * Math.PI * 2;
      const top = v3(Math.cos(a) * R * 0.2, H * rng.range(0.5, 0.82), Math.sin(a) * R * 0.2);
      tube(bark, [v3(Math.cos(a) * 0.04, -0.02, Math.sin(a) * 0.04), top], [0.025, 0.02], 5, bcol);
      rosette(top, R * 0.65, Math.round(14 * q), 0.05, 0.3, 1.3, 0.6, (j) => (ctx.leaf2 && j % 3 === 0 ? ctx.leaf2 : leaf));
    }
  } else {
    // Joshua tree, spineless yucca, cabbage tree: trunks with rosette heads.
    const joshua = /brevifolia/.test(name), cordy = /australis/.test(name);
    const rr = joshua ? Math.min(0.45, R * 0.22) : R * (cordy ? 0.5 : 0.45);
    const heads: V3[] = [];
    if (joshua || cordy) {
      const tTop = H * (joshua ? 0.35 : 0.55);
      const trunkR = joshua ? 0.18 : 0.12;
      tube(bark, [v3(0, -0.05, 0), v3(0, tTop * 0.5, 0.02), v3(0, tTop, 0)], [trunkR * 1.2, trunkR, trunkR * 0.9], hi ? 7 : 5, bcol, { flare: 0.3 });
      const nb = rng.int(2, joshua ? 4 : 3);
      for (let i = 0; i < nb; i++) {
        const a = (i / nb) * Math.PI * 2 + rng.range(-0.3, 0.3);
        const out = v3(Math.cos(a), 0, Math.sin(a));
        const e = out.clone().multiplyScalar(R * rng.range(0.35, 0.6)).setY(tTop + (H - tTop - rr) * rng.range(0.55, 0.95));
        const s0 = v3(0, tTop, 0);
        tube(bark, bezier(s0, s0.clone().addScaledVector(out, R * 0.3).add(v3(0, 0.1, 0)), e, 3), [trunkR * 0.8, trunkR * 0.7, trunkR * 0.6, trunkR * 0.55], hi ? 6 : 4, bcol);
        if (joshua && rng.chance(0.7)) {
          const e2 = e.clone().addScaledVector(out.applyAxisAngle(UP, rng.range(-1, 1)), R * 0.25).add(v3(0, rr * 0.8, 0));
          tube(bark, [e, e2], [trunkR * 0.55, trunkR * 0.45], 4, bcol);
          heads.push(e2);
        }
        heads.push(e);
      }
    } else {
      const k = rng.int(3, 5);
      for (let i = 0; i < k; i++) {
        const a = (i / k) * Math.PI * 2 + rng.range(-0.3, 0.3);
        const out = v3(Math.cos(a), 0, Math.sin(a));
        const top = out.clone().multiplyScalar(R * rng.range(0.15, 0.4)).setY((H - rr * 0.6) * (i === 0 ? 1 : rng.range(0.5, 0.95)));
        tube(bark, [out.clone().multiplyScalar(0.05).setY(-0.03), top.clone().multiplyScalar(0.5).setY(top.y * 0.5), top], [0.1, 0.085, 0.075], hi ? 6 : 4, bcol);
        heads.push(top);
      }
    }
    const per = Math.max(8, Math.round(((joshua ? 22 : 26) * q * 4) / Math.max(4, heads.length)));
    for (const h of heads) rosette(h, rr, per, joshua ? 0.012 : 0.03, 0.0, joshua ? 2.0 : 1.7, joshua ? 0.1 : 0.5, plain);
    if (ctx.bloom) {
      const fb = ctx.bucket(ctx.flowerKey, 'flowers');
      for (const h of heads.slice(0, 3)) {
        const fh = Math.max(0.3, rr * 1.4);
        ctx.foliageCard(fb, h.clone().add(v3(0, rr * 0.7 + fh * 0.4, 0)), v3(1, 0, 0), UP, fh * 0.6, fh, env, true, ctx.flowerCellRect(), ctx.flowerTint(), 0.1);
      }
    }
  }
}

// ------------------------------------------------------------------ cacti

function ribColor(ctx: Ctx, ribs: number): (p: V3, u: number, v: number) => RGB {
  const leaf = ctx.leaf ?? rgb('#6a8a4a');
  const spine = rgb(ctx.tr.spine ?? '#d8d0b8');
  return (_p, u, v) => {
    const crest = 0.5 + 0.5 * Math.cos(u * Math.PI * 2 * ribs);
    let c = mix(mul(leaf, 0.7 + 0.3 * crest), spine, 0.12 + 0.3 * crest);
    if (v > 0.93) c = mix(c, spine, (v - 0.93) * 8);
    if (v < 0.06) c = mix(c, rgb('#8a7a5a'), (0.06 - v) * 8);
    return c;
  };
}

export function buildBarrel(ctx: Ctx) {
  const { rng, hi, def } = ctx;
  const H = ctx.H, R = ctx.R;
  const name = def.botanical;
  const solid = ctx.bucket('solid', 'foliage');
  const ribs = /Echinocactus/.test(name) ? 24 : /Ferocactus/.test(name) ? 20 : /Echinocereus/.test(name) ? 10 : /Mammillaria/.test(name) ? 16 : 14;
  const depth = /Mammillaria/.test(name) ? 0.04 : 0.1;
  const heads: { c: V3; r: number; h: number }[] = [];
  if (ctx.S > H * 1.5) {
    const n = Math.max(3, Math.min(12, Math.round((ctx.S / H) * 3)));
    const rh = Math.min(H * 0.35, ctx.S * 0.18);
    for (let i = 0; i < n; i++) {
      const a = rng.range(0, Math.PI * 2), d = (R - rh) * Math.sqrt(rng.float());
      heads.push({ c: v3(Math.cos(a) * d, 0, Math.sin(a) * d), r: rh * rng.range(0.75, 1.05), h: H * rng.range(0.55, 1) });
    }
  } else heads.push({ c: v3(), r: R, h: H });
  const radialMax = hi ? 48 : 24;
  const rings = heads.length > 3 ? (hi ? 6 : 4) : hi ? 9 : 6;
  const perHead = (hi ? 900 : 420) / heads.length;
  for (const hd of heads) {
    const radial = Math.max(8, Math.min(radialMax, Math.round(ribs * 2), Math.floor(perHead / (rings * 2))));
    const glob = hd.h <= hd.r * 2.6;
    const prof = (v: number) => (glob ? Math.pow(Math.sin(Math.PI * (0.12 + 0.88 * v)), 0.55) : Math.pow(Math.max(0, 1 - Math.pow(v, 6)), 0.5) * (0.92 + 0.08 * Math.sin(Math.PI * v)));
    gridSurface(solid, radial, rings, (u, v) => {
      const a = u * Math.PI * 2;
      const r = hd.r * (glob ? 1 : 0.5 + 0.5 * Math.min(1, hd.r * 2 / hd.h + 0.5)) * prof(v) * (1 - depth * (0.5 - 0.5 * Math.cos(a * ribs)));
      return v3(hd.c.x + Math.cos(a) * r, hd.c.y + v * hd.h - 0.01, hd.c.z + Math.sin(a) * r);
    }, ribColor(ctx, ribs));
  }
  if (ctx.bloom) {
    const env: Env = { c: v3(0, H / 2, 0), r: v3(R, H / 2, R) };
    const fb = ctx.bucket(ctx.flowerKey, 'flowers');
    for (const hd of heads.slice(0, 4)) {
      const n = hi ? 6 : 4;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + rng.range(-0.3, 0.3);
        const sz = Math.max(0.04, hd.r * 0.45);
        const p = hd.c.clone().add(v3(Math.cos(a) * hd.r * 0.3, hd.h * 0.98, Math.sin(a) * hd.r * 0.3));
        ctx.foliageCard(fb, p, v3(Math.cos(a) * 0.5, 1, Math.sin(a) * 0.5), v3(Math.cos(a), 0, Math.sin(a)), sz, sz, env, false, ctx.flowerCellRect(), ctx.flowerTint(), 0.1);
      }
    }
  }
}

export function buildColumnarCactus(ctx: Ctx) {
  const { rng, hi, def } = ctx;
  const H = ctx.H, R = ctx.R;
  const name = def.botanical;
  const solid = ctx.bucket('solid', 'foliage');
  const tips: V3[] = [];
  const leaf = ctx.leaf ?? rgb('#5a7a4a');
  const spine = rgb(ctx.tr.spine ?? '#d8d0b8');
  const tubeCol = (t: number, a: number): RGB => mix(mul(leaf, 0.75 + 0.25 * (0.5 + 0.5 * Math.cos(a * 12))), spine, 0.15 + (t > 0.9 ? (t - 0.9) * 4 : 0));
  if (/Carnegiea/.test(name)) {
    const rc = Math.min(0.4, Math.max(0.1, 0.025 * H + 0.03));
    const ribs = 16;
    gridSurface(solid, hi ? 32 : 16, hi ? 12 : 7, (u, v) => {
      const a = u * Math.PI * 2;
      let r = rc * (0.88 + 0.12 * Math.sin(Math.PI * Math.min(1, v * 3)));
      if (v > 0.93) r *= Math.sqrt(Math.max(0, 1 - Math.pow((v - 0.93) / 0.07, 2)));
      r *= 1 - 0.1 * (0.5 - 0.5 * Math.cos(a * ribs));
      return v3(Math.cos(a) * r, v * H - 0.02, Math.sin(a) * r);
    }, ribColor(ctx, ribs));
    tips.push(v3(0, H, 0));
    const arms = H >= 5 ? rng.int(1, 4) : 0;
    for (let i = 0; i < arms; i++) {
      const ya = H * rng.range(0.35, 0.6);
      const a = (i / Math.max(1, arms)) * Math.PI * 2 + rng.range(-0.5, 0.5);
      const out = v3(Math.cos(a), 0, Math.sin(a));
      const reach = Math.max(rc * 2, Math.min(R - rc * 0.8, R * rng.range(0.6, 0.95)));
      const top = ya + H * rng.range(0.18, 0.32);
      const pts = [
        out.clone().multiplyScalar(rc * 0.3).setY(ya),
        out.clone().multiplyScalar(reach * 0.75).setY(ya + rc * 0.2),
        out.clone().multiplyScalar(reach).setY(ya + rc * 1.4),
        out.clone().multiplyScalar(reach).setY((ya + top) / 2),
        out.clone().multiplyScalar(reach).setY(top - rc * 0.3),
        out.clone().multiplyScalar(reach).setY(top),
      ];
      const ra = rc * 0.75;
      tube(solid, pts, [ra, ra, ra, ra, ra * 0.85, ra * 0.3], hi ? 24 : 12, tubeCol, { ribs: 12, ribDepth: 0.1, capEnd: true });
      tips.push(pts[5]);
    }
  } else {
    const fence = /Pachycereus/.test(name);
    const n = fence ? rng.int(3, 6) : Math.round((hi ? 10 : 6) * Math.min(1.3, ctx.S / 3 + 0.4));
    const rc = fence ? rng.range(0.07, 0.09) : Math.min(0.12, Math.max(0.07, 0.06 + 0.01 * H));
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + rng.range(-0.3, 0.3);
      const out = v3(Math.cos(a), 0, Math.sin(a));
      const h = H * (i === 0 ? 1 : rng.range(0.5, 0.98));
      const base = out.clone().multiplyScalar(fence ? (R - rc) * (i === 0 ? 0 : rng.range(0.5, 1)) : ctx.S * 0.05);
      const topP = base.clone().addScaledVector(out, fence ? rng.range(0, 0.05) : R * rng.range(0.35, 0.85)).setY(h);
      const pts = fence ? [base.clone().setY(-0.02), base.clone().lerp(topP, 0.5), topP] : bezier(base.clone().setY(-0.02), base.clone().addScaledVector(out, R * 0.35).setY(h * 0.15), topP, hi ? 5 : 3);
      const radii = pts.map((_, k) => (k === pts.length - 1 ? rc * 0.35 : rc));
      tube(solid, pts, radii, fence ? 12 : hi ? 16 : 10, tubeCol, { ribs: fence ? 6 : 12, ribDepth: fence ? 0.25 : 0.12, capEnd: true });
      tips.push(topP);
    }
  }
  if (ctx.bloom) {
    const env: Env = { c: v3(0, H / 2, 0), r: v3(R, H / 2, R) };
    const fb = ctx.bucket(ctx.flowerKey, 'flowers');
    for (const t of tips) {
      for (let i = 0; i < (hi ? 3 : 2); i++) {
        const a = rng.range(0, Math.PI * 2);
        const sz = 0.1;
        ctx.foliageCard(fb, t.clone().add(v3(Math.cos(a) * 0.05, 0.03, Math.sin(a) * 0.05)), v3(Math.cos(a), 1.2, Math.sin(a)), v3(Math.cos(a), 0, Math.sin(a)), sz, sz, env, false, ctx.flowerCellRect(), ctx.flowerTint(), 0.1);
      }
    }
  }
}

export function buildPaddle(ctx: Ctx) {
  const { rng, hi } = ctx;
  const H = ctx.H, R = ctx.R;
  const solid = ctx.bucket('solid', 'foliage');
  const leaf = ctx.leaf ?? rgb('#6a8a4a');
  const spine = rgb(ctx.tr.spine ?? '#d8d0b8');
  const padW = Math.min(0.36, Math.max(0.1, 0.1 * Math.sqrt(ctx.S * H) + 0.08));
  const padH = padW * 1.25, th = padW * 0.17;
  const maxPads = Math.round((hi ? 19 : 10) * Math.min(1, Math.max(0.5, (ctx.S * H) / 3)));
  interface Pad { c: V3; up: V3; side: V3; n: V3; gen: number }
  const pads: Pad[] = [];
  const queue: Pad[] = [];
  const nb = Math.max(2, Math.min(4, Math.round(ctx.S / (padW * 2.2))));
  for (let i = 0; i < nb; i++) {
    const a = rng.range(0, Math.PI * 2);
    const up = v3(rng.normal() * 0.25, 1, rng.normal() * 0.25).normalize();
    const n = v3(Math.cos(a), 0, Math.sin(a)).addScaledVector(up, -0).normalize();
    const side = new THREE.Vector3().crossVectors(up, n).normalize();
    const nn = new THREE.Vector3().crossVectors(side, up).normalize();
    const ba = (i / nb) * Math.PI * 2 + rng.range(-0.4, 0.4);
    const p: Pad = { c: v3(Math.cos(ba) * R * 0.45, padH * 0.38, Math.sin(ba) * R * 0.45), up, side, n: nn, gen: 0 };
    pads.push(p);
    queue.push(p);
  }
  while (queue.length && pads.length < maxPads) {
    const par = queue.shift()!;
    const kids = rng.int(1, 3);
    for (let k = 0; k < kids && pads.length < maxPads; k++) {
      const alpha = rng.range(-1.1, 1.1);
      const attach = par.c.clone().addScaledVector(par.up, Math.cos(alpha) * padH * 0.45).addScaledVector(par.side, Math.sin(alpha) * padW * 0.45);
      const up = par.up.clone().applyAxisAngle(par.n, -alpha * 0.8 + rng.range(-0.3, 0.3)).add(v3(par.c.x, 0, par.c.z).normalize().multiplyScalar(0.35));
      up.y = Math.max(0.15, up.y);
      up.normalize();
      const nn = par.n.clone().applyAxisAngle(up, rng.range(-0.8, 0.8));
      const side = new THREE.Vector3().crossVectors(up, nn).normalize();
      const n = new THREE.Vector3().crossVectors(side, up).normalize();
      const c = attach.clone().addScaledVector(up, padH * 0.45);
      if (c.y + padH * 0.5 > H * 1.05 || Math.hypot(c.x, c.z) + padW * 0.5 > R * 1.05) continue;
      const p: Pad = { c, up, side, n, gen: par.gen + 1 };
      pads.push(p);
      queue.push(p);
    }
  }
  const segs = hi ? 8 : 6, rings = 4;
  for (const p of pads) {
    gridSurface(solid, segs, rings, (u, v) => {
      const t = u * Math.PI * 2, ph = -Math.PI / 2 + Math.PI * v;
      return p.c.clone()
        .addScaledVector(p.side, Math.cos(ph) * Math.cos(t) * padW * 0.5)
        .addScaledVector(p.up, Math.sin(ph) * padH * 0.5)
        .addScaledVector(p.n, Math.cos(ph) * Math.sin(t) * th * 0.5);
    }, (pt, u, v) => {
      const speck = (Math.sin(pt.x * 91 + pt.y * 57) * Math.sin(pt.z * 73 + pt.y * 31)) > 0.6 ? 0.35 : 0;
      return mix(mul(leaf, 0.8 + 0.25 * v), spine, speck);
    });
  }
  const rim = pads.filter((p) => p.gen === Math.max(...pads.map((x) => x.gen)) || p.gen >= 2).map((p) => ({ p: p.c.clone().addScaledVector(p.up, padH * 0.48), n: p.up.clone() }));
  const env: Env = { c: v3(0, H / 2, 0), r: v3(R, H / 2, R) };
  if (ctx.bloom) ctx.addFlowers(rim, Math.round((hi ? 10 : 5) * ctx.tr.flowerDensity), padW * 0.4, env, { cross: false, push: 0.1 });
  if (ctx.fruit) {
    const fb = ctx.bucket('solid', 'foliage');
    for (let i = 0; i < Math.min(rim.length * 2, hi ? 6 : 3); i++) {
      const r = rim[rng.int(0, rim.length - 1)];
      const off = v3(rng.normal(), 0, rng.normal()).multiplyScalar(padW * 0.2);
      blob(fb, r.p.clone().add(off).add(v3(0, 0.02, 0)), v3(0.022, 0.032, 0.022), mul(ctx.fruit, rng.range(0.85, 1.1)), 5, 3);
    }
  }
}
