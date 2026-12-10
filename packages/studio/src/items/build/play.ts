// Play and recreation equipment.
import * as THREE from 'three';
import {
  type Builder,
  type Kit,
  type V3,
  PI,
  TAU,
  canvas,
  extrudeSide,
  lerp,
  matte,
  metal,
  netMat,
  plastic,
  planShape,
  extrudeUp,
  polyShape,
  powder,
  rubber,
  surfaceGeo,
  wood,
  fabric,
} from './prims';

const swingSet: Builder = (k, c) => {
  k.recenter = true;
  const W = wood(c('wood'));
  const Cn = canvas(c('canopy'));
  const Sl = plastic(c('slide'), 0.4);
  const R = matte('#4a4a4a');
  const tx = -1.8;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.sq(W, 0.09, 0, 2.35, tx + sx * 0.6, sz * 0.6);
  k.blk(W, [1.3, 0.05, 1.3], [tx, 1.48, 0]);
  for (const sz of [-1, 1]) k.box(W, [1.2, 0.07, 0.04], [tx, 2.1, sz * 0.6]);
  k.box(W, [0.04, 0.07, 1.2], [tx - 0.6, 2.1, 0]);
  for (const s of [-1, 1]) k.board(Cn, [tx + s * 0.75, 2.35, 0], [tx, 2.95, 0], 1.45, 0.02, [0, 0, 1]);
  const top: V3 = [tx, 1.52, 0.62];
  const low: V3 = [tx, 0.3, 2.45];
  k.board(Sl, top, low, 0.5, 0.025, [1, 0, 0]);
  k.board(Sl, low, [tx, 0.26, 2.85], 0.5, 0.025, [1, 0, 0]);
  for (const s of [-1, 1]) {
    k.board(Sl, [tx + s * 0.25, top[1] + 0.08, top[2]], [tx + s * 0.25, low[1] + 0.08, low[2]], 0.02, 0.16, [1, 0, 0]);
    k.board(Sl, [tx + s * 0.25, low[1] + 0.06, low[2]], [tx + s * 0.25, 0.32, 2.85], 0.02, 0.12, [1, 0, 0]);
    k.board(W, [tx + s * 0.22, 0.02, -1.05], [tx + s * 0.22, 1.5, -0.62], 0.08, 0.04, [0, 0, 1]);
  }
  for (let i = 1; i < 6; i++) {
    const t = i / 6;
    k.box(W, [0.44, 0.03, 0.07], [tx, lerp(0.02, 1.5, t), lerp(-1.05, -0.62, t)]);
  }
  k.board(W, [-1.2, 2.26, 0], [1.42, 2.26, 0], 0.1, 0.14, [0, 0, 1]);
  for (const sz of [-1, 1]) k.board(W, [1.3, 0.03, sz * 1.0], [1.3, 2.2, sz * 0.05], 0.09, 0.09, [0, 0, 1]);
  k.box(W, [0.05, 0.08, 1.4], [1.3, 0.8, 0]);
  for (const x of [-0.45, 0.45]) {
    for (const s of [-1, 1]) k.rod(metal('#888888', 0.5, 0.7), 0.006, [x + s * 0.22, 2.19, 0], [x + s * 0.22, 0.47, 0], 4);
    k.box(R, [0.48, 0.025, 0.18], [x, 0.46, 0]);
  }
};

const trampoline: Builder = (k, c, def) => {
  const R = def.size[0] / 2 - 0.02;
  const P = fabric(c('pad'));
  const F = powder(c('frame'));
  const N = netMat('#2a2a2a', 0.3);
  const y = 0.86;
  k.cyl(matte('#1a1a1a'), R - 0.35, 0.01, [0, y - 0.005, 0], 40);
  k.lathe(P, [[R - 0.36, y - 0.01], [R, y - 0.01], [R, y + 0.04], [R - 0.36, y + 0.04], [R - 0.36, y - 0.01]], [0, 0, 0], 40);
  k.ring(F, R - 0.04, 0.03, y - 0.04, 0, 0, 40);
  k.ring(F, R - 0.04, 0.025, 0.03, 0, 0, 40);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU;
    const x = Math.sin(a) * (R - 0.04);
    const z = Math.cos(a) * (R - 0.04);
    k.rod(F, 0.025, [x, 0.03, z], [x, y - 0.04, z], 8);
    k.rod(P, 0.035, [x * 0.97, y + 0.04, z * 0.97], [x * 0.95, def.size[2] - 0.05, z * 0.95], 8);
  }
  k.ring(F, (R - 0.04) * 0.95, 0.02, def.size[2] - 0.05, 0, 0, 40);
  k.add(N, new THREE.CylinderGeometry((R - 0.04) * 0.95, (R - 0.04) * 0.97, def.size[2] - y - 0.1, 32, 1, true).translate(0, (def.size[2] + y - 0.06) / 2, 0));
};

const basketball: Builder = (k, c) => {
  k.recenter = true;
  const P = powder(c('pole'));
  const B = plastic(c('board'), 0.3);
  const Rm = powder(c('rim'));
  k.post(P, 0.07, 0, 3.0, 0, -0.62, 16);
  k.board(P, [0, 2.95, -0.62], [0, 3.05, -0.04], 0.12, 0.08, [1, 0, 0]);
  k.cyl(fabric('#1d3d6b'), 0.12, 1.4, [0, 0.7, -0.62], 16);
  k.blk(B, [1.2, 0.75, 0.03], [0, 2.85, 0]);
  const O = matte('#222222');
  for (const [w, h, x, y] of [[0.6, 0.025, 0, 3.05], [0.6, 0.025, 0, 3.5], [0.025, 0.45, -0.29, 3.275], [0.025, 0.45, 0.29, 3.275]] as const) k.box(O, [w, h, 0.004], [x, y, 0.017]);
  k.ring(Rm, 0.23, 0.01, 3.05, 0, 0.41, 24);
  k.box(Rm, [0.1, 0.03, 0.18], [0, 3.04, 0.1]);
  k.add(netMat('#f2f2f2', 0.55), new THREE.CylinderGeometry(0.23, 0.15, 0.42, 16, 1, true).translate(0, 2.84, 0.41));
};

const sandbox: Builder = (k, c, def) => {
  const [w, d, h] = def.size;
  const W = wood(c('wood'));
  const t = 0.04;
  k.blk(W, [w, h - 0.03, t], [0, 0, d / 2 - t / 2]);
  k.blk(W, [w, h - 0.03, t], [0, 0, -d / 2 + t / 2]);
  k.blk(W, [t, h - 0.03, d - 2 * t], [w / 2 - t / 2, 0, 0]);
  k.blk(W, [t, h - 0.03, d - 2 * t], [-w / 2 + t / 2, 0, 0]);
  const s = 0.32;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const cx = sx * (w / 2);
      const cz = sz * (d / 2);
      k.geo(W, extrudeUp(planShape([[cx, cz], [cx - sx * s, cz], [cx, cz - sz * s]]), 0.03), [0, h - 0.03, 0]);
    }
  }
  k.blk(matte(c('sand')), [w - 2 * t, 0.02, d - 2 * t], [0, h - 0.11, 0]);
};

const soccer: Builder = (k, c, def) => {
  const [w, d, h] = def.size;
  const F = powder(c('frame'));
  const N = netMat(c('net'), 0.4);
  const hx = w / 2 - 0.03;
  const zf = d / 2 - 0.03;
  const zb = -d / 2 + 0.03;
  for (const s of [-1, 1]) {
    k.rod(F, 0.03, [s * hx, 0, zf], [s * hx, h - 0.03, zf], 10);
    k.rod(F, 0.02, [s * hx, 0.02, zf], [s * hx, 0.02, zb], 8);
    k.rod(F, 0.02, [s * hx, h - 0.03, zf], [s * hx, 0.02, zb], 8);
    k.geo(N, extrudeSide(polyShape([[zf, 0.02], [zf, h - 0.03], [zb, 0.02]]), 0.004), [s * hx, 0, 0]);
  }
  k.rod(F, 0.03, [-hx, h - 0.03, zf], [hx, h - 0.03, zf], 10);
  k.rod(F, 0.02, [-hx, 0.02, zb], [hx, 0.02, zb], 8);
  k.board(N, [0, h - 0.03, zf], [0, 0.02, zb], 2 * hx, 0.004, [1, 0, 0]);
};

const cornhole: Builder = (k, c, def) => {
  const [w, d] = def.size;
  const B = wood(c('board'));
  const A = plastic(c('accent'), 0.6);
  const zf = d / 2 - 0.01;
  const zb = -d / 2 + 0.01;
  const yf = 0.1;
  const yb = def.size[2] - 0.015;
  const len = Math.hypot(zf - zb, yb - yf);
  const dir = new THREE.Vector3(0, (yb - yf) / len, (zb - zf) / len);
  const nrm = new THREE.Vector3(0, -dir.z, dir.y);
  if (nrm.y < 0) nrm.negate();
  const at = (t: number, up = 0): V3 => [0, yf + dir.y * t + nrm.y * up, zf + dir.z * t + nrm.z * up];
  const ang = Math.atan2(yb - yf, zf - zb);
  k.board(B, at(0), at(len), w, 0.02, [1, 0, 0]);
  for (const s of [-1, 1]) {
    const a = at(0, -0.055);
    const b = at(len, -0.055);
    k.board(B, [s * (w / 2 - 0.01), a[1], a[2]], [s * (w / 2 - 0.01), b[1], b[2]], 0.09, 0.02, [0, -dir.z, dir.y]);
    k.board(B, [s * (w / 2 - 0.04), 0, zb + 0.06], [s * (w / 2 - 0.04), yb - 0.06, zb + 0.06], 0.06, 0.02, [0, 0, 1]);
  }
  const hole = at(len - 0.23, 0.0105);
  k.cyl(matte('#111111'), 0.076, 0.002, hole, 24, [ang, 0, 0]);
  const stripe = at(len * 0.45, 0.0105);
  k.box(A, [w - 0.01, 0.002, 0.1], stripe, [ang, 0, 0]);
  for (const t of [0.3, 0.5]) {
    const p = at(len * t, 0.03);
    k.rbox(fabric(c('bags')), [0.15, 0.035, 0.15], 0.015, [p[0] + (t - 0.4) * 0.6, p[1], p[2]], [ang, t * 2, 0], 2);
  }
};

const pingPong: Builder = (k, c, def) => {
  const [w] = def.size;
  const h = 0.76;
  const d = 1.525;
  const T = plastic(c('top'), 0.45);
  const F = powder(c('frame'));
  const L = matte('#f4f4f4');
  k.blk(T, [w, 0.025, d], [0, h - 0.025, 0]);
  for (const [sw, sd, x, z] of [[w, 0.02, 0, d / 2 - 0.01], [w, 0.02, 0, -d / 2 + 0.01], [0.02, d, w / 2 - 0.01, 0], [0.02, d, -w / 2 + 0.01, 0], [w, 0.003, 0, 0]] as const) k.blk(L, [sw, 0.002, sd], [x, h, z]);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) k.sq(F, 0.04, 0, h - 0.025, sx * (w / 2 - 0.35), sz * (d / 2 - 0.12));
    k.box(F, [0.03, 0.03, d - 0.24], [sx * (w / 2 - 0.35), 0.15, 0]);
  }
  k.box(F, [w - 0.7, 0.03, 0.03], [0, 0.15, 0]);
  const nz = d / 2 + 0.08;
  k.box(netMat('#f0f0f0', 0.5), [0.004, 0.15, 2 * nz], [0, h + 0.075, 0]);
  k.box(L, [0.006, 0.012, 2 * nz], [0, h + 0.152, 0]);
  for (const s of [-1, 1]) k.box(F, [0.02, 0.16, 0.02], [0, h + 0.07, s * nz]);
};

const puttingFlag: Builder = (k, c) => {
  k.recenter = true;
  k.cyl(matte('#4f8a3a'), 0.25, 0.008, [0, 0.004, 0], 24);
  k.ring(matte('#f4f4f4'), 0.054, 0.006, 0.008, 0, 0, 20, 4);
  k.cyl(matte('#111111'), 0.05, 0.002, [0, 0.009, 0], 16);
  k.post(plastic(c('pin'), 0.4), 0.006, 0, 2.1, 0, 0, 6);
  k.geo(canvas(c('flag')), surfaceGeo(8, 3, (u, v) => [0.006 + u * 0.45, 2.08 - v * 0.32 - u * 0.03, Math.sin(u * PI * 1.5) * 0.03]));
};

const tetherball: Builder = (k, c) => {
  k.recenter = true;
  k.torus(rubber(), 0.22, 0.08, [0, 0.08, 0], [PI / 2, 0, 0], 8, 20);
  k.cyl(matte('#9a958d'), 0.2, 0.12, [0, 0.07, 0], 20);
  k.post(powder(c('pole')), 0.03, 0.12, 3.0, 0, 0, 10);
  k.rod(matte('#e8e0cc'), 0.004, [0.03, 2.95, 0], [0.13, 1.1, 0], 4);
  k.sphere(plastic(c('ball'), 0.5), 0.11, [0.14, 1.0, 0], 16);
};

const climbingDome: Builder = (k, c) => {
  const R = 1.5;
  const F = powder(c('bars'));
  const ico = new THREE.IcosahedronGeometry(1, 1);
  ico.rotateX(-Math.atan((1 + Math.sqrt(5)) / 2));
  const p = ico.attributes.position as THREE.BufferAttribute;
  const verts: THREE.Vector3[] = [];
  const idOf = (v: THREE.Vector3) => {
    let i = verts.findIndex((u) => u.distanceToSquared(v) < 1e-6);
    if (i < 0) {
      verts.push(v.clone());
      i = verts.length - 1;
    }
    return i;
  };
  const edges = new Set<string>();
  for (let i = 0; i < p.count; i += 3) {
    const ids = [0, 1, 2].map((j) => idOf(new THREE.Vector3().fromBufferAttribute(p, i + j).normalize()));
    for (let j = 0; j < 3; j++) {
      const a = Math.min(ids[j], ids[(j + 1) % 3]);
      const b = Math.max(ids[j], ids[(j + 1) % 3]);
      edges.add(`${a},${b}`);
    }
  }
  const P = (v: THREE.Vector3): V3 => [v.x * R, Math.max(0, v.y) * R + 0.035, v.z * R];
  for (const e of edges) {
    const [a, b] = e.split(',').map(Number);
    if (verts[a].y < -1e-4 || verts[b].y < -1e-4) continue;
    k.rod(F, 0.022, P(verts[a]), P(verts[b]), 6);
  }
  for (const v of verts) if (v.y > -1e-4) k.sphere(F, 0.035, P(v), 6);
};

const toddlerSlide: Builder = (k, c, def) => {
  const [w, d, h] = def.size;
  const S = plastic(c('slide'), 0.4);
  const Fr = plastic(c('frame'), 0.5);
  const zb = -d / 2;
  const top = h - 0.2;
  k.blk(Fr, [w, top, 0.4], [0, 0, zb + 0.2]);
  for (let i = 0; i < 3; i++) k.blk(S, [w - 0.1, 0.03, 0.12], [0, (top / 3) * (i + 1) - 0.03, zb - 0.0 + 0.06 + 0.0]);
  for (const s of [-1, 1]) k.blk(Fr, [0.05, 0.25, 0.4], [s * (w / 2 - 0.025), top, zb + 0.2]);
  k.board(S, [0, top, zb + 0.4], [0, 0.05, d / 2 - 0.05], w - 0.1, 0.03, [1, 0, 0]);
  for (const s of [-1, 1]) k.board(S, [s * (w / 2 - 0.05), top + 0.06, zb + 0.4], [s * (w / 2 - 0.05), 0.1, d / 2 - 0.05], 0.03, 0.12, [1, 0, 0]);
};

const seesaw: Builder = (k, c) => {
  const [w, d, h] = [2.4, 0.4, 0.6];
  const B = plastic(c('board'), 0.45);
  const F = powder(c('frame'));
  const py = h - 0.2;
  for (const s of [-1, 1]) k.board(F, [0, 0.0, s * (d / 2 - 0.03)], [0, py, s * 0.02], 0.06, 0.04, [1, 0, 0]);
  k.rod(F, 0.03, [0, py, -d / 2 + 0.05], [0, py, d / 2 - 0.05], 10);
  const a = 0.1;
  k.box(B, [w - 0.1, 0.05, 0.25], [0, py + 0.05, 0], [0, 0, a]);
  for (const s of [-1, 1]) {
    const x = s * (w / 2 - 0.35);
    const y = py + 0.05 + Math.tan(a) * x;
    k.rod(F, 0.015, [x, y, -0.1], [x, y + 0.18, -0.1], 6);
    k.rod(F, 0.015, [x, y, 0.1], [x, y + 0.18, 0.1], 6);
    k.rod(F, 0.015, [x, y + 0.18, -0.12], [x, y + 0.18, 0.12], 6);
  }
};

const volleyball: Builder = (k, c, def) => {
  const [w, , h] = def.size;
  const F = powder(c('poles'));
  const hx = w / 2 - 0.04;
  for (const s of [-1, 1]) {
    k.post(F, 0.04, 0, h, s * hx, 0, 10);
    k.blk(F, [0.35, 0.02, 0.35], [s * hx, 0, 0]);
  }
  k.box(netMat('#202020', 0.4), [2 * hx, 0.9, 0.004], [0, h - 0.52, 0]);
  k.box(matte('#f2f2f2'), [2 * hx, 0.05, 0.008], [0, h - 0.05, 0]);
};

export const PLAY: Record<string, Builder> = {
  'swing-set': swingSet,
  trampoline,
  'basketball-hoop': basketball,
  sandbox,
  'soccer-goal': soccer,
  cornhole,
  'ping-pong-table': pingPong,
  'putting-flag': puttingFlag,
  tetherball,
  'climbing-dome': climbingDome,
  'toddler-slide': toddlerSlide,
  seesaw,
  'volleyball-net': volleyball,
};

