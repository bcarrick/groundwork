// Utility equipment: HVAC, bins, tanks, meters, electronics, bikes.
import {
  type Builder,
  type Kit,
  type Mat,
  type V2,
  type V3,
  PI,
  darkGlass,
  frustumBoxGeo,
  glow,
  lerp,
  matte,
  metal,
  plastic,
  powder,
  rockGeo,
  rubber,
  stone,
} from './prims';

const DK = matte('#1e1e1e');

function grilleDisc(k: Kit, r: number, p: V3, axis: 'y' | 'z'): void {
  const rot: V3 | undefined = axis === 'z' ? [PI / 2, 0, 0] : undefined;
  k.cyl(DK, r, 0.01, p, 28, rot);
  const M = metal('#3a3a3a', 0.6, 0.5);
  for (const f of [0.35, 0.65, 0.95]) k.torus(M, r * f, 0.005, p, axis === 'y' ? [PI / 2, 0, 0] : undefined, 4, 28);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * PI;
    const dx = Math.cos(a) * r;
    const dd = Math.sin(a) * r;
    if (axis === 'y') k.rod(M, 0.005, [p[0] - dx, p[1] + 0.006, p[2] - dd], [p[0] + dx, p[1] + 0.006, p[2] + dd], 4);
    else k.rod(M, 0.005, [p[0] - dx, p[1] - dd, p[2] + 0.006], [p[0] + dx, p[1] + dd, p[2] + 0.006], 4);
  }
}

const acUnit: Builder = (k, c, def) => {
  const [w, d, h] = def.size;
  const B = powder(c('body'));
  k.rblk(B, [w, 0.08, d], 0.01, [0, 0, 0]);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.blk(B, [0.06, h - 0.12, 0.06], [sx * (w / 2 - 0.03), 0.08, sz * (d / 2 - 0.03)]);
  k.blk(DK, [w - 0.06, h - 0.16, d - 0.06], [0, 0.1, 0]);
  for (let y = 0.14; y < h - 0.08; y += 0.035) {
    k.box(B, [w - 0.08, 0.008, 0.012], [0, y, d / 2 - 0.035]);
    k.box(B, [0.012, 0.008, d - 0.08], [w / 2 - 0.035, y, 0]);
    k.box(B, [0.012, 0.008, d - 0.08], [-w / 2 + 0.035, y, 0]);
  }
  k.rblk(B, [w, 0.04, d], 0.01, [0, h - 0.04, 0]);
  grilleDisc(k, w * 0.38, [0, h + 0.002, 0], 'y');
  k.blk(B, [0.2, 0.3, 0.02], [w / 2 - 0.16, 0.3, -d / 2 - 0.0]);
};

const miniSplit: Builder = (k, c, def) => {
  const [w, d, h] = def.size;
  const B = powder(c('body'));
  for (const s of [-1, 1]) k.blk(DK, [0.08, 0.08, d], [s * (w / 2 - 0.1), 0, 0]);
  k.rblk(B, [w, h - 0.08, d - 0.04], 0.01, [0, 0.08, -0.02]);
  grilleDisc(k, 0.2, [-w * 0.12, 0.08 + (h - 0.08) / 2, d / 2 - 0.04], 'z');
};

function cart(k: Kit, B: Mat, x: number, w: number, d: number, h: number): void {
  k.geo(B, frustumBoxGeo(w - 0.1, d - 0.12, w - 0.04, d - 0.05, h - 0.06), [x, 0.02, 0.01]);
  k.rblk(B, [w, 0.04, d], 0.01, [x, h - 0.04, 0.0]);
  k.rod(B, 0.015, [x - w / 2 + 0.04, h - 0.08, -d / 2 - 0.01], [x + w / 2 - 0.04, h - 0.08, -d / 2 - 0.01], 8);
  for (const s of [-1, 1]) k.cyl(rubber(), 0.1, 0.05, [x + s * (w / 2 - 0.05), 0.1, -d / 2 + 0.08], 16, [0, 0, PI / 2]);
}

const trashBins: Builder = (k, c, def) => {
  const [w, d, h] = def.size;
  const cw = w / 2 - 0.01;
  cart(k, plastic(c('trash'), 0.6), -w / 4, cw, d, h);
  cart(k, plastic(c('recycle'), 0.6), w / 4, cw, d, h);
};

const trashCan: Builder = (k, c, def) => {
  const [w, , h] = def.size;
  const R = w / 2;
  const M = metal(c('body'), 0.45, 0.8);
  const prof: V2[] = [[0, 0], [R * 0.88, 0]];
  for (let i = 0; i <= 6; i++) {
    const y = lerp(0.02, h - 0.08, i / 6);
    prof.push([R * 0.9 + (i % 2) * 0.012, y]);
  }
  prof.push([R * 0.92, h - 0.06], [0, h - 0.06]);
  k.lathe(M, prof, [0, 0, 0], 24);
  k.lathe(M, [[0, h - 0.07], [R, h - 0.07], [R, h - 0.05], [R * 0.6, h - 0.03], [0, h - 0.025]], [0, 0, 0], 24);
  k.rod(M, 0.01, [-0.08, h - 0.02, 0], [0.08, h - 0.02, 0], 6);
  for (const s of [-1, 1]) k.rod(M, 0.008, [s * 0.08, h - 0.03, 0], [s * 0.08, h - 0.015, 0], 4);
};

const rainBarrel: Builder = (k, c, def) => {
  k.recenter = true;
  const [w, , h] = def.size;
  const B = plastic(c('body'), 0.7);
  const S = plastic('#2b2b2b', 0.8);
  const R = w / 2;
  const by = 0.25;
  k.blk(S, [w * 0.85, by, w * 0.85], [0, 0, 0]);
  const bh = h - by;
  k.lathe(B, [[0, by], [R * 0.86, by], [R * 0.95, by + bh * 0.2], [R, by + bh * 0.5], [R * 0.95, by + bh * 0.8], [R * 0.88, by + bh - 0.01], [0, by + bh - 0.01]], [0, 0, 0], 24);
  k.cyl(matte('#222222'), R * 0.4, 0.012, [0, h - 0.006, 0], 20);
  k.rod(metal('#b08d57', 0.4, 0.8), 0.012, [0, by + 0.1, R * 0.86], [0, by + 0.1, R + 0.04], 6);
  k.rod(metal('#b08d57', 0.4, 0.8), 0.008, [0, by + 0.1, R + 0.03], [0, by + 0.05, R + 0.04], 6);
};

const hoseReel: Builder = (k, c) => {
  k.recenter = true;
  const [w, d, h] = [0.55, 0.5, 0.85];
  const F = powder(c('frame'));
  const H = plastic(c('hose'), 0.6);
  const hx = w / 2 - 0.05;
  for (const s of [-1, 1]) {
    k.rod(F, 0.014, [s * hx, 0.12, -d / 2 + 0.03], [s * hx, h - 0.02, -d / 2 + 0.06], 8);
    k.rod(F, 0.014, [s * hx, 0.0, d / 2 - 0.1], [s * hx, 0.42, 0.0], 8);
    k.cyl(rubber(), 0.12, 0.04, [s * (w / 2 - 0.02), 0.12, -d / 2 + 0.12], 16, [0, 0, PI / 2]);
  }
  k.rod(F, 0.014, [-hx, h - 0.02, -d / 2 + 0.06], [hx, h - 0.02, -d / 2 + 0.06], 8);
  k.cyl(F, 0.2, 0.01, [-hx + 0.04, 0.42, 0], 20, [0, 0, PI / 2]);
  k.cyl(F, 0.2, 0.01, [hx - 0.04, 0.42, 0], 20, [0, 0, PI / 2]);
  for (let i = 0; i < 5; i++) k.torus(H, 0.15, 0.022, [-hx + 0.09 + i * 0.065, 0.42, 0], [0, PI / 2, 0], 8, 20);
};

const generator: Builder = (k, c, def) => {
  const [w, d, h] = def.size;
  const B = powder(c('body'));
  k.blk(matte('#8f8a82'), [w, 0.05, d], [0, 0, 0]);
  k.rblk(B, [w - 0.06, h - 0.12, d - 0.06], 0.02, [0, 0.05, 0], undefined, 2);
  k.rblk(B, [w - 0.02, 0.08, d - 0.02], 0.03, [0, h - 0.08, 0], undefined, 2);
  for (let i = 0; i < 6; i++) {
    k.box(DK, [0.004, 0.03, d - 0.2], [w / 2 - 0.03, 0.2 + i * 0.06, 0]);
    k.box(DK, [0.004, 0.03, d - 0.2], [-w / 2 + 0.03, 0.2 + i * 0.06, 0]);
  }
};

const utilityBox: Builder = (k, c, def) => {
  const [w, d, h] = def.size;
  const B = powder(c('body'));
  k.geo(B, frustumBoxGeo(w, d, w * 0.9, d * 0.9, h - 0.08));
  k.rblk(B, [w * 0.95, 0.08, d * 0.95], 0.03, [0, h - 0.08, 0], undefined, 2);
  for (let i = 0; i < 4; i++) k.box(DK, [w * 0.5, 0.01, 0.004], [0, 0.15 + i * 0.025, d / 2 - 0.0]);
};

const electricMeter: Builder = (k, c, def) => {
  const [w, d, h] = def.size;
  const B = powder(c('body'));
  k.rblk(B, [w, h, 0.1], 0.01, [0, 0, -d / 2 + 0.05]);
  k.cyl(B, 0.095, 0.02, [0, h * 0.58, -d / 2 + 0.11], 24, [PI / 2, 0, 0]);
  k.cyl(matte('#e8e8e2'), 0.075, 0.01, [0, h * 0.58, -d / 2 + 0.125], 20, [PI / 2, 0, 0]);
  k.lathe({ ...darkGlass('#8fa8b4'), kind: 'meterglass' }, [[0.085, 0], [0.085, 0.04], [0.07, 0.055], [0, 0.06]], [0, h * 0.58, -d / 2 + 0.12], 20, [PI / 2, 0, 0]);
  k.post(metal('#8a8a8a', 0.5, 0.7), 0.02, 0, 0.01, 0, -d / 2 + 0.05);
};

const propaneV: Builder = (k, c, def) => {
  const [w, , h] = def.size;
  const B = powder(c('body'));
  const R = w / 2;
  k.lathe(B, [[R * 0.9, 0], [R * 0.95, 0], [R * 0.95, 0.06], [R, 0.1], [R, h - 0.3], [R * 0.85, h - 0.2], [R * 0.4, h - 0.14], [0, h - 0.13]], [0, 0, 0], 24);
  k.lathe(B, [[R * 0.6, h - 0.17], [R * 0.65, h - 0.17], [R * 0.65, h - 0.02], [R * 0.6, h - 0.02]], [0, 0, 0], 20);
  k.post(metal('#b08d57', 0.4, 0.8), 0.02, h - 0.14, h - 0.07, 0, 0, 8);
  k.cyl(metal('#3a3a3a', 0.5, 0.6), 0.03, 0.02, [0, h - 0.07, 0], 10);
};

const propaneH: Builder = (k, c, def) => {
  const [w, d, h] = def.size;
  const B = powder(c('body'));
  const R = d / 2 - 0.01;
  const L = w - 2 * R;
  const prof: V2[] = [];
  for (let i = 0; i <= 6; i++) {
    const a = (i / 6) * (PI / 2);
    prof.push([R * Math.sin(a), -L / 2 - R * Math.cos(a) * 0.95]);
  }
  for (let i = 6; i >= 0; i--) {
    const a = (i / 6) * (PI / 2);
    prof.push([R * Math.sin(a), L / 2 + R * Math.cos(a) * 0.95]);
  }
  const cy = h - 2 * R + R - 0.08;
  k.lathe(B, prof, [0, cy, 0], 24, [0, 0, PI / 2]);
  for (const s of [-1, 1]) k.blk(matte('#8f8a82'), [0.12, cy - R * 0.6, d * 0.7], [s * L * 0.3, 0, 0]);
  k.lathe(B, [[0, cy + R], [0.18, cy + R - 0.01], [0.2, cy + R + 0.03], [0.17, cy + R + 0.08], [0, cy + R + 0.08]], [0, 0, 0], 20);
};

const irrigation: Builder = (k, c, def) => {
  const [w, d, h] = def.size;
  const B = plastic(c('body'), 0.5);
  k.rblk(B, [w, h, d], 0.015, [0, 0, 0], undefined, 2);
  k.blk(darkGlass('#2a3a30'), [w * 0.5, h * 0.18, 0.004], [0, h * 0.6, d / 2]);
  for (let i = 0; i < 3; i++) k.cyl(plastic('#3a3a3a'), 0.012, 0.01, [-0.05 + i * 0.05, h * 0.38, d / 2 + 0.003], 10, [PI / 2, 0, 0]);
};

const outdoorTv: Builder = (k, c, def) => {
  const [w, d, h] = def.size;
  const F = powder(c('frame'));
  const S = powder(c('stand'));
  const th = 0.84;
  k.rblk(F, [w, th, 0.06], 0.01, [0, h - th, 0]);
  k.blk(darkGlass('#0c0f12'), [w - 0.04, th - 0.04, 0.004], [0, h - th + 0.02, 0.03]);
  k.blk(S, [0.8, 0.03, d], [0, 0, 0]);
  k.blk(S, [0.1, h - th * 0.5, 0.06], [0, 0.03, -0.06]);
};

const rockSpeaker: Builder = (k, c, def) => {
  const [w, d, h] = def.size;
  k.geo(stone(c('stone'), 0.9), rockGeo('rock-speaker', [w, d, h], { detail: 2, cuts: 3, lump: 0.6 }));
  k.sphere(matte('#2a2622'), 0.1, [0, h * 0.5, d / 2 - 0.05], 14, [1, 0.8, 0.4]);
};

const evCharger: Builder = (k, c, def) => {
  k.recenter = true;
  const [w, d, h] = def.size;
  const B = powder(c('body'));
  k.blk(B, [0.2, 0.02, 0.2], [0, 0, -0.03]);
  k.blk(B, [0.15, h - 0.05, 0.1], [0, 0.02, -0.06]);
  k.rblk(plastic(c('panel'), 0.4), [w, 0.42, 0.12], 0.03, [0, h - 0.5, d / 2 - 0.06], undefined, 2);
  k.box(glow('#36c8ff'), [0.08, 0.012, 0.004], [0, h - 0.18, d / 2 + 0.001]);
  k.torus(rubber(), 0.09, 0.012, [w / 2 - 0.02, h - 0.75, 0.0], [0, PI / 2, 0], 6, 18);
};

const bikeRack: Builder = (k, c, def) => {
  const [w, d, h] = def.size;
  const M = powder(c('metal'));
  const n = 3;
  for (let i = 0; i < n; i++) {
    const x = lerp(-w / 2 + 0.03, w / 2 - 0.03, i / (n - 1));
    const r = d / 2 - 0.025;
    const pts: V3[] = [[x, 0, -r], [x, h - r, -r]];
    for (let j = 1; j < 8; j++) {
      const a = PI - (j / 8) * PI;
      pts.push([x, h - r + Math.sin(a) * (r - 0.0) - 0.025, Math.cos(a) * r]);
    }
    pts.push([x, h - r, r], [x, 0, r]);
    for (let j = 0; j < pts.length - 1; j++) k.rod(M, 0.025, pts[j], pts[j + 1], 8);
  }
};

const bicycle: Builder = (k, c, def) => {
  const [w, d] = def.size;
  const F = powder(c('frame'));
  const T = rubber();
  const M = metal('#9a9a9a', 0.35, 0.85);
  const R = 0.34;
  const zr = -d / 2 + R + 0.02;
  const zf = d / 2 - R - 0.02;
  for (const z of [zr, zf]) {
    k.torus(T, R - 0.02, 0.02, [0, R + 0.0, z], [0, PI / 2, 0], 6, 28);
    k.torus(M, R - 0.05, 0.008, [0, R, z], [0, PI / 2, 0], 4, 28);
    k.cyl(M, 0.025, 0.06, [0, R, z], 8, [0, 0, PI / 2]);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * PI;
      k.rod(M, 0.002, [0, R + Math.cos(a) * (R - 0.05), z + Math.sin(a) * (R - 0.05)], [0, R - Math.cos(a) * (R - 0.05), z - Math.sin(a) * (R - 0.05)], 3);
    }
  }
  const bb: V3 = [0, 0.3, -0.05];
  const seat: V3 = [0, 0.85, -0.2];
  const head: V3 = [0, 0.86, zf - 0.17];
  k.rod(F, 0.018, [0, R, zr], bb, 8);
  k.rod(F, 0.016, [0, R, zr], seat, 8);
  k.rod(F, 0.02, bb, seat, 8);
  k.rod(F, 0.022, bb, head, 8);
  k.rod(F, 0.02, seat, head, 8);
  k.rod(F, 0.018, head, [0, R, zf], 8);
  k.rod(M, 0.012, seat, [0, 0.95, -0.22], 6);
  k.rbox(matte('#1e1e1e'), [0.12, 0.05, 0.25], 0.02, [0, 0.97, -0.24]);
  k.rod(M, 0.012, head, [0, 1.0, zf - 0.22], 6);
  k.rod(M, 0.012, [-w / 2 + 0.03, 1.0, zf - 0.22], [w / 2 - 0.03, 1.0, zf - 0.22], 6);
  for (const s of [-1, 1]) k.rod(T, 0.016, [s * (w / 2 - 0.11), 1.0, zf - 0.22], [s * (w / 2 - 0.0), 1.0, zf - 0.22], 6);
  k.cyl(M, 0.09, 0.01, [0.04, bb[1], bb[2]], 16, [0, 0, PI / 2]);
  k.rod(M, 0.008, [0.06, bb[1], bb[2]], [0.06, bb[1] - 0.16, bb[2] + 0.04], 4);
  k.rod(M, 0.008, [-0.06, bb[1], bb[2]], [-0.06, bb[1] + 0.16, bb[2] - 0.04], 4);
};

const deckBox: Builder = (k, c, def) => {
  const [w, d, h] = def.size;
  const B = plastic(c('body'), 0.7);
  k.rblk(B, [w, h - 0.08, d], 0.015, [0, 0, 0], undefined, 2);
  k.rblk(B, [w + 0.02, 0.08, d + 0.02], 0.02, [0, h - 0.08, 0], undefined, 2);
  const G = plastic('#3b3027', 0.8);
  for (let i = 1; i < 6; i++) k.box(G, [w - 0.02, 0.006, 0.004], [0, i * ((h - 0.08) / 6), d / 2]);
  for (const s of [-1, 1]) k.box(G, [0.01, 0.04, 0.14], [s * (w / 2 + 0.005), h - 0.2, 0]);
};

export const UTILITY: Record<string, Builder> = {
  'ac-unit': acUnit,
  'mini-split': miniSplit,
  'trash-bins': trashBins,
  'trash-can-round': trashCan,
  'rain-barrel': rainBarrel,
  'hose-reel': hoseReel,
  generator,
  'utility-box': utilityBox,
  'electric-meter': electricMeter,
  'propane-tank': propaneV,
  'propane-tank-large': propaneH,
  'irrigation-controller': irrigation,
  'outdoor-tv': outdoorTv,
  'rock-speaker': rockSpeaker,
  'ev-charger': evCharger,
  'bike-rack': bikeRack,
  bicycle,
  'deck-box': deckBox,
};

