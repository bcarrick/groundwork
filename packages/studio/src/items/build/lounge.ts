// Lounge seating, low tables, benches, swings.
import {
  type Builder,
  type Kit,
  type Mat,
  type V2,
  type V3,
  DEG,
  PI,
  TAU,
  apron,
  canvas,
  extrudeSide,
  fabric,
  legs4,
  lerp,
  matte,
  polyShape,
  powder,
  stone,
  surfaceGeo,
  wood,
  ceramic,
} from './prims';

export interface SofaOpts {
  w: number;
  d: number;
  h: number;
  seats: number;
  frame: Mat;
  cushion: Mat;
  armL?: boolean;
  armR?: boolean;
  armW?: number;
  armH?: number;
  back?: boolean;
  seatTop?: number;
  cushT?: number;
  legH?: number;
  backT?: number;
}

/** Deep-seating row: base, optional arms and back, seat + back cushions. Back toward -Z. */
export function sofaRow(k: Kit, o: SofaOpts): void {
  const legH = o.legH ?? 0.05;
  const armW = o.armW ?? 0.13;
  const armH = o.armH ?? 0.62;
  const hasBack = o.back !== false;
  const backT = hasBack ? (o.backT ?? 0.12) : 0;
  const seatTop = o.seatTop ?? 0.45;
  const cushT = o.cushT ?? 0.13;
  const platTop = seatTop - cushT;
  const hw = o.w / 2;
  const hd = o.d / 2;
  const xL = -hw + (o.armL ? armW : 0);
  const xR = hw - (o.armR ? armW : 0);
  const zB = -hd + backT;
  const F = o.frame;
  const C = o.cushion;
  for (const x of [-hw + 0.035, hw - 0.035]) for (const z of [-hd + 0.035, hd - 0.035]) k.sq(F, 0.05, 0, legH + 0.01, x, z);
  k.rbox(F, [xR - xL + 0.01, platTop - legH, hd - zB], 0.02, [(xL + xR) / 2, (legH + platTop) / 2, (zB + hd) / 2]);
  if (o.armL) k.rbox(F, [armW, armH - legH, o.d], 0.035, [-hw + armW / 2, (legH + armH) / 2, 0]);
  if (o.armR) k.rbox(F, [armW, armH - legH, o.d], 0.035, [hw - armW / 2, (legH + armH) / 2, 0]);
  const n = o.seats;
  const gap = 0.008;
  const cw = (xR - xL - gap * (n - 1)) / n;
  if (hasBack) {
    const backTop = o.h - 0.1;
    k.rbox(F, [xR - xL + 0.01, backTop - legH, backT], 0.03, [(xL + xR) / 2, (legH + backTop) / 2, -hd + backT / 2]);
  }
  for (let i = 0; i < n; i++) {
    const x = xL + cw / 2 + i * (cw + gap);
    k.cushion(C, [cw, cushT, hd - zB - 0.012], [x, platTop + cushT / 2, (zB + hd) / 2]);
    if (hasBack) {
      const bh = o.h - 0.012 - seatTop;
      k.cushion(C, [cw, bh, 0.15], [x, seatTop + bh / 2 - 0.004, zB + 0.085], [-0.16, 0, 0]);
    }
  }
}

const adirondack: Builder = (k, c) => {
  const W = wood(c('wood'));
  for (const s of [-1, 1]) {
    // seat stringer: high at the front, touching the ground at the back
    k.board(W, [s * 0.3, 0.375, 0.445], [s * 0.3, 0.068, -0.33], 0.13, 0.035, [0, 1, 0]);
    // front leg
    k.blk(W, [0.035, 0.575, 0.09], [s * 0.335, 0, 0.34]);
    // arm
    k.rblk(W, [0.14, 0.022, 0.75], 0.008, [s * 0.33, 0.575, 0.095]);
    // arm corbel
    k.board(W, [s * 0.36, 0.5, 0.36], [s * 0.36, 0.57, 0.43], 0.02, 0.03, [0, 0, 1]);
  }
  // seat slats follow the stringer top
  const ang = Math.atan2(0.375 - 0.068, 0.445 + 0.33);
  for (let i = 0; i < 6; i++) {
    const t = 0.03 + i * 0.105;
    const z = 0.44 - t * Math.cos(ang);
    const y = 0.375 + 0.064 + 0.011 - t * Math.sin(ang);
    k.box(W, [0.66, 0.022, 0.07], [0, y, z], [-ang, 0, 0]);
  }
  // back support battens
  k.box(W, [0.62, 0.07, 0.03], [0, 0.25, -0.15], [-0.4, 0, 0]);
  k.box(W, [0.72, 0.06, 0.035], [0, 0.545, -0.295]);
  // fanned back slats, center tallest
  for (let i = -2; i <= 2; i++) {
    const top = 0.945 - Math.abs(i) * Math.abs(i) * 0.018;
    const t = (top - 0.22) / 0.73;
    const zTop = -0.13 - t * 0.335;
    k.board(W, [i * 0.098, 0.22, -0.13], [i * 0.118, top, zTop], 0.085, 0.02, [1, 0, 0]);
  }
};

const loungeChair: Builder = (k, c, def) => {
  const [w, d, h] = def.size;
  sofaRow(k, { w, d, h, seats: 1, frame: powder(c('frame')), cushion: fabric(c('cushion')), armL: true, armR: true });
};

const sofaN =
  (seats: number): Builder =>
  (k, c, def) => {
    const [w, d, h] = def.size;
    sofaRow(k, { w, d, h, seats, frame: powder(c('frame')), cushion: fabric(c('cushion')), armL: true, armR: true });
  };

const sectional: Builder = (k, c, def) => {
  const [W, D, H] = def.size;
  const F = powder(c('frame'));
  const C = fabric(c('cushion'));
  const sd = 0.9;
  // main run along the back (left arm, open right end at the corner)
  k.group([0, 0, -D / 2 + sd / 2], 0, () => sofaRow(k, { w: W, d: sd, h: H, seats: 3, frame: F, cushion: C, armL: true }));
  // return along the right side, back facing +X, arm at the front end
  const retLen = D - sd;
  k.group([W / 2 - sd / 2, 0, D / 2 - retLen / 2], -PI / 2, () =>
    sofaRow(k, { w: retLen, d: sd, h: H, seats: 2, frame: F, cushion: C, armR: true }),
  );
  // corner back on the +X side of the main run's last seat
  const zc = -D / 2 + sd / 2;
  k.rbox(F, [0.12, H - 0.15, sd - 0.12], 0.03, [W / 2 - 0.06, (H - 0.1 + 0.05) / 2, zc + 0.06]);
  const bh = H - 0.012 - 0.45;
  k.cushion(C, [0.15, bh, sd - 0.3], [W / 2 - 0.12 - 0.085, 0.45 + bh / 2 - 0.004, zc + 0.08], [0, 0, -0.16]);
};

const ottoman: Builder = (k, c, def) => {
  const [w, d, h] = def.size;
  const F = powder(c('frame'));
  legs4(k, F, w, d, 0, 0.05, 0.05, 0.01);
  k.rblk(F, [w, h - 0.17, d], 0.03, [0, 0.04, 0], undefined, 2);
  k.cushion(fabric(c('cushion')), [w - 0.02, 0.13, d - 0.02], [0, h - 0.065, 0]);
};

const coffeeTable: Builder = (k, c, def) => {
  const [w, d, h] = def.size;
  const T = wood(c('top'));
  const F = powder(c('frame'));
  k.slab(T, w, d, 0.04, 0.025, [0, h - 0.04, 0]);
  legs4(k, F, w, d, 0, h - 0.04, 0.05, 0.035);
  apron(k, F, w - 0.09, d - 0.09, h - 0.07, 0.05, 0.025);
  k.slab(T, w - 0.17, d - 0.17, 0.02, 0.01, [0, 0.1, 0]);
  for (const sx of [-1, 1]) k.box(F, [0.025, 0.025, d - 0.12], [sx * (w / 2 - 0.06), 0.09, 0]);
};

const roundTop = (k: Kit, m: Mat, r: number, top: number, t: number, segs = 36) =>
  k.lathe(
    m,
    [
      [0, top - t],
      [r - 0.008, top - t],
      [r, top - t + 0.008],
      [r, top - 0.008],
      [r - 0.008, top],
      [0, top],
    ],
    [0, 0, 0],
    segs,
  );

const coffeeTableRound: Builder = (k, c, def) => {
  const [w, , h] = def.size;
  const T = wood(c('top'));
  const F = powder(c('frame'));
  roundTop(k, T, w / 2, h, 0.04);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * TAU + PI / 4;
    k.rod(F, 0.018, [Math.sin(a) * w * 0.43, 0, Math.cos(a) * w * 0.43], [Math.sin(a) * w * 0.33, h - 0.04, Math.cos(a) * w * 0.33], 8);
  }
  k.ring(F, w * 0.36, 0.012, 0.12, 0, 0, 28);
};

const sideTable: Builder = (k, c, def) => {
  const [w, , h] = def.size;
  const T = wood(c('top'));
  const F = powder(c('frame'));
  roundTop(k, T, w / 2, h, 0.03, 32);
  k.post(F, 0.022, 0.015, h - 0.03, 0, 0, 12);
  k.lathe(F, [[0, 0], [w * 0.36, 0], [w * 0.36, 0.012], [w * 0.3, 0.022], [0, 0.026]], [0, 0, 0], 28);
};

const gardenStool: Builder = (k, c, def) => {
  const [w, , h] = def.size;
  const r = w / 2;
  k.lathe(
    ceramic(c('glaze')),
    [
      [0, 0],
      [r * 0.74, 0],
      [r * 0.82, h * 0.06],
      [r, h * 0.42],
      [r, h * 0.58],
      [r * 0.82, h * 0.94],
      [r * 0.74, h],
      [0, h],
    ],
    [0, 0, 0],
    28,
  );
};

const rockingChair: Builder = (k, c, def) => {
  const W = wood(c('wood'));
  const [, D] = def.size;
  const R = 1.25;
  const zEnd = D / 2 - 0.005;
  const p0 = -Math.asin(zEnd / R);
  const p1 = Math.asin(zEnd / R);
  const outer: V2[] = [];
  const inner: V2[] = [];
  for (let i = 0; i <= 16; i++) {
    const p = lerp(p0, p1, i / 16);
    outer.push([R * Math.sin(p), R - R * Math.cos(p)]);
    inner.push([(R - 0.045) * Math.sin(p), R - (R - 0.045) * Math.cos(p)]);
  }
  const rocker = polyShape([...outer, ...inner.reverse()]);
  const sx = 0.27;
  const top = (z: number) => R - Math.sqrt(R * R - z * z) + 0.045;
  for (const s of [-1, 1]) {
    k.geo(W, extrudeSide(rocker, 0.035), [s * sx, 0, 0]);
    k.rod(W, 0.02, [s * sx, top(0.24) - 0.01, 0.24], [s * sx, 0.64, 0.25], 8);
    k.rod(W, 0.021, [s * sx, top(-0.22) - 0.01, -0.22], [s * sx, 1.08, -0.4], 8);
    k.rod(W, 0.012, [s * sx, 0.2, 0.24], [s * sx, 0.2, -0.243], 6);
    k.rblk(W, [0.085, 0.025, 0.66], 0.008, [s * (sx + 0.012), 0.64, -0.02]);
  }
  const zb = (y: number) => -0.22 - ((y - 0.07) / 1.01) * 0.18;
  k.rblk(W, [0.52, 0.03, 0.47], 0.01, [0, 0.42, 0.01]);
  k.box(W, [0.54, 0.05, 0.03], [0, 0.4, 0.25]);
  k.board(W, [-sx, 1.03, zb(1.03)], [sx, 1.03, zb(1.03)], 0.09, 0.025, [0, 1, -0.18]);
  k.board(W, [-sx, 0.53, zb(0.53)], [sx, 0.53, zb(0.53)], 0.05, 0.022, [0, 1, -0.18]);
  for (let i = 0; i < 6; i++) {
    const x = -0.19 + i * 0.076;
    k.rod(W, 0.01, [x, 0.55, zb(0.55)], [x, 1.0, zb(1.0)], 6);
  }
};

function swingBench(k: Kit, W: Mat, F: Mat, topY: number): void {
  const sw = 1.5;
  const hx = sw / 2;
  for (let i = 0; i < 6; i++) k.box(W, [sw - 0.04, 0.022, 0.068], [0, 0.455 - i * 0.006, 0.24 - i * 0.082]);
  for (const s of [-1, 1]) {
    k.box(W, [0.04, 0.07, 0.56], [s * (hx - 0.04), 0.41, 0.02]);
    k.box(W, [0.04, 0.04, 0.56], [s * (hx - 0.02), 0.655, 0.04]);
    k.box(W, [0.04, 0.24, 0.04], [s * (hx - 0.02), 0.535, 0.28]);
    k.board(W, [s * (hx - 0.04), 0.42, -0.2], [s * (hx - 0.04), 0.9, -0.3], 0.06, 0.04, [0, 0, 1]);
    // chains: front (arm) and back (top of back)
    k.rod(F, 0.005, [s * (hx - 0.02), 0.68, 0.28], [s * (hx - 0.02), topY, 0.0], 4);
    k.rod(F, 0.005, [s * (hx - 0.04), 0.9, -0.3], [s * (hx - 0.02), topY, 0.0], 4);
  }
  k.box(W, [sw, 0.05, 0.03], [0, 0.4, 0.3]);
  for (let i = 0; i < 5; i++) {
    const t = i / 4;
    k.box(W, [sw - 0.1, 0.07, 0.02], [0, lerp(0.5, 0.86, t), lerp(-0.215, -0.29, t)], [-0.2, 0, 0]);
  }
}

const porchSwing: Builder = (k, c) => {
  const W = wood(c('wood'));
  const Fr = wood(c('frame'));
  const M = powder('#2b2b2b');
  swingBench(k, W, M, 2.0);
  for (const s of [-1, 1]) {
    const x = s * 1.12;
    k.board(Fr, [x, 0.017, 0.755], [x, 2.0, 0.02], 0.09, 0.09, [0, 0, 1]);
    k.board(Fr, [x, 0.017, -0.755], [x, 2.0, -0.02], 0.09, 0.09, [0, 0, 1]);
    k.box(Fr, [0.05, 0.09, 0.9], [x, 0.85, 0]);
    k.board(Fr, [x, 1.55, 0], [s * 0.85, 2.0, 0], 0.07, 0.05, [0, 0, 1]);
  }
  k.blk(Fr, [2.4, 0.12, 0.1], [0, 2.0, 0]);
};

const hammock: Builder = (k, c) => {
  const S = powder(c('frame'));
  const Fb = canvas(c('fabric'));
  const Wd = wood('#9a7650');
  const Rope = matte('#d8ccb4');
  k.rod(S, 0.032, [-1.5, 0.035, 0], [1.5, 0.035, 0], 10);
  for (const s of [-1, 1]) {
    k.rod(S, 0.03, [s * 1.0, 0.03, -0.57], [s * 1.0, 0.03, 0.57], 10);
    k.tube(S, [[s * 1.35, 0.035, 0], [s * 1.62, 0.09, 0], [s * 1.84, 0.42, 0], [s * 1.94, 0.85, 0], [s * 1.95, 1.12, 0]], 0.032, 24, 8);
    k.torus(S, 0.03, 0.008, [s * 1.92, 1.11, 0], [0, 0, 0], 6, 12);
    k.rod(Wd, 0.018, [s * 1.3, 0.97, -0.47], [s * 1.3, 0.97, 0.47], 8);
    for (let i = 0; i < 5; i++) k.rod(Rope, 0.004, [s * 1.3, 0.97, -0.44 + i * 0.22], [s * 1.9, 1.1, 0], 3);
  }
  k.geo(
    Fb,
    surfaceGeo(18, 6, (u, v) => {
      const su = Math.sin(PI * u);
      return [lerp(-1.29, 1.29, u), 0.97 - 0.47 * su - 0.07 * Math.sin(PI * v) * Math.pow(su, 0.6), lerp(-0.45, 0.45, v)];
    }),
  );
};

const daybed: Builder = (k, c, def) => {
  const [W, D, H] = def.size;
  const F = wood(c('frame'));
  const C = fabric(c('cushion'));
  const Cn = canvas(c('canopy'));
  const hw = W / 2 - 0.03;
  const hd = D / 2 - 0.03;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.sq(F, 0.06, 0, H - 0.03, sx * hw, sz * hd);
  k.rblk(F, [W - 0.06, 0.28, D - 0.06], 0.02, [0, 0.08, 0]);
  k.cushion(C, [W - 0.16, 0.16, D - 0.14], [0, 0.44, 0.01]);
  k.blk(F, [W - 0.12, 0.42, 0.05], [0, 0.36, -hd]);
  for (const sx of [-1, 1]) k.blk(F, [0.05, 0.26, D - 0.12], [sx * hw, 0.36, 0]);
  for (let i = -1; i <= 1; i++) k.cushion(C, [0.6, 0.44, 0.14], [i * 0.62, 0.74, -hd + 0.12], [-0.18, 0, 0]);
  apron(k, F, W, D, H - 0.06, 0.06, 0.05);
  k.box(Cn, [W, 0.02, D], [0, H - 0.01, 0]);
  const vh = 0.16;
  k.box(Cn, [W, vh, 0.01], [0, H - vh / 2, D / 2 - 0.005]);
  k.box(Cn, [W, vh, 0.01], [0, H - vh / 2, -D / 2 + 0.005]);
  k.box(Cn, [0.01, vh, D], [W / 2 - 0.005, H - vh / 2, 0]);
  k.box(Cn, [0.01, vh, D], [-W / 2 + 0.005, H - vh / 2, 0]);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      k.lathe(Cn, [[0.13, 0.3], [0.1, 0.7], [0.045, 1.0], [0.09, 1.3], [0.12, H - 0.16], [0, H - 0.16]], [sx * (hw - 0.12), 0, sz * (hd - 0.1)], 10);
    }
  }
};

const eggChair: Builder = (k, c) => {
  k.recenter = true;
  const shell: Mat = { ...matte(c('frame')), double: true };
  const C = fabric(c('cushion'));
  const St = powder('#2a2a2a');
  k.lathe(St, [[0, 0], [0.33, 0], [0.33, 0.025], [0.3, 0.045], [0.06, 0.065], [0, 0.065]], [0, 0, 0], 28);
  k.tube(St, [[0, 0.05, -0.27], [0, 0.45, -0.5], [0, 1.1, -0.56], [0, 1.62, -0.42], [0, 1.9, -0.14], [0, 1.95, 0.02]], 0.03, 40, 8);
  k.rod(St, 0.008, [0, 1.94, 0.02], [0, 1.74, 0], 6);
  const low: V2[] = [[0, 0.3], [0.2, 0.32], [0.32, 0.4], [0.4, 0.55]];
  const mid: V2[] = [[0.4, 0.55], [0.43, 0.75], [0.42, 0.95], [0.38, 1.15], [0.3, 1.38]];
  const hi: V2[] = [[0.3, 1.38], [0.18, 1.6], [0.07, 1.72], [0, 1.75]];
  k.lathe(shell, low, [0, 0, 0], 28);
  k.lathe(shell, mid, [0, 0, 0], 28, undefined, 0.95, TAU - 1.9);
  k.lathe(shell, hi, [0, 0, 0], 28);
  k.ring(shell, 0.4, 0.02, 0.55, 0, 0, 28);
  k.sphere(C, 1, [0, 0.45, 0.02], 16, [0.34, 0.08, 0.32]);
  k.cushion(C, [0.48, 0.5, 0.12], [0, 0.82, -0.26], [-0.22, 0, 0]);
};

const gardenBench: Builder = (k, c, def) => {
  const W = wood(c('wood'));
  const F = { ...powder(c('frame')), rough: 0.7 };
  const hx = def.size[0] / 2;
  for (const s of [-1, 1]) {
    const x = s * (hx - 0.05);
    k.board(F, [x, 0, 0.27], [x, 0.64, 0.25], 0.05, 0.04, [0, 0, 1]);
    k.board(F, [x, 0, -0.2], [x, 0.42, -0.17], 0.05, 0.04, [0, 0, 1]);
    k.board(F, [x, 0.4, -0.17], [x, 0.85, -0.3], 0.05, 0.04, [0, 0, 1]);
    k.board(F, [x, 0.39, 0.29], [x, 0.37, -0.2], 0.05, 0.04, [0, 1, 0]);
    k.board(F, [x, 0.64, 0.3], [x, 0.64, -0.24], 0.05, 0.035, [1, 0, 0]);
    k.cyl(F, 0.03, 0.05, [x, 0.615, 0.3], 12, [0, 0, PI / 2]);
  }
  for (let i = 0; i < 5; i++) k.box(W, [hx * 2, 0.025, 0.07], [0, 0.415 - i * 0.004, 0.25 - i * 0.09]);
  for (let i = 0; i < 4; i++) {
    const t = i / 3;
    const y = lerp(0.5, 0.8, t);
    const z = lerp(-0.2, -0.29, t) + 0.025;
    k.board(W, [-hx, y, z], [hx, y, z], 0.07, 0.022, [0, 0.44, -0.13]);
  }
};

const benchBackless: Builder = (k, c, def) => {
  const [w, d, h] = def.size;
  const W = wood(c('wood'));
  const n = 4;
  const g = 0.02;
  const sw = (d - g * (n - 1)) / n;
  for (let i = 0; i < n; i++) k.rblk(W, [w, 0.03, sw], 0.005, [0, h - 0.03, -d / 2 + sw / 2 + i * (sw + g)]);
  for (const s of [-1, 1]) {
    const x = s * (w / 2 - 0.15);
    for (const z of [-d / 2 + 0.06, d / 2 - 0.06]) k.sq(W, 0.065, 0, h - 0.09, x, z);
    k.blk(W, [0.065, 0.06, d - 0.03], [x, h - 0.09, 0]);
  }
  k.blk(W, [w - 0.3, 0.06, 0.04], [0, 0.12, 0]);
};

const benchStone: Builder = (k, c, def) => {
  const [w, d, h] = def.size;
  const S = stone(c('stone'));
  k.rblk(S, [w, 0.09, d], 0.015, [0, h - 0.09, 0]);
  for (const s of [-1, 1]) k.rblk(S, [0.3, h - 0.09, d - 0.08], 0.012, [s * (w / 2 - 0.25), 0, 0]);
};

const glider: Builder = (k, c, def) => {
  const [w, d] = def.size;
  const F = powder(c('frame'));
  const C = fabric(c('cushion'));
  const hx = w / 2 - 0.03;
  const hz = d / 2 - 0.03;
  for (const s of [-1, 1]) {
    k.rod(F, 0.018, [s * hx, 0.02, -hz], [s * hx, 0.02, hz], 8);
    k.rod(F, 0.016, [s * hx, 0.02, hz - 0.05], [s * hx, 0.3, 0.2], 8);
    k.rod(F, 0.016, [s * hx, 0.02, -hz + 0.05], [s * hx, 0.3, -0.2], 8);
    k.rod(F, 0.014, [s * hx, 0.3, 0.2], [s * (hx - 0.05), 0.36, 0.24], 6);
    k.rod(F, 0.014, [s * hx, 0.3, -0.2], [s * (hx - 0.05), 0.36, -0.2], 6);
    k.tube(F, [[s * (hx - 0.04), 0.4, 0.26], [s * (hx - 0.03), 0.6, 0.27], [s * (hx - 0.03), 0.63, 0.05], [s * (hx - 0.04), 0.62, -0.22]], 0.016, 16, 8);
  }
  for (const z of [-hz, hz]) k.rod(F, 0.018, [-hx, 0.02, z], [hx, 0.02, z], 8);
  k.rblk(F, [w - 0.14, 0.05, 0.56], 0.015, [0, 0.36, 0.02]);
  k.rbox(F, [w - 0.14, 0.5, 0.035], 0.012, [0, 0.66, -0.27], [-0.2, 0, 0]);
  k.cushion(C, [w - 0.18, 0.08, 0.52], [0, 0.45, 0.04]);
  k.cushion(C, [w - 0.18, 0.4, 0.08], [0, 0.69, -0.22], [-0.2, 0, 0]);
};

const slingChair: Builder = (k, c, def) => {
  const [w] = def.size;
  const F = powder(c('frame'));
  const S = canvas(c('sling'));
  const hx = w / 2 - 0.02;
  for (const s of [-1, 1]) {
    const x = s * hx;
    k.rod(F, 0.014, [x, 0, 0.32], [x, 0.62, 0.3], 8);
    k.rod(F, 0.014, [x, 0, -0.27], [x, 0.94, -0.36], 8);
    k.rod(F, 0.013, [x, 0.62, 0.33], [x, 0.62, -0.32], 8);
    k.rod(F, 0.012, [x, 0.38, 0.3], [x, 0.32, -0.3], 6);
  }
  k.rod(F, 0.013, [-hx, 0.38, 0.3], [hx, 0.38, 0.3], 8);
  k.rod(F, 0.013, [-hx, 0.92, -0.355], [hx, 0.92, -0.355], 8);
  k.rod(F, 0.012, [-hx, 0.1, -0.29], [hx, 0.1, -0.29], 6);
  const path: V2[] = [[0.92, -0.35], [0.66, -0.31], [0.46, -0.24], [0.37, -0.1], [0.36, 0.1], [0.38, 0.29]];
  const at = (u: number): V2 => {
    const f = u * (path.length - 1);
    const i = Math.min(path.length - 2, Math.floor(f));
    const t = f - i;
    return [lerp(path[i][0], path[i + 1][0], t), lerp(path[i][1], path[i + 1][1], t)];
  };
  k.geo(
    S,
    surfaceGeo(10, 6, (u, v) => {
      const p = at(u);
      return [lerp(-hx + 0.01, hx - 0.01, v), p[0] - 0.035 * Math.sin(PI * v), p[1]];
    }),
  );
};

const beanBag: Builder = (k, c, def) => {
  const [w, d, h] = def.size;
  const C = fabric(c('fabric'));
  k.sphere(C, 1, [0, 0.21, 0.03], 18, [w / 2, 0.21, d / 2 - 0.03]);
  k.sphere(C, 1, [0, h - 0.3, -d / 2 + 0.26], 18, [w * 0.47, 0.3, 0.26], [-0.5, 0, 0]);
  k.sphere(C, 1, [0, 0.36, 0.05], 14, [w * 0.36, 0.08, d * 0.32]);
};

export const LOUNGE: Record<string, Builder> = {
  'adirondack-chair': adirondack,
  'lounge-chair': loungeChair,
  'chaise-lounge': (k, c, def) => chaise(k, c, def),
  'outdoor-sofa': sofaN(3),
  loveseat: sofaN(2),
  'sectional-sofa': sectional,
  ottoman,
  'coffee-table': coffeeTable,
  'coffee-table-round': coffeeTableRound,
  'side-table': sideTable,
  'garden-stool': gardenStool,
  'rocking-chair': rockingChair,
  'porch-swing': porchSwing,
  hammock,
  daybed,
  'egg-chair': eggChair,
  'garden-bench': gardenBench,
  'bench-backless': benchBackless,
  'bench-stone': benchStone,
  glider,
  'sling-chair': slingChair,
  'bean-bag': beanBag,
};

function chaise(k: Kit, c: (key: string) => string, def: { size: [number, number, number] }): void {
  const [W, D] = def.size;
  const F = powder(c('frame'));
  const C = fabric(c('cushion'));
  const hw = W / 2;
  const hd = D / 2;
  const railY = 0.28;
  for (const s of [-1, 1]) {
    k.rbox(F, [0.04, 0.06, D - 0.02], 0.012, [s * (hw - 0.02), railY, 0]);
    k.sq(F, 0.04, 0, railY, s * (hw - 0.02), hd - 0.06);
    k.sq(F, 0.04, 0, railY, s * (hw - 0.02), -hd + 0.08);
  }
  k.box(F, [W - 0.08, 0.04, 0.04], [0, railY, hd - 0.04]);
  k.box(F, [W - 0.08, 0.04, 0.04], [0, railY, -hd + 0.06]);
  const hingeZ = -0.28;
  const base = railY + 0.03;
  k.box(F, [W - 0.08, 0.02, hd - 0.02 - hingeZ], [0, base - 0.01, (hingeZ + hd - 0.02) / 2]);
  k.cushion(C, [W - 0.06, 0.09, hd - 0.02 - hingeZ], [0, base + 0.045, (hingeZ + hd - 0.02) / 2]);
  const a = 40 * DEG;
  const L = 0.76;
  const ny = Math.cos(a);
  const nz = Math.sin(a);
  const cz = hingeZ - (Math.cos(a) * L) / 2;
  const cy = base + (Math.sin(a) * L) / 2;
  k.box(F, [W - 0.08, 0.02, L], [0, cy - ny * 0.01, cz - nz * 0.01], [a, 0, 0]);
  k.cushion(C, [W - 0.06, 0.09, L], [0, cy + ny * 0.045, cz + nz * 0.045], [a, 0, 0]);
  for (const s of [-1, 1]) k.rod(F, 0.012, [s * (hw - 0.06), railY, -0.62], [s * (hw - 0.06), cy - 0.05, cz + 0.05], 6);
}
