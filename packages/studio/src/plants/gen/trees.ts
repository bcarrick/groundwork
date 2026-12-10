// Tree generators: broadleaf forms (round, oval, columnar, weeping, vase, spreading, multi-stem),
// conifers (pyramidal, columnar, pine) and palms (fan, feather).
import * as THREE from 'three';
import { ValueNoise2D } from '../../lib/noise';
import type { PlantForm } from '../types';
import { type Ctx, type Env, envDist } from './context';
import { type RGB, type V3, v3, mix, mul, rgb, tube, bezier, gridSurface, strip, dirFromAngles, randDir, blob } from './geo';
import { cellRect, leafLayout } from './textures';

const UP = v3(0, 1, 0);

/** Distance along ray (from inside) to the envelope surface. */
function rayEnv(env: Env, o: V3, d: V3): number {
  const ox = (o.x - env.c.x) / env.r.x, oy = (o.y - env.c.y) / env.r.y, oz = (o.z - env.c.z) / env.r.z;
  const dx = d.x / env.r.x, dy = d.y / env.r.y, dz = d.z / env.r.z;
  const a = dx * dx + dy * dy + dz * dz, b = 2 * (ox * dx + oy * dy + oz * dz), c = ox * ox + oy * oy + oz * oz - 1;
  const disc = b * b - 4 * a * c;
  if (disc < 0) return 0.3 * Math.max(env.r.x, env.r.y);
  return Math.max(0.05, (-b + Math.sqrt(disc)) / (2 * a));
}

function lerpPath(pts: V3[], t: number): V3 {
  const f = Math.max(0, Math.min(1, t)) * (pts.length - 1);
  const i = Math.min(pts.length - 2, Math.floor(f));
  return pts[i].clone().lerp(pts[i + 1], f - i);
}

function barkColor(ctx: Ctx, base: RGB): (t: number, a: number) => RGB {
  const k = ctx.rng.range(0.9, 1.1);
  return (t) => mul(base, k * (0.8 + 0.25 * t));
}

interface Preset {
  base: [number, number];
  scaffold: [number, number];
  angle: [number, number];
  leader: number;
  rise: number;
  trunks: [number, number];
}
const PRESETS: Partial<Record<PlantForm, Preset>> = {
  'round-tree': { base: [0.28, 0.36], scaffold: [5, 7], angle: [40, 60], leader: 0.55, rise: 0.15, trunks: [1, 1] },
  'oval-tree': { base: [0.22, 0.3], scaffold: [6, 8], angle: [25, 42], leader: 0.75, rise: 0.12, trunks: [1, 1] },
  'columnar-tree': { base: [0.1, 0.18], scaffold: [8, 10], angle: [10, 22], leader: 0.92, rise: 0.08, trunks: [1, 1] },
  'vase-tree': { base: [0.24, 0.32], scaffold: [4, 6], angle: [22, 38], leader: 0.05, rise: 0.12, trunks: [1, 1] },
  'spreading-tree': { base: [0.22, 0.3], scaffold: [5, 7], angle: [55, 76], leader: 0.35, rise: 0.22, trunks: [1, 1] },
  'multi-stem-tree': { base: [0.22, 0.32], scaffold: [3, 4], angle: [28, 50], leader: 0.45, rise: 0.12, trunks: [3, 5] },
};

export function buildBroadleaf(ctx: Ctx) {
  if (ctx.def.form === 'weeping-tree') return buildWeeping(ctx);
  const { rng, H, R, hi, def } = ctx;
  const P = PRESETS[def.form] ?? PRESETS['round-tree']!;
  const small = H < 4;
  const crownBase = H * rng.range(P.base[0], P.base[1]) * (small ? 0.7 : 1);
  const env: Env = { c: v3(0, (crownBase + H) / 2, 0), r: v3(R, Math.max(0.2, (H - crownBase) / 2), R) };
  if (def.form === 'vase-tree') env.c.y += env.r.y * 0.08;
  const bark = ctx.bucket(ctx.barkKey(), 'trunk');
  const bcol = barkColor(ctx, ctx.bark);
  const nTrunks = rng.int(P.trunks[0], P.trunks[1]);
  const rt = Math.min(0.8, Math.max(0.025, 0.012 * H + 0.006 * ctx.S)) * (nTrunks > 1 ? 0.6 : 1);
  const winter = ctx.leaf === null;
  const radT = hi ? 9 : 6, radB = hi ? 6 : 4, radS = hi ? 4 : 3;
  const anchors: { c: V3; r: number }[] = [];
  const clumpR = Math.max(env.r.x, env.r.y) * (def.form === 'columnar-tree' ? 0.42 : 0.36);
  const lean = randDir(() => rng.float()).setY(0).normalize().multiplyScalar(rng.range(0, 0.05));
  for (let ti = 0; ti < nTrunks; ti++) {
    const az0 = (ti / nTrunks) * Math.PI * 2 + rng.range(-0.4, 0.4);
    const out = v3(Math.cos(az0), 0, Math.sin(az0));
    const base = nTrunks > 1 ? out.clone().multiplyScalar(Math.min(0.25, R * 0.06)) : v3();
    const tilt = nTrunks > 1 ? out.clone().multiplyScalar(rng.range(0.15, 0.4)) : lean;
    const topY = crownBase + (H - crownBase) * Math.max(0.05, P.leader) * (nTrunks > 1 ? rng.range(0.8, 1.05) : 1);
    const nPts = hi ? 6 : 4;
    const path: V3[] = [];
    for (let i = 0; i < nPts; i++) {
      const t = i / (nPts - 1);
      const y = -0.05 + (topY + 0.05) * t;
      const wob = t > 0 && t < 1 ? 0.04 * rt * 4 * rng.normal() : 0;
      path.push(v3(base.x + tilt.x * y + wob, y, base.z + tilt.z * y + wob * 0.7));
    }
    const radii = path.map((_, i) => rt * (1 - 0.55 * (i / (nPts - 1))));
    tube(bark, path, radii, radT, bcol, { flare: nTrunks > 1 ? 0.25 : 0.5 });
    const ns = rng.int(P.scaffold[0], P.scaffold[1]);
    for (let k = 0; k < ns; k++) {
      const yA = crownBase * 0.95 + (topY - crownBase * 0.95) * (def.form === 'vase-tree' ? rng.range(0.85, 1) : 0.08 + 0.85 * (k / Math.max(1, ns - 1)));
      const tA = Math.min(1, Math.max(0, (yA + 0.05) / (topY + 0.05)));
      const start = lerpPath(path, tA);
      const az = k * 2.39996 + az0 + rng.range(-0.35, 0.35);
      let d = dirFromAngles(az, THREE.MathUtils.degToRad(rng.range(P.angle[0], P.angle[1])));
      if (nTrunks > 1) d = d.add(out.clone().multiplyScalar(0.5)).normalize();
      const L = rayEnv(env, start, d) * rng.range(0.68, 0.88);
      const rise = UP.clone().multiplyScalar(L * P.rise);
      const wav = def.form === 'spreading-tree' ? UP.clone().multiplyScalar(L * 0.1 * rng.normal()) : v3();
      const sPath = bezier(start, start.clone().addScaledVector(d, L * 0.5).add(wav), start.clone().addScaledVector(d, L).add(rise), hi ? 4 : 3);
      const r0 = radii[Math.min(radii.length - 1, Math.round(tA * (radii.length - 1)))] * rng.range(0.5, 0.65);
      tube(bark, sPath, sPath.map((_, i) => r0 * (1 - 0.72 * (i / (sPath.length - 1)))), radB, bcol);
      anchors.push({ c: sPath[sPath.length - 1], r: clumpR * rng.range(0.8, 1.1) });
      const n2 = rng.int(2, 3);
      for (let j = 0; j < n2; j++) {
        const t2 = rng.range(0.4, 0.85);
        const q = lerpPath(sPath, t2);
        const d2 = d.clone().add(randDir(() => rng.float()).multiplyScalar(0.8)).add(v3(q.x - env.c.x, 0, q.z - env.c.z).normalize().multiplyScalar(0.3)).add(v3(0, 0.25, 0)).normalize();
        const L2 = Math.min(rayEnv(env, q, d2) * rng.range(0.5, 0.8), L * 0.7);
        const e2 = q.clone().addScaledVector(d2, L2);
        const p2 = bezier(q, q.clone().addScaledVector(d2, L2 * 0.5).add(v3(0, L2 * 0.08, 0)), e2, 2);
        const r2 = r0 * 0.5 * (1 - t2 * 0.5);
        tube(bark, p2, [r2, r2 * 0.6, r2 * 0.25], radS, bcol);
        anchors.push({ c: e2, r: clumpR * rng.range(0.7, 1) });
        if (rng.chance(0.3)) anchors.push({ c: p2[1], r: clumpR * 0.7 });
        if (winter) {
          for (let w = 0; w < 3; w++) {
            const d3 = d2.clone().add(randDir(() => rng.float()).multiplyScalar(0.9)).add(v3(0, 0.3, 0)).normalize();
            const L3 = L2 * rng.range(0.35, 0.6);
            const o = lerpPath(p2, rng.range(0.5, 1));
            tube(bark, [o, o.clone().addScaledVector(d3, L3)], [r2 * 0.35, r2 * 0.08], 3, bcol);
          }
        }
      }
    }
    if (P.leader > 0.3) anchors.push({ c: path[path.length - 1].clone().add(v3(0, clumpR * 0.4, 0)), r: clumpR });
  }
  const area = Math.PI * 4 * ((env.r.x + env.r.y + env.r.z) / 3) ** 2;
  const N0 = Math.round(Math.min(460, Math.max(200, 150 + 12 * (env.r.x * 2 + env.r.y))) * ctx.q);
  let shell: { p: V3; n: V3 }[] = [];
  if (ctx.leaf) shell = ctx.fillClumps(anchors, env, Math.round(N0 * ctx.leafDensity), { cover: 2.4 * ctx.leafDensity });
  else shell = anchors.map((a) => ({ p: a.c.clone(), n: a.c.clone().sub(env.c).normalize() }));
  if (ctx.bloom) {
    const w = Math.sqrt((2.4 * area) / N0);
    const early = ctx.leafDensity < 0.5;
    const dens = ctx.tr.flowerDensity;
    const pts = shell.length > 10 ? shell : anchorShell(ctx, anchors, env);
    const size = w * (ctx.tr.flower === 'blossom' || ctx.tr.flower === 'cluster' ? 0.75 : 0.45) * ctx.tr.flowerScale;
    ctx.addFlowers(pts, Math.round(N0 * (early ? 0.7 : 0.28) * dens * (ctx.tr.flower === 'trumpet' ? 0.5 : 1)), size, env);
  }
  ctx.addFruit(shell.length ? shell : anchorShell(ctx, anchors, env), Math.round(Math.min(45, Math.max(12, R * 8)) * ctx.q));
}

function anchorShell(ctx: Ctx, anchors: { c: V3; r: number }[], env: Env) {
  const out: { p: V3; n: V3 }[] = [];
  for (const a of anchors)
    for (let i = 0; i < 6; i++) {
      const d = randDir(() => ctx.rng.float());
      const p = a.c.clone().addScaledVector(d, a.r * 0.9);
      if (envDist(env, p) > 0.7) out.push({ p, n: d });
    }
  return out;
}

function buildWeeping(ctx: Ctx) {
  const { rng, H, R, hi } = ctx;
  const small = H < 4;
  const trunkTop = H * (small ? rng.range(0.28, 0.4) : rng.range(0.42, 0.55));
  const env: Env = { c: v3(0, H * 0.55, 0), r: v3(R, H * 0.47, R) };
  const bark = ctx.bucket(ctx.barkKey(), 'trunk');
  const bcol = barkColor(ctx, ctx.bark);
  const rt = Math.min(0.6, Math.max(0.03, 0.013 * H + 0.006 * ctx.S));
  const tilt = rng.range(-0.05, 0.05);
  const path = [v3(0, -0.05, 0), v3(tilt * trunkTop * 0.5, trunkTop * 0.5, 0), v3(tilt * trunkTop, trunkTop, 0.02)];
  tube(bark, path, [rt, rt * 0.8, rt * 0.6], hi ? 8 : 6, bcol, { flare: 0.4 });
  const ns = rng.int(5, 7);
  const strands: V3[][] = [];
  for (let k = 0; k < ns; k++) {
    const az = k * 2.39996 + rng.range(-0.3, 0.3);
    const dirH = v3(Math.cos(az), 0, Math.sin(az));
    const s = path[2].clone();
    const peak = v3(dirH.x * R * 0.45, H * rng.range(0.82, 0.92), dirH.z * R * 0.45);
    const end = v3(dirH.x * R * rng.range(0.8, 0.95), H * rng.range(0.35, 0.6), dirH.z * R * rng.range(0.8, 0.95));
    const sp = bezier(s, peak, end, hi ? 5 : 3);
    tube(bark, sp, sp.map((_, i) => rt * 0.45 * (1 - 0.75 * (i / (sp.length - 1)))), hi ? 5 : 4, bcol);
    const nst = hi ? 5 : 3;
    for (let j = 0; j < nst; j++) {
      const q = lerpPath(sp, rng.range(0.25, 1));
      const outward = v3(q.x, 0, q.z).normalize();
      const bottom = Math.max(0.08, H * rng.range(small ? 0.02 : 0.06, 0.3));
      const e = q.clone().addScaledVector(outward, R * rng.range(0.05, 0.2));
      e.y = bottom;
      const st = bezier(q, q.clone().addScaledVector(outward, R * 0.15).add(v3(0, H * 0.05, 0)), e, 3);
      strands.push(st);
      if (ctx.leaf === null) tube(bark, st, [rt * 0.12, rt * 0.08, rt * 0.05, rt * 0.02], 3, bcol);
    }
  }
  const b = ctx.bucket(ctx.leafKey, 'foliage');
  let shell: { p: V3; n: V3 }[] = [];
  if (ctx.leaf) {
    const N = Math.round(Math.min(440, 160 + 14 * (R * 2 + H * 0.5)) * ctx.q * ctx.leafDensity);
    const perStrand = Math.max(2, Math.round((N * 0.7) / strands.length));
    const totalLen = H * 0.5;
    const w = Math.sqrt((2.6 * Math.PI * 4 * ((R * 2 + H * 0.47) / 3) ** 2) / Math.max(40, N)) * Math.sqrt(ctx.tr.leafScale);
    for (const st of strands) {
      for (let i = 0; i < perStrand; i++) {
        const p = lerpPath(st, rng.range(0.1, 1)).add(randDir(() => rng.float()).multiplyScalar(w * 0.25));
        const out = v3(p.x, 0, p.z).normalize().add(v3(rng.normal() * 0.3, 0, rng.normal() * 0.3)).normalize();
        ctx.foliageCard(b, p, out, v3(0, -1, 0), w * 0.8, w * 1.5, env, true, ctx.leafCellRect(), ctx.leafTint());
        shell.push({ p, n: out });
      }
    }
    const domeN = Math.round(N * 0.3);
    const cr = Math.min(R * 0.5, H * 0.22);
    const clumps = [{ c: v3(0, H * 0.78 - cr * 0.3, 0), r: cr }, { c: v3(R * 0.3, H * 0.72 - cr * 0.3, 0), r: cr * 0.85 }, { c: v3(-R * 0.3, H * 0.72 - cr * 0.3, R * 0.2), r: cr * 0.85 }];
    shell = shell.concat(ctx.fillClumps(clumps, env, domeN, { upBias: -0.2 }));
    void totalLen;
  } else shell = strands.map((s) => ({ p: s[s.length - 1], n: v3(s[3].x, 0, s[3].z).normalize() }));
  if (ctx.bloom) ctx.addFlowers(shell, Math.round(140 * ctx.q * ctx.tr.flowerDensity), Math.max(0.2, R * 0.18), env);
  ctx.addFruit(shell, Math.round(20 * ctx.q));
}

// ------------------------------------------------------------------ conifers

export function buildPyramidal(ctx: Ctx) {
  const { rng, H, R, hi } = ctx;
  const yb = H * rng.range(0.03, 0.1);
  const env: Env = { c: v3(0, H * 0.4, 0), r: v3(R, H * 0.58, R) };
  const bark = ctx.bucket(ctx.barkKey(), 'trunk');
  const bcol = barkColor(ctx, ctx.bark);
  const rt = Math.min(0.7, Math.max(0.025, 0.01 * H + 0.012 * ctx.S));
  const lean = v3(rng.range(-0.02, 0.02), 0, rng.range(-0.02, 0.02));
  const trunkPts = [0, 0.3, 0.65, 0.97].map((t) => v3(lean.x * H * t, -0.05 + (H * 0.97 + 0.05) * t, lean.z * H * t));
  tube(bark, trunkPts, [rt, rt * 0.7, rt * 0.35, rt * 0.08], hi ? 8 : 5, bcol, { flare: 0.3 });
  const nW = Math.round(Math.min(15, Math.max(6, H / (0.4 + 0.03 * H))) * (hi ? 1 : 0.65));
  const nb = hi ? 6 : 4;
  const leafy = ctx.leaf !== null;
  const b = ctx.bucket(ctx.leafKey, 'foliage');
  const shell: { p: V3; n: V3 }[] = [];
  const profile = (h: number) => R * Math.pow(Math.max(0, 1 - h), 0.92);
  for (let i = 0; i < nW; i++) {
    const h = Math.pow(i / nW, 0.95);
    const y = yb + (H * 0.94 - yb) * h;
    const L0 = profile(h);
    for (let j = 0; j < nb; j++) {
      const az = (j / nb) * Math.PI * 2 + i * 0.7 + rng.range(-0.25, 0.25);
      const droop = rng.range(0.05, 0.3) * (1 - h);
      const dir = v3(Math.cos(az) * Math.cos(droop), -Math.sin(droop), Math.sin(az) * Math.cos(droop));
      const L = L0 * rng.range(0.72, 0.88);
      const start = v3(lean.x * y, y, lean.z * y);
      const end = start.clone().addScaledVector(dir, L).add(v3(0, L * 0.08, 0));
      if (!leafy || h < 0.5) tube(bark, [start, start.clone().lerp(end, 0.55).add(v3(0, -L * 0.04, 0)), end], [rt * 0.25 * (1 - h) + 0.008, rt * 0.12 + 0.005, 0.004], 3, bcol);
      if (!leafy) continue;
      const side = v3(-dir.z, 0, dir.x).normalize();
      const nc = hi ? 3 : 2;
      for (let c = 0; c < nc; c++) {
        const t = nc === 3 ? [0.38, 0.68, 0.95][c] : [0.5, 0.9][c];
        const p = start.clone().lerp(end, t);
        const w = Math.max(0.12, L * 0.85 * (1.15 - 0.35 * t));
        p.y = Math.max(p.y, w * 0.4);
        const tint = ctx.leafTint();
        const rect = ctx.leafCellRect();
        for (const s of [-1, 1]) {
          const f = UP.clone().multiplyScalar(0.6).addScaledVector(side, 0.8 * s).normalize();
          ctx.foliageCard(b, p, f, dir, w, w * 1.05, env, false, rect, tint);
        }
        if (t > 0.8) shell.push({ p, n: dir.clone().add(v3(0, 0.3, 0)).normalize() });
      }
    }
  }
  if (leafy) {
    // spire and dark core so the cone reads solid
    const spireW = Math.max(0.15, R * 0.35);
    for (let k = 0; k < 3; k++) {
      const p = v3(lean.x * H, H - spireW * (0.55 + k * 0.75), lean.z * H);
      ctx.foliageCard(b, p, v3(Math.cos(k * 2.1), 0, Math.sin(k * 2.1)), UP, spireW * (0.8 + k * 0.3), spireW * 1.2, env, true, ctx.leafCellRect(), ctx.leafTint());
    }
    const core = mul(ctx.leaf!, 0.35);
    gridSurface(bark, hi ? 8 : 6, 3, (u, v) => {
      const y = yb + (H * 0.85 - yb) * v;
      const r = profile((y - yb) / (H - yb)) * 0.62;
      return v3(Math.cos(u * Math.PI * 2) * r + lean.x * y, y, Math.sin(u * Math.PI * 2) * r + lean.z * y);
    }, () => core);
  }
  if (ctx.bloom) ctx.addFlowers(shell, Math.round(60 * ctx.q), Math.max(0.1, R * 0.15), env);
  ctx.addFruit(shell, Math.round(Math.min(40, 10 + R * 6) * ctx.q));
}

export function buildColumnar(ctx: Ctx) {
  const { rng, H, R, hi } = ctx;
  const noise = new ValueNoise2D((ctx.opts.seed ^ 0x5bd1) >>> 0);
  const twisted = /Torulosa/.test(ctx.def.botanical);
  const amp = twisted ? 0.45 : 0.18;
  const y0 = H * 0.03;
  const prof = (h: number) => Math.pow(Math.max(0, 1 - Math.pow(h, 2.4)), 0.55) * (0.78 + 0.22 * Math.min(1, h / 0.12));
  const surf = (u: number, v: number) => {
    const n = noise.fbm(u * 5, v * Math.max(2, H * 1.2), 3, 5);
    const r = R * prof(v) * (1 + amp * (n - 0.5) * 2);
    const y = y0 + (H - y0) * v;
    return v3(Math.cos(u * Math.PI * 2) * r, y, Math.sin(u * Math.PI * 2) * r);
  };
  const env: Env = { c: v3(0, H * 0.5, 0), r: v3(R, H * 0.5, R) };
  const bark = ctx.bucket(ctx.barkKey(), 'trunk');
  tube(bark, [v3(0, -0.05, 0), v3(0, y0 + 0.2, 0)], [R * 0.13, R * 0.1], 6, barkColor(ctx, ctx.bark));
  if (!ctx.leaf) return;
  const leaf = ctx.leaf;
  const shell = ctx.bucket('shell:' + ctx.tr.shell, 'foliage');
  const tile = 0.35;
  gridSurface(shell, hi ? 16 : 10, hi ? 14 : 8, surf, (p, u, v) => {
    const n = noise.noise(u * 9, v * H * 2);
    const base = mul(leaf, (0.62 + 0.45 * n) * (0.75 + 0.3 * v));
    return base;
  }, [Math.max(2, Math.round((2 * Math.PI * R) / tile)), Math.max(2, Math.round(H / tile))]);
  const b = ctx.bucket(ctx.leafKey, 'foliage2');
  const N = Math.round((hi ? 90 : 40) * Math.min(1.3, Math.max(0.5, H / 4)));
  const w = Math.min(R * 0.55, 1.2, Math.max(0.08, Math.sqrt((2 * Math.PI * R * H * 0.9) / N) * 0.9));
  const pts: { p: V3; n: V3 }[] = [];
  for (let i = 0; i < N; i++) {
    const u = rng.float(), v = Math.pow(rng.float(), 0.85) * 0.97;
    const p = surf(u, v).multiply(v3(0.97, 1, 0.97));
    const n = v3(Math.cos(u * Math.PI * 2), 0.3, Math.sin(u * Math.PI * 2)).normalize();
    ctx.foliageCard(b, p, n.clone().add(randDir(() => rng.float()).multiplyScalar(0.4)), UP.clone().addScaledVector(n, 0.4), w, w * 1.15, env, true, ctx.leafCellRect(), ctx.leafTint(), 0.5);
    pts.push({ p, n });
  }
  if (ctx.bloom) ctx.addFlowers(pts, Math.round(30 * ctx.q), Math.max(0.08, R * 0.25), env);
  ctx.addFruit(pts, Math.round(16 * ctx.q));
}

export function buildPine(ctx: Ctx) {
  const { rng, H, R, hi } = ctx;
  const umbrella = ctx.S >= 0.75 * H;
  const crownBase = H * (umbrella ? 0.55 : rng.range(0.28, 0.42)) * (H < 3 ? 0.4 : 1);
  const env: Env = { c: v3(0, (crownBase + H) / 2, 0), r: v3(R, (H - crownBase) / 2 + 0.3, R) };
  const bark = ctx.bucket(ctx.barkKey(), 'trunk');
  const bcol = barkColor(ctx, ctx.bark);
  const rt = Math.min(0.8, Math.max(0.03, 0.012 * H + 0.01 * ctx.S));
  const lean = v3(rng.range(-0.05, 0.05), 0, rng.range(-0.05, 0.05));
  const top = H * 0.93;
  const trunk = [0, 0.25, 0.5, 0.75, 1].map((t) => v3(lean.x * top * t + (t > 0 ? rng.normal() * rt * 0.4 : 0), -0.05 + (top + 0.05) * t, lean.z * top * t));
  tube(bark, trunk, [rt, rt * 0.8, rt * 0.6, rt * 0.35, rt * 0.1], hi ? 8 : 6, bcol, { flare: 0.35 });
  const nb = hi ? 12 : 8;
  const tuftR = Math.min(2.8, Math.max(0.25, R * 0.3));
  const tufts: V3[] = [];
  for (let k = 0; k < nb; k++) {
    const h = umbrella ? 0.55 + 0.45 * (k / nb) : k / nb;
    const y = crownBase + (top - crownBase) * (umbrella ? rng.range(0.7, 1) : h);
    const prof = umbrella ? R * rng.range(0.55, 0.95) : R * (0.5 + 0.5 * Math.sin(Math.PI * Math.min(1, 0.25 + h * 0.85))) * (1 - 0.6 * h);
    const az = k * 2.39996 + rng.range(-0.4, 0.4);
    const elev = THREE.MathUtils.degToRad(umbrella ? rng.range(20, 45) : rng.range(-12, 25));
    const dir = v3(Math.cos(az) * Math.cos(elev), Math.sin(elev), Math.sin(az) * Math.cos(elev));
    const start = lerpPath(trunk, (y + 0.05) / (top + 0.05));
    const L = Math.max(tuftR, prof - tuftR * 0.5) * rng.range(0.8, 1);
    const end = start.clone().addScaledVector(dir, L).add(v3(0, L * 0.12, 0));
    const bp = bezier(start, start.clone().addScaledVector(dir, L * 0.5).add(v3(0, rng.normal() * L * 0.06, 0)), end, hi ? 3 : 2);
    tube(bark, bp, bp.map((_, i) => rt * 0.35 * (1 - 0.8 * (i / (bp.length - 1)))), hi ? 5 : 4, bcol);
    tufts.push(end);
    const subs = rng.int(1, 2);
    for (let s = 0; s < subs; s++) {
      const q = lerpPath(bp, rng.range(0.55, 0.85));
      const d2 = dir.clone().add(v3(rng.normal() * 0.7, 0.25, rng.normal() * 0.7)).normalize();
      const e2 = q.clone().addScaledVector(d2, L * rng.range(0.25, 0.4));
      tube(bark, [q, e2], [rt * 0.12, rt * 0.04], 3, bcol);
      tufts.push(e2);
    }
  }
  tufts.push(trunk[trunk.length - 1].clone().add(v3(0, tuftR * 0.3, 0)));
  if (!ctx.leaf) return;
  const b = ctx.bucket(ctx.leafKey, 'foliage');
  const per = hi ? 7 : 4;
  const pts: { p: V3; n: V3 }[] = [];
  for (const t of tufts) {
    for (let i = 0; i < per; i++) {
      const d = randDir(() => rng.float());
      d.y *= 0.55;
      const p = t.clone().addScaledVector(d, tuftR * rng.range(0.2, 0.9));
      const f = d.clone().add(v3(0, 0.7, 0)).normalize();
      ctx.foliageCard(b, p, f, d.clone().add(v3(0, 0.5, 0)), tuftR * 1.2, tuftR * 1.2, env, true, ctx.leafCellRect(), ctx.leafTint());
      pts.push({ p, n: d.normalize() });
    }
  }
  ctx.addFruit(pts, Math.round(10 * ctx.q));
}

// ------------------------------------------------------------------ palms

function fanBlade(ctx: Ctx, b: ReturnType<Ctx['bucket']>, hast: V3, fwd: V3, R: number, droop: number, tint: RGB, rect: [number, number, number, number]) {
  const x = fwd.clone().normalize();
  let side = new THREE.Vector3().crossVectors(x, UP);
  if (side.lengthSq() < 1e-6) side = v3(1, 0, 0);
  side.normalize();
  const nrm = new THREE.Vector3().crossVectors(side, x).normalize();
  if (nrm.y < 0) nrm.negate();
  const segA = ctx.hi ? 12 : 8, rings = ctx.hi ? 3 : 2;
  const start = b.vcount;
  for (let ri = 0; ri <= rings; ri++) {
    const r = 0.06 + (0.94 * ri) / rings;
    for (let ai = 0; ai <= segA; ai++) {
      const th = THREE.MathUtils.degToRad(-95 + (190 * ai) / segA);
      const tA = THREE.MathUtils.degToRad(170 - (160 * ai) / segA);
      const pleat = (ai % 2 ? 1 : -1) * R * 0.03 * r;
      const p = hast.clone()
        .addScaledVector(x, Math.cos(th) * R * r)
        .addScaledVector(side, Math.sin(th) * R * r)
        .addScaledVector(nrm, pleat + R * 0.1 * r)
        .addScaledVector(UP, -droop * R * r * r);
      const cu = 0.5 + 0.46 * r * Math.cos(tA), cv = 0.97 - 0.92 * r * Math.sin(tA);
      const n = nrm.clone().addScaledVector(x, 0.25 * r).normalize();
      b.vert(p, n, rect[0] + cu * (rect[2] - rect[0]), rect[1] + cv * (rect[3] - rect[1]), mul(tint, 0.8 + 0.25 * r));
    }
  }
  const row = segA + 1;
  for (let ri = 0; ri < rings; ri++)
    for (let ai = 0; ai < segA; ai++) {
      const a = start + ri * row + ai;
      b.quad(a, a + 1, a + row + 1, a + row);
    }
}

export function buildPalm(ctx: Ctx) {
  const { rng, H, R, hi, def, tr } = ctx;
  const fan = def.form === 'fan-palm';
  const pt = tr.palm ?? { trunkR: 0.2, fronds: 16, droop: 0.5, trunks: 1 };
  const nT = pt.trunks < 0 ? rng.int(1, -pt.trunks) : Math.max(1, pt.trunks);
  const bark = ctx.bucket(ctx.barkKey(), 'trunk');
  const leafB = ctx.bucket(ctx.leafKey, 'foliage');
  const fol = ctx.leaf ?? rgb('#8a7a50');
  const env: Env = { c: v3(0, H * 0.8, 0), r: v3(R, H * 0.3, R) };
  const layout = leafLayout(tr.leaf);
  const shell: { p: V3; n: V3 }[] = [];
  for (let ti = 0; ti < nT; ti++) {
    const Ht = ti === 0 ? H : H * rng.range(0.45, 0.9);
    const crownR = R / (nT > 1 ? 1.25 : 1);
    const Lf = crownR * (fan ? 0.95 : 1.12);
    const trunkTop = Ht < 2.5 ? Ht * 0.25 : Math.max(Ht * 0.3, Ht - Lf * (fan ? 0.55 : 0.32 + 0.35 * (1 - pt.droop)));
    const az = rng.range(0, Math.PI * 2);
    const out = v3(Math.cos(az), 0, Math.sin(az));
    const base = nT > 1 ? out.clone().multiplyScalar(R * rng.range(0.04, 0.15)) : v3();
    const leanK = (nT > 1 ? rng.range(0.08, 0.25) : rng.range(0, 0.04)) + (pt.curve ?? 0.03) * rng.range(0.5, 1.2);
    const n = hi ? 8 : 5;
    const path: V3[] = [];
    for (let i = 0; i < n; i++) {
      const t = i / (n - 1);
      const y = -0.05 + (trunkTop + 0.05) * t;
      const off = leanK * trunkTop * (0.6 * t + 0.4 * t * t);
      path.push(base.clone().addScaledVector(out, off).setY(y));
    }
    const r0 = pt.trunkR * (nT > 1 ? 0.75 : 1) * Math.min(1, Math.max(0.35, trunkTop / 3 + 0.3));
    const radii = path.map((_, i) => {
      const t = i / (n - 1);
      let r = r0 * (1 + 0.35 * Math.max(0, 1 - t * 8)) * (1 - 0.12 * t);
      if (pt.swollen) r *= 1 + 0.22 * Math.sin(Math.PI * Math.min(1, t * 1.3));
      if (pt.crownshaft && t > 0.82) r *= 1.08;
      return r;
    });
    const cs = pt.crownshaft ? rgb(pt.crownshaft) : null;
    tube(bark, path, radii, hi ? 10 : 6, (t) => (cs && t > 0.8 ? cs : mul(ctx.bark, 0.85 + 0.2 * t)), { uRepeat: 2 });
    const top = path[path.length - 1];
    const nF = Math.max(5, Math.round((pt.fronds / Math.sqrt(nT)) * (hi ? 1 : 0.6)));
    const rect = cellRect(layout, pt.frondCell ?? rng.int(0, layout.cols * layout.rows - 1));
    for (let k = 0; k < nF; k++) {
      const a = k * 2.39996 + rng.range(-0.2, 0.2);
      const frac = (k + 0.5) / nF;
      const e = (fan ? 0.2 + 1.55 * frac : 0.15 + 1.35 * Math.pow(frac, 0.85)) + rng.range(-0.1, 0.1);
      const d = dirFromAngles(a, e);
      const tint = mul(frac > 0.9 && !fan ? mix(fol, rgb('#9a8a50'), 0.4) : fol, rng.range(0.85, 1.1));
      if (fan) {
        const Lp = Lf * 0.42;
        const pe = top.clone().addScaledVector(d, Lp).add(v3(0, -Lp * 0.1 * pt.droop, 0));
        tube(bark, [top, pe], [r0 * 0.12, r0 * 0.06], 3, () => mul(fol, 0.7));
        const fwd = d.clone().setY(d.y * 0.4);
        fanBlade(ctx, leafB, pe, fwd.lengthSq() > 1e-4 ? fwd : out, Lf * 0.62, 0.15 + pt.droop * 0.5, tint, rect);
        shell.push({ p: pe, n: d });
      } else {
        const pts: V3[] = [top.clone()];
        const segs = hi ? 7 : 4;
        let dir = d.clone();
        const droopRate = (0.25 + 1.2 * pt.droop) / segs;
        for (let i = 1; i <= segs; i++) {
          const horiz = v3(dir.x, 0, dir.z);
          if (horiz.lengthSq() < 1e-6) horiz.copy(out);
          horiz.normalize();
          const ang = Math.acos(Math.max(-1, Math.min(1, dir.y))) + droopRate * (1 + i * 0.25);
          dir = dirFromAngles(Math.atan2(horiz.z, horiz.x), Math.min(Math.PI * 0.95, ang));
          pts.push(pts[i - 1].clone().addScaledVector(dir, Lf / segs));
        }
        const hw = pts.map((_, i) => {
          const t = i / segs;
          return t < 0.1 ? Lf * 0.02 : Lf * 0.2 * Math.pow(Math.sin(Math.PI * (0.05 + 0.92 * t)), 0.6);
        });
        strip(leafB, pts, hw, rect, (t) => mul(tint, 0.75 + 0.35 * t), { fold: pt.droop > 0.6 ? -0.35 : 0.3, normalHint: UP });
        shell.push({ p: pts[Math.floor(segs / 2)], n: d });
      }
    }
    if (fan && pt.skirt && trunkTop > 3 && rng.chance(0.65)) {
      const dead = rgb('#8a7350');
      const skirtLen = Math.min(trunkTop * 0.5, rng.range(1, 3.5));
      for (let k = 0; k < (hi ? 9 : 5); k++) {
        const a = (k / 9) * Math.PI * 2 + rng.range(-0.2, 0.2);
        const o = v3(Math.cos(a), 0, Math.sin(a));
        const hp = top.clone().addScaledVector(o, r0 * 1.2).add(v3(0, -0.2, 0));
        fanBlade(ctx, leafB, hp, o.clone().add(v3(0, -3, 0)), skirtLen * 0.8, 0.05, mul(dead, rng.range(0.8, 1.1)), rect);
      }
    }
    if (ctx.fruit && ti === 0) {
      const fb = ctx.bucket('solid', 'fruit');
      for (let i = 0; i < (hi ? 8 : 4); i++) {
        const a = rng.range(0, Math.PI * 2);
        const fr = tr.fruitSize / 2;
        blob(fb, top.clone().add(v3(Math.cos(a) * r0 * 1.3, -fr * rng.range(0.5, 2), Math.sin(a) * r0 * 1.3)), v3(fr, fr * 1.1, fr), mul(ctx.fruit, rng.range(0.8, 1.1)));
      }
    }
  }
  void shell;
}
