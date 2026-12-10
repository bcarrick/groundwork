// Fire features. Flames are NOT modeled: ItemDef.fire marks the flame anchor; this builds vessels,
// stone, fire glass and logs only.
import {
  type Builder,
  type Kit,
  type Mat,
  type V2,
  type V3,
  PI,
  TAU,
  clay,
  extrudeUp,
  frustumBoxGeo,
  glass,
  glow,
  matte,
  metal,
  offsetPoly,
  planShape,
  powder,
  rockGeo,
  roundRectShape,
  stainless,
  stone,
  wood,
} from './prims';

const LAVA = stone('#3b3431', 1);
const SOOT = matte('#211b17');
const FIREGLASS: Mat = { color: '#2e6f97', rough: 0.12, metal: 0.25, kind: 'fireglass' };
const BARK = wood('#5b3d27');

function logsCross(k: Kit, y: number, len: number, r = 0.045): void {
  k.cyl(BARK, r, len, [0, y + r, 0], 10, [0, 0.4, PI / 2]);
  k.cyl(BARK, r, len * 0.9, [0, y + r * 2.6, 0], 10, [0, -0.5, PI / 2]);
  k.cyl(BARK, r * 0.9, len * 0.8, [0.04, y + r * 1.4, 0.05], 10, [0, 1.6, PI / 2]);
}

function teepee(k: Kit, y: number, rBase: number, top: number, n = 5): void {
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU + 0.3;
    k.rod(BARK, 0.035, [Math.sin(a) * rBase, y + 0.03, Math.cos(a) * rBase], [Math.sin(a) * 0.03, top, Math.cos(a) * 0.03], 8);
  }
}

const firePitRound: Builder = (k, c, def) => {
  const [w, , h] = def.size;
  const S = stone(c('stone'));
  const Cp = stone(c('cap'), 0.8);
  const rOut = w / 2 - 0.03;
  const bd = 0.17;
  const rc = rOut - bd / 2;
  const n = 14;
  const ch = (h - 0.06) / 3;
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < n; j++) {
      const a = ((j + (i % 2) * 0.5) / n) * TAU;
      k.box(S, [(TAU * rc) / n - 0.012, ch - 0.008, bd], [Math.sin(a) * rc, i * ch + ch / 2, Math.cos(a) * rc], [0, a, 0]);
    }
  }
  const rIn = rc - bd / 2 - 0.03;
  k.lathe(Cp, [[rIn, h - 0.06], [w / 2, h - 0.06], [w / 2, h - 0.012], [w / 2 - 0.012, h], [rIn + 0.01, h], [rIn, h - 0.01], [rIn, h - 0.06]], [0, 0, 0], 32);
  k.cyl(LAVA, rc - bd / 2 + 0.01, 0.18, [0, 0.09, 0], 24);
  logsCross(k, 0.18, rIn * 1.1);
};

const firePitSquare: Builder = (k, c, def) => {
  const [w, , h] = def.size;
  const S = stone(c('stone'));
  const Cp = stone(c('cap'), 0.8);
  const L = w - 0.06;
  const bd = 0.16;
  const ch = (h - 0.06) / 3;
  for (let i = 0; i < 3; i++) {
    const y = i * ch + ch / 2;
    for (let side = 0; side < 4; side++) {
      const full = (side % 2 === 0) === (i % 2 === 0);
      const len = full ? L : L - 2 * bd;
      const nb = Math.max(2, Math.round(len / 0.3));
      const bl = len / nb;
      for (let j = 0; j < nb; j++) {
        const t = -len / 2 + bl / 2 + j * bl;
        const off = L / 2 - bd / 2;
        if (side === 0) k.box(S, [bl - 0.01, ch - 0.008, bd], [t, y, off]);
        if (side === 2) k.box(S, [bl - 0.01, ch - 0.008, bd], [t, y, -off]);
        if (side === 1) k.box(S, [bd, ch - 0.008, bl - 0.01], [off, y, t]);
        if (side === 3) k.box(S, [bd, ch - 0.008, bl - 0.01], [-off, y, t]);
      }
    }
  }
  const cw = bd + 0.06;
  for (const s of [-1, 1]) {
    k.rblk(Cp, [w, 0.06, cw], 0.01, [0, h - 0.06, s * (w / 2 - cw / 2)]);
    k.rblk(Cp, [cw, 0.06, w - 2 * cw - 0.01], 0.01, [s * (w / 2 - cw / 2), h - 0.06, 0]);
  }
  k.blk(LAVA, [L - 2 * bd + 0.02, 0.18, L - 2 * bd + 0.02], [0, 0, 0]);
  logsCross(k, 0.18, L - 2 * bd - 0.1);
};

const fireBowl: Builder = (k, c, def) => {
  const [w, , h] = def.size;
  const B = stone(c('body'), 0.85);
  const R = w / 2;
  const prof: V2[] = [[0, 0], [R * 0.44, 0], [R * 0.44, h * 0.2], [R * 0.53, h * 0.24], [R * 0.73, h * 0.4], [R * 0.89, h * 0.6], [R * 0.98, h * 0.8], [R, h * 0.94], [R * 0.98, h], [R * 0.84, h], [R * 0.8, h * 0.9]];
  k.lathe(B, prof, [0, 0, 0], 32);
  k.cyl(LAVA, R * 0.81, 0.02, [0, h * 0.89, 0], 28);
};

function glassBed(k: Kit, w: number, d: number, y: number): void {
  k.blk(stainless('#3a3a3a'), [w + 0.02, 0.02, d + 0.02], [0, y - 0.02, 0]);
  k.blk(FIREGLASS, [w, 0.015, d], [0, y - 0.005, 0]);
  for (let i = 0; i < 9; i++) {
    const x = ((i % 3) - 1) * w * 0.3 + (i % 2) * 0.02;
    const z = (Math.floor(i / 3) - 1) * d * 0.28;
    k.sphere(FIREGLASS, 0.018, [x, y + 0.008, z], 6, [1.4, 0.6, 1.2]);
  }
}

const fireTable: Builder = (k, c, def) => {
  const [w, d, h] = def.size;
  const B = stone(c('body'), 0.85);
  const T = stone(c('top'), 0.6);
  const ty = 0.62;
  k.rblk(B, [w - 0.04, ty - 0.06, d - 0.04], 0.012, [0, 0, 0]);
  const top = roundRectShape(w, d, 0.02);
  top.holes.push(roundRectShape(0.64, 0.34, 0.01));
  k.geo(T, extrudeUp(top, 0.06, { t: 0.006 }), [0, ty - 0.06, 0]);
  glassBed(k, 0.62, 0.32, ty - 0.015);
  const G = glass('#cfe3ea', 0.28);
  const gh = h - ty;
  k.blk(G, [0.7, gh, 0.008], [0, ty, 0.2]);
  k.blk(G, [0.7, gh, 0.008], [0, ty, -0.2]);
  k.blk(G, [0.008, gh, 0.4], [0.35, ty, 0]);
  k.blk(G, [0.008, gh, 0.4], [-0.35, ty, 0]);
};

const fireTableRound: Builder = (k, c, def) => {
  const [w, , h] = def.size;
  const B = stone(c('body'), 0.85);
  const T = stone(c('top'), 0.6);
  const R = w / 2;
  k.lathe(B, [[0, 0], [R - 0.06, 0], [R - 0.04, 0.03], [R - 0.03, h - 0.06], [0, h - 0.06]], [0, 0, 0], 32);
  k.lathe(T, [[0.25, h - 0.06], [R, h - 0.06], [R, h - 0.01], [R - 0.01, h], [0.25, h], [0.25, h - 0.06]], [0, 0, 0], 32);
  k.cyl(stainless('#3a3a3a'), 0.25, 0.02, [0, h - 0.04, 0], 24);
  k.cyl(FIREGLASS, 0.245, 0.015, [0, h - 0.022, 0], 24);
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * TAU;
    k.sphere(FIREGLASS, 0.018, [Math.sin(a) * 0.12, h - 0.012, Math.cos(a) * 0.12], 6, [1.4, 0.6, 1.2]);
  }
};

const fireplace: Builder = (k, c, def) => {
  const [W, D, H] = def.size;
  const S = stone(c('stone'));
  const Cp = stone(c('cap'), 0.8);
  const zb = -D / 2;
  const zf = D / 2 - 0.05;
  const zm = (zb + zf) / 2;
  const bd = zf - zb;
  k.blk(S, [W, 0.45, bd], [0, 0, zm]);
  k.blk(Cp, [W, 0.06, D], [0, 0.45, 0]);
  const ow = 1.0;
  const oy0 = 0.51;
  const oy1 = 1.35;
  const top = 1.52;
  const ozB = zb + 0.3;
  const pw = (W - ow) / 2;
  for (const s of [-1, 1]) k.blk(S, [pw, top - oy0, bd], [s * (ow / 2 + pw / 2), oy0, zm]);
  k.blk(S, [ow, oy1 - oy0, ozB - zb], [0, oy0, (zb + ozB) / 2]);
  k.blk(S, [ow, top - oy1, bd], [0, oy1, zm]);
  k.blk(Cp, [W, 0.08, 0.3], [0, top, D / 2 - 0.15]);
  k.blk(S, [W, 0.08, bd - 0.25], [0, top, zb + (bd - 0.25) / 2]);
  const lz = (zf + ozB) / 2;
  const ld = zf - ozB;
  k.box(SOOT, [ow, oy1 - oy0, 0.01], [0, (oy0 + oy1) / 2, ozB + 0.005]);
  for (const s of [-1, 1]) k.box(SOOT, [0.01, oy1 - oy0, ld], [s * (ow / 2 - 0.005), (oy0 + oy1) / 2, lz]);
  k.box(SOOT, [ow, 0.01, ld], [0, oy1 - 0.005, lz]);
  k.box(SOOT, [ow, 0.006, ld], [0, oy0 + 0.003, lz]);
  const M = metal('#1f1f1f', 0.7, 0.6);
  for (const x of [-0.25, 0.25]) k.rod(M, 0.012, [x, oy0 + 0.08, lz + 0.12], [x, oy0 + 0.08, lz - 0.12], 6);
  logsCross(k, oy0 + 0.08, 0.55);
  const y2 = top + 0.08;
  const chimneyD = 0.62;
  const cz = zb + chimneyD / 2 + 0.04;
  k.geo(S, frustumBoxGeo(W, bd, 0.92, chimneyD, 0.6, cz - zm), [0, y2, zm]);
  k.blk(S, [0.9, H - 0.15 - (y2 + 0.6), chimneyD], [0, y2 + 0.6, cz]);
  k.rblk(Cp, [1.02, 0.08, chimneyD + 0.12], 0.01, [0, H - 0.15, cz]);
  k.blk(SOOT, [0.32, 0.07, 0.26], [0, H - 0.07, cz]);
};

const fireplaceCorner: Builder = (k, c, def) => {
  const [W, D, H] = def.size;
  const S = stone(c('stone'));
  const Cp = stone(c('cap'), 0.8);
  const hw = W / 2;
  const zf = D / 2;
  const za = -D / 2;
  const zs = za + hw;
  const pent: V2[] = [[-hw, zf], [hw, zf], [hw, zs], [0, za], [-hw, zs]];
  const body = offsetPoly(pent, 0.04);
  const ow = 0.8;
  const zc = 0.0;
  const bf = zf - 0.04;
  const notched: V2[] = [[-hw + 0.04, bf], [-ow / 2, bf], [-ow / 2, zc], [ow / 2, zc], [ow / 2, bf], [hw - 0.04, bf], body[2], body[3], body[4]];
  k.geo(S, extrudeUp(planShape(body), 0.45));
  k.geo(Cp, extrudeUp(planShape(pent), 0.06), [0, 0.45, 0]);
  const oy0 = 0.51;
  const oy1 = 1.3;
  k.geo(S, extrudeUp(planShape(notched), oy1 - oy0), [0, oy0, 0]);
  k.geo(S, extrudeUp(planShape(body), 0.25), [0, oy1, 0]);
  k.geo(Cp, extrudeUp(planShape(pent), 0.07), [0, oy1 + 0.25, 0]);
  const lz = (bf + zc) / 2;
  const ld = bf - zc;
  k.box(SOOT, [ow, oy1 - oy0, 0.01], [0, (oy0 + oy1) / 2, zc + 0.005]);
  for (const s of [-1, 1]) k.box(SOOT, [0.01, oy1 - oy0, ld], [s * (ow / 2 - 0.005), (oy0 + oy1) / 2, lz]);
  k.box(SOOT, [ow, 0.01, ld], [0, oy1 - 0.005, lz]);
  k.box(SOOT, [ow, 0.006, ld], [0, oy0 + 0.003, lz]);
  logsCross(k, oy0 + 0.01, 0.45);
  const y2 = oy1 + 0.32;
  k.geo(S, frustumBoxGeo(1.1, 0.75, 0.6, 0.55, 0.5, -0.05), [0, y2, 0.0]);
  k.blk(S, [0.6, H - 0.12 - (y2 + 0.5), 0.55], [0, y2 + 0.5, -0.05]);
  k.rblk(Cp, [0.72, 0.07, 0.67], 0.01, [0, H - 0.12, -0.05]);
  k.blk(SOOT, [0.24, 0.05, 0.2], [0, H - 0.05, -0.05]);
};

const chiminea: Builder = (k, c) => {
  const B = clay(c('body'));
  const St = powder(c('stand'));
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * TAU + PI / 3;
    k.rod(St, 0.012, [Math.sin(a) * 0.27, 0, Math.cos(a) * 0.27], [Math.sin(a) * 0.19, 0.23, Math.cos(a) * 0.19], 6);
  }
  k.ring(St, 0.19, 0.012, 0.225, 0, 0, 24, 6);
  const prof: V2[] = [[0, 0.22], [0.14, 0.22], [0.24, 0.27], [0.29, 0.36], [0.3, 0.46], [0.28, 0.58], [0.22, 0.7], [0.13, 0.79], [0.095, 0.86], [0.09, 1.2], [0.105, 1.27], [0.1, 1.3], [0.075, 1.3], [0.075, 1.2]];
  k.lathe(B, prof, [0, 0, 0], 28);
  k.cyl(SOOT, 0.125, 0.02, [0, 0.43, 0.28], 20, [PI / 2, 0, 0]);
  k.torus(B, 0.13, 0.026, [0, 0.43, 0.285], [0, 0, 0], 8, 24);
};

const tikiTorch: Builder = (k, c) => {
  const B = wood(c('bamboo'));
  const M = metal('#3a3a3a', 0.6, 0.6);
  k.post(B, 0.022, 0, 1.42, 0, 0, 10);
  for (const y of [0.3, 0.65, 1.0, 1.3]) k.ring(B, 0.022, 0.006, y, 0, 0, 12, 4);
  k.lathe(B, [[0, 1.4], [0.045, 1.4], [0.062, 1.44], [0.062, 1.53], [0.055, 1.555], [0, 1.555]], [0, 0, 0], 14);
  k.cyl(M, 0.03, 0.02, [0, 1.565, 0], 12);
  k.cyl(matte('#e8dcc0'), 0.008, 0.03, [0, 1.585, 0], 6);
};

const patioHeater: Builder = (k, c) => {
  const B = stainless(c('body'));
  k.lathe(B, [[0, 0], [0.25, 0], [0.25, 0.04], [0.22, 0.06], [0.2, 0.08], [0.2, 0.78], [0.17, 0.82], [0.05, 0.84], [0, 0.84]], [0, 0, 0], 24);
  k.post(B, 0.035, 0.84, 1.7, 0, 0, 12);
  k.cyl(B, 0.13, 0.02, [0, 1.69, 0], 20);
  k.cyl(glow('#ff9a50'), 0.11, 0.25, [0, 1.82, 0], 20);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * TAU;
    k.rod(B, 0.006, [Math.sin(a) * 0.12, 1.7, Math.cos(a) * 0.12], [Math.sin(a) * 0.12, 1.98, Math.cos(a) * 0.12], 4);
  }
  k.cyl(B, 0.1, 0.03, [0, 1.965, 0], 20);
  k.lathe(B, [[0.05, 1.98], [0.42, 2.05], [0.425, 2.07], [0.4, 2.075], [0.05, 2.12], [0.04, 2.25], [0, 2.25]], [0, 0, 0], 32);
};

const fireRing: Builder = (k, c) => {
  const M = metal(c('metal'), 0.8, 0.4);
  k.lathe(M, [[0.44, 0], [0.45, 0], [0.45, 0.27], [0.475, 0.275], [0.475, 0.3], [0.43, 0.3], [0.43, 0.285], [0.44, 0.28], [0.44, 0]], [0, 0, 0], 36);
  k.cyl(stone('#7d766e'), 0.44, 0.05, [0, 0.025, 0], 28);
  teepee(k, 0.04, 0.2, 0.3);
};

const steelBowl: Builder = (k, c, def) => {
  const [w] = def.size;
  const h = 0.55;
  const M = metal(c('metal'), 0.7, 0.5);
  const R = w / 2;
  const by = h - 0.3;
  const prof: V2[] = [];
  for (let i = 0; i <= 8; i++) {
    const t = (i / 8) * (PI / 2);
    prof.push([R * 0.97 * Math.sin(t), by + 0.3 - 0.3 * Math.cos(t) * 0.95]);
  }
  prof.push([R, h - 0.005], [R, h], [R * 0.95, h], [R * 0.93, h - 0.02]);
  k.lathe(M, prof, [0, 0, 0], 28);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * TAU + PI / 4;
    k.rod(M, 0.014, [Math.sin(a) * R * 0.62, 0, Math.cos(a) * R * 0.62], [Math.sin(a) * R * 0.4, by + 0.04, Math.cos(a) * R * 0.4], 8);
  }
  k.ring(M, R * 0.52, 0.01, 0.12, 0, 0, 24, 4);
  k.cyl(LAVA, R * 0.8, 0.02, [0, h - 0.11, 0], 24);
  logsCross(k, h - 0.1, R);
};

const logFire: Builder = (k, c, def) => {
  const [w] = def.size;
  const S = stone(c('stone'));
  const n = 10;
  const r = w / 2 - 0.075;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU;
    k.geo(S, rockGeo(`campfire-${i}`, [0.16, 0.14, 0.12 + (i % 3) * 0.02], { detail: 1, cuts: 3 }), [Math.sin(a) * r, 0, Math.cos(a) * r], [0, a, 0]);
  }
  k.cyl(matte('#3a3532'), r - 0.06, 0.02, [0, 0.01, 0], 20);
  teepee(k, 0.0, 0.22, 0.38, 6);
};

const linearBurner: Builder = (k, c, def) => {
  const [w, d, h] = def.size;
  const SS = stainless(c('body'));
  k.blk(SS, [w, 0.01, d], [0, 0, 0]);
  k.blk(SS, [w, h, 0.01], [0, 0, d / 2 - 0.005]);
  k.blk(SS, [w, h, 0.01], [0, 0, -d / 2 + 0.005]);
  k.blk(SS, [0.01, h, d - 0.02], [w / 2 - 0.005, 0, 0]);
  k.blk(SS, [0.01, h, d - 0.02], [-w / 2 + 0.005, 0, 0]);
  k.blk(FIREGLASS, [w - 0.02, h - 0.03, d - 0.02], [0, 0.01, 0]);
  k.box(stainless('#5c5c5c'), [w - 0.12, 0.02, 0.03], [0, h - 0.015, 0]);
};

const fireColumn: Builder = (k, c, def) => {
  const [w, , h] = def.size;
  const B = stone(c('body'), 0.85);
  k.geo(B, frustumBoxGeo(w * 0.92, w * 0.92, w * 0.84, w * 0.84, h - 0.05));
  k.rblk(B, [w, 0.05, w], 0.008, [0, h - 0.05, 0]);
  k.blk(stainless('#3a3a3a'), [w * 0.62, 0.012, w * 0.62], [0, h - 0.012, 0]);
  k.blk(FIREGLASS, [w * 0.58, 0.01, w * 0.58], [0, h - 0.008, 0]);
};

export const FIRE: Record<string, Builder> = {
  'fire-pit-round': firePitRound,
  'fire-pit-square': firePitSquare,
  'fire-bowl': fireBowl,
  'fire-table': fireTable,
  'fire-table-round': fireTableRound,
  'fireplace-outdoor': fireplace,
  'fireplace-corner': fireplaceCorner,
  chiminea,
  'tiki-torch': tikiTorch,
  'patio-heater': patioHeater,
  'fire-pit-ring': fireRing,
  'fire-pit-steel-bowl': steelBowl,
  'log-fire': logFire,
  'linear-burner': linearBurner,
  'fire-column': fireColumn,
};
