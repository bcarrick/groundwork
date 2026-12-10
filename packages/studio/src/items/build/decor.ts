// Garden decor: birdbaths, sculpture, signage, small accessories.
import {
  type Builder,
  type Kit,
  type Mat,
  type V2,
  type V3,
  PI,
  TAU,
  canvas,
  circlePath,
  extrudeFront,
  extrudeSide,
  fabric,
  glass,
  glow,
  lerp,
  matte,
  metal,
  polyShape,
  powder,
  rubber,
  skin,
  stone,
  surfaceGeo,
  water,
  wood,
  frustumBoxGeo,
} from './prims';

const birdbath: Builder = (k, c, def) => {
  const [w, , h] = def.size;
  const S = stone(c('stone'), 0.85);
  const R = w / 2;
  k.lathe(S, [[0, 0], [0.17, 0], [0.17, 0.05], [0.1, 0.1], [0.07, 0.2], [0.065, h - 0.2], [0.12, h - 0.13], [R * 0.75, h - 0.07], [R, h - 0.03], [R, h], [R - 0.03, h], [R - 0.05, h - 0.04], [0, h - 0.06]], [0, 0, 0], 28);
  k.cyl(water(), R - 0.045, 0.006, [0, h - 0.035, 0], 24);
};

const statueAbstract: Builder = (k, c) => {
  const w = 0.45;
  const h = 1.5;
  const S = stone(c('stone'), 0.6);
  const P = stone(c('plinth'), 0.9);
  k.rblk(P, [w * 0.85, 0.3, w * 0.85], 0.01, [0, 0, 0]);
  const n = 8;
  const sh = (h - 0.3) / n;
  for (let i = 0; i < n; i++) {
    const s = 1 - Math.abs(i - n * 0.55) / n;
    k.rbox(S, [w * 0.95 * (0.6 + 0.4 * s), sh * 0.9, w * 0.3], 0.03, [Math.sin(i * 0.7) * 0.03, 0.3 + sh * (i + 0.5), 0], [0, i * 0.32, 0], 2);
  }
};

const sculptureRing: Builder = (k, c, def) => {
  const [w, d] = def.size;
  const M = metal(c('metal'), 0.25, 0.9);
  const R = w / 2 - 0.05;
  k.rblk(stone(c('base'), 0.85), [0.6, 0.1, d], 0.01, [0, 0, 0]);
  k.torus(M, R, 0.05, [0, 0.1 + R + 0.02, 0], [0, 0, 0], 12, 40);
};

const sundial: Builder = (k, c, def) => {
  const S = stone(c('stone'), 0.85);
  const B = metal(c('dial'), 0.45, 0.8);
  k.lathe(S, [[0, 0], [0.2, 0], [0.2, 0.06], [0.13, 0.1], [0.1, 0.18], [0.09, 0.7], [0.14, 0.78], [0.16, 0.83], [0, 0.83]], [0, 0, 0], 24);
  k.cyl(B, 0.17, 0.02, [0, 0.84, 0], 32);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * TAU;
    k.box(B, [0.008, 0.006, 0.03], [Math.sin(a) * 0.14, 0.853, Math.cos(a) * 0.14], [0, a, 0]);
  }
  k.geo(B, extrudeSide(polyShape([[0.12, 0], [-0.12, 0], [0.1, 0.1]]), 0.008), [0, 0.85, 0]);
};

const obelisk: Builder = (k, c, def) => {
  const [w, , h] = def.size;
  const F = powder(c('frame'));
  const b = w / 2 - 0.015;
  const top = h - 0.12;
  const at = (y: number) => lerp(b, 0.03, y / top);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.rod(F, 0.012, [sx * b, 0, sz * b], [sx * 0.03, top, sz * 0.03], 6);
  for (let y = 0.25; y < top - 0.1; y += 0.3) {
    const r = at(y);
    for (const s of [-1, 1]) {
      k.rod(F, 0.007, [-r, y, s * r], [r, y, s * r], 4);
      k.rod(F, 0.007, [s * r, y, -r], [s * r, y, r], 4);
    }
  }
  k.post(F, 0.012, top - 0.02, top + 0.05, 0, 0, 6);
  k.sphere(F, 0.05, [0, h - 0.05, 0], 10);
};

const armillary: Builder = (k, c) => {
  const S = stone(c('stone'), 0.85);
  const M = metal(c('metal'), 0.5, 0.7);
  k.lathe(S, [[0, 0], [0.22, 0], [0.22, 0.06], [0.14, 0.1], [0.1, 0.2], [0.09, 0.6], [0.15, 0.66], [0.15, 0.7], [0, 0.7]], [0, 0, 0], 24);
  const cy = 1.0;
  k.post(M, 0.015, 0.7, cy - 0.28, 0, 0, 8);
  k.torus(M, 0.28, 0.012, [0, cy, 0], [0, 0, 0], 6, 36);
  k.torus(M, 0.27, 0.01, [0, cy, 0], [PI / 2, 0, 0.4], 6, 36);
  k.torus(M, 0.27, 0.01, [0, cy, 0], [PI / 2 + 0.41, 0, 0], 6, 36);
  k.torus(M, 0.27, 0.01, [0, cy, 0], [0, PI / 2, 0], 6, 36);
  const a = 0.7;
  k.rod(M, 0.008, [0, cy - Math.cos(a) * 0.3, -Math.sin(a) * 0.3], [0, cy + Math.cos(a) * 0.3, Math.sin(a) * 0.3], 6);
};

const gazingBall: Builder = (k, c, def) => {
  const [, , h] = def.size;
  const S = stone(c('stand'), 0.85);
  const r = 0.13;
  const top = h - 2 * r + 0.02;
  k.lathe(S, [[0, 0], [0.15, 0], [0.15, 0.04], [0.09, 0.08], [0.06, 0.2], [0.05, top - 0.12], [0.09, top - 0.04], [0.08, top], [0, top]], [0, 0, 0], 24);
  k.sphere(metal(c('ball'), 0.08, 0.9), r, [0, h - r, 0], 24);
};

const windChime: Builder = (k, c) => {
  k.recenter = true;
  const F = powder('#2b2b2b');
  const M = metal(c('chime'), 0.3, 0.9);
  const hx = 0.15;
  k.tube(F, [[-0.2, 0, 0], [-0.2, 1.4, 0], [-0.15, 1.55, 0], [0, 1.6, 0], [0.12, 1.55, 0], [hx, 1.48, 0]], 0.01, 24, 6);
  k.rod(F, 0.003, [hx, 1.48, 0], [hx, 1.35, 0], 4);
  k.cyl(wood(c('wood')), 0.06, 0.02, [hx, 1.34, 0], 16);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * TAU;
    const L = 0.3 + i * 0.06;
    const x = hx + Math.sin(a) * 0.045;
    const z = Math.cos(a) * 0.045;
    k.rod(F, 0.002, [x, 1.33, z], [x, 1.28, z], 3);
    k.post(M, 0.009, 1.28 - L, 1.28, x, z, 8);
  }
  k.cyl(wood(c('wood')), 0.025, 0.008, [hx, 1.05, 0], 12);
  k.box(wood(c('wood')), [0.05, 0.12, 0.004], [hx, 0.85, 0]);
};

const gnome: Builder = (k, c) => {
  const H = canvas(c('hat'));
  const Co = { ...fabric(c('coat')), kind: 'resin' };
  const W = matte('#efece6');
  k.sphere(rubber('#3a2a20'), 0.035, [-0.035, 0.02, 0.02], 10, [1, 0.6, 1.4]);
  k.sphere(rubber('#3a2a20'), 0.035, [0.035, 0.02, 0.02], 10, [1, 0.6, 1.4]);
  k.cone(Co, 0.055, 0.085, 0.18, [0, 0.12, 0], 14);
  k.cyl(matte('#2b2b2b'), 0.067, 0.02, [0, 0.16, 0], 14);
  k.sphere(skin('#e8b996'), 0.05, [0, 0.25, 0.005], 12);
  k.cone(W, 0.045, 0.012, 0.09, [0, 0.2, 0.035], 10, [0.35, 0, 0]);
  k.sphere(skin('#e0907a'), 0.014, [0, 0.25, 0.05], 8);
  k.cone(H, 0.003, 0.055, 0.15, [0, 0.33, -0.01], 14, [-0.15, 0, 0]);
};

const flagPole: Builder = (k, c, def) => {
  k.recenter = true;
  const [w, , h] = def.size;
  const P = metal(c('pole'), 0.3, 0.85);
  const Fl = canvas(c('flag'));
  k.cone(P, 0.03, 0.05, h - 0.06, [0, (h - 0.06) / 2, 0], 12);
  k.sphere(metal('#c9a54a', 0.3, 0.9), 0.04, [0, h - 0.04, 0], 10);
  const fw = w - 0.1;
  k.geo(Fl, surfaceGeo(16, 6, (u, v) => [0.04 + u * fw, h - 0.15 - v * fw * 0.6 - u * 0.12, Math.sin(u * PI * 2.2) * 0.07 * u]));
};

const decorPanel: Builder = (k, c) => {
  const [w, d, h] = [1.0, 0.3, 1.8];
  const M = metal(c('metal'), 0.8, 0.4);
  const pw = w - 0.1;
  const ph = h - 0.15;
  const sh = polyShape([[-pw / 2, 0], [pw / 2, 0], [pw / 2, ph], [-pw / 2, ph]]);
  for (let i = 0; i < 6; i++) {
    for (let j = 0; j < 11; j++) {
      const x = -pw / 2 + 0.09 + i * ((pw - 0.18) / 5) + (j % 2) * 0.04;
      const y = 0.09 + j * ((ph - 0.18) / 10);
      const r = 0.018 + 0.022 * (0.5 + 0.5 * Math.sin(i * 1.3 + j * 0.7));
      if (x + r < pw / 2 - 0.03) sh.holes.push(circlePath(r, x, y, 10));
    }
  }
  k.geo(M, extrudeFront(sh, 0.008), [0, 0.12, 0]);
  for (const sx of [-1, 1]) {
    k.blk(M, [0.05, 0.03, d], [sx * (w / 2 - 0.08), 0, 0]);
    k.blk(M, [0.04, 0.16, 0.03], [sx * (pw / 2 - 0.02), 0.02, 0]);
  }
};

/** Clip the line through (cx, y=cx*s + b) direction (1, s) to a rect; returns endpoints in x/y. */
function clipDiag(s: number, b: number, x0: number, x1: number, y0: number, y1: number): [V2, V2] | null {
  const pts: V2[] = [];
  for (const x of [x0, x1]) {
    const y = s * x + b;
    if (y >= y0 - 1e-9 && y <= y1 + 1e-9) pts.push([x, y]);
  }
  for (const y of [y0, y1]) {
    const x = (y - b) / s;
    if (x > x0 + 1e-9 && x < x1 - 1e-9) pts.push([x, y]);
  }
  return pts.length >= 2 ? [pts[0], pts[1]] : null;
}

function lattice(k: Kit, m: Mat, x0: number, x1: number, y0: number, y1: number, z: number, step = 0.12): void {
  for (const s of [1, -1]) {
    const span = (x1 - x0) + (y1 - y0);
    for (let t = -span; t <= span; t += step) {
      const seg = clipDiag(s, t, x0, x1, y0, y1);
      if (!seg) continue;
      const [a, b] = seg;
      if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 0.03) continue;
      k.board(m, [a[0], a[1], z + s * 0.006], [b[0], b[1], z + s * 0.006], 0.03, 0.01, [0, 0, 1]);
    }
  }
}

const latticeScreen: Builder = (k, c, def) => {
  const [w, d, h] = def.size;
  const W = wood(c('wood'));
  const f = 0.06;
  k.blk(W, [f, h, f], [-w / 2 + f / 2, 0, 0]);
  k.blk(W, [f, h, f], [w / 2 - f / 2, 0, 0]);
  k.blk(W, [w, f, f], [0, h - f, 0]);
  k.blk(W, [w, f, f], [0, 0.08, 0]);
  for (const sx of [-1, 1]) k.blk(W, [0.07, 0.05, d], [sx * (w / 2 - 0.035), 0, 0]);
  lattice(k, W, -w / 2 + f, w / 2 - f, 0.08 + f, h - f, 0, 0.14);
};

const rug: Builder = (k, c, def) => {
  const [w, d, h] = def.size;
  k.slab(fabric(c('border')), w, d, h - 0.002, 0.02, [0, 0, 0], 0, 0.002);
  k.slab(fabric(c('field')), w - 0.24, d - 0.24, h, 0.01, [0, 0, 0], 0, 0.002);
  k.slab(fabric(c('border')), w - 0.6, d - 0.6, h + 0.0005, 0.01, [0, 0, 0], 0, 0.001);
  k.slab(fabric(c('field')), w - 0.7, d - 0.7, h + 0.001, 0.01, [0, 0, 0], 0, 0.001);
};

const pillows: Builder = (k, c) => {
  k.recenter = true;
  const A = fabric(c('pillow'));
  const B = fabric(c('accent'));
  const P = [
    [-0.3, A, 0.12],
    [0, B, -0.05],
    [0.3, A, -0.1],
  ] as const;
  for (const [x, m, ry] of P) k.cushion(m, [0.4, 0.4, 0.12], [x * 0.95, 0.226, -0.01], [-0.2, ry, 0], 0.055, 0.02);
};

const floorLantern: Builder = (k, c, def) => {
  const [w, , h] = def.size;
  const F = metal(c('finish'), 0.5, 0.7);
  const hw = w / 2;
  k.rblk(F, [w, 0.04, w], 0.005, [0, 0, 0]);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.sq(F, 0.02, 0.04, h - 0.14, sx * (hw - 0.02), sz * (hw - 0.02));
  const G = glass('#e8eef0', 0.25);
  const gh = h - 0.18;
  k.blk(G, [w - 0.04, gh, 0.004], [0, 0.04, hw - 0.02]);
  k.blk(G, [w - 0.04, gh, 0.004], [0, 0.04, -hw + 0.02]);
  k.blk(G, [0.004, gh, w - 0.04], [hw - 0.02, 0.04, 0]);
  k.blk(G, [0.004, gh, w - 0.04], [-hw + 0.02, 0.04, 0]);
  k.cyl(glow('#fff0d0'), 0.045, 0.16, [0, 0.12, 0], 16);
  k.rblk(F, [w, 0.03, w], 0.005, [0, h - 0.14, 0]);
  k.cone(F, 0.03, hw * 1.2, 0.07, [0, h - 0.075, 0], 4, [0, PI / 4, 0]);
  k.torus(F, 0.035, 0.007, [0, h - 0.035, 0], [0, 0, 0], 6, 14);
};

const SEG: Record<string, string> = { '1': 'bc', '2': 'abged', '3': 'abgcd' };
const houseNumber: Builder = (k, c, def) => {
  const [w, d, h] = def.size;
  const P = stone(c('plaque'), 0.6);
  const D = metal(c('digits'), 0.35, 0.85);
  k.rbox(P, [w, h, d * 0.6], 0.008, [0, h / 2, -d * 0.2]);
  const dw = 0.07;
  const dh = 0.12;
  const t = 0.012;
  const z = d * 0.1 + 0.004;
  '123'.split('').forEach((ch, i) => {
    const x = (i - 1) * 0.11;
    const y = h / 2;
    const segs: Record<string, [number, number, number, number]> = {
      a: [x, y + dh / 2, dw, t],
      d: [x, y - dh / 2, dw, t],
      g: [x, y, dw, t],
      b: [x + dw / 2, y + dh / 4, t, dh / 2],
      c: [x + dw / 2, y - dh / 4, t, dh / 2],
      e: [x - dw / 2, y - dh / 4, t, dh / 2],
      f: [x - dw / 2, y + dh / 4, t, dh / 2],
    };
    for (const sg of SEG[ch]) {
      const [sx, sy, sw, sh] = segs[sg];
      k.box(D, [sw, sh, 0.008], [sx, sy, z]);
    }
  });
};

const mailbox: Builder = (k, c) => {
  k.recenter = true;
  const d = 0.6;
  const h = 1.3;
  const B = powder(c('box'));
  const P = wood(c('post'));
  const by = h - 0.22;
  k.sq(P, 0.09, 0, by, 0, -d / 2 + 0.15);
  k.blk(P, [0.09, 0.08, 0.45], [0, by - 0.08, -d / 2 + 0.3]);
  k.board(P, [0, 0.55, -d / 2 + 0.15], [0, by - 0.08, -d / 2 + 0.38], 0.05, 0.04, [1, 0, 0]);
  const L = 0.48;
  k.geo(B, extrudeFront(archShape2(0.18, 0.11, 0.09), L, { t: 0.006 }), [0, by, d / 2 - L / 2 - 0.01]);
  k.geo(powder('#3a3a3a'), extrudeFront(archShape2(0.19, 0.115, 0.095), 0.012), [0, by - 0.003, d / 2 - 0.006]);
  k.blk(powder('#c0392b'), [0.006, 0.12, 0.03], [0.096, by + 0.08, 0.0]);
  k.box(powder('#c0392b'), [0.006, 0.03, 0.08], [0.096, by + 0.18, 0.03]);
};

function archShape2(w: number, hRect: number, rise: number) {
  const pts: V2[] = [[-w / 2, 0], [w / 2, 0], [w / 2, hRect]];
  for (let i = 1; i < 10; i++) {
    const a = (i / 10) * PI;
    pts.push([(Math.cos(a) * w) / 2, hRect + Math.sin(a) * rise]);
  }
  pts.push([-w / 2, hRect]);
  return polyShape(pts);
}

const birdFeeder: Builder = (k, c, def) => {
  const [, , h] = def.size;
  const P = powder('#2b2b2b');
  const W = wood(c('feeder'));
  const R = wood(c('roof'));
  k.post(P, 0.015, 0, h - 0.38, 0, 0, 8);
  const y0 = h - 0.38;
  k.blk(W, [0.3, 0.025, 0.3], [0, y0, 0]);
  k.blk(glass('#e8eef0', 0.3), [0.18, 0.2, 0.14], [0, y0 + 0.025, 0]);
  k.blk(matte('#b59a64'), [0.17, 0.12, 0.13], [0, y0 + 0.025, 0]);
  for (const s of [-1, 1]) k.blk(W, [0.02, 0.22, 0.18], [s * 0.1, y0 + 0.025, 0]);
  for (const s of [-1, 1]) k.box(R, [0.34, 0.015, 0.2], [0, y0 + 0.31, s * 0.08], [s * 0.6, 0, 0]);
};

const birdhouse: Builder = (k, c, def) => {
  const [, , h] = def.size;
  const W = wood(c('house'));
  const R = wood(c('roof'));
  const Pw = wood('#6b5640');
  k.sq(Pw, 0.07, 0, h - 0.3, 0, 0);
  const y0 = h - 0.3;
  k.blk(W, [0.18, 0.18, 0.18], [0, y0, 0]);
  k.geo(W, extrudeFront(polyShape([[-0.09, 0], [0.09, 0], [0, 0.07]]), 0.18), [0, y0 + 0.18, 0]);
  for (const s of [-1, 1]) k.box(R, [0.12, 0.012, 0.22], [s * 0.055, y0 + 0.215, 0], [0, 0, -s * 0.66]);
  k.cyl(matte('#1b1612'), 0.025, 0.005, [0, y0 + 0.12, 0.091], 12, [PI / 2, 0, 0]);
  k.rod(Pw, 0.005, [0, y0 + 0.07, 0.09], [0, y0 + 0.07, 0.125], 5);
};

const wheelbarrow: Builder = (k, c, def) => {
  const [, d] = def.size;
  const T = powder(c('tray'));
  const H = wood(c('handles'));
  const M = metal('#3a3a3a', 0.6, 0.6);
  const zf = d / 2;
  const wy = 0.2;
  const wz = zf - 0.2;
  k.torus(rubber(), 0.17, 0.035, [0, wy, wz], [0, PI / 2, 0], 8, 20);
  k.cyl(M, 0.06, 0.07, [0, wy, wz], 12, [0, 0, PI / 2]);
  for (const s of [-1, 1]) {
    k.rod(H, 0.018, [s * 0.05, wy, wz], [s * 0.26, 0.5, -zf + 0.04], 8);
    k.rod(M, 0.012, [s * 0.2, 0.38, -0.22], [s * 0.22, 0, -0.3], 6);
  }
  const y0 = 0.33;
  const top = def.size[2];
  k.geo(T, frustumBoxGeo(0.34, 0.45, 0.6, 0.78, top - y0, 0.06), [0, y0, -0.03]);
  k.blk(matte('#1f3a24'), [0.52, 0.004, 0.68], [0, top - 0.002, 0.03]);
};

const stoneSphere: Builder = (k, c, def) => {
  const r = def.size[2] / 2;
  k.sphere(stone(c('stone'), 0.8), r, [0, r, 0], 24);
};

export const DECOR: Record<string, Builder> = {
  birdbath,
  'statue-abstract': statueAbstract,
  'sculpture-ring': sculptureRing,
  sundial,
  obelisk,
  armillary,
  'gazing-ball': gazingBall,
  'wind-chime': windChime,
  'garden-gnome': gnome,
  'flag-pole': flagPole,
  'decor-panel': decorPanel,
  'lattice-screen': latticeScreen,
  'outdoor-rug': rug,
  'throw-pillows': pillows,
  'floor-lantern': floorLantern,
  'house-number-sign': houseNumber,
  mailbox,
  'bird-feeder': birdFeeder,
  birdhouse,
  wheelbarrow,
  'stone-sphere': stoneSphere,
};

export { lattice };
