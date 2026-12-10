// Low-poly animals for scale and garden statuary. Facing +Z.
import { type Builder, type Kit, type Mat, PI, matte, plastic } from './prims';

const EYE = matte('#141414');

function legs(k: Kit, m: Mat, xs: number, zs: number[], top: number, r: number): void {
  for (const sx of [-1, 1]) {
    for (const z of zs) {
      k.rod(m, r, [sx * xs, top, z], [sx * xs, r, z], 8, r * 0.8);
      k.sphere(m, r * 1.05, [sx * xs, r * 0.9, z + r * 0.4], 8, [1, 0.7, 1.3]);
    }
  }
}

const dog: Builder = (k, c) => {
  k.recenter = true;
  const C = matte(c('coat'));
  k.sphere(C, 1, [0, 0.46, -0.02], 14, [0.13, 0.15, 0.3]);
  k.sphere(C, 1, [0, 0.48, 0.18], 12, [0.13, 0.16, 0.14]);
  k.rod(C, 0.065, [0, 0.52, 0.24], [0, 0.63, 0.32], 10, 0.055);
  k.sphere(C, 0.09, [0, 0.66, 0.36], 12, [0.95, 0.95, 1.05]);
  k.rbox(C, [0.08, 0.07, 0.12], 0.025, [0, 0.62, 0.46], undefined, 2);
  k.sphere(EYE, 0.018, [0, 0.635, 0.52], 8);
  for (const s of [-1, 1]) {
    k.sphere(matte(c('ears')), 1, [s * 0.075, 0.63, 0.34], 8, [0.02, 0.065, 0.045]);
    k.sphere(EYE, 0.011, [s * 0.04, 0.69, 0.43], 6);
  }
  k.torus(plastic(c('collar'), 0.5), 0.06, 0.012, [0, 0.56, 0.27], [PI / 2 - 0.7, 0, 0], 6, 16);
  legs(k, C, 0.075, [0.2, -0.22], 0.42, 0.035);
  k.tube(C, [[0, 0.5, -0.3], [0, 0.56, -0.38], [0, 0.62, -0.44]], 0.02, 8, 6);
};

const dogSitting: Builder = (k, c) => {
  k.recenter = true;
  const C = matte(c('coat'));
  k.sphere(C, 1, [0, 0.3, -0.06], 14, [0.13, 0.2, 0.16], [-0.5, 0, 0]);
  k.sphere(C, 1, [0, 0.43, 0.06], 12, [0.12, 0.15, 0.12]);
  k.rod(C, 0.06, [0, 0.48, 0.08], [0, 0.6, 0.12], 10, 0.055);
  k.sphere(C, 0.09, [0, 0.64, 0.14], 12);
  k.rbox(C, [0.08, 0.07, 0.12], 0.025, [0, 0.6, 0.24], undefined, 2);
  k.sphere(EYE, 0.018, [0, 0.615, 0.3], 8);
  for (const s of [-1, 1]) {
    k.sphere(matte(c('ears')), 1, [s * 0.075, 0.61, 0.12], 8, [0.02, 0.065, 0.045]);
    k.sphere(EYE, 0.011, [s * 0.04, 0.67, 0.21], 6);
    k.rod(C, 0.034, [s * 0.06, 0.4, 0.1], [s * 0.06, 0.035, 0.13], 8, 0.03);
    k.sphere(C, 0.036, [s * 0.06, 0.03, 0.15], 8, [1, 0.7, 1.3]);
    k.sphere(C, 1, [s * 0.09, 0.13, -0.07], 10, [0.06, 0.1, 0.14]);
    k.sphere(C, 0.035, [s * 0.09, 0.03, 0.06], 8, [1, 0.7, 1.4]);
  }
  k.torus(plastic(c('collar'), 0.5), 0.058, 0.012, [0, 0.53, 0.1], [PI / 2 - 0.3, 0, 0], 6, 16);
  k.tube(C, [[0, 0.06, -0.2], [0.08, 0.03, -0.26], [0.16, 0.025, -0.24]], 0.018, 8, 6);
};

const cat: Builder = (k, c) => {
  k.recenter = true;
  const C = matte(c('coat'));
  k.sphere(C, 1, [0, 0.17, 0], 12, [0.07, 0.08, 0.17]);
  k.sphere(C, 0.055, [0, 0.25, 0.17], 12);
  for (const s of [-1, 1]) {
    k.cone(C, 0.002, 0.022, 0.045, [s * 0.03, 0.3, 0.17], 4);
    k.sphere(EYE, 0.008, [s * 0.022, 0.26, 0.215], 6);
  }
  legs(k, C, 0.04, [0.1, -0.1], 0.14, 0.017);
  k.tube(C, [[0, 0.18, -0.16], [0, 0.2, -0.24], [0, 0.28, -0.29], [0, 0.32, -0.26]], 0.014, 12, 6);
};

const bird: Builder = (k, c) => {
  k.recenter = true;
  const B = matte(c('body'));
  const Br = matte(c('breast'));
  k.sphere(B, 1, [0, 0.065, 0], 10, [0.035, 0.04, 0.06]);
  k.sphere(Br, 1, [0, 0.06, 0.018], 10, [0.032, 0.034, 0.04]);
  k.sphere(B, 0.026, [0, 0.105, 0.045], 10);
  k.cone(matte('#d8a030'), 0.0, 0.008, 0.022, [0, 0.103, 0.077], 6, [PI / 2, 0, 0]);
  k.box(B, [0.03, 0.006, 0.06], [0, 0.07, -0.075], [0.35, 0, 0]);
  for (const s of [-1, 1]) {
    k.rod(matte('#6b4a2a'), 0.003, [s * 0.012, 0.03, 0.005], [s * 0.012, 0.0, 0.01], 4);
    k.sphere(EYE, 0.005, [s * 0.017, 0.11, 0.062], 5);
  }
};

const deer: Builder = (k, c) => {
  k.recenter = true;
  const C = matte(c('coat'));
  const A = matte(c('antlers'));
  k.sphere(C, 1, [0, 0.98, -0.02], 14, [0.16, 0.2, 0.5]);
  legs(k, C, 0.09, [0.36, -0.38], 0.92, 0.03);
  k.rod(C, 0.08, [0, 1.05, 0.38], [0, 1.38, 0.55], 10, 0.06);
  k.sphere(C, 1, [0, 1.42, 0.63], 12, [0.075, 0.08, 0.14], [0.35, 0, 0]);
  k.sphere(EYE, 0.02, [0, 1.36, 0.76], 8);
  for (const s of [-1, 1]) {
    k.sphere(C, 1, [s * 0.09, 1.5, 0.56], 8, [0.06, 0.025, 0.03], [0, 0, s * 0.4]);
    k.rod(A, 0.012, [s * 0.04, 1.48, 0.6], [s * 0.14, 1.65, 0.55], 6, 0.008);
    k.rod(A, 0.01, [s * 0.1, 1.58, 0.57], [s * 0.08, 1.68, 0.66], 6, 0.006);
    k.rod(A, 0.01, [s * 0.14, 1.65, 0.55], [s * 0.2, 1.74, 0.5], 6, 0.006);
  }
  k.sphere(matte('#efe9de'), 0.05, [0, 1.06, -0.5], 8, [1, 1.2, 0.6]);
};

const chicken: Builder = (k, c) => {
  k.recenter = true;
  const F = matte(c('feathers'));
  k.sphere(F, 1, [0, 0.22, 0], 12, [0.1, 0.11, 0.15]);
  k.sphere(F, 1, [0, 0.3, -0.13], 10, [0.06, 0.1, 0.05], [-0.6, 0, 0]);
  k.sphere(F, 0.055, [0, 0.36, 0.11], 10);
  k.box(plastic('#c0392b', 0.6), [0.012, 0.04, 0.06], [0, 0.42, 0.11]);
  k.sphere(plastic('#c0392b', 0.6), 0.014, [0, 0.31, 0.15], 6, [0.8, 1.5, 0.8]);
  k.cone(matte('#e0a030'), 0.0, 0.014, 0.035, [0, 0.355, 0.17], 6, [PI / 2, 0, 0]);
  for (const s of [-1, 1]) {
    k.rod(matte('#e0a030'), 0.008, [s * 0.04, 0.13, 0.0], [s * 0.04, 0.0, 0.02], 5);
    k.sphere(EYE, 0.008, [s * 0.035, 0.375, 0.14], 5);
  }
};

const rabbit: Builder = (k, c) => {
  k.recenter = true;
  const F = matte(c('fur'));
  k.sphere(F, 1, [0, 0.09, -0.02], 12, [0.07, 0.085, 0.12]);
  k.sphere(F, 0.05, [0, 0.16, 0.09], 10);
  for (const s of [-1, 1]) {
    k.sphere(F, 1, [s * 0.02, 0.24, 0.07], 8, [0.015, 0.065, 0.025], [-0.15, 0, s * 0.15]);
    k.sphere(EYE, 0.008, [s * 0.03, 0.175, 0.125], 5);
    k.sphere(F, 1, [s * 0.045, 0.025, 0.06], 8, [0.018, 0.022, 0.04]);
  }
  k.sphere(matte('#f2efe8'), 0.025, [0, 0.11, -0.14], 8);
};

export const ANIMALS: Record<string, Builder> = {
  dog,
  'dog-sitting': dogSitting,
  cat,
  bird,
  deer,
  chicken,
  rabbit,
};

