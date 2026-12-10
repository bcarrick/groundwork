// Rocks, boulders, stepping stones, stumps and logs (seeded, deterministic shapes).
import * as THREE from 'three';
import { Rng } from '../../lib/random';
import { type Builder, type V2, PI, TAU, extrudeUp, flat, lerp, polyShape, rockGeo, shade, stone, wood } from './prims';

const boulder =
  (opts: Parameters<typeof rockGeo>[2] = {}): Builder =>
  (k, c, def) => {
    k.geo(stone(c('stone')), rockGeo(def.id, def.size, opts));
  };

const cluster: Builder = (k, c, def) => {
  k.recenter = true;
  const S = stone(c('stone'));
  const S2 = stone(shade(c('stone'), 0.85));
  k.geo(S, rockGeo('cl-a', [1.1, 0.95, 0.9]), [-0.45, 0, -0.2]);
  k.geo(S2, rockGeo('cl-b', [0.8, 0.7, 0.55]), [0.42, 0, -0.25]);
  k.geo(S, rockGeo('cl-c', [0.5, 0.45, 0.32]), [0.25, 0, 0.4]);
  k.geo(S2, rockGeo('cl-d', [0.38, 0.32, 0.22]), [-0.2, 0, 0.5]);
};

const outcrop: Builder = (k, c, def) => {
  k.recenter = true;
  const S = stone(c('stone'));
  k.geo(S, rockGeo('oc-a', [1.6, 1.3, 0.8], { flatTop: 0.35, cuts: 6 }), [-0.4, 0, 0]);
  k.geo(S, rockGeo('oc-b', [1.2, 1.1, 0.55], { flatTop: 0.3, cuts: 6 }), [0.6, 0, 0.2]);
  k.geo(stone(shade(c('stone'), 0.9)), rockGeo('oc-c', [0.7, 0.6, 0.35]), [0.3, 0, -0.45]);
};

const column: Builder = (k, c, def) => {
  const [w, d, h] = def.size;
  const g = new THREE.CylinderGeometry(0.5, 0.55, 1, 6, 3);
  const rng = new Rng(def.id);
  const p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    if (p.getY(i) > 0.49) p.setY(i, 0.5 - rng.range(0, 0.12) - p.getX(i) * 0.15);
  }
  const f = flat(g);
  f.computeBoundingBox();
  const bb = f.boundingBox as THREE.Box3;
  f.translate(0, -bb.min.y, 0);
  f.scale(w / (bb.max.x - bb.min.x), h / (bb.max.y - bb.min.y), d / (bb.max.z - bb.min.z));
  k.geo(stone(c('stone')), f);
};

function stonePoly(seed: string, w: number, d: number): V2[] {
  const rng = new Rng(seed);
  const n = 9;
  return Array.from({ length: n }, (_, i) => {
    const a = (i / n) * TAU;
    const r = rng.range(0.82, 1.0);
    return [(Math.cos(a) * r * w) / 2, (Math.sin(a) * r * d) / 2] as V2;
  });
}

function fitXZ(pts: V2[], w: number, d: number): V2[] {
  const xs = pts.map((p) => p[0]);
  const zs = pts.map((p) => p[1]);
  const x0 = Math.min(...xs);
  const x1 = Math.max(...xs);
  const z0 = Math.min(...zs);
  const z1 = Math.max(...zs);
  return pts.map(([x, z]) => [((x - x0) / (x1 - x0) - 0.5) * w, ((z - z0) / (z1 - z0) - 0.5) * d] as V2);
}

const steppingStone: Builder = (k, c, def) => {
  const [w, d, h] = def.size;
  const b = 0.012;
  const p = fitXZ(stonePoly(def.id, w, d), w - 2 * b, d - 2 * b);
  k.geo(stone(c('stone')), extrudeUp(polyShape(p), h, { t: b, s: b, seg: 2 }));
};

const steppingPath: Builder = (k, c) => {
  k.recenter = true;
  const S = stone(c('stone'));
  for (let i = 0; i < 4; i++) {
    const p = fitXZ(stonePoly(`sp-${i}`, 0.55, 0.42), 0.53, 0.4);
    k.geo(S, extrudeUp(polyShape(p), 0.05, { t: 0.01, s: 0.01, seg: 2 }), [(i % 2 ? 0.06 : -0.06), 0, -0.9 + i * 0.6], [0, i * 0.5, 0]);
  }
};

const riverPile: Builder = (k, c, def) => {
  const [w, d, h] = [1.0, 0.9, 0.25];
  const rng = new Rng(def.id);
  const mats = [stone(c('stone'), 0.6), stone(shade(c('stone'), 0.8), 0.6), stone(shade(c('stone'), 1.18), 0.6)];
  for (let i = 0; i < 26; i++) {
    const a = rng.range(0, TAU);
    const r = Math.sqrt(rng.float()) * 0.85;
    const x = (Math.cos(a) * r * w) / 2.3;
    const z = (Math.sin(a) * r * d) / 2.3;
    const s = rng.range(0.07, 0.12);
    const y = (1 - r) * (h - 0.08) + s * 0.4;
    k.sphere(mats[i % 3], s, [x, y, z], 10, [1, 0.6, rng.range(0.7, 1)], [0, rng.range(0, PI), 0]);
  }
  k.recenter = true;
};

const cairn: Builder = (k, c, def) => {
  k.recenter = true;
  const w = 0.35;
  const rng = new Rng(def.id);
  const S = stone(c('stone'), 0.6);
  const S2 = stone(shade(c('stone'), 0.85), 0.6);
  let y = 0;
  for (let i = 0; i < 6; i++) {
    const r = lerp(w / 2, w * 0.18, i / 5);
    const t = lerp(0.075, 0.05, i / 5);
    k.sphere(i % 2 ? S2 : S, 1, [rng.range(-0.015, 0.015), y + t, rng.range(-0.015, 0.015)], 14, [r, t, r * 0.85], [0, rng.range(0, PI), 0]);
    y += t * 1.85;
  }
};

const stump: Builder = (k, c, def) => {
  const w = 0.6;
  const h = def.size[2];
  const B = wood(c('bark'));
  const Wd = wood(c('wood'));
  const R = w / 2 - 0.08;
  k.lathe(B, [[0, 0], [R * 1.25, 0], [R * 1.05, 0.08], [R, 0.2], [R * 0.98, h - 0.01], [R * 0.9, h], [0, h]], [0, 0, 0], 16);
  k.cyl(Wd, R * 0.9, 0.006, [0, h, 0], 16);
  for (const f of [0.3, 0.55, 0.78]) k.ring(stone(shade(c('wood'), 0.75)), R * 0.9 * f, 0.004, h + 0.003, 0, 0, 16, 3);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * TAU + 0.4;
    k.rod(B, 0.06, [Math.sin(a) * R * 0.8, 0.1, Math.cos(a) * R * 0.8], [Math.sin(a) * (w / 2 - 0.025), 0.025, Math.cos(a) * (w / 2 - 0.025)], 7, 0.025);
  }
};

const log: Builder = (k, c, def) => {
  const [w, , h] = def.size;
  const B = wood(c('bark'));
  const Wd = wood(c('wood'));
  const r = h / 2;
  k.cyl(B, r, w - 0.02, [0, r, 0], 14, [0, 0, PI / 2]);
  for (const s of [-1, 1]) k.cyl(Wd, r * 0.92, 0.012, [s * (w / 2 - 0.006), r, 0], 14, [0, 0, PI / 2]);
  k.rod(B, 0.05, [0.3, r + 0.1, 0.05], [0.42, r * 2 - 0.03, 0.14], 7, 0.03);
};

export const ROCKS: Record<string, Builder> = {
  'boulder-small': boulder({ detail: 2 }),
  'boulder-medium': boulder({ detail: 2, cuts: 6 }),
  'boulder-large': boulder({ detail: 3, cuts: 7 }),
  'boulder-flat': boulder({ detail: 2, flatTop: 0.3, cuts: 4 }),
  'boulder-column': column,
  'boulder-cluster': cluster,
  'rock-outcrop': outcrop,
  'stepping-stone': steppingStone,
  'stepping-stones-path': steppingPath,
  'river-rock-pile': riverPile,
  cairn,
  stump,
  log,
};
