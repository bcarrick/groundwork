// Fences, railings and gates along a polyline.
import * as THREE from 'three';
import type { FenceStyle, MatRef, Vec2 } from '../../model/types';
import { Multi, beam, box, cylinder, sphere, type Geo } from './geo';
import { colorMat, materials, uvScale } from '../materials';

export type BaseFn = (x: number, y: number) => number;

export interface Polyline {
  pts: Vec2[];
  cum: number[];
  total: number;
}

export function polyline(pts: Vec2[], closed: boolean): Polyline {
  const p = closed ? [...pts, pts[0]] : pts.slice();
  const cum = [0];
  for (let i = 1; i < p.length; i++) cum.push(cum[i - 1] + Math.hypot(p[i].x - p[i - 1].x, p[i].y - p[i - 1].y));
  return { pts: p, cum, total: cum[cum.length - 1] };
}

export function pointAt(pl: Polyline, d: number): { p: Vec2; dir: Vec2; seg: number } {
  const { pts, cum } = pl;
  d = Math.max(0, Math.min(pl.total, d));
  let i = 1;
  while (i < cum.length - 1 && cum[i] < d) i++;
  const a = pts[i - 1],
    b = pts[i];
  const L = cum[i] - cum[i - 1] || 1;
  const f = (d - cum[i - 1]) / L;
  const dir = { x: (b.x - a.x) / L, y: (b.y - a.y) / L };
  return { p: { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f }, dir, seg: i - 1 };
}

/** Post distances: ends, corners, and evenly spaced intermediate posts. */
export function postDistances(pl: Polyline, spacing: number, gaps: [number, number][] = []): number[] {
  const out: number[] = [];
  for (let i = 0; i < pl.cum.length - 1; i++) {
    const a = pl.cum[i],
      b = pl.cum[i + 1];
    const n = Math.max(1, Math.ceil((b - a) / spacing - 1e-6));
    for (let k = 0; k < n; k++) out.push(a + ((b - a) * k) / n);
  }
  out.push(pl.total);
  for (const [g0, g1] of gaps) out.push(g0, g1);
  out.sort((x, y) => x - y);
  const ded: number[] = [];
  for (const d of out) if (!ded.length || d - ded[ded.length - 1] > 0.05) ded.push(d);
  // remove posts strictly inside gaps
  return ded.filter((d) => !gaps.some(([g0, g1]) => d > g0 + 0.02 && d < g1 - 0.02));
}

function inGap(d0: number, d1: number, gaps: [number, number][]) {
  const mid = (d0 + d1) / 2;
  return gaps.some(([g0, g1]) => mid > g0 && mid < g1);
}

const WOOD_STYLES = new Set<FenceStyle>(['privacy', 'board-on-board', 'picket', 'horizontal', 'split-rail', 'lattice-top', 'ranch']);

let latticeTex: THREE.Texture | null = null;
let chainTex: THREE.Texture | null = null;
function patternTexture(kind: 'lattice' | 'chain'): THREE.Texture {
  if (kind === 'lattice' && latticeTex) return latticeTex;
  if (kind === 'chain' && chainTex) return chainTex;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 128, 128);
  ctx.strokeStyle = '#fff';
  if (kind === 'lattice') {
    ctx.lineWidth = 16;
    ctx.beginPath();
    ctx.moveTo(-64, 64);
    ctx.lineTo(64, -64);
    ctx.moveTo(0, 128);
    ctx.lineTo(128, 0);
    ctx.moveTo(64, 192);
    ctx.lineTo(192, 64);
    ctx.moveTo(-64, 64);
    ctx.lineTo(64, 192);
    ctx.moveTo(0, 0);
    ctx.lineTo(128, 128);
    ctx.moveTo(64, -64);
    ctx.lineTo(192, 64);
    ctx.stroke();
  } else {
    ctx.lineWidth = 5;
    ctx.beginPath();
    for (let k = -2; k <= 2; k++) {
      ctx.moveTo(k * 64, 0);
      ctx.lineTo(k * 64 + 128, 128);
      ctx.moveTo(k * 64 + 128, 0);
      ctx.lineTo(k * 64, 128);
    }
    ctx.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  if (kind === 'lattice') latticeTex = t;
  else chainTex = t;
  return t;
}

const patternMats = new Map<string, THREE.MeshStandardMaterial>();
function patternMat(kind: 'lattice' | 'chain', color: string): THREE.MeshStandardMaterial {
  const key = kind + color;
  let m = patternMats.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color, alphaMap: patternTexture(kind), alphaTest: 0.5, side: THREE.DoubleSide, roughness: kind === 'chain' ? 0.4 : 0.8, metalness: kind === 'chain' ? 0.7 : 0 });
    m.alphaMap!.repeat.set(1, 1);
    patternMats.set(key, m);
  }
  return m;
}

function panel(g: Geo, a: Vec2, b: Vec2, za0: number, za1: number, zb0: number, zb1: number, uvRepeat: number) {
  const L = Math.hypot(b.x - a.x, b.y - a.y);
  const i0 = g.vert(a.x, za1, a.y, 0, za1 * uvRepeat);
  const i1 = g.vert(a.x, za0, a.y, 0, za0 * uvRepeat);
  const i2 = g.vert(b.x, zb0, b.y, L * uvRepeat, zb0 * uvRepeat);
  const i3 = g.vert(b.x, zb1, b.y, L * uvRepeat, zb1 * uvRepeat);
  g.quad(i0, i1, i2, i3);
}

export interface FenceOptions {
  style: FenceStyle;
  height: number;
  color: string;
  material?: MatRef;
  postSpacing: number;
  postSize: number;
  gaps?: [number, number][];
  /** pillar positions replace posts (walls with fence on top) */
  noPosts?: boolean;
}

/** Build a fence run. Returns a Group. */
export function buildFenceRun(pts: Vec2[], closed: boolean, base: BaseFn, o: FenceOptions): THREE.Group {
  const multi = new Multi();
  const pl = polyline(pts, closed);
  if (pl.total < 0.05) return multi.toGroup('fence');
  const gaps = o.gaps ?? [];
  const wood = WOOD_STYLES.has(o.style);
  const woodRef: MatRef = o.material ?? { id: 'wood-cedar' };
  const isVinyl = o.style === 'vinyl';
  const metal = o.style === 'wrought-iron' || o.style === 'cable' || o.style === 'glass' || o.style === 'chain-link';
  const postMat: THREE.Material = wood ? materials.get(woodRef) : colorMat(o.style === 'chain-link' ? '#a7abad' : o.color, metal ? 0.45 : 0.6, metal ? 0.6 : 0);
  const infillMat: THREE.Material = wood ? materials.get(woodRef) : colorMat(o.style === 'chain-link' ? '#a7abad' : o.color, metal ? 0.45 : 0.55, metal ? 0.6 : 0);
  const pg = multi.geo(postMat, 'post');
  const ig = multi.geo(infillMat, 'infill');
  const uvs = wood ? uvScale(woodRef) : 1;
  const H = o.height;
  const ps = o.style === 'wrought-iron' || o.style === 'glass' || o.style === 'cable' ? Math.min(o.postSize, 0.06) : o.postSize;
  const posts = postDistances(pl, o.style === 'split-rail' ? Math.min(o.postSpacing, 3.2) : o.postSpacing, gaps);
  const postTop = (d: number) => {
    const { p } = pointAt(pl, d);
    return base(p.x, p.y) + H;
  };
  if (!o.noPosts) {
    for (const d of posts) {
      const { p, dir } = pointAt(pl, d);
      const z0 = base(p.x, p.y) - 0.1;
      const top = base(p.x, p.y) + H + (o.style === 'picket' || isVinyl ? 0.05 : o.style === 'split-rail' ? 0.05 : 0.02);
      if (o.style === 'split-rail') cylinder(pg, p.x, p.y, z0, top, ps * 0.6, 8);
      else box(pg, p.x, p.y, z0, top, ps, ps, Math.atan2(dir.y, dir.x), uvs);
      if (isVinyl || o.style === 'picket') box(pg, p.x, p.y, top, top + 0.04, ps * 1.25, ps * 1.25, Math.atan2(dir.y, dir.x), uvs);
      if (o.style === 'wrought-iron') sphere(pg, p.x, p.y, top + 0.03, ps * 0.6, 8);
    }
  }
  for (let k = 0; k < posts.length - 1; k++) {
    const d0 = posts[k],
      d1 = posts[k + 1];
    if (inGap(d0, d1, gaps)) continue;
    const A = pointAt(pl, d0 + (o.noPosts ? 0 : ps / 2));
    const B = pointAt(pl, d1 - (o.noPosts ? 0 : ps / 2));
    // spans may cross a polyline corner when d0/d1 are on different segments; split at vertices
    const sub: number[] = [d0 + (o.noPosts ? 0 : ps / 2)];
    for (const c of pl.cum) if (c > sub[0] + 0.01 && c < d1 - ps / 2 - 0.01) sub.push(c);
    sub.push(d1 - (o.noPosts ? 0 : ps / 2));
    void A;
    void B;
    for (let s = 0; s < sub.length - 1; s++) spanInfill(sub[s], sub[s + 1]);
  }

  function spanInfill(s0: number, s1: number) {
    const a = pointAt(pl, s0).p,
      b = pointAt(pl, s1).p;
    const dir = pointAt(pl, (s0 + s1) / 2).dir;
    const L = Math.hypot(b.x - a.x, b.y - a.y);
    if (L < 0.02) return;
    const ba = base(a.x, a.y),
      bb = base(b.x, b.y);
    const ta = ba + H,
      tb = bb + H;
    const rot = Math.atan2(dir.y, dir.x);
    const nx = -dir.y,
      ny = dir.x;
    const rail = (z: number, zb: number, w: number, h: number, off = 0) => beam(ig, a.x + nx * off, a.y + ny * off, z, b.x + nx * off, b.y + ny * off, zb, w, h, uvs);
    const vertical = (width: number, gap: number, thick: number, topExtra: (f: number) => number, offset = 0, bottomLift = 0.05) => {
      const n = Math.max(1, Math.floor((L + gap) / (width + gap)));
      const used = n * width + (n - 1) * gap;
      const start = (L - used) / 2 + width / 2;
      for (let i = 0; i < n; i++) {
        const f = (start + i * (width + gap)) / L;
        const x = a.x + (b.x - a.x) * f + nx * offset,
          y = a.y + (b.y - a.y) * f + ny * offset;
        const z0 = base(x, y) + bottomLift;
        const z1 = ba + (bb - ba) * f + H + topExtra(f);
        box(ig, x, y, z0, z1, width, thick, rot, uvs);
      }
    };
    switch (o.style) {
      case 'privacy':
        rail(ba + 0.3, bb + 0.3, 0.04, 0.09, -0.04);
        rail(ta - 0.3, tb - 0.3, 0.04, 0.09, -0.04);
        vertical(0.14, 0.003, 0.018, () => 0, 0.0);
        break;
      case 'board-on-board':
        rail(ba + 0.3, bb + 0.3, 0.04, 0.09, -0.05);
        rail(ta - 0.3, tb - 0.3, 0.04, 0.09, -0.05);
        vertical(0.14, 0.09, 0.018, () => 0, 0.0);
        vertical(0.14, 0.09, 0.018, () => 0, 0.02);
        box(ig, (a.x + b.x) / 2, (a.y + b.y) / 2, (ta + tb) / 2, (ta + tb) / 2 + 0.03, L, 0.12, rot, uvs);
        break;
      case 'picket': {
        rail(ba + 0.2, bb + 0.2, 0.03, 0.07, -0.03);
        rail(ta - 0.15, tb - 0.15, 0.03, 0.07, -0.03);
        vertical(0.075, 0.06, 0.02, () => -0.04, 0.0);
        // pointed tops
        const n = Math.max(1, Math.floor((L + 0.06) / 0.135));
        const used = n * 0.075 + (n - 1) * 0.06;
        const start = (L - used) / 2 + 0.0375;
        for (let i = 0; i < n; i++) {
          const f = (start + i * 0.135) / L;
          const x = a.x + (b.x - a.x) * f,
            y = a.y + (b.y - a.y) * f;
          const z = ba + (bb - ba) * f + H - 0.04;
          const geo = new THREE.ConeGeometry(0.053, 0.06, 4, 1);
          geo.rotateY(Math.PI / 4 - rot);
          geo.scale(1, 1, 0.38);
          geo.translate(x, z + 0.03, -y);
          ig.addGeometry(geo);
          geo.dispose();
        }
        break;
      }
      case 'horizontal': {
        const n = Math.max(2, Math.floor(H / 0.165));
        for (let i = 0; i < n; i++) {
          const z = 0.05 + i * ((H - 0.08) / (n - 1));
          rail(ba + z, bb + z, 0.018, 0.14);
        }
        break;
      }
      case 'ranch':
        for (const f of [0.25, 0.55, 0.85]) rail(ba + H * f, bb + H * f, 0.025, 0.14, 0.05);
        break;
      case 'split-rail': {
        const g2 = ig;
        for (const f of [0.35, 0.75]) {
          const geo = new THREE.CylinderGeometry(0.05, 0.05, L + 0.1, 7);
          geo.rotateZ(Math.PI / 2);
          const za = ba + H * f,
            zb = bb + H * f;
          const m = new THREE.Matrix4();
          const dirv = new THREE.Vector3(b.x - a.x, zb - za, -(b.y - a.y)).normalize();
          const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(1, 0, 0), dirv);
          m.compose(new THREE.Vector3((a.x + b.x) / 2, (za + zb) / 2, -(a.y + b.y) / 2), q, new THREE.Vector3(1, 1, 1));
          g2.addGeometry(geo, m);
          geo.dispose();
        }
        break;
      }
      case 'lattice-top': {
        const lh = Math.min(0.35, H * 0.22);
        rail(ba + 0.3, bb + 0.3, 0.04, 0.09, -0.04);
        rail(ta - lh - 0.04, tb - lh - 0.04, 0.05, 0.05);
        rail(ta - 0.02, tb - 0.02, 0.05, 0.05);
        vertical(0.14, 0.003, 0.018, () => -lh - 0.06, 0);
        const lg = multi.geo(patternMat('lattice', '#d9c4a5'), 'lattice');
        panel(lg, a, b, ba + H - lh - 0.04, ba + H - 0.04, bb + H - lh - 0.04, bb + H - 0.04, 8);
        break;
      }
      case 'wrought-iron':
      case 'baluster': {
        const metalBars = o.style === 'wrought-iron';
        const barW = metalBars ? 0.016 : 0.038;
        rail(ba + 0.08, bb + 0.08, metalBars ? 0.025 : 0.06, metalBars ? 0.025 : 0.04);
        rail(ta - (metalBars ? 0.06 : 0.02), tb - (metalBars ? 0.06 : 0.02), metalBars ? 0.025 : 0.09, metalBars ? 0.025 : 0.05);
        if (!metalBars) rail(ta + 0.01, tb + 0.01, 0.12, 0.03);
        vertical(barW, metalBars ? 0.1 : 0.09, barW, () => (metalBars ? 0.02 : -0.03), 0, 0.08);
        break;
      }
      case 'vinyl':
        rail(ta - 0.03, tb - 0.03, 0.05, 0.12);
        rail(ba + 0.06, bb + 0.06, 0.05, 0.12);
        vertical(0.15, 0.0, 0.025, () => -0.08, 0);
        break;
      case 'chain-link': {
        rail(ta - 0.02, tb - 0.02, 0.04, 0.04);
        const cg = multi.geo(patternMat('chain', '#9aa0a3'), 'chain');
        panel(cg, a, b, ba + 0.02, ta - 0.02, bb + 0.02, tb - 0.02, 12);
        break;
      }
      case 'glass': {
        rail(ta - 0.02, tb - 0.02, 0.06, 0.04);
        const glass = colorMat('#bcd9e6', 0.05, 0.1, { transparent: true, opacity: 0.28, side: THREE.DoubleSide, depthWrite: false });
        const gg = multi.geo(glass, 'glass');
        panel(gg, a, b, ba + 0.06, ta - 0.05, bb + 0.06, tb - 0.05, 1);
        break;
      }
      case 'cable': {
        rail(ta - 0.02, tb - 0.02, 0.07, 0.04);
        const n = Math.max(3, Math.floor((H - 0.1) / 0.08));
        for (let i = 0; i < n; i++) {
          const z = 0.08 + i * 0.08;
          rail(ba + z, bb + z, 0.005, 0.005);
        }
        break;
      }
    }
  }
  return multi.toGroup('fence');
}

/** Railing along a polyline (decks, raised patios, stairs). */
export function buildRailing(pts: Vec2[], closed: boolean, base: BaseFn, height: number, style: FenceStyle, color: string, gaps: [number, number][]): THREE.Group {
  const woodStyle = WOOD_STYLES.has(style);
  return buildFenceRun(pts, closed, base, {
    style: style === 'privacy' ? 'baluster' : style,
    height,
    color,
    material: woodStyle ? { id: 'wood-cedar' } : undefined,
    postSpacing: 1.8,
    postSize: style === 'cable' || style === 'glass' || style === 'wrought-iron' ? 0.06 : 0.1,
    gaps,
  });
}

/** Gate panel between two points. */
export function buildGate(a: Vec2, b: Vec2, base: BaseFn, height: number, style: FenceStyle | 'wall', color: string, material: MatRef | undefined, double: boolean, arched = false): THREE.Group {
  const multi = new Multi();
  const L = Math.hypot(b.x - a.x, b.y - a.y);
  const metal = style === 'wrought-iron' || style === 'wall' || style === 'chain-link' || style === 'glass' || style === 'cable';
  const mat: THREE.Material = !metal && material ? materials.get(material) : colorMat(metal ? '#2a2a2a' : color, metal ? 0.45 : 0.7, metal ? 0.6 : 0);
  const g = multi.geo(mat, 'gate');
  const uvs = !metal && material ? uvScale(material) : 1;
  const leaves = double ? 2 : 1;
  const dirx = (b.x - a.x) / L,
    diry = (b.y - a.y) / L;
  const rot = Math.atan2(diry, dirx);
  const h = Math.min(height, 2.0);
  for (let k = 0; k < leaves; k++) {
    const f0 = k / leaves,
      f1 = (k + 1) / leaves;
    const p0 = { x: a.x + (b.x - a.x) * f0 + dirx * 0.02, y: a.y + (b.y - a.y) * f0 + diry * 0.02 };
    const p1 = { x: a.x + (b.x - a.x) * f1 - dirx * 0.02, y: a.y + (b.y - a.y) * f1 - diry * 0.02 };
    const z = Math.min(base(p0.x, p0.y), base(p1.x, p1.y)) + 0.05;
    const lw = Math.hypot(p1.x - p0.x, p1.y - p0.y);
    const top = z + h - 0.05;
    // frame
    beam(g, p0.x, p0.y, z + 0.08, p1.x, p1.y, z + 0.08, 0.04, 0.06, uvs);
    beam(g, p0.x, p0.y, top, p1.x, p1.y, top, 0.04, 0.06, uvs);
    box(g, p0.x + dirx * 0.03, p0.y + diry * 0.03, z, top + 0.03, 0.06, 0.04, rot, uvs);
    box(g, p1.x - dirx * 0.03, p1.y - diry * 0.03, z, top + 0.03, 0.06, 0.04, rot, uvs);
    // diagonal brace
    if (!metal) beam(g, p0.x, p0.y, z + 0.1, p1.x, p1.y, top - 0.05, 0.03, 0.08, uvs);
    // infill
    const bw = metal ? 0.016 : 0.12,
      gap = metal ? 0.1 : 0.01;
    const n = Math.max(1, Math.floor((lw - 0.1 + gap) / (bw + gap)));
    for (let i = 0; i < n; i++) {
      const f = (0.06 + bw / 2 + i * (bw + gap)) / lw;
      if (f > 0.97) break;
      const x = p0.x + (p1.x - p0.x) * f,
        y = p0.y + (p1.y - p0.y) * f;
      const archBoost = arched ? Math.sin(Math.PI * ((k + f) / leaves)) * 0.25 : 0;
      box(g, x, y, z + 0.05, top + archBoost, bw, metal ? bw : 0.02, rot, uvs);
    }
  }
  return multi.toGroup('gate');
}
