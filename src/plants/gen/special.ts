// Bamboo and banana-family generators (banana, bird of paradise, canna, elephant ear, philodendron).
import { type Ctx, type Env } from './context';
import { type RGB, type V3, v3, mix, mul, rgb, tube, strip, dirFromAngles } from './geo';
import { cellRect, leafLayout } from './textures';

const UP = v3(0, 1, 0);

export function buildBamboo(ctx: Ctx) {
  const { rng, hi, def } = ctx;
  const H = ctx.H, R = ctx.R;
  const name = def.botanical;
  const big = H > 6;
  const culmR = /Fargesia/.test(name) ? 0.009 : /oldhamii/.test(name) ? 0.045 : /multiplex/.test(name) ? 0.018 : 0.022;
  const arch = /Fargesia/.test(name) ? 0.5 : /oldhamii/.test(name) ? 0.1 : 0.25;
  const running = def.tags?.includes('running');
  const nC = Math.round((big ? 22 : 14) * (hi ? 1 : 0.5));
  const segs = big ? (hi ? 10 : 6) : hi ? 6 : 4;
  const radial = big ? (hi ? 6 : 4) : hi ? 5 : 4;
  const clumpR = R * (running ? 0.6 : 0.35);
  const bark = ctx.bucket(ctx.barkKey('smooth'), 'trunk');
  const leafB = ctx.bucket(ctx.leafKey, 'foliage');
  const env: Env = { c: v3(0, H * 0.6, 0), r: v3(R, H * 0.45, R) };
  const culmCol = ctx.bark;
  const leafLen = Math.min(0.9, Math.max(0.32, H * 0.13)) * Math.sqrt(ctx.tr.leafScale);
  const perCulm = big ? (hi ? 10 : 6) : hi ? 7 : 4;
  for (let i = 0; i < nC; i++) {
    const a = rng.range(0, Math.PI * 2), d = clumpR * Math.sqrt(rng.float());
    const out = v3(Math.cos(a), 0, Math.sin(a));
    const base = out.clone().multiplyScalar(d);
    const h = H * rng.range(0.55, 1) * (1 - 0.3 * (d / Math.max(1e-3, clumpR)));
    const lean = (rng.range(0.05, 0.2) + (d / Math.max(1e-3, clumpR)) * 0.1) * Math.min(1, R / (H * 0.3));
    const pts: V3[] = [];
    for (let k = 0; k <= segs; k++) {
      const t = k / segs;
      const off = lean * h * t + arch * h * t * t * t * 0.45 * Math.min(1, R / (H * 0.25));
      pts.push(base.clone().addScaledVector(out, off).setY(-0.02 + h * t - arch * h * 0.12 * t * t * t));
    }
    const r0 = culmR * rng.range(0.75, 1.15);
    const k0 = rng.range(0.85, 1.1);
    tube(bark, pts, pts.map((_, k) => r0 * (1 - 0.35 * (k / segs)) * (k % 2 === 0 ? 1.06 : 1)), radial, (t, _a): RGB => {
      const node = Math.abs(((t * segs) % 1) - 0.5) < 0.08 ? 0.75 : 1;
      return mul(culmCol, k0 * node * (0.75 + 0.3 * t));
    });
    if (!ctx.leaf) continue;
    for (let j = 0; j < perCulm; j++) {
      const t = rng.range(0.38, 1);
      const f = t * segs, k = Math.min(segs - 1, Math.floor(f));
      const p = pts[k].clone().lerp(pts[k + 1], f - k);
      const dir = dirFromAngles(rng.range(0, Math.PI * 2), rng.range(1.0, 1.7));
      const c = p.clone().addScaledVector(dir, leafLen * 0.45);
      ctx.foliageCard(leafB, c, dir.clone().cross(UP).normalize().add(v3(0, 0.4, 0)), dir.clone().add(v3(0, -0.35, 0)), leafLen, leafLen, env, true, ctx.leafCellRect(), ctx.leafTint());
    }
  }
}

function blade(ctx: Ctx, base: V3, dir: V3, len: number, width: number, droop: number, rect: [number, number, number, number], tint: RGB, fold = 0.15) {
  const b = ctx.bucket(ctx.leafKey, 'foliage');
  const segs = ctx.hi ? 6 : 4;
  const pts = [base.clone()];
  const az = Math.atan2(dir.z, dir.x);
  const e0 = Math.acos(Math.max(-1, Math.min(1, dir.y)));
  for (let i = 1; i <= segs; i++) {
    const t = i / segs;
    pts.push(pts[i - 1].clone().addScaledVector(dirFromAngles(az, Math.min(Math.PI * 0.95, e0 + droop * t * t)), len / segs));
  }
  strip(b, pts, pts.map(() => width / 2), rect, (t) => mul(tint, 0.75 + 0.35 * t), { fold, normalHint: UP });
}

export function buildBanana(ctx: Ctx) {
  const { rng, hi, def } = ctx;
  const s = ctx.sizeScale;
  const H = ctx.H * s, R = ctx.R * (0.5 + 0.5 * s);
  const name = def.botanical;
  const fol = ctx.leaf ?? rgb('#7a6a48');
  const bark = ctx.bucket(ctx.barkKey('smooth'), 'trunk');
  const stemCol = ctx.def.bark ? ctx.bark : mul(fol, 0.7);
  const layout = leafLayout(ctx.tr.leaf);
  const rectFor = () => ctx.leafCellRect();
  const env: Env = { c: v3(0, H * 0.6, 0), r: v3(R, H * 0.45, R) };
  const q = hi ? 1 : 0.6;
  const tint = () => {
    const c = ctx.leafTint();
    return ctx.leaf2 && rng.chance(0.3) ? mix(c, ctx.leaf2, 0.5) : c;
  };
  if (/Musa/.test(name)) {
    const stems = 1 + (rng.chance(0.6) ? 1 : 0) + (rng.chance(0.3) ? 1 : 0);
    for (let i = 0; i < stems; i++) {
      const main = i === 0;
      const a = rng.range(0, Math.PI * 2);
      const base = main ? v3() : v3(Math.cos(a), 0, Math.sin(a)).multiplyScalar(R * 0.25);
      const sh = H * (main ? 0.5 : rng.range(0.2, 0.35));
      const r0 = (0.06 + 0.02 * H) * (main ? 1 : 0.6);
      const top = base.clone().add(v3(rng.range(-0.05, 0.05), sh, rng.range(-0.05, 0.05)));
      tube(bark, [base.clone().setY(-0.02), base.clone().lerp(top, 0.5), top], [r0 * 1.2, r0, r0 * 0.8], hi ? 7 : 5, (t) => mul(stemCol, 0.75 + 0.3 * t));
      if (ctx.dormant) continue;
      const nL = Math.round((main ? 9 : 4) * q);
      const Lb = Math.min(H * 0.5, R * 1.05) * (main ? 1 : 0.7);
      for (let k = 0; k < nL; k++) {
        const frac = (k + 0.5) / nL;
        const d = dirFromAngles(k * 2.39996 + a, 0.15 + 1.1 * frac);
        const pb = top.clone().addScaledVector(d, Lb * 0.12);
        tube(bark, [top, pb], [r0 * 0.35, r0 * 0.25], 3, () => mul(fol, 0.7));
        const old = frac > 0.85 ? mix(tint(), rgb('#8a7a4a'), 0.4) : tint();
        blade(ctx, pb, d, Lb, Lb * 0.38, 0.3 + 1.0 * frac, rectFor(), old);
      }
    }
    return;
  }
  if (/nicolai/.test(name)) {
    const n = rng.int(3, 5);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + rng.range(-0.3, 0.3);
      const base = v3(Math.cos(a), 0, Math.sin(a)).multiplyScalar(R * 0.12);
      const top = base.clone().add(v3(Math.cos(a) * 0.1, H * rng.range(0.5, 0.82) * (i === 0 ? 1.1 : 1), Math.sin(a) * 0.1));
      tube(bark, [base.clone().setY(-0.02), base.clone().lerp(top, 0.5), top], [0.09, 0.075, 0.065], hi ? 6 : 4, (t) => mul(ctx.bark, 0.8 + 0.25 * t));
      const plane = rng.range(0, Math.PI * 2);
      const nL = Math.round(7 * q);
      const kL = Math.min(1, R / (H * 0.45));
      for (let k = 0; k < nL; k++) {
        const ang = -1.2 + (2.4 * k) / Math.max(1, nL - 1);
        const d = dirFromAngles(ang < 0 ? plane + Math.PI : plane, Math.abs(ang) + 0.1);
        const pe = top.clone().addScaledVector(d, H * 0.18 * kL);
        tube(bark, [top, pe], [0.025, 0.018], 3, () => mul(fol, 0.65));
        blade(ctx, pe, d, H * 0.3 * kL, H * 0.1 * kL, 0.4, rectFor(), tint());
      }
      if (ctx.bloom && i < 2) {
        const sz = 0.35;
        ctx.foliageCard(ctx.bucket(ctx.flowerKey, 'flowers'), top.clone().add(v3(0, -0.15, 0)), v3(Math.cos(plane + 1.57), 0, Math.sin(plane + 1.57)), UP, sz, sz, env, false, ctx.flowerCellRect(), ctx.flowerTint(), 0.1);
      }
    }
    return;
  }
  if (/Canna|Heliconia/.test(name)) {
    const n = Math.round((hi ? 6 : 4) * (ctx.dormant ? 0.5 : 1));
    const stemB = ctx.bucket('solid', 'stems');
    for (let i = 0; i < n; i++) {
      const a = rng.range(0, Math.PI * 2);
      const base = v3(Math.cos(a), 0, Math.sin(a)).multiplyScalar(R * 0.25 * Math.sqrt(rng.float()));
      const top = base.clone().add(v3(rng.range(-0.05, 0.05), H * rng.range(0.7, 1), rng.range(-0.05, 0.05)));
      tube(stemB, [base, top], [0.015, 0.01], 4, () => mul(ctx.leaf2 && /Canna/.test(name) ? fol : fol, 0.7));
      if (ctx.dormant) continue;
      for (let k = 0; k < 4; k++) {
        const t = 0.2 + 0.18 * k;
        const p = base.clone().lerp(top, t);
        const d = dirFromAngles(a + k * 2.4, rng.range(0.4, 0.75));
        blade(ctx, p, d, H * 0.32, H * 0.11, 0.5, cellRect(layout, 1), tint(), 0.1);
      }
      if (ctx.bloom) {
        const fh = /Heliconia/.test(name) ? 0.3 : 0.14;
        const k = ctx.tr.flower;
        ctx.foliageCard(ctx.bucket(ctx.flowerKey, 'flowers'), top.clone().add(v3(0, fh * 0.3, 0)), v3(Math.cos(a), 0, Math.sin(a)), UP, k === 'spike' ? fh / 3 : fh, fh, env, true, ctx.flowerCellRect(), ctx.flowerTint(), 0.1);
      }
    }
    return;
  }
  // Stemless rosettes of big leaves on petioles: bird of paradise, elephant ear, philodendron.
  const bird = /reginae/.test(name);
  const paddle = ctx.tr.leaf === 'banana';
  const nL = Math.round((bird ? 18 : /Colocasia/.test(name) ? 9 : 16) * q * (ctx.dormant ? 0.4 : 1));
  const stemB = ctx.bucket('solid', 'stems');
  const petCol = mul(fol, 0.75);
  for (let k = 0; k < nL; k++) {
    const frac = (k + 0.5) / nL;
    const a = k * 2.39996 + rng.range(-0.2, 0.2);
    const out = v3(Math.cos(a), 0, Math.sin(a));
    const colo = /Colocasia/.test(name);
    const d = dirFromAngles(a, bird ? 0.15 + 0.5 * frac : colo ? 0.15 + 0.55 * frac : 0.35 + 0.75 * frac);
    const pl = (bird ? Math.min(H * 0.6, R * 0.9) : H * 0.6) * rng.range(0.8, 1.05);
    const mid = d.clone().multiplyScalar(pl * 0.55).add(v3(0, pl * 0.1, 0));
    const tip = d.clone().multiplyScalar(pl);
    tube(stemB, [v3(out.x * 0.03, 0, out.z * 0.03), mid, tip], [0.012, 0.01, 0.008], 3, () => petCol);
    if (paddle) blade(ctx, tip, d.clone().add(v3(0, 0.3, 0)).normalize(), H * 0.38, H * 0.13, 0.25, rectFor(), tint(), 0.1);
    else {
      const sz = H * (/Colocasia/.test(name) ? 0.48 : 0.55) * rng.range(0.85, 1.1);
      const facing = out.clone().add(v3(0, 1.2, 0)).normalize();
      ctx.foliageCard(ctx.bucket(ctx.leafKey, 'foliage'), tip.clone().addScaledVector(out, sz * 0.35).add(v3(0, -sz * 0.12, 0)), facing, out.clone().add(v3(0, -0.4, 0)), sz * 0.85, sz, env, false, rectFor(), tint(), 0.4);
    }
  }
  if (bird && ctx.bloom) {
    const fb = ctx.bucket(ctx.flowerKey, 'flowers');
    for (let i = 0; i < (hi ? 5 : 3); i++) {
      const a = rng.range(0, Math.PI * 2);
      const top = v3(Math.cos(a) * R * 0.3, H * rng.range(0.7, 0.9), Math.sin(a) * R * 0.3);
      tube(stemB, [v3(0, 0, 0), top], [0.01, 0.008], 3, () => petCol);
      const sz = 0.22;
      ctx.foliageCard(fb, top.clone().add(v3(0, sz * 0.25, 0)), v3(-Math.sin(a), 0, Math.cos(a)), UP, sz, sz, env, false, ctx.flowerCellRect(), ctx.flowerTint(), 0.1);
    }
  }
}
