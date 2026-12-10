// Landscape lighting fixtures. No THREE.Light objects: the lamp/lens mesh uses a 'glow' material
// (mesh.userData.glow = true) and ItemDef.light tells the engine where to add the real light.
// Keep ItemDef.light.pos in catalog.ts in sync with the lamp positions here.
import * as THREE from 'three';
import {
  type Builder,
  type Kit,
  type Mat,
  type V3,
  PI,
  TAU,
  frustumBoxGeo,
  glow,
  metal,
  powder,
} from './prims';

const LENS = () => glow('#f4efe4');

const finish = (c: (k: string) => string): Mat => metal(c('finish'), 0.5, 0.7);

function pyramid(k: Kit, m: Mat, w: number, h: number, y: number, x = 0, z = 0): void {
  k.geo(m, frustumBoxGeo(w, w, 0.004, 0.004, h), [x, y, z]);
}

/** Small box lantern: frosted glow core, corner posts, plates, pyramid roof. Bottom at y0. */
function boxLantern(k: Kit, F: Mat, w: number, h: number, y0: number, x = 0, z = 0): number {
  const p = 0.12 * w;
  k.blk(F, [w, 0.02, w], [x, y0, z]);
  k.blk(LENS(), [w - 0.02, h, w - 0.02], [x, y0 + 0.02, z]);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.sq(F, p, y0 + 0.02, y0 + 0.02 + h, x + sx * (w / 2 - p / 2), z + sz * (w / 2 - p / 2));
  k.blk(F, [w + 0.01, 0.02, w + 0.01], [x, y0 + 0.02 + h, z]);
  const ry = y0 + 0.04 + h;
  pyramid(k, F, w * 1.3, w * 0.45, ry, x, z);
  return ry + w * 0.45;
}

const pathMushroom: Builder = (k, c) => {
  const F = finish(c);
  k.cone(F, 0.018, 0.03, 0.05, [0, 0.025, 0], 12);
  k.post(F, 0.011, 0.05, 0.45, 0, 0, 10);
  k.cyl(LENS(), 0.032, 0.06, [0, 0.47, 0], 16);
  k.lathe(F, [[0.03, 0.5], [0.11, 0.49], [0.11, 0.497], [0.085, 0.525], [0.04, 0.546], [0, 0.55]], [0, 0, 0], 24);
};

const pathLantern: Builder = (k, c) => {
  const F = finish(c);
  k.blk(F, [0.06, 0.03, 0.06], [0, 0, 0]);
  k.sq(F, 0.032, 0.03, 0.38, 0, 0);
  const top = boxLantern(k, F, 0.11, 0.13, 0.38);
  k.sphere(F, 0.012, [0, top + 0.006, 0], 8);
};

const pathModern: Builder = (k, c) => {
  const F = finish(c);
  k.blk(F, [0.06, 0.58, 0.06], [0, 0, 0]);
  k.blk(F, [0.08, 0.02, 0.08], [0, 0.58, 0]);
  k.blk(LENS(), [0.045, 0.05, 0.006], [0, 0.5, 0.031]);
};

const pathTier: Builder = (k, c) => {
  const F = finish(c);
  k.cone(F, 0.018, 0.03, 0.05, [0, 0.025, 0], 12);
  k.post(F, 0.011, 0.05, 0.36, 0, 0, 10);
  k.cyl(LENS(), 0.028, 0.15, [0, 0.43, 0], 14);
  for (const y of [0.37, 0.42, 0.47]) k.cone(F, 0.04, 0.1, 0.03, [0, y + 0.015, 0], 20, undefined, true);
  k.cone(F, 0.01, 0.1, 0.05, [0, 0.525, 0], 20);
};

/** Bullet uplight; returns lens position. */
function bullet(k: Kit, F: Mat, s: number, tilt: number, oz: number): V3 {
  const K: V3 = [0, 0.065 * s, oz];
  const a: V3 = [0, Math.cos(tilt), Math.sin(tilt)];
  const at = (t: number): V3 => [K[0] + a[0] * t * s, K[1] + a[1] * t * s, K[2] + a[2] * t * s];
  k.cone(F, 0.016 * s, 0.022 * s, 0.03 * s, [0, 0.015 * s, oz], 10);
  k.rod(F, 0.008 * s, [0, 0.03 * s, oz], K, 6);
  k.sphere(F, 0.017 * s, K, 8);
  k.rod(F, 0.034 * s, at(-0.025), at(0.125), 14);
  k.rod(LENS(), 0.029 * s, at(0.125), at(0.13), 14);
  k.add(F, new THREE.CylinderGeometry(0.037 * s, 0.037 * s, 0.05 * s, 14, 1, true).applyMatrix4(
    new THREE.Matrix4().compose(new THREE.Vector3(...at(0.15)), new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(...a)), new THREE.Vector3(1, 1, 1)),
  ));
  return at(0.13);
}

const spotLight: Builder = (k, c) => {
  bullet(k, finish(c), 1, 0.42, -0.025);
};

const accentLight: Builder = (k, c) => {
  bullet(k, finish(c), 0.55, 0.5, -0.014);
};

const wellLight: Builder = (k, c) => {
  const F = finish(c);
  k.lathe(F, [[0.062, 0], [0.08, 0], [0.08, 0.018], [0.072, 0.026], [0.062, 0.026], [0.062, 0.012], [0.0, 0.012]], [0, 0, 0], 24);
  k.cyl(LENS(), 0.06, 0.008, [0, 0.018, 0], 20);
  for (let i = -2; i <= 2; i++) k.box(F, [0.004, 0.006, 0.11 - Math.abs(i) * 0.015], [i * 0.022, 0.024, 0]);
};

const floodLight: Builder = (k, c) => {
  const F = finish(c);
  const oz = 0;
  k.cone(F, 0.018, 0.026, 0.04, [0, 0.02, oz], 10);
  k.post(F, 0.01, 0.04, 0.11, 0, oz, 8);
  k.box(F, [0.2, 0.012, 0.02], [0, 0.11, oz]);
  for (const s of [-1, 1]) k.box(F, [0.012, 0.09, 0.02], [s * 0.094, 0.15, oz]);
  const tilt = -40 * (PI / 180);
  const H: V3 = [0, 0.18, oz];
  k.rbox(F, [0.17, 0.13, 0.07], 0.01, H, [tilt, 0, 0]);
  const n = [0, Math.sin(-tilt), Math.cos(-tilt)];
  k.box(LENS(), [0.15, 0.11, 0.006], [0, H[1] + n[1] * 0.036, H[2] + n[2] * 0.036], [tilt, 0, 0]);
};

const floodWall: Builder = (k, c) => {
  const F = finish(c);
  const oy = -0.042;
  k.cyl(F, 0.06, 0.03, [0, 0.12 + oy, -0.085], 18, [PI / 2, 0, 0]);
  for (const s of [-1, 1]) {
    const head: V3 = [s * 0.08, 0.1 + oy, 0.02];
    k.rod(F, 0.012, [0, 0.12 + oy, -0.07], head, 6);
    const rot = new THREE.Euler(-0.55, s * 0.45, 0, 'YXZ');
    const q = new THREE.Quaternion().setFromEuler(rot);
    const body = new THREE.CylinderGeometry(0.05, 0.04, 0.09, 16).applyMatrix4(new THREE.Matrix4().makeRotationX(PI / 2));
    body.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(...head), q, new THREE.Vector3(1, 1, 1)));
    k.add(F, body);
    const lens = new THREE.CylinderGeometry(0.044, 0.044, 0.006, 16).applyMatrix4(new THREE.Matrix4().makeRotationX(PI / 2));
    const fwd = new THREE.Vector3(0, 0, 0.046).applyQuaternion(q);
    lens.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(...head).add(fwd), q, new THREE.Vector3(1, 1, 1)));
    k.add(LENS(), lens);
  }
};

const wallSconce: Builder = (k, c) => {
  const F = finish(c);
  k.rblk(F, [0.1, 0.24, 0.02], 0.006, [0, 0, -0.11]);
  k.box(F, [0.025, 0.025, 0.11], [0, 0.04, -0.05]);
  const top = boxLantern(k, F, 0.15, 0.22, 0.01, 0, 0.015);
  k.sphere(F, 0.012, [0, top + 0.006, 0.015], 8);
};

const wallUpDown: Builder = (k, c) => {
  const F = finish(c);
  k.rblk(F, [0.08, 0.14, 0.015], 0.004, [0, 0.06, -0.0675]);
  k.box(F, [0.03, 0.03, 0.04], [0, 0.13, -0.04]);
  k.post(F, 0.045, 0.004, 0.256, 0, 0.03, 20);
  k.cyl(LENS(), 0.036, 0.004, [0, 0.002, 0.03], 16);
  k.cyl(LENS(), 0.036, 0.004, [0, 0.258, 0.03], 16);
};

const wallCap: Builder = (k, c) => {
  const F = finish(c);
  k.rblk(F, [0.18, 0.03, 0.08], 0.006, [0, 0.008, 0]);
  k.blk(LENS(), [0.15, 0.008, 0.02], [0, 0, 0.022]);
};

const postLantern: Builder = (k, c) => {
  const F = finish(c);
  k.rblk(F, [0.26, 0.08, 0.26], 0.01, [0, 0, 0]);
  k.geo(F, frustumBoxGeo(0.2, 0.2, 0.12, 0.12, 0.25), [0, 0.08, 0]);
  k.post(F, 0.045, 0.33, 2.15, 0, 0, 16);
  k.ring(F, 0.05, 0.012, 0.6, 0, 0, 16, 6);
  k.cone(F, 0.08, 0.05, 0.06, [0, 2.17, 0], 16);
  const top = boxLantern(k, F, 0.24, 0.32, 2.2);
  k.sphere(F, 0.022, [0, top + 0.012, 0], 10);
};

const lampPostDouble: Builder = (k, c, def) => {
  const F = finish(c);
  const hx = def.size[0] / 2 - 0.12;
  k.rblk(F, [0.26, 0.08, 0.26], 0.01, [0, 0, 0]);
  k.geo(F, frustumBoxGeo(0.2, 0.2, 0.12, 0.12, 0.25), [0, 0.08, 0]);
  k.post(F, 0.045, 0.33, 2.38, 0, 0, 16);
  k.sphere(F, 0.03, [0, 2.4, 0], 10);
  for (const s of [-1, 1]) {
    k.tube(F, [[0, 2.22, 0], [s * hx * 0.5, 2.3, 0], [s * hx, 2.28, 0], [s * hx, 2.24, 0]], 0.014, 16, 6);
    k.rod(F, 0.006, [s * hx, 2.24, 0], [s * hx, 2.17, 0], 4);
    k.cone(F, 0.03, 0.1, 0.05, [s * hx, 2.145, 0], 12);
    k.cyl(LENS(), 0.08, 0.2, [s * hx, 2.02, 0], 12);
    k.cone(F, 0.08, 0.04, 0.05, [s * hx, 1.895, 0], 12);
  }
};

const bollard: Builder = (k, c) => {
  const F = finish(c);
  k.cyl(F, 0.08, 0.02, [0, 0.01, 0], 20);
  k.post(F, 0.07, 0.02, 0.66, 0, 0, 20);
  k.cyl(LENS(), 0.062, 0.08, [0, 0.7, 0], 20);
  for (const y of [0.68, 0.72]) k.ring(F, 0.066, 0.006, y, 0, 0, 20, 4);
  k.cyl(F, 0.08, 0.06, [0, 0.77, 0], 20);
};

const stepLight: Builder = (k, c) => {
  const F = finish(c);
  k.blk(F, [0.1, 0.05, 0.032], [0, 0.01, -0.004]);
  k.rblk(F, [0.12, 0.07, 0.008], 0.003, [0, 0, 0.016]);
  k.blk(LENS(), [0.09, 0.026, 0.004], [0, 0.01, 0.02]);
  for (let i = 0; i < 3; i++) k.box(F, [0.092, 0.004, 0.006], [0, 0.017 + i * 0.008, 0.021]);
};

const pendant: Builder = (k, c) => {
  const F = finish(c);
  k.cone(F, 0.09, 0.03, 0.04, [0, 0.02, 0], 6);
  k.cone(LENS(), 0.11, 0.09, 0.3, [0, 0.19, 0], 6);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU;
    k.rod(F, 0.006, [Math.sin(a) * 0.09, 0.04, Math.cos(a) * 0.09], [Math.sin(a) * 0.11, 0.34, Math.cos(a) * 0.11], 4);
  }
  k.cone(F, 0.03, 0.14, 0.1, [0, 0.39, 0], 6);
  k.torus(F, 0.022, 0.006, [0, 0.465, 0], [0, 0, 0], 6, 12);
  for (let i = 0; i < 7; i++) k.torus(F, 0.016, 0.004, [0, 0.505 + i * 0.05, 0], [0, i % 2 ? PI / 2 : 0, 0], 4, 10);
  k.cyl(F, 0.06, 0.03, [0, 0.885, 0], 16);
};

const shepherdLantern: Builder = (k, c, def) => {
  const F = finish(c);
  const x0 = -0.195;
  const lx = 0.135;
  k.tube(F, [[x0, 0, 0], [x0, 1.25, 0], [x0 + 0.04, 1.42, 0], [x0 + 0.17, 1.48, 0], [x0 + 0.3, 1.42, 0], [lx, 1.36, 0]], 0.011, 32, 6);
  k.rod(F, 0.004, [lx, 1.36, 0], [lx, 1.24, 0], 4);
  k.torus(F, 0.02, 0.005, [lx, 1.23, 0], [0, 0, 0], 6, 10);
  boxLantern(k, F, 0.13, 0.17, 0.99, lx, 0);
};

const stringPole: Builder = (k, c, def) => {
  const F = powder(c('finish'));
  const H = def.size[2];
  const hx = def.size[0] / 2 - 0.03;
  k.cyl(F, 0.1, 0.025, [0, 0.0125, 0], 20);
  k.post(F, 0.03, 0.02, H - 0.05, 0, 0, 12);
  k.torus(F, 0.03, 0.008, [0, H - 0.03, 0], [0, 0, 0], 6, 12);
  const wire = metal('#111111', 0.6, 0.2);
  for (const s of [-1, 1]) {
    const pts: V3[] = [];
    for (let i = 0; i <= 8; i++) {
      const t = i / 8;
      pts.push([s * t * hx, H - 0.08 - Math.sin(t * PI * 0.75) * 0.22, 0]);
    }
    k.tube(wire, pts, 0.004, 24, 4);
    for (const t of [0.3, 0.6, 0.9]) {
      const x = s * t * hx;
      const y = H - 0.08 - Math.sin(t * PI * 0.75) * 0.22;
      k.cyl(wire, 0.012, 0.03, [x, y - 0.02, 0], 8);
      k.sphere(LENS(), 0.026, [x, y - 0.06, 0], 10, [1, 1.25, 1]);
    }
  }
};

const postCap: Builder = (k, c) => {
  const F = finish(c);
  k.rblk(F, [0.15, 0.03, 0.15], 0.006, [0, 0, 0]);
  k.blk(LENS(), [0.1, 0.05, 0.1], [0, 0.03, 0]);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.sq(F, 0.014, 0.03, 0.08, sx * 0.05, sz * 0.05);
  pyramid(k, F, 0.16, 0.04, 0.08);
  k.sphere(F, 0.01, [0, 0.122, 0], 8);
};

const solarStake: Builder = (k, c) => {
  const F = powder(c('finish'));
  k.cone(F, 0.006, 0.01, 0.3, [0, 0.15, 0], 8);
  k.cyl(F, 0.02, 0.012, [0, 0.306, 0], 12);
  k.cyl(LENS(), 0.034, 0.06, [0, 0.342, 0], 16);
  k.cyl(F, 0.046, 0.02, [0, 0.382, 0], 16);
  k.blk({ color: '#1d2b4a', rough: 0.2, metal: 0.3, kind: 'solar' }, [0.06, 0.006, 0.06], [0, 0.392, 0]);
};

export const LIGHTING: Record<string, Builder> = {
  'path-light': pathMushroom,
  'path-light-lantern': pathLantern,
  'path-light-modern': pathModern,
  'path-light-tier': pathTier,
  'spot-light': spotLight,
  'accent-light': accentLight,
  'well-light': wellLight,
  'flood-light': floodLight,
  'flood-light-wall': floodWall,
  'wall-sconce': wallSconce,
  'wall-light-updown': wallUpDown,
  'wall-cap-light': wallCap,
  'post-lantern': postLantern,
  'lamp-post-double': lampPostDouble,
  'bollard-light': bollard,
  'step-light': stepLight,
  'pendant-lantern': pendant,
  'shepherd-hook-lantern': shepherdLantern,
  'string-light-pole': stringPole,
  'post-cap-light': postCap,
  'solar-stake-light': solarStake,
};

