// Shade: umbrellas, sails, arbors, cabana, gazebos, awning.
import * as THREE from 'three';
import {
  type Builder,
  type Kit,
  type Mat,
  type V2,
  type V3,
  PI,
  TAU,
  apron,
  canvas,
  lerp,
  matte,
  metal,
  powder,
  surfaceGeo,
  wood,
} from './prims';

function openCone(rTop: number, rBot: number, h: number, segs: number, rotY = 0): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(rTop, rBot, h, segs, 1, true);
  g.rotateY(rotY);
  return g;
}

function umbrella(k: Kit, C: Mat, P: Mat, segs: number, half: number, H: number): void {
  const rot = segs === 4 ? PI / 4 : 0;
  const R = segs === 4 ? half * Math.SQRT2 : half;
  const D = powder('#2b2b2b');
  k.lathe(D, [[0, 0], [0.25, 0], [0.25, 0.05], [0.2, 0.08], [0.05, 0.1], [0.04, 0.25], [0, 0.25]], [0, 0, 0], 24);
  k.post(P, 0.022, 0.05, H - 0.06, 0, 0, 10);
  const edgeY = H - 0.55;
  const apexY = H - 0.14;
  k.geo(C, openCone(0.06, R, apexY - edgeY, segs, rot), [0, (edgeY + apexY) / 2, 0]);
  k.geo(C, openCone(R, R, 0.1, segs, rot), [0, edgeY - 0.05, 0]);
  k.geo(C, openCone(0.03, 0.24, 0.09, segs, rot), [0, apexY + 0.025, 0]);
  k.sphere(P, 0.025, [0, H - 0.025, 0], 8);
  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * TAU + rot;
    const tip: V3 = [Math.sin(a) * R * 0.99, edgeY - 0.01, Math.cos(a) * R * 0.99];
    k.rod(P, 0.008, [0, apexY - 0.04, 0], tip, 4);
    k.rod(P, 0.006, [0, edgeY - 0.2, 0], [tip[0] * 0.5, lerp(apexY - 0.04, edgeY, 0.5) - 0.01, tip[2] * 0.5], 4);
  }
  k.cyl(P, 0.035, 0.08, [0, edgeY - 0.2, 0], 10);
}

const umbrellaMarket: Builder = (k, c, def) => {
  umbrella(k, canvas(c('canopy')), powder(c('pole')), 8, def.size[0] / 2, def.size[2]);
};

const umbrellaSquare: Builder = (k, c, def) => {
  umbrella(k, canvas(c('canopy')), powder(c('pole')), 4, def.size[0] / 2, def.size[2]);
};

const umbrellaCantilever: Builder = (k, c) => {
  k.recenter = true;
  const C = canvas(c('canopy'));
  const P = powder(c('pole'));
  const D = powder('#2b2b2b');
  const half = 1.5;
  const xm = -half - 0.15;
  k.box(D, [1.0, 0.08, 0.12], [xm, 0.04, 0]);
  k.box(D, [0.12, 0.08, 1.0], [xm, 0.04, 0]);
  for (const [dx, dz] of [[0.36, 0], [-0.36, 0], [0, 0.36], [0, -0.36]]) k.box(matte('#6b6b6b'), [0.26, 0.05, 0.26], [xm + dx, 0.105, dz]);
  k.blk(P, [0.08, 2.62, 0.08], [xm, 0.08, 0]);
  k.tube(P, [[xm, 2.6, 0], [xm + 0.35, 2.73, 0], [-0.8, 2.75, 0], [-0.2, 2.72, 0], [0, 2.67, 0]], 0.03, 24, 8);
  k.rod(P, 0.02, [xm, 1.9, 0], [xm + 0.75, 2.71, 0], 8);
  const hubY = 2.62;
  const edgeY = 2.26;
  k.cyl(P, 0.04, 0.08, [0, hubY + 0.02, 0], 10);
  k.geo(C, openCone(0.05, half * Math.SQRT2, hubY - edgeY, 4, PI / 4), [0, (hubY + edgeY) / 2, 0]);
  k.geo(C, openCone(half * Math.SQRT2, half * Math.SQRT2, 0.08, 4, PI / 4), [0, edgeY - 0.04, 0]);
  for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) k.rod(P, 0.01, [0, hubY - 0.02, 0], [sx * half * 0.99, edgeY - 0.01, sz * half * 0.99], 4);
};

/** Triangular or quad sail with concave edges and a slight sag. corners in world coords. */
function sailGeo(corners: V3[], n = 12, curve = 0.07, sag = 0.12): THREE.BufferGeometry {
  const P = corners.map((p) => new THREE.Vector3(...p));
  const G = P.reduce((a, b) => a.clone().add(b), new THREE.Vector3()).multiplyScalar(1 / P.length);
  const edges = P.map((a, i) => {
    const b = P[(i + 1) % P.length];
    const mid = a.clone().add(b).multiplyScalar(0.5);
    const inward = G.clone().sub(mid);
    inward.y = 0;
    inward.normalize();
    return { a, b, len: a.distanceTo(b), inward };
  });
  const displace = (p: THREE.Vector3, w: number[], u: number[]) => {
    // w[e] = closeness to edge e (1 on edge), u[e] = param along edge
    for (let e = 0; e < edges.length; e++) {
      const amt = curve * edges[e].len * 4 * u[e] * (1 - u[e]) * Math.pow(w[e], 4);
      p.addScaledVector(edges[e].inward, amt);
    }
  };
  if (P.length === 3) {
    const pos: number[] = [];
    const uv: number[] = [];
    const idx: number[] = [];
    const id = (i: number, j: number) => {
      // row i has n - i + 1 entries
      let base = 0;
      for (let r = 0; r < i; r++) base += n - r + 1;
      return base + j;
    };
    for (let i = 0; i <= n; i++) {
      for (let j = 0; j <= n - i; j++) {
        const b = i / n;
        const cc = j / n;
        const a = 1 - b - cc;
        const p = P[0].clone().multiplyScalar(a).addScaledVector(P[1], b).addScaledVector(P[2], cc);
        const ab = a + b > 1e-6 ? b / (a + b) : 0.5;
        const bc = b + cc > 1e-6 ? cc / (b + cc) : 0.5;
        const ca = cc + a > 1e-6 ? a / (cc + a) : 0.5;
        displace(p, [1 - cc, 1 - a, 1 - b], [ab, bc, ca]);
        p.y -= sag * 27 * a * b * cc;
        pos.push(p.x, p.y, p.z);
        uv.push(b, cc);
      }
    }
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n - i; j++) {
        idx.push(id(i, j), id(i + 1, j), id(i, j + 1));
        if (j < n - i - 1) idx.push(id(i + 1, j), id(i + 1, j + 1), id(i, j + 1));
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  }
  return surfaceGeo(n, n, (u, v) => {
    const p = P[0].clone().multiplyScalar((1 - u) * (1 - v)).addScaledVector(P[1], u * (1 - v)).addScaledVector(P[2], u * v).addScaledVector(P[3], (1 - u) * v);
    displace(p, [1 - v, u, v, 1 - u], [u, v, 1 - u, 1 - v]);
    p.y -= sag * 16 * u * (1 - u) * v * (1 - v);
    return [p.x, p.y, p.z];
  });
}

function sail(k: Kit, C: Mat, P: Mat, posts: [number, number, number][]): void {
  k.recenter = true;
  const G = posts.reduce((a, p) => [a[0] + p[0] / posts.length, a[1] + p[2] / posts.length], [0, 0]);
  const corners: V3[] = [];
  const wire = metal('#9a9a9a', 0.4, 0.8);
  for (const [x, z, h] of posts) {
    k.post(P, 0.06, 0, h, x, z, 12);
    k.cyl(P, 0.07, 0.02, [x, h + 0.01, z], 12);
    k.blk(matte('#8f8a82'), [0.3, 0.03, 0.3], [x, 0, z]);
    const dx = G[0] - x;
    const dz = G[1] - z;
    const l = Math.hypot(dx, dz);
    const cpt: V3 = [x + (dx / l) * 0.35, h - 0.12, z + (dz / l) * 0.35];
    corners.push(cpt);
    k.rod(wire, 0.006, [x, h - 0.05, z], cpt, 4);
  }
  k.geo(C, sailGeo(corners, posts.length === 3 ? 14 : 12, 0.06, 0.14));
}

const sailTri: Builder = (k, c) => {
  sail(k, canvas(c('fabric')), powder(c('posts')), [[-2.1, -1.8, 3.0], [2.1, -1.8, 2.6], [0.1, 1.95, 2.4]]);
};

const sailSquare: Builder = (k, c) => {
  sail(k, canvas(c('fabric')), powder(c('posts')), [[-2.2, -2.2, 3.0], [2.2, -2.2, 2.4], [2.2, 2.2, 3.0], [-2.2, 2.2, 2.4]]);
};

const arborArch: Builder = (k, c, def) => {
  const [w, d, h] = def.size;
  const F = wood(c('frame'));
  const hx = w / 2 - 0.035;
  const hz = d / 2 - 0.1;
  const spring = h - 0.42;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.sq(F, 0.07, 0, spring, sx * hx, sz * hz);
  const arch: V3[] = [];
  for (let i = 0; i <= 12; i++) {
    const t = (i / 12) * PI;
    arch.push([Math.cos(t) * hx, spring + Math.sin(t) * (h - spring - 0.07), 0]);
  }
  for (const sz of [-1, 1]) {
    for (let i = 0; i < 12; i++) {
      const a = arch[i];
      const b = arch[i + 1];
      k.board(F, [a[0], a[1], sz * hz], [b[0], b[1], sz * hz], 0.05, 0.08, [0, 0, 1]);
    }
  }
  for (let i = 1; i < 12; i += 1.5) {
    const t = (i / 12) * PI;
    const x = Math.cos(t) * hx;
    const y = spring + Math.sin(t) * (h - spring - 0.07) + 0.05;
    k.board(F, [x, y, -d / 2], [x, y, d / 2], 0.035, 0.03, [1, 0, 0]);
  }
  for (const sx of [-1, 1]) {
    for (let y = 0.35; y < spring - 0.05; y += 0.3) k.box(F, [0.025, 0.025, 2 * hz], [sx * hx, y, 0]);
    k.box(F, [0.02, spring - 0.3, 0.02], [sx * hx, (spring + 0.3) / 2, 0]);
  }
};

const arborFlat: Builder = (k, c, def) => {
  const [w, d, h] = def.size;
  const F = wood(c('frame'));
  const px = w / 2 - 0.18;
  const pz = d / 2 - 0.16;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.sq(F, 0.09, 0, h - 0.27, sx * px, sz * pz);
  const beam = new THREE.Shape();
  const L = w / 2;
  beam.moveTo(-L, 0.06);
  beam.lineTo(-L + 0.08, 0);
  beam.lineTo(L - 0.08, 0);
  beam.lineTo(L, 0.06);
  beam.lineTo(L, 0.16);
  beam.lineTo(-L, 0.16);
  beam.closePath();
  for (const sz of [-1, 1]) {
    const g = new THREE.ExtrudeGeometry(beam, { depth: 0.045, bevelEnabled: false });
    g.translate(0, 0, -0.0225);
    k.geo(F, g, [0, h - 0.28, sz * (pz + 0.07)]);
  }
  const n = 6;
  for (let i = 0; i < n; i++) {
    const x = lerp(-px - 0.05, px + 0.05, i / (n - 1));
    k.blk(F, [0.045, 0.12, d], [x, h - 0.12, 0]);
  }
  for (const sx of [-1, 1]) {
    for (let y = 0.4; y < h - 0.4; y += 0.22) k.box(F, [0.02, 0.03, 2 * pz], [sx * px, y, 0]);
    for (const z of [-pz / 3, pz / 3]) k.box(F, [0.02, h - 0.9, 0.03], [sx * px, 0.3 + (h - 0.9) / 2, z]);
  }
};

function drape(k: Kit, C: Mat, x: number, z: number, top: number): void {
  k.lathe(C, [[0.11, 0.02], [0.09, 0.5], [0.04, 1.0], [0.08, 1.4], [0.1, top - 0.02], [0, top - 0.02]], [x, 0, z], 10);
}

const cabana: Builder = (k, c, def) => {
  const [w, d, h] = def.size;
  const F = powder(c('frame'));
  const C = canvas(c('fabric'));
  const px = w / 2 - 0.05;
  const pz = d / 2 - 0.05;
  const eave = h - 0.38;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.sq(F, 0.08, 0, eave, sx * px, sz * pz);
  apron(k, F, w - 0.02, d - 0.02, eave - 0.05, 0.1, 0.05);
  const R = (w / 2) * Math.SQRT2;
  k.geo(C, openCone(0.04, R, h - eave, 4, PI / 4), [0, (eave + h) / 2, 0]);
  const vh = 0.15;
  k.box(C, [w, vh, 0.01], [0, eave - vh / 2, d / 2 - 0.005]);
  k.box(C, [w, vh, 0.01], [0, eave - vh / 2, -d / 2 + 0.005]);
  k.box(C, [0.01, vh, d], [w / 2 - 0.005, eave - vh / 2, 0]);
  k.box(C, [0.01, vh, d], [-w / 2 + 0.005, eave - vh / 2, 0]);
  for (const sx of [-1, 1]) {
    drape(k, C, sx * (px - 0.16), pz - 0.06, eave - 0.1);
    drape(k, C, sx * (px - 0.06), pz - 0.16, eave - 0.1);
  }
  k.geo(
    C,
    surfaceGeo(24, 1, (u, v) => [lerp(-px + 0.06, px - 0.06, u), lerp(0.02, eave - 0.12, v), -pz + 0.06 + Math.sin(u * PI * 14) * 0.04]),
  );
};

function octRing(R: number, i: number, off: number): [number, number] {
  const a = off + (i / 8) * TAU;
  return [Math.sin(a) * R, Math.cos(a) * R];
}

const gazeboOct: Builder = (k, c, def) => {
  const [w, , h] = def.size;
  const F = wood(c('frame'));
  const Rf: Mat = { ...matte(c('roof')), rough: 0.9, double: true };
  const off = PI / 8;
  const Rroof = w / 2 / Math.cos(PI / 8);
  const Rfloor = Rroof * 0.9;
  const Rpost = Rfloor - 0.12;
  const floorH = 0.2;
  const eave = h - 1.15;
  k.geo(F, new THREE.CylinderGeometry(Rfloor, Rfloor, floorH, 8).rotateY(off), [0, floorH / 2, 0]);
  const fz = Rfloor * Math.cos(PI / 8);
  k.blk(F, [1.0, 0.1, 0.22], [0, 0, fz + 0.1]);
  for (let i = 0; i < 8; i++) {
    const [x, z] = octRing(Rpost, i, off);
    k.sq(F, 0.11, floorH, eave + 0.05, x, z);
    const [x2, z2] = octRing(Rpost, i + 1, off);
    k.board(F, [x, eave, z], [x2, eave, z2], 0.12, 0.08, [0, 1, 0]);
    const mid = (i / 8) * TAU + off + PI / 8;
    const front = Math.abs(Math.atan2(Math.sin(mid), Math.cos(mid))) < 0.1;
    if (!front) {
      for (const y of [floorH + 0.12, 0.98]) k.board(F, [x, y, z], [x2, y, z2], 0.06, 0.05, [0, 1, 0]);
      for (let b = 1; b < 7; b++) {
        const t = b / 7;
        k.box(F, [0.025, 0.86 - floorH - 0.06, 0.025], [lerp(x, x2, t), (floorH + 0.98) / 2 + 0.03, lerp(z, z2, t)]);
      }
    }
  }
  k.geo(Rf, openCone(0.18, Rroof, h - 0.3 - eave, 8, off), [0, (eave + h - 0.3) / 2 + 0.05, 0]);
  k.geo(Rf, openCone(Rroof, Rroof, 0.1, 8, off), [0, eave + 0.05, 0]);
  k.geo(F, new THREE.CylinderGeometry(0.26, 0.26, 0.2, 8).rotateY(off), [0, h - 0.3 + 0.1, 0]);
  k.geo(Rf, openCone(0.02, 0.36, 0.12, 8, off), [0, h - 0.06, 0]);
  k.sphere(F, 0.02, [0, h - 0.02, 0], 8);
};

const gazeboSquare: Builder = (k, c, def) => {
  const [w, , h] = def.size;
  const F = powder(c('frame'));
  const Rf: Mat = { ...metal(c('roof'), 0.55, 0.4), double: true };
  const C = canvas(c('curtain'));
  const p = w / 2 - 0.15;
  const eave = h - 0.7;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      k.sq(F, 0.12, 0, eave, sx * p, sz * p);
      k.blk(F, [0.24, 0.02, 0.24], [sx * p, 0, sz * p]);
      drape(k, C, sx * (p - 0.18), sz * (p - 0.04), eave - 0.12);
      drape(k, C, sx * (p - 0.04), sz * (p - 0.18), eave - 0.12);
    }
  }
  apron(k, F, 2 * p + 0.12, 2 * p + 0.12, eave - 0.07, 0.16, 0.08);
  const half = w / 2;
  k.geo(Rf, openCone(0.62 * Math.SQRT2, half * Math.SQRT2, 0.45, 4, PI / 4), [0, eave + 0.225, 0]);
  k.geo(Rf, openCone(0.01, 0.8 * Math.SQRT2, 0.27, 4, PI / 4), [0, h - 0.135, 0]);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) k.rod(F, 0.012, [sx * 0.62, eave + 0.45, sz * 0.62], [sx * 0.62, h - 0.2, sz * 0.62], 4);
  }
};

const awning: Builder = (k, c, def) => {
  const [w, d, h] = def.size;
  const A = canvas(c('fabric'));
  const B = canvas(c('stripe'));
  const F = powder(c('frame'));
  const zb = -d / 2;
  const zf = d / 2;
  k.rbox(F, [w, 0.16, 0.16], 0.03, [0, h - 0.08, zb + 0.08]);
  const n = 12;
  const sw = w / n;
  const yTop = h - 0.12;
  const yFront = 0.26;
  for (let i = 0; i < n; i++) {
    const m = i % 2 ? B : A;
    const x = -w / 2 + sw / 2 + i * sw;
    k.board(m, [x, yTop, zb + 0.15], [x, yFront, zf - 0.05], sw, 0.006, [1, 0, 0]);
    k.box(m, [sw, 0.2, 0.006], [x, 0.1, zf - 0.003]);
  }
  k.box(F, [w, 0.06, 0.07], [0, yFront, zf - 0.045]);
  for (const s of [-1, 1]) {
    const wall: V3 = [s * (w / 2 - 0.4), h - 0.18, zb + 0.1];
    const elbow: V3 = [s * (w / 2 - 1.1), lerp(h - 0.18, yFront, 0.45) - 0.02, lerp(zb, zf, 0.5)];
    const front: V3 = [s * (w / 2 - 0.4), yFront + 0.01, zf - 0.07];
    k.rod(F, 0.018, wall, elbow, 8);
    k.rod(F, 0.018, elbow, front, 8);
    k.sphere(F, 0.026, elbow, 8);
  }
};

export const SHADE: Record<string, Builder> = {
  'umbrella-market': umbrellaMarket,
  'umbrella-square': umbrellaSquare,
  'umbrella-cantilever': umbrellaCantilever,
  'sail-shade': sailTri,
  'sail-shade-square': sailSquare,
  'arbor-arch': arborArch,
  'arbor-flat': arborFlat,
  cabana,
  'gazebo-octagon': gazeboOct,
  'gazebo-square': gazeboSquare,
  'awning-retractable': awning,
};

export type { V2 };
