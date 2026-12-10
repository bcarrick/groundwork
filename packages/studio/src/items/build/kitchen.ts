// Outdoor kitchen: grills, counter-top appliances, counter-inset modules, carts, counters.
// Counter-top pieces (grill insert, side burner, sink, pizza oven, griddle insert) have y=0 at the counter top.
// Counter-inset modules (fridge, doors, drawers...) stand on the ground, 0.85 m tall, front face at z=+d/2,
// with a recessed body meant to sit inside a 0.9 m counter run.
import type * as THREE from 'three';
import {
  type Builder,
  type Kit,
  type Mat,
  type V2,
  PI,
  TAU,
  darkGlass,
  extrudeFront,
  extrudeSide,
  extrudeUp,
  glass,
  matte,
  metal,
  planShape,
  plastic,
  polyShape,
  powder,
  rubber,
  shade,
  stainless,
  stone,
  wood,
  ceramic,
  archShape,
  glow,
} from './prims';

const KNOB = plastic('#1a1a1a', 0.4);
const DARK = matte('#262626');

function knob(k: Kit, x: number, y: number, z: number, r = 0.022): void {
  k.cyl(KNOB, r, 0.024, [x, y, z + 0.012], 16, [PI / 2, 0, 0]);
}

/** Horizontal bar handle with two standoffs, bar centered at (0, y), front face plane z. */
function hBar(k: Kit, m: Mat, x0: number, x1: number, y: number, z: number, out = 0.035, r = 0.009): void {
  k.rod(m, r, [x0, y, z + out], [x1, y, z + out], 10);
  const inset = Math.min(0.03, (x1 - x0) * 0.15);
  for (const x of [x0 + inset, x1 - inset]) k.rod(m, r * 0.8, [x, y, z], [x, y, z + out], 8);
}

function vBar(k: Kit, m: Mat, x: number, y0: number, y1: number, z: number, out = 0.03, r = 0.009): void {
  k.rod(m, r, [x, y0, z + out], [x, y1, z + out], 10);
  for (const y of [y0 + 0.03, y1 - 0.03]) k.rod(m, r * 0.8, [x, y, z], [x, y, z + out], 8);
}

/* Counter-top appliances ------------------------------------------------ */

function grillHood(w: number, z0: number, z1: number, y0: number, y1: number): THREE.BufferGeometry {
  const hh = y1 - y0;
  const dz = z1 - z0;
  const pts: V2[] = [[z0, y0], [z1, y0], [z1, y0 + hh * 0.5]];
  const curve: V2[] = [[0.98, 0.6], [0.93, 0.8], [0.84, 0.93], [0.7, 0.99], [0.55, 1.0], [0.38, 0.98], [0.2, 0.94], [0.0, 0.86]];
  for (const [u, v] of curve) pts.push([z0 + u * dz, y0 + v * hh]);
  return extrudeSide(polyShape(pts), w, { t: 0.008, seg: 2 });
}

const grillBuiltIn: Builder = (k, c, def) => {
  const [w, d, h] = def.size;
  const SS = stainless(c('body'));
  const zb = -d / 2;
  const zf = d / 2 - 0.05;
  k.blk(SS, [w, 0.22, zf - zb], [0, 0, (zb + zf) / 2]);
  k.blk(DARK, [w - 0.01, 0.006, zf - zb - 0.01], [0, 0.22, (zb + zf) / 2]);
  k.rblk(SS, [w, 0.2, 0.026], 0.006, [0, 0.01, zf + 0.013]);
  for (let i = 0; i < 5; i++) knob(k, -w * 0.36 + i * w * 0.18, 0.11, zf + 0.026);
  k.geo(SS, grillHood(w - 0.02, zb + 0.01, zf - 0.005, 0.226, h));
  hBar(k, SS, -w * 0.36, w * 0.36, 0.226 + (h - 0.226) * 0.62, zf - 0.005, 0.045, 0.011);
};

const sideBurner: Builder = (k, c, def) => {
  const [w, d] = def.size;
  const SS = stainless(c('body'));
  const zf = d / 2 - 0.025;
  const zb = -d / 2 + 0.03;
  k.blk(SS, [w, 0.12, zf - zb], [0, 0, (zf + zb) / 2]);
  knob(k, 0, 0.06, zf);
  k.blk(DARK, [w - 0.04, 0.004, zf - zb - 0.06], [0, 0.12, (zf + zb) / 2 + 0.01]);
  k.ring(metal('#2b2b2b', 0.6, 0.6), 0.07, 0.012, 0.13, 0, 0.02, 20);
  const G = metal('#1f1f1f', 0.6, 0.5);
  for (let i = -2; i <= 2; i++) k.box(G, [0.012, 0.014, 0.26], [i * 0.05, 0.135, 0.02]);
  for (const z of [-0.08, 0.12]) k.box(G, [w - 0.06, 0.014, 0.012], [0, 0.135, z]);
  k.rbox(SS, [w - 0.01, def.size[2] - 0.13, 0.016], 0.004, [0, 0.12 + (def.size[2] - 0.13) / 2, zb - 0.008 + 0.01], [-0.12, 0, 0]);
};

const sink: Builder = (k, c, def) => {
  const [w, d, h] = def.size;
  const SS = stainless(c('body'));
  const basin = stainless(shade(c('body'), 0.72));
  const rim = 0.04;
  const zf = d / 2;
  const zb = -d / 2;
  k.box(SS, [w, 0.012, rim], [0, 0.006, zf - rim / 2]);
  k.box(SS, [w, 0.012, 0.1], [0, 0.006, zb + 0.05]);
  k.box(SS, [rim, 0.012, d - rim - 0.1], [w / 2 - rim / 2, 0.006, (zf - rim + zb + 0.1) / 2]);
  k.box(SS, [rim, 0.012, d - rim - 0.1], [-w / 2 + rim / 2, 0.006, (zf - rim + zb + 0.1) / 2]);
  k.box(basin, [w - 2 * rim, 0.003, d - rim - 0.1], [0, 0.0015, (zf - rim + zb + 0.1) / 2]);
  k.cyl(DARK, 0.03, 0.002, [0, 0.004, (zf - rim + zb + 0.1) / 2 - 0.06], 16);
  const fz = zb + 0.05;
  k.cyl(SS, 0.028, 0.03, [0, 0.027, fz], 16);
  k.tube(SS, [[0, 0.03, fz], [0, h * 0.6, fz], [0, h - 0.03, fz + 0.04], [0, h - 0.035, fz + 0.16], [0, h - 0.11, fz + 0.2]], 0.013, 24, 10);
  k.rod(SS, 0.008, [0.03, 0.1, fz], [0.09, 0.14, fz + 0.02], 8);
};

const pizzaOven: Builder = (k, c, def) => {
  const [W, D, H] = def.size;
  const Sh = stone(c('shell'), 0.95);
  const Bs = stone(c('base'), 0.85);
  const Fl = powder('#262626');
  const Op = matte('#16120f');
  k.rblk(Bs, [W, 0.1, D], 0.012, [0, 0, 0]);
  const R = Math.min(W, D) / 2 - 0.05;
  const prof: V2[] = [];
  for (let i = 0; i <= 10; i++) {
    const t = (i / 10) * (PI / 2);
    prof.push([R * Math.cos(t), 0.1 + 0.46 * Math.sin(t)]);
  }
  k.lathe(Sh, prof, [0, 0, -0.02], 28);
  const vaultD = 0.24;
  const zFront = D / 2 - 0.012;
  k.geo(Sh, extrudeFront(archShape(0.6, 0.16, 0.16, 0.1), vaultD, { t: 0.01 }), [0, 0, zFront - vaultD / 2]);
  k.geo(Op, extrudeFront(archShape(0.42, 0.1, 0.12, 0.1), 0.01), [0, 0, zFront - 0.003]);
  k.box(Bs, [0.66, 0.03, 0.06], [0, 0.115, zFront - 0.03]);
  const fz = zFront - vaultD / 2;
  k.post(Fl, 0.06, 0.36, H - 0.06, 0, fz, 16);
  k.cone(Fl, 0.02, 0.1, 0.06, [0, H - 0.03, fz], 16);
};

const griddleTop = (k: Kit, w: number, d: number, y: number) => {
  const P = metal('#2a2a2a', 0.55, 0.6);
  k.blk(P, [w, 0.012, d], [0, y, 0]);
  k.blk(P, [w, 0.04, 0.012], [0, y, -d / 2 + 0.006]);
  k.blk(P, [0.012, 0.04, d], [w / 2 - 0.006, y, 0]);
  k.blk(P, [0.012, 0.04, d], [-w / 2 + 0.006, y, 0]);
};

const griddleBuiltIn: Builder = (k, c, def) => {
  const [w, d, h] = def.size;
  const SS = stainless(c('body'));
  const zf = d / 2 - 0.03;
  k.blk(SS, [w, h - 0.05, d - 0.03], [0, 0, -0.015]);
  for (let i = 0; i < 3; i++) knob(k, -w * 0.3 + i * w * 0.3, (h - 0.05) / 2, zf, 0.02);
  griddleTop(k, w - 0.02, d - 0.06, h - 0.05);
  k.blk(SS, [w - 0.02, 0.012, 0.03], [0, h - 0.05, zf - 0.015]);
};

/* Freestanding cooking --------------------------------------------------- */

function caster(k: Kit, x: number, z: number, r = 0.045): void {
  k.cyl(rubber(), r, 0.03, [x, r, z], 14, [0, 0, PI / 2]);
}

const grillFreestanding: Builder = (k, c, def) => {
  const [w, d, h] = def.size;
  const L = stainless(c('lid'));
  const Ct = powder(c('cart'));
  const cw = 0.76;
  const zb = -d / 2;
  const zf = d / 2 - 0.058;
  for (const x of [-cw / 2 + 0.05, cw / 2 - 0.05]) for (const z of [zb + 0.05, zf - 0.05]) caster(k, x, z);
  k.rblk(Ct, [cw, 0.72, zf - zb], 0.012, [0, 0.09, (zb + zf) / 2]);
  for (const s of [-1, 1]) {
    k.rblk(L, [cw / 2 - 0.03, 0.58, 0.012], 0.003, [s * (cw / 4), 0.16, zf + 0.006]);
    vBar(k, L, s * 0.05, 0.5, 0.72, zf + 0.012, 0.025, 0.007);
  }
  const fy = 0.81;
  k.rblk(L, [cw - 0.04, 0.15, zf - zb], 0.01, [0, fy, (zb + zf) / 2]);
  k.board(L, [0, fy + 0.005, zf + 0.025], [0, fy + 0.145, zf + 0.005], cw - 0.04, 0.03, [1, 0, 0]);
  for (let i = 0; i < 4; i++) knob(k, -0.24 + i * 0.16, fy + 0.075, zf + 0.022, 0.02);
  k.geo(L, grillHood(cw - 0.06, zb + 0.01, zf, fy + 0.15, h));
  hBar(k, L, -0.26, 0.26, fy + 0.15 + (h - fy - 0.15) * 0.6, zf, 0.045, 0.011);
  const sw = (w - cw) / 2;
  for (const s of [-1, 1]) {
    k.rblk(L, [sw, 0.03, zf - zb - 0.04], 0.008, [s * (cw / 2 + sw / 2), fy + 0.07, (zb + zf) / 2]);
    k.board(Ct, [s * (cw / 2 + 0.01), fy - 0.12, (zb + zf) / 2], [s * (cw / 2 + sw * 0.6), fy + 0.068, (zb + zf) / 2], 0.03, 0.02, [0, 0, 1]);
    for (let i = 0; i < 3; i++) k.box(Ct, [0.012, 0.012, 0.12], [s * (cw / 2 + sw - 0.04), fy + 0.02, zb + 0.1 + i * 0.012]);
  }
};

const kamado: Builder = (k, c, def) => {
  const [w] = def.size;
  const B = ceramic(c('body'));
  const Sh = wood(c('shelves'));
  const M = powder('#2a2a2a');
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * TAU + PI / 4;
    k.rod(M, 0.016, [Math.sin(a) * 0.27, 0.05, Math.cos(a) * 0.27], [Math.sin(a) * 0.2, 0.31, Math.cos(a) * 0.2], 8);
    caster(k, Math.sin(a) * 0.27, Math.cos(a) * 0.27, 0.05);
  }
  k.ring(M, 0.22, 0.014, 0.3, 0, 0, 24);
  k.ring(M, 0.25, 0.012, 0.12, 0, 0, 24);
  const prof: V2[] = [[0, 0], [0.14, 0.005], [0.24, 0.05], [0.29, 0.14], [0.305, 0.27], [0.3, 0.4], [0.285, 0.5], [0.25, 0.62], [0.19, 0.72], [0.1, 0.78], [0, 0.8]];
  k.lathe(B, prof, [0, 0.3, 0], 28);
  k.ring(M, 0.3, 0.012, 0.71, 0, 0, 28);
  k.cyl(M, 0.065, 0.06, [0, 1.12, 0], 16);
  k.sphere(M, 0.02, [0, 1.16, 0], 8);
  k.box(M, [0.12, 0.08, 0.04], [0, 0.73, -0.31]);
  k.blk(M, [0.1, 0.07, 0.02], [0, 0.4, 0.29]);
  k.rod(Sh, 0.016, [-0.13, 0.84, 0.335], [0.13, 0.84, 0.335], 10);
  for (const x of [-0.1, 0.1]) k.rod(M, 0.01, [x, 0.84, 0.27], [x, 0.84, 0.335], 6);
  const sx0 = 0.3;
  const sx1 = w / 2;
  for (const s of [-1, 1]) {
    for (let i = 0; i < 4; i++) k.rblk(Sh, [sx1 - sx0, 0.025, 0.085], 0.004, [s * (sx0 + sx1) / 2, 0.7, -0.15 + i * 0.1]);
    k.rod(M, 0.01, [s * 0.29, 0.69, -0.12], [s * (sx1 - 0.03), 0.69, -0.12], 6);
    k.rod(M, 0.01, [s * 0.29, 0.69, 0.12], [s * (sx1 - 0.03), 0.69, 0.12], 6);
  }
};

const smoker: Builder = (k, c) => {
  k.recenter = true;
  const B = powder(c('body'));
  const Wd = wood('#6b4a2e');
  const cy = 0.82;
  const R = 0.24;
  const x0 = -0.32;
  const x1 = 0.55;
  k.cyl(B, R, x1 - x0, [(x0 + x1) / 2, cy, 0], 24, [0, 0, PI / 2]);
  k.cyl(B, 0.18, 0.42, [x0 - 0.21, cy - 0.08, 0], 20, [0, 0, PI / 2]);
  k.post(B, 0.055, cy + 0.12, 1.5, x1 - 0.08, 0, 14);
  k.cone(B, 0.02, 0.08, 0.04, [x1 - 0.08, 1.52, 0], 14);
  hBar(k, Wd, x0 + 0.1, x1 - 0.1, cy + 0.12, R - 0.05, 0.06, 0.013);
  hBar(k, Wd, x0 - 0.3, x0 - 0.12, cy - 0.02, 0.13, 0.06, 0.012);
  k.cyl(stainless(), 0.035, 0.01, [0.12, cy + 0.15, R - 0.05], 16, [-0.9, 0, 0]);
  for (const x of [x0 + 0.02, x1 - 0.02]) {
    for (const z of [-0.2, 0.2]) k.rod(B, 0.016, [x, 0.1, z], [x, cy - R + 0.03, z * 0.6], 8);
  }
  for (const z of [-0.2, 0.2]) k.cyl(rubber(), 0.1, 0.04, [x1 - 0.02, 0.1, z * 1.18], 16, [PI / 2, 0, 0]);
  for (const z of [-0.2, 0.2]) k.rod(B, 0.016, [x0 + 0.02, 0, z], [x0 + 0.02, 0.1, z], 8);
  k.blk(B, [x1 - x0, 0.02, 0.36], [(x0 + x1) / 2, 0.24, 0]);
  k.rod(B, 0.012, [x1 - 0.02, 0.1, -0.25], [x1 - 0.02, 0.1, 0.25], 8);
};

const griddle: Builder = (k, c, def) => {
  const [w, d, h] = def.size;
  const B = powder(c('body'));
  const SS = stainless();
  const bw = 0.9;
  const zb = -d / 2;
  const zf = d / 2 - 0.025;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.sq(B, 0.035, 0, h - 0.17, sx * (bw / 2 - 0.04), sz * ((zf - zb) / 2 - 0.03) + (zf + zb) / 2);
  k.blk(B, [bw - 0.06, 0.02, zf - zb - 0.04], [0, 0.2, (zf + zb) / 2]);
  k.blk(B, [bw, 0.12, zf - zb], [0, h - 0.17, (zf + zb) / 2]);
  for (let i = 0; i < 4; i++) knob(k, -0.3 + i * 0.2, h - 0.11, zf, 0.02);
  griddleTop(k, bw - 0.02, zf - zb - 0.02, h - 0.05);
  const sw = (w - bw) / 2;
  for (const s of [-1, 1]) {
    k.rblk(B, [sw, 0.025, zf - zb - 0.06], 0.006, [s * (bw / 2 + sw / 2), h - 0.09, (zf + zb) / 2]);
  }
  k.cyl(SS, 0.04, 0.06, [bw / 2 - 0.1, h - 0.21, zf - 0.06], 12);
  caster(k, -bw / 2 + 0.04, zb + 0.06, 0.05);
  caster(k, -bw / 2 + 0.04, zf - 0.06, 0.05);
};

const kitchenCart: Builder = (k, c, def) => {
  const [w, d, h] = def.size;
  const SS = stainless(c('body'));
  const zf = d / 2 - 0.02;
  const zb = -d / 2;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const x = sx * (w / 2 - 0.08);
    const z = sz * ((zf - zb) / 2 - 0.04) + (zf + zb) / 2;
    k.post(SS, 0.018, 0.08, h - 0.1, x, z, 10);
    caster(k, x, z, 0.04);
  }
  k.blk(SS, [w - 0.06, 0.035, zf - zb], [0, h - 0.1, (zf + zb) / 2]);
  k.blk(SS, [w - 0.06, 0.1, 0.015], [0, h - 0.1, zb + 0.0075]);
  k.blk(SS, [w - 0.12, 0.025, zf - zb - 0.06], [0, 0.22, (zf + zb) / 2]);
  k.rod(SS, 0.008, [-w / 2 + 0.06, h - 0.16, zb + 0.06], [-w / 2 + 0.01, h - 0.16, zb + 0.06], 6);
  k.rod(SS, 0.008, [-w / 2 + 0.06, h - 0.16, zf - 0.06], [-w / 2 + 0.01, h - 0.16, zf - 0.06], 6);
  k.rod(SS, 0.01, [-w / 2 + 0.01, h - 0.16, zb + 0.06], [-w / 2 + 0.01, h - 0.16, zf - 0.06], 8);
};

const barCart: Builder = (k, c, def) => {
  const [w, d, h] = def.size;
  const F = metal(c('frame'), 0.35, 0.85);
  const T = wood(c('trays'));
  const hx = w / 2 - 0.11;
  const hz = d / 2 - 0.015;
  const tray2 = 0.52;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.post(F, 0.011, 0.02, tray2 + 0.08, sx * hx, sz * hz, 8);
  for (const y of [0.16, tray2]) {
    k.blk(T, [2 * hx, 0.02, 2 * hz - 0.01], [0, y, 0]);
    for (const sz of [-1, 1]) k.rod(F, 0.008, [-hx, y + 0.05, sz * hz], [hx, y + 0.05, sz * hz], 6);
  }
  for (const sz of [-1, 1]) {
    k.torus(F, 0.1, 0.012, [hx, 0.112, sz * hz], [0, 0, 0], 6, 24);
    k.tube(F, [[-hx, tray2 + 0.08, sz * hz], [-hx - 0.04, h - 0.1, sz * hz], [-hx - 0.09, h - 0.012, sz * hz]], 0.009, 10, 6);
  }
  k.rod(F, 0.012, [-hx - 0.09, h - 0.012, -hz], [-hx - 0.09, h - 0.012, hz], 8);
  k.rod(F, 0.008, [hx, 0.112, -hz], [hx, 0.112, hz], 6);
  const Bt = darkGlass('#2c3a2a');
  const top = tray2 + 0.02;
  for (const [x, z, r, hh] of [[-0.12, -0.06, 0.035, 0.24], [-0.02, 0.06, 0.03, 0.27], [0.1, -0.04, 0.038, 0.22]] as const) {
    k.cyl(Bt, r, hh * 0.7, [x, top + (hh * 0.7) / 2, z], 12);
    k.cone(Bt, r * 0.35, r, hh * 0.15, [x, top + hh * 0.775, z], 12);
    k.cyl(Bt, r * 0.35, hh * 0.15, [x, top + hh * 0.925, z], 10);
  }
  for (const [x, z] of [[0.22, 0.07], [0.26, -0.06]] as const) k.cone(glass('#dfe9ee', 0.45), 0.032, 0.026, 0.09, [x, top + 0.045, z], 12);
};

/* Counter-inset modules -------------------------------------------------- */

const FR = 0.245; // body front plane

function insetBody(k: Kit, SS: Mat, w: number, h: number, d: number): void {
  k.blk({ ...SS, rough: 0.5, color: shade(SS.color, 0.82) }, [w - 0.02, h, FR + d / 2], [0, 0, (FR - d / 2) / 2]);
}

/** Flange frame + recess shadow, returns door plane z. */
function flange(k: Kit, SS: Mat, w: number, y0: number, y1: number): number {
  k.box(SS, [w, y1 - y0, 0.015], [0, (y0 + y1) / 2, FR + 0.0075]);
  return FR + 0.015;
}

function doorPanel(k: Kit, SS: Mat, x: number, y0: number, y1: number, pw: number, z: number): void {
  k.box(DARK, [pw + 0.01, y1 - y0 + 0.01, 0.002], [x, (y0 + y1) / 2, z + 0.001]);
  k.rbox(SS, [pw, y1 - y0, 0.012], 0.004, [x, (y0 + y1) / 2, z + 0.008]);
}

const accessDoor =
  (n: 1 | 2): Builder =>
  (k, c, def) => {
    const [w, d, h] = def.size;
    const SS = stainless(c('body'));
    insetBody(k, SS, w, h, d);
    const y0 = 0.16;
    const y1 = 0.78;
    const z = flange(k, SS, w, y0, y1);
    const m = 0.035;
    if (n === 1) {
      doorPanel(k, SS, 0, y0 + m, y1 - m, w - 2 * m, z);
      hBar(k, SS, -0.1, 0.1, y1 - m - 0.05, z + 0.014, 0.02, 0.008);
    } else {
      const pw = (w - 2 * m - 0.012) / 2;
      for (const s of [-1, 1]) {
        doorPanel(k, SS, s * (pw / 2 + 0.006), y0 + m, y1 - m, pw, z);
        vBar(k, SS, s * 0.05, (y0 + y1) / 2 - 0.1, (y0 + y1) / 2 + 0.1, z + 0.014, 0.02, 0.008);
      }
    }
  };

const drawers =
  (heights: number[], y0: number, y1: number): Builder =>
  (k, c, def) => {
    const [w, d, h] = def.size;
    const SS = stainless(c('body'));
    insetBody(k, SS, w, h, d);
    const z = flange(k, SS, w, y0, y1);
    const m = 0.03;
    const total = heights.reduce((a, b) => a + b, 0);
    const avail = y1 - y0 - 2 * m - 0.01 * (heights.length - 1);
    let y = y1 - m;
    for (const hh of heights) {
      const dh = (hh / total) * avail;
      doorPanel(k, SS, 0, y - dh, y, w - 2 * m, z);
      hBar(k, SS, -Math.min(0.12, w * 0.3), Math.min(0.12, w * 0.3), y - Math.min(0.05, dh * 0.3), z + 0.014, 0.02, 0.008);
      y -= dh + 0.01;
    }
  };

const warmingDrawer: Builder = (k, c, def) => {
  const [w, d, h] = def.size;
  const SS = stainless(c('body'));
  insetBody(k, SS, w, h, d);
  const z = flange(k, SS, w, 0.5, 0.8);
  doorPanel(k, SS, 0, 0.53, 0.74, w - 0.06, z);
  hBar(k, SS, -0.22, 0.22, 0.7, z + 0.014, 0.025, 0.009);
  knob(k, w / 2 - 0.07, 0.765, z, 0.012);
  k.box(glow('#ff6a3a'), [0.012, 0.012, 0.004], [-w / 2 + 0.07, 0.765, z + 0.002]);
};

function fridgeFront(k: Kit, SS: Mat, w: number, h: number, d: number, opts: { glassDoor?: boolean; grille?: boolean }): number {
  k.blk(SS, [w - 0.01, h, FR + d / 2], [0, 0, (FR - d / 2) / 2]);
  k.blk(DARK, [w - 0.06, 0.09, 0.012], [0, 0.025, FR + 0.006]);
  for (let i = 0; i < 3; i++) k.blk(SS, [w - 0.08, 0.008, 0.004], [0, 0.04 + i * 0.025, FR + 0.012]);
  const dz = FR + 0.014;
  const y0 = 0.13;
  const y1 = h - 0.01;
  if (opts.glassDoor) {
    const fw = 0.045;
    k.blk(SS, [w - 0.02, fw, 0.028], [0, y0, dz]);
    k.blk(SS, [w - 0.02, fw, 0.028], [0, y1 - fw, dz]);
    k.blk(SS, [fw, y1 - y0 - 2 * fw, 0.028], [-(w - 0.02) / 2 + fw / 2, y0 + fw, dz]);
    k.blk(SS, [fw, y1 - y0 - 2 * fw, 0.028], [(w - 0.02) / 2 - fw / 2, y0 + fw, dz]);
    const iw = w - 0.02 - 2 * fw;
    const ih = y1 - y0 - 2 * fw;
    k.blk(matte('#15181b'), [iw, ih, 0.004], [0, y0 + fw, FR + 0.002]);
    const B = darkGlass('#3b1d22');
    const rows = 5;
    for (let r = 0; r < rows; r++) {
      const yy = y0 + fw + 0.05 + r * ((ih - 0.06) / rows);
      k.blk(stainless('#9aa0a4'), [iw, 0.006, 0.01], [0, yy - 0.035, FR + 0.009]);
      for (let i = 0; i < 6; i++) k.cyl(B, 0.032, 0.012, [-iw / 2 + 0.05 + i * ((iw - 0.1) / 5), yy, FR + 0.01], 12, [PI / 2, 0, 0]);
    }
    k.blk(glass(), [iw, ih, 0.006], [0, y0 + fw, dz + 0.004]);
  } else {
    k.rblk(SS, [w - 0.02, y1 - y0, 0.028], 0.006, [0, y0, dz]);
  }
  vBar(k, SS, w / 2 - 0.06, h * 0.35, h - 0.08, dz + 0.014, 0.017, 0.009);
  return dz;
}

const fridge: Builder = (k, c, def) => {
  const [w, d, h] = def.size;
  fridgeFront(k, stainless(c('body')), w, h, d, {});
};

const beverage: Builder = (k, c, def) => {
  const [w, d, h] = def.size;
  fridgeFront(k, stainless(c('body')), w, h, d, { glassDoor: true });
};

const iceMaker: Builder = (k, c, def) => {
  const [w, d, h] = def.size;
  const SS = stainless(c('body'));
  fridgeFront(k, SS, w, h, d, {});
  k.box(DARK, [w - 0.1, 0.004, 0.002], [0, h - 0.18, FR + 0.043]);
};

const kegerator: Builder = (k, c, def) => {
  const [w, d, h] = def.size;
  const SS = stainless(c('body'));
  const body = 0.85;
  fridgeFront(k, SS, w, body, d, {});
  const tz = 0.08;
  k.post(SS, 0.04, body, h - 0.06, 0, tz, 16);
  k.sphere(SS, 0.045, [0, h - 0.06, tz], 14, [1, 0.7, 1]);
  for (const x of [-0.04, 0.04]) {
    k.rod(SS, 0.012, [x, h - 0.1, tz], [x, h - 0.1, tz + 0.09], 8);
    k.rod(SS, 0.008, [x, h - 0.1, tz + 0.08], [x, h - 0.14, tz + 0.08], 6);
    k.rod(KNOB, 0.01, [x, h - 0.1, tz + 0.08], [x, h - 0.02, tz + 0.07], 6);
  }
};

/* Counters --------------------------------------------------------------- */

function courses(k: Kit, col: string, w: number, d: number, h: number, zc: number): void {
  const G = matte(shade(col, 0.72));
  for (let y = 0.15; y < h - 0.08; y += 0.15) {
    k.box(G, [w + 0.004, 0.006, 0.004], [0, y, zc + d / 2]);
    k.box(G, [0.004, 0.006, d + 0.004], [w / 2, y, zc]);
    k.box(G, [0.004, 0.006, d + 0.004], [-w / 2, y, zc]);
  }
}

const counter: Builder = (k, c, def) => {
  const [W, D, H] = def.size;
  const V = stone(c('base'));
  const T = stone(c('top'), 0.35);
  const bd = D - 0.03;
  k.blk(V, [W - 0.06, H - 0.04, bd], [0, 0, -D / 2 + bd / 2]);
  courses(k, c('base'), W - 0.06, bd, H - 0.04, -D / 2 + bd / 2);
  k.rblk(T, [W, 0.04, D], 0.006, [0, H - 0.04, 0]);
};

const counterL: Builder = (k, c, def) => {
  const [W, D, H] = def.size;
  const V = stone(c('base'));
  const T = stone(c('top'), 0.35);
  const hw = W / 2;
  const hd = D / 2;
  const run = 0.75;
  const xr = hw - run;
  k.geo(V, extrudeUp(planShape([[-hw + 0.03, -hd], [hw, -hd], [hw, hd - 0.03], [xr + 0.03, hd - 0.03], [xr + 0.03, -hd + run - 0.03], [-hw + 0.03, -hd + run - 0.03]]), H - 0.04));
  k.geo(T, extrudeUp(planShape([[-hw, -hd], [hw, -hd], [hw, hd], [xr, hd], [xr, -hd + run], [-hw, -hd + run]]), 0.04, { t: 0.006 }), [0, H - 0.04, 0]);
};

const barCounter: Builder = (k, c, def) => {
  const [W, D, H] = def.size;
  const V = stone(c('base'));
  const T = stone(c('top'), 0.35);
  const zb = -D / 2;
  const baseF = zb + 0.6;
  k.blk(V, [W - 0.06, 0.86, 0.6], [0, 0, zb + 0.3]);
  courses(k, c('base'), W - 0.06, 0.6, 0.86, zb + 0.3);
  k.rblk(T, [W, 0.04, 0.4], 0.006, [0, 0.86, zb + 0.2]);
  k.blk(V, [W - 0.06, H - 0.04 - 0.86, 0.2], [0, 0.86, baseF - 0.1]);
  k.rblk(T, [W, 0.04, D / 2 - baseF + 0.24], 0.006, [0, H - 0.04, (D / 2 + baseF - 0.24) / 2]);
};

export const KITCHEN: Record<string, Builder> = {
  'grill-built-in': grillBuiltIn,
  'grill-freestanding': grillFreestanding,
  'kamado-grill': kamado,
  smoker,
  'pizza-oven': pizzaOven,
  'side-burner': sideBurner,
  'kitchen-sink': sink,
  'griddle-built-in': griddleBuiltIn,
  griddle,
  'outdoor-fridge': fridge,
  'beverage-center': beverage,
  'ice-maker': iceMaker,
  kegerator,
  'access-door-single': accessDoor(1),
  'access-door-double': accessDoor(2),
  'drawer-stack': drawers([1, 1, 1.3], 0.12, 0.8),
  'trash-pullout': drawers([1], 0.12, 0.8),
  'warming-drawer': warmingDrawer,
  'kitchen-cart': kitchenCart,
  'bar-cart': barCart,
  'counter-straight': counter,
  'counter-l': counterL,
  'bar-counter': barCounter,
};
