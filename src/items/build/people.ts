// Stylized low-poly people for scale. Facing +Z.
import * as THREE from 'three';
import { type Builder, type ColorFn, type Kit, type Mat, type V3, fabric, matte, skin } from './prims';

interface FigOpts {
  h: number;
  female?: boolean;
  child?: boolean;
  pose?: 'stand' | 'sit' | 'walk';
  x?: number;
  /** arm reach toward +x/-x (couple holding hands) */
  reach?: number;
}

interface FigMats {
  skin: Mat;
  top: Mat;
  bottom: Mat;
  hair: Mat;
  shoes: Mat;
}

function limb(k: Kit, m: Mat, a: V3, b: V3, r0: number, r1: number): void {
  k.rod(m, r0, a, b, 8, r1);
  k.sphere(m, r1, b, 8);
}

export function figure(k: Kit, M: FigMats, o: FigOpts): void {
  const u = o.h / 1.75;
  const x0 = o.x ?? 0;
  const head = o.child ? 1.18 : 1;
  const sw = (o.female ? 0.17 : 0.2) * u;
  const hw = (o.female ? 0.105 : 0.1) * u;
  const sit = o.pose === 'sit';
  const walk = o.pose === 'walk';
  const P = (x: number, y: number, z: number): V3 => [x0 + x * u, y * u, z * u];
  // vertical layout (standing, 1.75 m reference)
  const hipY = sit ? 0.5 / u : 0.92;
  const torsoBot = hipY - 0.04;
  const shoulderY = torsoBot + 0.57;
  // legs
  for (const s of [-1, 1]) {
    let hip = P(s * hw / u, hipY, 0);
    let knee: V3;
    let ankle: V3;
    if (sit) {
      hip = [x0 + s * hw, 0.5, 0.0];
      knee = [x0 + s * hw, 0.5, 0.45];
      ankle = [x0 + s * hw, 0.08, 0.47];
    } else if (walk) {
      const a = s * 0.32;
      knee = P(s * hw / u, hipY - 0.42 * Math.cos(a), 0.42 * Math.sin(a));
      const b = a + (s > 0 ? 0 : -0.25);
      ankle = [knee[0], knee[1] - 0.42 * u * Math.cos(b), knee[2] + 0.42 * u * Math.sin(b)];
    } else {
      knee = P(s * hw / u, 0.5, 0.01);
      ankle = P(s * hw / u, 0.085, 0);
    }
    limb(k, M.bottom, hip, knee, 0.07 * u, 0.052 * u);
    limb(k, o.female && !sit ? M.skin : M.bottom, knee, ankle, 0.05 * u, 0.038 * u);
    k.rbox(M.shoes, [0.09 * u, 0.07 * u, 0.25 * u], 0.02 * u, [ankle[0], 0.035 * u, ankle[2] + 0.06 * u], undefined, 1);
  }
  // pelvis + torso
  const pz = sit ? -0.02 : 0;
  k.sphere(M.bottom, 1, [x0, (hipY + 0.01) * u, pz], 12, [0.17 * u, 0.12 * u, 0.11 * u]);
  const tg = new THREE.CylinderGeometry(sw * 0.98, (o.female ? 0.13 : 0.15) * u, (shoulderY - torsoBot) * u, 12);
  k.geo(M.top, tg, [x0, ((shoulderY + torsoBot) / 2) * u, pz], undefined, [1, 1, 0.55]);
  k.sphere(M.top, 1, [x0, shoulderY * u, pz], 12, [sw, 0.06 * u, 0.11 * u]);
  if (o.female && !sit) {
    k.cone(M.bottom, 0.15 * u, 0.24 * u, 0.42 * u, [x0, 0.78 * u, 0], 14);
  }
  // arms
  for (const s of [-1, 1]) {
    const sh = P(s * (sw / u - 0.02), shoulderY - 0.03, pz / u);
    let el: V3;
    let wr: V3;
    if (sit) {
      el = [x0 + s * 0.22 * u, 0.75, 0.12];
      wr = [x0 + s * 0.17 * u, 0.6, 0.36];
    } else if (walk) {
      const a = -s * 0.35;
      el = [sh[0] + s * 0.03 * u, sh[1] - 0.28 * u * Math.cos(a), sh[2] + 0.28 * u * Math.sin(a)];
      wr = [el[0] + s * 0.01 * u, el[1] - 0.26 * u * Math.cos(a * 1.4), el[2] + 0.26 * u * Math.sin(a * 1.4)];
    } else {
      const reach = o.reach && Math.sign(o.reach) === s ? Math.abs(o.reach) : 0;
      el = [sh[0] + s * (0.05 + reach * 0.4) * u, sh[1] - 0.28 * u, sh[2] + 0.01];
      wr = [el[0] + s * (0.02 + reach * 0.6) * u, el[1] - 0.26 * u * (1 - reach * 0.3), el[2] + 0.04 * u];
    }
    limb(k, M.top, sh, el, 0.048 * u, 0.04 * u);
    limb(k, M.skin, el, wr, 0.04 * u, 0.032 * u);
    k.sphere(M.skin, 0.042 * u, [wr[0], wr[1] - 0.04 * u, wr[2]], 8);
  }
  // neck + head
  const neckY = shoulderY + 0.03;
  k.rod(M.skin, 0.045 * u, P(0, neckY, pz / u), P(0, neckY + 0.09, pz / u), 8);
  const hr = 0.105 * u * head;
  const hy = neckY * u + 0.06 * u + hr;
  k.sphere(M.skin, hr, [x0, hy, pz + 0.01 * u], 14, [0.9, 1.1, 1]);
  k.sphere(M.hair, hr * 1.04, [x0, hy + hr * 0.12, pz - hr * 0.12], 14, [0.92, 1.0, 1.0]);
  if (o.female) {
    k.sphere(M.hair, hr * 0.7, [x0, hy - hr * 0.6, pz - hr * 0.7], 10, [1, 1.4, 0.8]);
  }
}

function mats(c: ColorFn): FigMats {
  return {
    skin: skin(c('skin')),
    top: fabric(c('top')),
    bottom: fabric(c('bottom')),
    hair: matte(c('hair')),
    shoes: matte('#2b2622'),
  };
}

const standing: Builder = (k, c) => {
  k.recenter = true;
  figure(k, mats(c), { h: 1.78 });
};
const woman: Builder = (k, c) => {
  k.recenter = true;
  figure(k, mats(c), { h: 1.65, female: true });
};
const walking: Builder = (k, c) => {
  k.recenter = true;
  figure(k, mats(c), { h: 1.75, pose: 'walk' });
};
const sitting: Builder = (k, c) => {
  k.recenter = true;
  figure(k, mats(c), { h: 1.75, pose: 'sit' });
};
const child: Builder = (k, c) => {
  k.recenter = true;
  figure(k, mats(c), { h: 1.15, child: true });
};
const couple: Builder = (k, c) => {
  k.recenter = true;
  const m = mats(c);
  figure(k, m, { h: 1.78, x: -0.28, reach: 0.25 });
  figure(k, { ...m, top: fabric(c('top2')), bottom: fabric(c('bottom2')) }, { h: 1.65, female: true, x: 0.28, reach: -0.25 });
};

export const PEOPLE: Record<string, Builder> = {
  'person-standing': standing,
  'person-standing-woman': woman,
  'person-walking': walking,
  'person-sitting': sitting,
  'child-standing': child,
  couple,
};
