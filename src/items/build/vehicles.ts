// Vehicles: low-poly but proportioned cars and yard machines. Front points +Z.
import * as THREE from 'three';
import {
  type Builder,
  type Kit,
  type Mat,
  type V2,
  PI,
  carPaint,
  darkGlass,
  extrudeSide,
  latheGeo,
  matte,
  metal,
  plastic,
  polyShape,
  rubber,
  fabric,
} from './prims';

interface CarSpec {
  W: number;
  wb: number;
  R: number;
  bottom: number;
  /** body outline from rear-bottom, over the top, to front-bottom (z, y) */
  lower: V2[];
  cabin: V2[];
  roof: V2[];
  pillars: [V2, V2][];
  lights: { front: [number, number]; rear: [number, number] };
  bed?: { z0: number; z1: number; floor: number; top: number };
}

const TRIM = plastic('#1b1b1b', 0.7);

function wheel(k: Kit, x: number, z: number, R: number, w: number): void {
  const prof: V2[] = [[R * 0.62, -w / 2], [R * 0.9, -w / 2 - 0.005], [R, -w / 2 + 0.03], [R, w / 2 - 0.03], [R * 0.9, w / 2 + 0.005], [R * 0.62, w / 2]];
  const g = latheGeo(prof, 18);
  g.rotateZ(PI / 2);
  k.geo(rubber('#1a1a1a'), g, [x, R, z]);
  k.cyl(metal('#b9bdc0', 0.35, 0.85), R * 0.63, w * 0.9, [x, R, z], 16, [0, 0, PI / 2]);
  k.cyl(metal('#7d8184', 0.4, 0.8), R * 0.2, w * 0.95, [x, R, z], 10, [0, 0, PI / 2]);
}

function car(k: Kit, paint: Mat, s: CarSpec): void {
  const b = 0.05;
  const sh = new THREE.Shape();
  sh.moveTo(s.lower[0][0], s.lower[0][1]);
  for (let i = 1; i < s.lower.length; i++) sh.lineTo(s.lower[i][0], s.lower[i][1]);
  const arch = s.R + 0.07 + b;
  const th = Math.asin(Math.max(-0.99, (s.bottom - s.R) / arch));
  sh.lineTo(s.wb + arch * Math.cos(th), s.bottom);
  sh.absarc(s.wb, s.R, arch, th, PI - th, false);
  sh.lineTo(-s.wb + arch * Math.cos(th), s.bottom);
  sh.absarc(-s.wb, s.R, arch, th, PI - th, false);
  sh.closePath();
  k.geo(paint, extrudeSide(sh, s.W, { t: b, s: b, seg: 3 }));
  const G = darkGlass();
  k.geo(G, extrudeSide(polyShape(s.cabin), s.W - 0.24, { t: 0.04, s: 0.04, seg: 2 }));
  k.geo(paint, extrudeSide(polyShape(s.roof), s.W - 0.28, { t: 0.025, s: 0.025, seg: 2 }));
  const px = (s.W - 0.24) / 2 + 0.005;
  for (const sx of [-1, 1]) {
    for (const [a, c] of s.pillars) k.board(paint, [sx * px, a[1], a[0]], [sx * px, c[1], c[0]], 0.035, 0.07, [1, 0, 0]);
  }
  const [fz, fy] = s.lights.front;
  const [rz, ry] = s.lights.rear;
  for (const sx of [-1, 1]) {
    k.box(plastic('#f2f2ea', 0.15), [0.32, 0.09, 0.06], [sx * (s.W / 2 - 0.24), fy, fz]);
    k.box(plastic('#9e1b1b', 0.25), [0.3, 0.09, 0.05], [sx * (s.W / 2 - 0.22), ry, rz]);
    k.box(TRIM, [0.04, 0.08, 0.16], [sx * (s.W / 2 - 0.02), s.cabin[1][1] + 0.06, s.cabin[1][0] - 0.12]);
  }
  k.box(TRIM, [s.W * 0.42, 0.14, 0.04], [0, fy - 0.12, fz + 0.005]);
  const wx = s.W / 2 - 0.13;
  for (const sx of [-1, 1]) for (const z of [s.wb, -s.wb]) wheel(k, sx * wx, z, s.R, 0.23);
  if (s.bed) {
    const { z0, z1, floor, top } = s.bed;
    const len = z1 - z0;
    k.blk(TRIM, [s.W - 0.16, 0.02, len], [0, floor, (z0 + z1) / 2]);
    for (const sx of [-1, 1]) k.rblk(paint, [0.07, top - floor, len], 0.015, [sx * (s.W / 2 - 0.035), floor, (z0 + z1) / 2]);
    k.rblk(paint, [s.W, top - floor + 0.05, 0.07], 0.015, [0, floor - 0.05, z0 + 0.035]);
    k.rblk(paint, [s.W - 0.1, top - floor, 0.06], 0.015, [0, floor, z1 - 0.03]);
  }
}

const sedan: Builder = (k, c) =>
  car(k, carPaint(c('body')), {
    W: 1.85,
    wb: 1.4,
    R: 0.33,
    bottom: 0.25,
    lower: [[-2.3, 0.3], [-2.32, 0.55], [-2.26, 0.84], [-2.02, 0.95], [-1.2, 0.97], [1.0, 0.95], [2.04, 0.8], [2.28, 0.68], [2.3, 0.4], [2.22, 0.25]],
    cabin: [[-1.24, 0.94], [1.02, 0.93], [0.3, 1.36], [-0.74, 1.35]],
    roof: [[-0.72, 1.33], [0.28, 1.34], [0.26, 1.395], [-0.7, 1.395]],
    pillars: [[[0.99, 0.95], [0.3, 1.36]], [[-0.14, 0.95], [-0.18, 1.36]], [[-1.2, 0.95], [-0.74, 1.35]]],
    lights: { front: [2.3, 0.7], rear: [-2.33, 0.82] },
  });

const compact: Builder = (k, c) =>
  car(k, carPaint(c('body')), {
    W: 1.75,
    wb: 1.28,
    R: 0.31,
    bottom: 0.24,
    lower: [[-1.98, 0.3], [-2.0, 0.55], [-1.98, 0.9], [-1.86, 0.98], [0.8, 0.96], [1.8, 0.8], [2.0, 0.66], [2.02, 0.4], [1.95, 0.24]],
    cabin: [[-1.86, 0.95], [0.82, 0.94], [0.1, 1.4], [-1.66, 1.4]],
    roof: [[-1.66, 1.37], [0.08, 1.38], [0.06, 1.44], [-1.65, 1.44]],
    pillars: [[[0.8, 0.96], [0.1, 1.4]], [[-0.4, 0.96], [-0.44, 1.4]], [[-1.84, 0.96], [-1.66, 1.4]]],
    lights: { front: [2.02, 0.68], rear: [-2.02, 0.86] },
  });

const suv: Builder = (k, c) =>
  car(k, carPaint(c('body')), {
    W: 1.95,
    wb: 1.45,
    R: 0.38,
    bottom: 0.3,
    lower: [[-2.38, 0.38], [-2.42, 0.7], [-2.4, 1.08], [-2.3, 1.12], [1.1, 1.12], [2.1, 1.02], [2.38, 0.9], [2.42, 0.5], [2.3, 0.3]],
    cabin: [[-2.32, 1.1], [1.12, 1.1], [0.55, 1.66], [-2.22, 1.68]],
    roof: [[-2.2, 1.66], [0.52, 1.64], [0.5, 1.71], [-2.18, 1.71]],
    pillars: [[[1.1, 1.12], [0.55, 1.66]], [[-0.15, 1.12], [-0.17, 1.66]], [[-1.3, 1.12], [-1.3, 1.67]], [[-2.3, 1.12], [-2.22, 1.68]]],
    lights: { front: [2.42, 0.92], rear: [-2.44, 1.0] },
  });

const minivan: Builder = (k, c) =>
  car(k, carPaint(c('body')), {
    W: 1.98,
    wb: 1.52,
    R: 0.35,
    bottom: 0.26,
    lower: [[-2.5, 0.32], [-2.53, 0.6], [-2.5, 0.98], [-2.4, 1.02], [1.0, 1.0], [2.25, 0.86], [2.5, 0.72], [2.53, 0.42], [2.42, 0.26]],
    cabin: [[-2.44, 1.0], [1.05, 0.98], [0.15, 1.66], [-2.32, 1.68]],
    roof: [[-2.3, 1.66], [0.12, 1.64], [0.1, 1.71], [-2.28, 1.71]],
    pillars: [[[1.02, 0.99], [0.15, 1.66]], [[-0.3, 1.0], [-0.32, 1.67]], [[-1.4, 1.0], [-1.4, 1.67]], [[-2.4, 1.0], [-2.32, 1.68]]],
    lights: { front: [2.52, 0.74], rear: [-2.55, 0.95] },
  });

const pickup: Builder = (k, c) =>
  car(k, carPaint(c('body')), {
    W: 2.0,
    wb: 1.75,
    R: 0.4,
    bottom: 0.34,
    lower: [[-2.82, 0.42], [-2.84, 0.72], [-2.7, 0.75], [-0.62, 0.75], [-0.62, 1.15], [0.95, 1.18], [2.4, 1.1], [2.8, 1.0], [2.84, 0.55], [2.7, 0.34]],
    cabin: [[-0.6, 1.15], [0.98, 1.15], [0.35, 1.78], [-0.55, 1.79]],
    roof: [[-0.55, 1.77], [0.33, 1.76], [0.31, 1.84], [-0.54, 1.84]],
    pillars: [[[0.96, 1.16], [0.35, 1.78]], [[0.0, 1.16], [-0.02, 1.78]], [[-0.58, 1.16], [-0.55, 1.79]]],
    lights: { front: [2.84, 1.0], rear: [-2.86, 1.0] },
    bed: { z0: -2.88, z1: -0.6, floor: 0.72, top: 1.18 },
  });

const golfCart: Builder = (k, c, def) => {
  const [w, d, h] = def.size;
  const B = plastic(c('body'), 0.35);
  const R = plastic(c('roof'), 0.5);
  const S = fabric(c('seat'));
  const M = metal('#2b2b2b', 0.5, 0.6);
  const zf = d / 2;
  const wr = 0.22;
  for (const sx of [-1, 1]) for (const z of [zf - 0.45, -d / 2 + 0.45]) wheel(k, sx * (w / 2 - 0.1), z, wr, 0.18);
  k.blk(M, [w - 0.3, 0.12, d - 0.3], [0, 0.22, 0]);
  k.rblk(B, [w - 0.06, 0.55, 0.6], 0.08, [0, 0.25, zf - 0.32], undefined, 2);
  k.rblk(B, [w - 0.06, 0.45, 0.85], 0.05, [0, 0.28, -d / 2 + 0.45], undefined, 2);
  k.cushion(S, [w - 0.2, 0.12, 0.5], [0, 0.79, -0.18]);
  k.cushion(S, [w - 0.2, 0.4, 0.1], [0, 1.0, -0.45], [-0.15, 0, 0]);
  k.rod(M, 0.015, [0, 0.7, zf - 0.55], [0, 1.0, zf - 0.75], 8);
  k.torus(M, 0.17, 0.015, [0, 1.02, zf - 0.78], [-0.9, 0, 0], 6, 18);
  for (const sx of [-1, 1]) {
    k.rod(M, 0.02, [sx * (w / 2 - 0.12), 0.75, zf - 0.55], [sx * (w / 2 - 0.12), h - 0.06, zf - 0.75], 8);
    k.rod(M, 0.02, [sx * (w / 2 - 0.12), 0.7, -0.5], [sx * (w / 2 - 0.12), h - 0.06, -0.55], 8);
  }
  k.rblk(R, [w, 0.06, d - 0.75], 0.02, [0, h - 0.06, -0.12]);
  k.box(darkGlass('#5f7480'), [w - 0.2, 0.45, 0.01], [0, h - 0.3, zf - 0.74], [0.3, 0, 0]);
};

const ridingMower: Builder = (k, c, def) => {
  const [w, d] = def.size;
  const B = plastic(c('body'), 0.35);
  const S = plastic('#1b1b1b', 0.6);
  const M = metal('#2b2b2b', 0.5, 0.6);
  const zf = d / 2;
  for (const sx of [-1, 1]) {
    wheel(k, sx * 0.38, -d / 2 + 0.3, 0.3, 0.2);
    wheel(k, sx * 0.32, zf - 0.22, 0.18, 0.13);
  }
  k.blk(M, [w, 0.14, 0.62], [0, 0.07, 0.05]);
  k.blk(M, [0.62, 0.12, d - 0.4], [0, 0.22, 0.0]);
  k.rblk(B, [0.6, 0.32, 0.65], 0.08, [0, 0.3, zf - 0.38], [0.08, 0, 0], 2);
  k.rblk(B, [0.75, 0.2, 0.7], 0.04, [0, 0.36, -0.3], undefined, 2);
  for (const sx of [-1, 1]) k.rblk(B, [0.18, 0.2, 0.45], 0.05, [sx * 0.37, 0.42, -d / 2 + 0.3], undefined, 2);
  k.cushion(S, [0.46, 0.08, 0.42], [0, 0.62, -0.32]);
  k.cushion(S, [0.46, 0.38, 0.08], [0, 0.82, -0.53], [-0.15, 0, 0]);
  k.rod(M, 0.015, [0, 0.62, 0.15], [0, 0.88, 0.0], 8);
  k.torus(M, 0.15, 0.014, [0, 0.9, 0.0], [-1.0, 0, 0], 6, 18);
};

const pushMower: Builder = (k, c, def) => {
  const [w, d, h] = def.size;
  const B = plastic(c('body'), 0.4);
  const M = metal('#2b2b2b', 0.5, 0.6);
  const zf = d / 2;
  const deckZ = zf - 0.3;
  for (const sx of [-1, 1]) for (const z of [deckZ + 0.2, deckZ - 0.2]) k.cyl(rubber(), 0.1, 0.05, [sx * (w / 2 - 0.025), 0.1, z], 14, [0, 0, PI / 2]);
  k.rblk(B, [w - 0.1, 0.12, 0.58], 0.04, [0, 0.06, deckZ], undefined, 2);
  k.post(M, 0.13, 0.18, 0.3, 0, deckZ + 0.03, 16);
  k.cyl(B, 0.1, 0.06, [0, 0.33, deckZ + 0.03], 16);
  k.rblk(fabric('#3a3a3a'), [0.34, 0.25, 0.32], 0.05, [0, 0.12, deckZ - 0.42], undefined, 2);
  for (const sx of [-1, 1]) k.rod(M, 0.012, [sx * 0.2, 0.2, deckZ - 0.25], [sx * 0.22, h - 0.02, -zf + 0.02], 6);
  k.rod(M, 0.014, [-0.22, h - 0.02, -zf + 0.02], [0.22, h - 0.02, -zf + 0.02], 8);
};

export const VEHICLES: Record<string, Builder> = {
  'car-sedan': sedan,
  'car-compact': compact,
  'car-suv': suv,
  minivan,
  'pickup-truck': pickup,
  'golf-cart': golfCart,
  'riding-mower': ridingMower,
  'push-mower': pushMower,
};

