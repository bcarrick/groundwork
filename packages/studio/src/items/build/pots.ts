// Pots and planters (empty: a soil surface sits a few cm below the rim).
import {
  type Builder,
  type Kit,
  type Mat,
  type V2,
  PI,
  TAU,
  ceramic,
  clay,
  flat,
  latheGeo,
  metal,
  soil,
  stone,
  wood,
  fabric,
} from './prims';

const SOIL = soil();

/** Pot lathe: outer wall, rolled lip, inner wall down to the soil line. */
function potProf(rb: number, rt: number, h: number, lipR: number, lipH: number, wall = 0.018): V2[] {
  return [
    [0, 0],
    [rb, 0],
    [rb, 0],
    [rt, h - lipH],
    [rt, h - lipH],
    [lipR, h - lipH + 0.004],
    [lipR, h],
    [lipR, h],
    [rt - wall, h],
    [rt - wall, h],
    [rt - wall - 0.004, h - lipH - 0.03],
  ];
}

function roundPot(k: Kit, m: Mat, w: number, h: number, x = 0, z = 0): void {
  const lipR = w / 2;
  const rt = lipR * 0.9;
  const rb = lipR * 0.68;
  const lipH = Math.max(0.03, h * 0.15);
  k.lathe(m, potProf(rb, rt, h, lipR, lipH), [x, 0, z], 28);
  k.cyl(SOIL, rt - 0.022, 0.01, [x, h - lipH - 0.035, z], 24);
}

const pot: Builder = (k, c, def) => roundPot(k, clay(c('pot')), def.size[0], def.size[2]);

/** Square planter via a 4-segment lathe (flat shaded). */
function squarePlanter(k: Kit, m: Mat, wb: number, wt: number, h: number, rim = 0.03): void {
  const s = Math.SQRT2 / 2;
  const prof: V2[] = [
    [0, 0],
    [wb * s, 0],
    [wt * s, h - rim],
    [wt * s, h - rim],
    [wt * s, h],
    [(wt - 0.05) * s, h],
    [(wt - 0.05) * s, h],
    [(wt - 0.055) * s, h - 0.06],
  ];
  k.geo(m, flat(latheGeo(prof, 4, PI / 4)));
  k.blk(SOIL, [wt - 0.06, 0.01, wt - 0.06], [0, h - 0.065, 0]);
}

const tallSquare: Builder = (k, c, def) => {
  const [w, , h] = def.size;
  squarePlanter(k, { ...stone(c('pot'), 0.6), kind: 'fiberglass' }, w * 0.8, w, h);
};

const cube: Builder = (k, c, def) => {
  const [w, , h] = def.size;
  squarePlanter(k, { ...stone(c('pot'), 0.6), kind: 'fiberglass' }, w, w, h, 0.02);
};

const glazed: Builder = (k, c, def) => {
  const [w, , h] = def.size;
  const R = w / 2;
  const prof: V2[] = [[0, 0], [R * 0.55, 0], [R * 0.85, h * 0.2], [R, h * 0.48], [R * 0.93, h * 0.75], [R * 0.78, h * 0.93], [R * 0.8, h], [R * 0.72, h], [R * 0.7, h * 0.92]];
  k.lathe(ceramic(c('glaze')), prof, [0, 0, 0], 32);
  k.cyl(SOIL, R * 0.7, 0.01, [0, h * 0.91, 0], 24);
};

const bowl: Builder = (k, c, def) => {
  const [w, , h] = def.size;
  const R = w / 2;
  const prof: V2[] = [[0, 0], [R * 0.5, 0], [R * 0.5, 0.04], [R * 0.8, h * 0.4], [R * 0.97, h * 0.85], [R, h], [R * 0.92, h], [R * 0.9, h * 0.85]];
  k.lathe(stone(c('pot'), 0.85), prof, [0, 0, 0], 32);
  k.cyl(SOIL, R * 0.88, 0.01, [0, h * 0.82, 0], 28);
};

const cylTall: Builder = (k, c, def) => {
  const [w, , h] = def.size;
  const R = w / 2;
  k.lathe({ ...stone(c('pot'), 0.6), kind: 'fiberglass' }, [[0, 0], [R * 0.96, 0], [R * 0.96, 0], [R, 0.02], [R, h], [R, h], [R - 0.03, h], [R - 0.03, h], [R - 0.035, h - 0.06]], [0, 0, 0], 32);
  k.cyl(SOIL, R - 0.035, 0.01, [0, h - 0.06, 0], 28);
};

const barrel: Builder = (k, c, def) => {
  const [w, , h] = def.size;
  const R = w / 2;
  const W = wood(c('wood'));
  const prof: V2[] = [[0, 0], [R * 0.9, 0], [R * 0.9, 0], [R * 0.97, h * 0.4], [R, h], [R, h], [R - 0.03, h], [R - 0.03, h], [R - 0.035, h - 0.05]];
  k.geo(W, flat(latheGeo(prof, 20)));
  const M = metal('#3a3a3a', 0.7, 0.6);
  k.lathe(M, [[R * 0.915, h * 0.12], [R * 0.935, h * 0.12], [R * 0.945, h * 0.22], [R * 0.925, h * 0.22]], [0, 0, 0], 28);
  k.lathe(M, [[R * 0.985, h * 0.74], [R + 0.005, h * 0.74], [R + 0.006, h * 0.84], [R * 0.99, h * 0.84]], [0, 0, 0], 28);
  k.cyl(SOIL, R - 0.035, 0.01, [0, h - 0.05, 0], 24);
};

function rectPlanter(k: Kit, m: Mat, w: number, d: number, h: number, y0 = 0, t = 0.03): void {
  k.blk(m, [w, 0.03, d], [0, y0, 0]);
  k.blk(m, [w, h, t], [0, y0, d / 2 - t / 2]);
  k.blk(m, [w, h, t], [0, y0, -d / 2 + t / 2]);
  k.blk(m, [t, h, d - 2 * t], [w / 2 - t / 2, y0, 0]);
  k.blk(m, [t, h, d - 2 * t], [-w / 2 + t / 2, y0, 0]);
  k.blk(SOIL, [w - 2 * t, 0.01, d - 2 * t], [0, y0 + h - 0.05, 0]);
}

const windowBox: Builder = (k, c, def) => {
  const [w, d, h] = def.size;
  const m = wood(c('pot'));
  rectPlanter(k, m, w - 0.02, d - 0.02, h - 0.02, 0, 0.02);
  k.blk(m, [w, 0.02, d], [0, h - 0.02, 0]);
  k.blk(m, [w - 0.1, h - 0.08, 0.01], [0, 0.04, d / 2 - 0.005]);
};

const trough: Builder = (k, c, def) => {
  const [w, d, h] = def.size;
  rectPlanter(k, stone(c('pot'), 0.9), w, d, h, 0, 0.04);
};

const elevated: Builder = (k, c, def) => {
  const [w, d, h] = def.size;
  const W = wood(c('wood'));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.sq(W, 0.06, 0, h, sx * (w / 2 - 0.03), sz * (d / 2 - 0.03));
  rectPlanter(k, W, w - 0.02, d - 0.02, 0.28, h - 0.3, 0.025);
  k.blk(W, [w - 0.1, 0.02, d - 0.1], [0, 0.15, 0]);
};

const urn: Builder = (k, c, def) => {
  const [w, , h] = def.size;
  const S = stone(c('stone'), 0.85);
  k.rblk(S, [0.45, 0.08, 0.45], 0.01, [0, 0, 0]);
  k.blk(S, [0.32, 0.55, 0.32], [0, 0.08, 0]);
  k.rblk(S, [0.42, 0.06, 0.42], 0.01, [0, 0.63, 0]);
  const y = 0.69;
  const R = w / 2;
  const uh = h - y;
  k.lathe(S, [[0, y], [0.13, y], [0.13, y + 0.04], [0.07, y + 0.08], [0.08, y + 0.15], [R * 0.7, y + uh * 0.55], [R * 0.93, y + uh * 0.88], [R, y + uh], [R * 0.9, y + uh], [R * 0.85, y + uh - 0.05]], [0, 0, 0], 28);
  k.cyl(SOIL, R * 0.85, 0.01, [0, h - 0.055, 0], 24);
};

const hanging: Builder = (k, c, def) => {
  const [w, , h] = def.size;
  const R = w / 2;
  const L = fabric(c('liner'));
  const M = metal('#2b2b2b', 0.5, 0.7);
  const bh = 0.2;
  const prof: V2[] = [];
  for (let i = 0; i <= 8; i++) {
    const t = (i / 8) * (PI / 2);
    prof.push([R * Math.sin(t), bh - bh * Math.cos(t)]);
  }
  k.lathe(L, prof, [0, 0, 0], 20);
  k.ring(M, R, 0.006, bh, 0, 0, 24, 4);
  k.cyl(SOIL, R - 0.01, 0.01, [0, bh - 0.025, 0], 20);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * TAU;
    k.rod(M, 0.003, [Math.sin(a) * R, bh, Math.cos(a) * R], [0, h - 0.04, 0], 4);
  }
  k.torus(M, 0.025, 0.005, [0, h - 0.025, 0], [0, 0, 0], 6, 12);
};

const trio: Builder = (k, c) => {
  k.recenter = true;
  const m = clay(c('pot'));
  roundPot(k, m, 0.5, 0.45, -0.17, -0.02);
  roundPot(k, m, 0.36, 0.3, 0.27, 0.06);
  roundPot(k, m, 0.26, 0.22, 0.06, 0.22);
};

export const POTS: Record<string, Builder> = {
  'pot-round-small': pot,
  'pot-round-medium': pot,
  'pot-round-large': pot,
  'planter-tall-square': tallSquare,
  'planter-cube': cube,
  'pot-glazed': glazed,
  'planter-bowl': bowl,
  'planter-cylinder-tall': cylTall,
  'barrel-planter': barrel,
  'window-box': windowBox,
  'trough-planter': trough,
  'planter-elevated': elevated,
  'urn-pedestal': urn,
  'hanging-basket': hanging,
  'pot-trio': trio,
};
