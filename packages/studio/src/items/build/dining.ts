// Dining tables, chairs, stools, picnic tables and sets.
import { type Builder, type Kit, type Mat, PI, TAU, apron, fabric, legs4, lerp, matte, powder, wood } from './prims';
import { LOUNGE } from './lounge';

export interface ChairOpts {
  w: number;
  d: number;
  h: number;
  seatH?: number;
  arms?: boolean;
  frame: Mat;
  seat: Mat;
}

/** Framed dining chair with cushion seat and sling back. Seat opens toward +Z. */
export function diningChair(k: Kit, o: ChairOpts): void {
  const seatH = o.seatH ?? 0.45;
  const lt = 0.028;
  const hx = o.w / 2 - lt / 2 - (o.arms ? 0.02 : 0);
  const zf = o.d / 2 - lt / 2 - (o.arms ? 0.02 : 0);
  const zr = -o.d / 2 + 0.06;
  const zTop = -o.d / 2 + lt / 2;
  const railY = seatH - 0.07;
  const F = o.frame;
  const S = o.seat;
  const zAt = (y: number) => zr + ((y - railY) / (o.h - railY)) * (zTop - zr);
  for (const s of [-1, 1]) {
    const x = s * hx;
    k.sq(F, lt, 0, o.arms ? 0.665 : railY + 0.02, x, zf);
    k.sq(F, lt, 0, railY, x, zr);
    k.board(F, [x, railY - 0.01, zr], [x, o.h, zTop], lt, lt, [1, 0, 0]);
    k.box(F, [lt, 0.04, zf - zr], [x, railY, (zf + zr) / 2]);
    k.box(F, [lt * 0.8, lt * 0.8, zf - zr], [x, 0.14, (zf + zr) / 2]);
    if (o.arms) {
      const ax = s * (hx + 0.012);
      k.board(F, [ax, 0.665, zAt(0.665)], [ax, 0.665, zf + 0.02], 0.05, 0.025, [1, 0, 0]);
    }
  }
  k.box(F, [2 * hx, 0.04, lt], [0, railY, zf]);
  k.box(F, [2 * hx, 0.04, lt], [0, railY, zr]);
  k.rbox(S, [2 * hx - 0.012, 0.05, zf - zr + 0.025], 0.016, [0, seatH - 0.025, (zf + zr) / 2 + 0.005], undefined, 2);
  k.board(S, [0, seatH + 0.1, zAt(seatH + 0.1) + 0.004], [0, o.h - 0.06, zAt(o.h - 0.06) + 0.004], 2 * hx - lt, 0.016, [1, 0, 0]);
  k.board(F, [-hx, o.h - 0.025, zAt(o.h - 0.025)], [hx, o.h - 0.025, zAt(o.h - 0.025)], 0.05, lt, [0, 1, 0]);
}

/** Bistro chair: round seat, splayed legs, hoop back. Local size about 0.42 x 0.48 x 0.88. */
export function bistroChair(k: Kit, F: Mat): void {
  k.lathe(F, [[0, 0.44], [0.19, 0.44], [0.2, 0.45], [0.19, 0.46], [0, 0.46]], [0, 0, 0.02], 24);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      k.rod(F, 0.011, [sx * 0.19, 0, sz * 0.2 + 0.01], [sx * 0.13, 0.44, sz * 0.13 + 0.02], 6);
    }
  }
  k.ring(F, 0.17, 0.007, 0.16, 0, 0.015, 24, 4);
  k.tube(
    F,
    [
      [-0.15, 0.45, -0.1],
      [-0.18, 0.66, -0.18],
      [-0.13, 0.85, -0.225],
      [0, 0.875, -0.235],
      [0.13, 0.85, -0.225],
      [0.18, 0.66, -0.18],
      [0.15, 0.45, -0.1],
    ],
    0.012,
    28,
    6,
  );
  for (const x of [-0.06, 0, 0.06]) k.rod(F, 0.007, [x, 0.46, -0.13], [x * 1.4, 0.85, -0.228], 5);
}

export const roundTop = (k: Kit, m: Mat, r: number, top: number, t: number, segs = 36): void =>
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

function rectTable(k: Kit, T: Mat, F: Mat, w: number, d: number, h: number): void {
  k.slab(T, w, d, 0.035, 0.03, [0, h - 0.035, 0]);
  legs4(k, F, w, d, 0, h - 0.035, 0.055, 0.05);
  apron(k, F, w - 0.12, d - 0.12, h - 0.075, 0.07, 0.025);
  k.cyl(matte('#161616'), 0.026, 0.002, [0, h + 0.0005, 0], 12);
}

function roundTable(k: Kit, T: Mat, F: Mat, w: number, h: number): void {
  roundTop(k, T, w / 2, h, 0.035);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * TAU + PI / 4;
    const r = w * 0.32;
    k.sq(F, 0.045, 0, h - 0.035, Math.sin(a) * r, Math.cos(a) * r);
  }
  k.ring(F, w * 0.32 * Math.SQRT2 * 0.71, 0.014, h - 0.07, 0, 0, 32);
  k.ring(F, w * 0.32 * Math.SQRT2 * 0.71, 0.01, 0.2, 0, 0, 32);
  k.cyl(matte('#161616'), 0.026, 0.002, [0, h + 0.0005, 0], 12);
}

const tableRect: Builder = (k, c, def) => {
  const [w, d, h] = def.size;
  rectTable(k, wood(c('top')), powder(c('frame')), w, d, h);
};

const tableRound: Builder = (k, c, def) => {
  const [w, , h] = def.size;
  roundTable(k, wood(c('top')), powder(c('frame')), w, h);
};

const farmhouse: Builder = (k, c, def) => {
  const [w, d, h] = def.size;
  const W = wood(c('wood'));
  const n = 5;
  const gap = 0.006;
  const pw = (d - gap * (n - 1)) / n;
  for (let i = 0; i < n; i++) k.rblk(W, [w, 0.04, pw], 0.006, [0, h - 0.04, -d / 2 + pw / 2 + i * (pw + gap)]);
  for (const s of [-1, 1]) {
    const x = s * (w / 2 - 0.3);
    k.blk(W, [0.09, 0.07, d - 0.12], [x, 0, 0]);
    k.blk(W, [0.09, 0.06, d - 0.16], [x, h - 0.1, 0]);
    k.blk(W, [0.08, h - 0.17, 0.12], [x, 0.07, 0]);
  }
  k.blk(W, [w - 0.6, 0.1, 0.06], [0, 0.22, 0]);
};

const chair =
  (arms: boolean): Builder =>
  (k, c, def) => {
    const [w, d, h] = def.size;
    diningChair(k, { w, d, h, arms, frame: powder(c('frame')), seat: fabric(c('seat')) });
  };

const barTable: Builder = (k, c, def) => {
  const [w, d, h] = def.size;
  const F = powder(c('frame'));
  k.slab(wood(c('top')), w, d, 0.035, 0.03, [0, h - 0.035, 0]);
  legs4(k, F, w, d, 0, h - 0.035, 0.045, 0.05);
  apron(k, F, w - 0.11, d - 0.11, h - 0.07, 0.06, 0.025);
  apron(k, F, w - 0.11, d - 0.11, 0.3, 0.025, 0.025);
};

const barStool: Builder = (k, c, def) => {
  const [w, d, h] = def.size;
  const F = powder(c('frame'));
  const S = fabric(c('seat'));
  const seatH = 0.76;
  const hx = w / 2 - 0.015;
  const hz = d / 2 - 0.015;
  for (const sx of [-1, 1]) {
    k.board(F, [sx * hx, 0, hz - 0.02], [sx * (hx - 0.03), seatH - 0.05, 0.17], 0.026, 0.026, [1, 0, 0]);
    k.board(F, [sx * hx, 0, -hz + 0.07], [sx * (hx - 0.03), seatH - 0.05, -0.15], 0.026, 0.026, [1, 0, 0]);
    k.board(F, [sx * (hx - 0.03), seatH - 0.06, -0.15], [sx * (hx - 0.03), h, -hz], 0.026, 0.026, [1, 0, 0]);
  }
  apron(k, F, 2 * hx - 0.02, 0.4, 0.3, 0.022, 0.022);
  apron(k, F, 2 * (hx - 0.03) + 0.026, 0.36, seatH - 0.06, 0.03, 0.024);
  k.rbox(S, [2 * (hx - 0.03) + 0.04, 0.05, 0.42], 0.016, [0, seatH - 0.025, 0.01], undefined, 2);
  const zAt = (y: number) => lerp(-0.15, -hz, (y - (seatH - 0.06)) / (h - seatH + 0.06));
  k.board(S, [0, 0.86, zAt(0.86) + 0.004], [0, h - 0.04, zAt(h - 0.04) + 0.004], 2 * (hx - 0.03) - 0.02, 0.016, [1, 0, 0]);
  k.board(F, [-(hx - 0.03), h - 0.022, zAt(h - 0.022)], [hx - 0.03, h - 0.022, zAt(h - 0.022)], 0.044, 0.026, [0, 1, 0]);
};

const picnic: Builder = (k, c, def) => {
  const [w, d, h] = def.size;
  const W = wood(c('wood'));
  const bw = 0.14;
  const gap = 0.01;
  const topD = 5 * bw + 4 * gap;
  for (let i = 0; i < 5; i++) k.rblk(W, [w, 0.04, bw], 0.005, [0, h - 0.04, -topD / 2 + bw / 2 + i * (bw + gap)]);
  const benchZ = d / 2 - bw - gap / 2;
  for (const s of [-1, 1]) {
    for (const j of [0, 1]) k.rblk(W, [w, 0.04, bw], 0.005, [0, 0.41, s * (benchZ + (j === 0 ? -bw / 2 - gap / 2 : bw / 2 + gap / 2))]);
  }
  for (const s of [-1, 1]) {
    const x = s * (w / 2 - 0.25);
    k.board(W, [x, 0.032, d / 2 - 0.1], [x, h - 0.04, 0.18], 0.1, 0.04, [0, 0, 1]);
    k.board(W, [x, 0.032, -d / 2 + 0.1], [x, h - 0.04, -0.18], 0.1, 0.04, [0, 0, 1]);
    k.blk(W, [0.045, 0.09, d - 0.02], [x + s * 0.045, 0.32, 0]);
    k.blk(W, [0.045, 0.07, topD - 0.04], [x + s * 0.045, h - 0.11, 0]);
  }
  k.board(W, [-(w / 2 - 0.27), 0.37, 0], [w / 2 - 0.27, 0.37, 0], 0.09, 0.045, [0, 1, 0]);
};

const bistroSet: Builder = (k, c, def) => {
  const F = powder(c('frame'));
  const T = powder(c('top'));
  const [w] = def.size;
  roundTop(k, T, 0.3, 0.72, 0.02, 32);
  k.post(F, 0.022, 0.03, 0.7, 0, 0, 10);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * TAU;
    k.rod(F, 0.012, [0, 0.12, 0], [Math.sin(a) * 0.24, 0.005, Math.cos(a) * 0.24], 6);
    k.sphere(F, 0.016, [Math.sin(a) * 0.24, 0.016, Math.cos(a) * 0.24], 8);
  }
  const off = w / 2 - 0.235;
  k.group([-off, 0, 0], PI / 2, () => bistroChair(k, F));
  k.group([off, 0, 0], -PI / 2, () => bistroChair(k, F));
};

const diningSet4: Builder = (k, c, def) => {
  const [w] = def.size;
  const T = wood(c('top'));
  const F = powder(c('frame'));
  const S = fabric(c('seat'));
  roundTable(k, T, F, 1.2, 0.75);
  const R = w / 2 - 0.3;
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * TAU;
    k.group([Math.sin(a) * R, 0, Math.cos(a) * R], a + PI, () => diningChair(k, { w: 0.55, d: 0.6, h: 0.9, frame: F, seat: S }));
  }
};

const diningSet6: Builder = (k, c, def) => {
  const [w, d] = def.size;
  const T = wood(c('top'));
  const F = powder(c('frame'));
  const S = fabric(c('seat'));
  rectTable(k, T, F, 1.8, 0.95, 0.75);
  const zc = d / 2 - 0.3;
  for (const x of [-0.45, 0.45]) {
    k.group([x, 0, zc], PI, () => diningChair(k, { w: 0.55, d: 0.6, h: 0.9, frame: F, seat: S }));
    k.group([x, 0, -zc], 0, () => diningChair(k, { w: 0.55, d: 0.6, h: 0.9, frame: F, seat: S }));
  }
  const xc = w / 2 - 0.3;
  k.group([xc, 0, 0], -PI / 2, () => diningChair(k, { w: 0.62, d: 0.6, h: 0.9, arms: true, frame: F, seat: S }));
  k.group([-xc, 0, 0], PI / 2, () => diningChair(k, { w: 0.62, d: 0.6, h: 0.9, arms: true, frame: F, seat: S }));
};

export const DINING: Record<string, Builder> = {
  'dining-table-round': tableRound,
  'dining-table-6': tableRect,
  'dining-table-8': tableRect,
  'farmhouse-table': farmhouse,
  'dining-chair': chair(false),
  'dining-armchair': chair(true),
  'bar-table': barTable,
  'bar-stool': barStool,
  'picnic-table': picnic,
  'bistro-set': bistroSet,
  'dining-set-4': diningSet4,
  'dining-set-6': diningSet6,
  'dining-bench': LOUNGE['bench-backless'],
};
