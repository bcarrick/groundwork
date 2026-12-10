// Garden structures: sheds, greenhouse, playhouse, coop, beds, screens, bridge.
import {
  type Builder,
  type Kit,
  type Mat,
  type V3,
  PI,
  darkGlass,
  extrudeFront,
  glass,
  lerp,
  matte,
  netMat,
  polyShape,
  powder,
  soil,
  stainless,
  wood,
  archShape,
} from './prims';
import { lattice } from './decor';

/** Gable house body: walls w x d x wallH with ridge along z, roof overhang o. Front gable faces +Z. */
function gableHouse(k: Kit, Wl: Mat, Rf: Mat, Tr: Mat, w: number, d: number, wallH: number, rise: number, o = 0.1, y0 = 0): void {
  k.blk(Wl, [w, wallH, d], [0, y0, 0]);
  k.geo(Wl, extrudeFront(polyShape([[-w / 2, 0], [w / 2, 0], [0, rise]]), d), [0, y0 + wallH, 0]);
  for (const s of [-1, 1]) {
    k.board(Rf, [s * (w / 2 + o), y0 + wallH - o * (rise / (w / 2)) + 0.02, 0], [0, y0 + wallH + rise + 0.03, 0], d + 2 * o, 0.04, [0, 0, 1]);
  }
  k.board(Tr, [0, y0 + wallH + rise + 0.05, -d / 2 - o], [0, y0 + wallH + rise + 0.05, d / 2 + o], 0.08, 0.03, [1, 0, 0]);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.blk(Tr, [0.06, wallH, 0.06], [sx * (w / 2 - 0.02), y0, sz * (d / 2 - 0.02)]);
}

const shed: Builder = (k, c) => {
  const Wl = wood(c('walls'));
  const Rf = matte(c('roof'));
  const Tr = wood(c('trim'));
  const w = 2.4;
  const d = 2.4;
  const wallH = 1.95;
  gableHouse(k, Wl, Rf, Tr, w, d, wallH, 0.6, 0.12, 0.05);
  k.blk(Tr, [w + 0.04, 0.05, d + 0.04], [0, 0, 0]);
  const zf = d / 2;
  k.blk(Tr, [1.3, 1.8, 0.03], [0, 0.05, zf + 0.005]);
  for (const s of [-1, 1]) {
    k.blk(wood(c('door')), [0.58, 1.7, 0.03], [s * 0.3, 0.1, zf + 0.02]);
    k.board(Tr, [s * 0.06, 0.15, zf + 0.04], [s * 0.54, 1.75, zf + 0.04], 0.08, 0.02, [0, 0, 1]);
    k.board(Tr, [s * 0.06, 1.75, zf + 0.04], [s * 0.54, 0.15, zf + 0.04], 0.08, 0.02, [0, 0, 1]);
  }
  k.box(darkGlass(), [0.02, 0.5, 0.7], [w / 2 + 0.01, 1.3, 0]);
  k.box(Tr, [0.03, 0.6, 0.08], [w / 2 + 0.02, 1.3, 0.38]);
  k.box(Tr, [0.03, 0.6, 0.08], [w / 2 + 0.02, 1.3, -0.38]);
  k.box(Tr, [0.04, 0.06, 0.84], [w / 2 + 0.02, 1.02, 0]);
};

const greenhouse: Builder = (k, c) => {
  const F = powder(c('frame'));
  const G = glass('#d8e8ee', 0.25);
  const w = 1.9;
  const d = 2.5;
  const wallH = 1.6;
  const rise = 0.7;
  k.blk(matte('#8f8a82'), [w, 0.15, d], [0, 0, 0]);
  const y0 = 0.15;
  const hw = w / 2;
  const hd = d / 2;
  k.box(G, [w - 0.02, wallH, 0.006], [0, y0 + wallH / 2, hd - 0.01]);
  k.box(G, [w - 0.02, wallH, 0.006], [0, y0 + wallH / 2, -hd + 0.01]);
  k.box(G, [0.006, wallH, d - 0.02], [hw - 0.01, y0 + wallH / 2, 0]);
  k.box(G, [0.006, wallH, d - 0.02], [-hw + 0.01, y0 + wallH / 2, 0]);
  for (const sz of [-1, 1]) k.geo(G, extrudeFront(polyShape([[-hw, 0], [hw, 0], [0, rise]]), 0.006), [0, y0 + wallH, sz * (hd - 0.01)]);
  for (const s of [-1, 1]) k.board(G, [s * hw, y0 + wallH, 0], [0, y0 + wallH + rise, 0], d, 0.006, [0, 0, 1]);
  const n = 6;
  for (let i = 0; i < n; i++) {
    const z = lerp(-hd + 0.02, hd - 0.02, i / (n - 1));
    for (const s of [-1, 1]) {
      k.box(F, [0.04, wallH, 0.04], [s * (hw - 0.02), y0 + wallH / 2, z]);
      k.board(F, [s * hw, y0 + wallH, z], [0, y0 + wallH + rise, z], 0.04, 0.04, [0, 0, 1]);
    }
  }
  for (const s of [-1, 1]) {
    k.box(F, [0.05, 0.05, d], [s * (hw - 0.02), y0 + wallH, 0]);
    k.box(F, [0.04, 0.04, d], [s * (hw - 0.02), y0 + 0.8, 0]);
  }
  k.box(F, [0.06, 0.06, d], [0, y0 + wallH + rise, 0]);
  for (const s of [-1, 1]) k.box(F, [0.04, 1.85, 0.04], [s * 0.35, y0 + 0.925, hd]);
  k.box(F, [0.74, 0.04, 0.04], [0, y0 + 1.85, hd]);
};

const playhouse: Builder = (k, c) => {
  const Wl = wood(c('walls'));
  const Rf = matte(c('roof'));
  const Tr = wood(c('trim'));
  const w = 1.4;
  const d = 1.2;
  gableHouse(k, Wl, Rf, Tr, w, d, 1.2, 0.55, 0.1, 0.05);
  k.blk(Tr, [w + 0.1, 0.05, d + 0.1], [0, 0, 0]);
  k.geo(matte('#3a2f28'), extrudeFront(archShape(0.5, 0.6, 0.18), 0.02), [-0.25, 0.05, d / 2 + 0.005]);
  k.blk(darkGlass(), [0.36, 0.34, 0.02], [0.3, 0.6, d / 2 + 0.005]);
  for (const s of [-1, 1]) k.blk(wood(c('trim')), [0.12, 0.38, 0.025], [0.3 + s * 0.25, 0.58, d / 2 + 0.01]);
  k.blk(darkGlass(), [0.02, 0.36, 0.42], [w / 2 + 0.005, 0.55, 0]);
  k.blk(Tr, [0.5, 0.04, 0.12], [0.3, 0.55, d / 2 + 0.06]);
};

const coop: Builder = (k, c) => {
  k.recenter = true;
  const W = wood(c('wood'));
  const Rf = matte(c('roof'));
  const Tr = wood(c('trim'));
  const N = netMat('#bfc3c6', 0.35);
  const cx = -0.7;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.sq(Tr, 0.07, 0, 0.5, cx + sx * 0.46, sz * 0.46);
  k.group([cx, 0, 0], 0, () => gableHouse(k, W, Rf, Tr, 1.0, 1.0, 0.8, 0.4, 0.08, 0.5));
  k.blk(matte('#2e2620'), [0.28, 0.32, 0.02], [cx + 0.3, 0.55, 0.505]);
  k.board(W, [cx + 0.55, 0.55, 0.2], [cx + 1.05, 0.02, 0.2], 0.25, 0.025, [0, 0, 1]);
  const x0 = -0.2;
  const x1 = 1.2;
  const rh = 1.2;
  for (const x of [x0, x1]) for (const z of [-0.5, 0.5]) k.sq(Tr, 0.06, 0, rh, x, z);
  for (const z of [-0.5, 0.5]) {
    k.box(Tr, [x1 - x0, 0.05, 0.05], [(x0 + x1) / 2, rh - 0.025, z]);
    k.box(N, [x1 - x0, rh, 0.004], [(x0 + x1) / 2, rh / 2, z]);
  }
  k.box(Tr, [0.05, 0.05, 1.0], [x1, rh - 0.025, 0]);
  k.box(N, [0.004, rh, 1.0], [x1, rh / 2, 0]);
  k.box(N, [x1 - x0, 0.004, 1.0], [(x0 + x1) / 2, rh, 0]);
};

const dogHouse: Builder = (k, c, def) => {
  const [w, d] = def.size;
  const Wl = wood(c('walls'));
  const Rf = matte(c('roof'));
  const bw = w - 0.16;
  const bd = d - 0.16;
  gableHouse(k, Wl, Rf, Wl, bw, bd, 0.55, 0.25, 0.08, 0.02);
  k.blk(Wl, [bw + 0.04, 0.02, bd + 0.04], [0, 0, 0]);
  k.geo(matte('#221c18'), extrudeFront(archShape(0.32, 0.25, 0.16), 0.02), [0, 0.06, bd / 2 + 0.005]);
};

const raisedBed: Builder = (k, c, def) => {
  const [w, d, h] = def.size;
  const W = wood(c('wood'));
  const t = 0.04;
  for (let i = 0; i < 2; i++) {
    const y = i * (h / 2);
    const bh = h / 2 - 0.005;
    k.blk(W, [w, bh, t], [0, y, d / 2 - t / 2]);
    k.blk(W, [w, bh, t], [0, y, -d / 2 + t / 2]);
    k.blk(W, [t, bh, d - 2 * t], [w / 2 - t / 2, y, 0]);
    k.blk(W, [t, bh, d - 2 * t], [-w / 2 + t / 2, y, 0]);
  }
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.sq(W, 0.07, 0, h, sx * (w / 2 - t - 0.035), sz * (d / 2 - t - 0.035));
  k.blk(soil(), [w - 2 * t, 0.02, d - 2 * t], [0, h - 0.06, 0]);
};

const compost: Builder = (k, c, def) => {
  const [w, d, h] = def.size;
  const W = wood(c('wood'));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.sq(W, 0.07, 0, h, sx * (w / 2 - 0.035), sz * (d / 2 - 0.035));
  for (let y = 0.04; y < h - 0.05; y += 0.13) {
    for (const s of [-1, 1]) {
      k.blk(W, [w - 0.02, 0.09, 0.02], [0, y, s * (d / 2 - 0.01)]);
      k.blk(W, [0.02, 0.09, d - 0.04], [s * (w / 2 - 0.01), y, 0]);
    }
  }
  k.blk(matte('#3a2c20'), [w - 0.1, h * 0.6, d - 0.1], [0, 0, 0]);
};

const arborBench: Builder = (k, c, def) => {
  const [w, d, h] = def.size;
  const W = wood(c('wood'));
  const px = w / 2 - 0.12;
  const pz = d / 2 - 0.12;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.sq(W, 0.09, 0, h - 0.24, sx * px, sz * pz);
  for (const sz of [-1, 1]) k.blk(W, [w, 0.14, 0.045], [0, h - 0.26, sz * (pz + 0.07)]);
  for (let i = 0; i < 6; i++) k.blk(W, [0.045, 0.1, d], [lerp(-px, px, i / 5), h - 0.1, 0]);
  for (const sx of [-1, 1]) {
    k.group([sx * px, 0, 0], PI / 2, () => lattice(k, W, -pz + 0.05, pz - 0.05, 1.0, h - 0.4, 0, 0.12));
  }
  for (let i = 0; i < 4; i++) k.blk(W, [2 * px - 0.09, 0.025, 0.08], [0, 0.43, 0.12 - i * 0.1]);
  for (const sx of [-1, 1]) k.blk(W, [0.05, 0.05, 0.42], [sx * (px - 0.07), 0.38, -0.03]);
  for (let i = 0; i < 3; i++) k.blk(W, [2 * px - 0.09, 0.08, 0.025], [0, 0.55 + i * 0.13, -pz + 0.06]);
};

const trellis: Builder = (k, c, def) => {
  const [w, , h] = def.size;
  const W = wood(c('wood'));
  for (const s of [-1, 1]) k.sq(W, 0.07, 0, h, s * (w / 2 - 0.035), 0);
  for (let y = 0.35; y < h - 0.05; y += 0.15) k.box(W, [w - 0.14, 0.02, 0.02], [0, y, 0]);
  for (let x = -w / 2 + 0.17; x < w / 2 - 0.12; x += 0.15) k.box(W, [0.02, h - 0.4, 0.02], [x, 0.3 + (h - 0.4) / 2, 0.02]);
  k.blk(W, [w, 0.04, 0.1], [0, h - 0.04, 0]);
};

const privacy: Builder = (k, c, def) => {
  const [w, d, h] = def.size;
  const W = wood(c('wood'));
  for (const s of [-1, 1]) k.sq(W, 0.1, 0, h - 0.03, s * (w / 2 - 0.05), 0);
  const n = 10;
  const sh = (h - 0.15) / n;
  for (let i = 0; i < n; i++) k.blk(W, [w - 0.2, sh - 0.02, 0.025], [0, 0.1 + i * sh, 0]);
  k.blk(W, [w, 0.03, d], [0, h - 0.03, 0]);
};

const shower: Builder = (k, c, def) => {
  const [w, d, h] = def.size;
  const W = wood(c('wood'));
  const S = stainless(c('metal'));
  for (let i = 0; i < 8; i++) k.blk(W, [w, 0.03, d / 8 - 0.012], [0, 0.07, -d / 2 + (d / 8) * (i + 0.5)]);
  for (const s of [-1, 1]) k.blk(W, [0.06, 0.07, d], [s * (w / 2 - 0.03), 0, 0]);
  const pz = -d / 2 + 0.1;
  k.post(S, 0.03, 0.1, h - 0.15, 0, pz, 14);
  k.tube(S, [[0, h - 0.2, pz], [0, h - 0.05, pz + 0.05], [0, h - 0.04, pz + 0.3]], 0.016, 12, 8);
  k.cyl(S, 0.1, 0.03, [0, h - 0.06, pz + 0.32], 20);
  k.cyl(S, 0.03, 0.06, [0, 1.1, pz + 0.04], 10, [PI / 2, 0, 0]);
  k.rod(S, 0.01, [0, 1.1, pz + 0.07], [0.08, 1.1, pz + 0.09], 6);
};

const pottingBench: Builder = (k, c, def) => {
  const [w, d, h] = def.size;
  const W = wood(c('wood'));
  const zb = -d / 2;
  for (const sx of [-1, 1]) {
    k.sq(W, 0.05, 0, 0.9, sx * (w / 2 - 0.025), d / 2 - 0.025);
    k.sq(W, 0.05, 0, h, sx * (w / 2 - 0.025), zb + 0.025);
  }
  k.blk(W, [w, 0.03, d], [0, 0.9, 0]);
  k.blk(W, [w - 0.05, 0.02, d - 0.05], [0, 0.25, 0]);
  k.blk(W, [w - 0.05, 0.5 - 0.03, 0.015], [0, 0.93, zb + 0.01]);
  k.blk(W, [w, 0.02, 0.2], [0, h - 0.15, zb + 0.1]);
  for (const x of [-0.35, -0.1]) {
    k.lathe(matte('#b5653d'), [[0, 0], [0.05, 0], [0.065, 0.11], [0, 0.11]], [x, 0.93, 0.05], 12);
  }
};

const firewood: Builder = (k, c) => {
  const [w, d, h] = [1.2, 0.4, 1.2];
  const F = powder(c('frame'));
  const L = wood(c('wood'));
  for (const s of [-1, 1]) {
    k.box(F, [0.03, h, 0.03], [s * (w / 2 - 0.015), h / 2, -d / 2 + 0.05]);
    k.box(F, [0.03, h, 0.03], [s * (w / 2 - 0.015), h / 2, d / 2 - 0.05]);
  }
  for (const z of [-d / 2 + 0.05, d / 2 - 0.05]) k.box(F, [w, 0.03, 0.03], [0, 0.08, z]);
  const r = 0.055;
  let row = 0;
  for (let y = 0.11 + r; y < h - r; y += 2 * r * 0.92) {
    for (let x = -w / 2 + 0.04 + r + (row % 2) * r; x < w / 2 - 0.04 - r; x += 2 * r + 0.004) {
      k.cyl(L, r, d - 0.02, [x, y, 0], 8, [PI / 2, 0, 0]);
    }
    row++;
  }
};

const bridge: Builder = (k, c) => {
  k.recenter = true;
  const [w, d, h] = [2.4, 1.0, 0.9];
  const W = wood(c('wood'));
  const rise = h - 0.62;
  const yAt = (x: number) => 0.08 + rise * (1 - Math.pow((2 * x) / w, 2));
  const n = 18;
  for (let i = 0; i < n; i++) {
    const x = lerp(-w / 2 + 0.07, w / 2 - 0.07, i / (n - 1));
    k.box(W, [0.11, 0.03, d - 0.1], [x, yAt(x) + 0.015, 0]);
  }
  for (const s of [-1, 1]) {
    const pts: V3[] = [];
    for (let i = 0; i <= 10; i++) {
      const x = lerp(-w / 2, w / 2, i / 10);
      pts.push([x, yAt(x) - 0.05, s * (d / 2 - 0.08)]);
    }
    for (let i = 0; i < 10; i++) k.board(W, pts[i], pts[i + 1], 0.04, 0.14, [0, 0, 1]);
    const rail: V3[] = [];
    for (let i = 0; i <= 6; i++) {
      const x = lerp(-w / 2 + 0.12, w / 2 - 0.12, i / 6);
      k.box(W, [0.07, 0.6, 0.07], [x, yAt(x) + 0.3, s * (d / 2 - 0.035)]);
      rail.push([x, yAt(x) + 0.58, s * (d / 2 - 0.035)]);
    }
    for (let i = 0; i < 6; i++) k.board(W, rail[i], rail[i + 1], 0.07, 0.04, [0, 0, 1]);
  }
};

export const STRUCTURES: Record<string, Builder> = {
  'shed-garden': shed,
  greenhouse,
  playhouse,
  'chicken-coop': coop,
  'dog-house': dogHouse,
  'raised-bed': raisedBed,
  'compost-bin': compost,
  'arbor-bench': arborBench,
  trellis,
  'privacy-screen': privacy,
  'outdoor-shower': shower,
  'potting-bench': pottingBench,
  'firewood-rack': firewood,
  'garden-bridge': bridge,
};

