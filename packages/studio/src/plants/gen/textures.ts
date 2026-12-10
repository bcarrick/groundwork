// Procedural plant textures and shared materials.
// Leaf/flower atlases are drawn in light grays on a canvas (tinted per vertex), then converted to
// DataTextures with hand-built mipmaps whose alpha is rescaled to preserve alpha-test coverage, so
// distant foliage does not thin out. Bark and clipped-shell textures are generated per pixel.
// The DOM is touched lazily (only when a texture is first requested).
import * as THREE from 'three';
import { Rng } from '../../lib/random';
import { ValueNoise2D, Worley2D } from '../../lib/noise';
import { effectUniforms } from '../../three/effects';
import type { BarkKind, FlowerKind, LeafKind, ShellKind } from './traits';

const SIZE = 512;
type Ctx2D = CanvasRenderingContext2D;

export interface Layout {
  cols: number;
  rows: number;
}

const LEAF_LAYOUT: Partial<Record<LeafKind, Layout>> = {
  grass: { cols: 4, rows: 1 },
  'palm-feather': { cols: 2, rows: 1 },
  fern: { cols: 2, rows: 1 },
  banana: { cols: 2, rows: 1 },
  'palm-fan': { cols: 1, rows: 2 },
};
const FLOWER_LAYOUT: Partial<Record<FlowerKind, Layout>> = {
  spike: { cols: 4, rows: 1 },
  plume: { cols: 4, rows: 1 },
};
const GRID: Layout = { cols: 2, rows: 2 };

export function leafLayout(k: LeafKind): Layout {
  return LEAF_LAYOUT[k] ?? GRID;
}
export function flowerLayout(k: FlowerKind): Layout {
  return FLOWER_LAYOUT[k] ?? GRID;
}

/** UV rect [u0, v0(top), u1, v1(bottom)] of an atlas cell. Texture v=0 is the canvas top row. */
export function cellRect(l: Layout, cell: number): [number, number, number, number] {
  const c = cell % l.cols;
  const r = Math.floor(cell / l.cols) % l.rows;
  const e = 0.5 / SIZE;
  return [c / l.cols + e, r / l.rows + e, (c + 1) / l.cols - e, (r + 1) / l.rows - e];
}

// ---------------------------------------------------------------- canvas helpers

function makeCanvas(w: number, h: number): Ctx2D {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('plants: 2D canvas unavailable');
  return ctx as Ctx2D;
}

function gray(v: number, a = 1): string {
  const x = Math.max(0, Math.min(255, Math.round(v * 255)));
  return `rgba(${x},${x},${x},${a})`;
}

type Shape = 'ovate' | 'lance' | 'round' | 'obovate' | 'palmate' | 'oak' | 'cordate' | 'linear';

/** Leaf outline with base at (0,0) and tip at (0,-L). */
function leafPath(ctx: Ctx2D, shape: Shape, L: number, W: number) {
  ctx.beginPath();
  if (shape === 'palmate') {
    const R = L * 0.55, cy = -L * 0.45;
    ctx.moveTo(0, -L * 0.08);
    for (let i = 0; i <= 60; i++) {
      const phi = -0.85 * Math.PI + (1.7 * Math.PI * i) / 60;
      const t = ((phi + 0.85 * Math.PI) / (1.7 * Math.PI)) * 5;
      const fr = t - Math.floor(t);
      const r = R * (0.42 + 0.58 * Math.pow(Math.sin(fr * Math.PI), 0.75));
      ctx.lineTo(Math.sin(phi) * r * (W / (L * 0.5)), cy - Math.cos(phi) * r);
    }
    ctx.closePath();
    return;
  }
  if (shape === 'oak') {
    const pts: [number, number][] = [];
    for (let i = 0; i <= 28; i++) {
      const t = i / 28;
      const w = W * Math.pow(Math.sin(Math.PI * t), 0.7) * (0.55 + 0.45 * Math.abs(Math.sin(t * Math.PI * 4.5)));
      pts.push([w, -L * t]);
    }
    ctx.moveTo(0, 0);
    for (const [x, y] of pts) ctx.lineTo(x, y);
    for (let i = pts.length - 1; i >= 0; i--) ctx.lineTo(-pts[i][0], pts[i][1]);
    ctx.closePath();
    return;
  }
  const k: Record<string, number[]> = {
    ovate: [0.95, 0.12, 0.75, 0.72],
    lance: [0.7, 0.15, 0.45, 0.6],
    round: [1.15, 0.05, 1.05, 0.85],
    obovate: [0.35, 0.2, 1.15, 0.85],
    cordate: [1.25, -0.08, 0.9, 0.8],
    linear: [0.5, 0.1, 0.45, 0.85],
  };
  const [a, b, c, d] = k[shape];
  const y0 = shape === 'cordate' || shape === 'round' ? -L * 0.07 : 0;
  ctx.moveTo(0, y0);
  ctx.bezierCurveTo(W * a, -L * b, W * c, -L * d, 0, -L);
  ctx.bezierCurveTo(-W * c, -L * d, -W * a, -L * b, 0, y0);
  ctx.closePath();
}

function fillLeaf(ctx: Ctx2D, shape: Shape, L: number, W: number, v: number, vein = true) {
  leafPath(ctx, shape, L, W);
  const gr = ctx.createLinearGradient(0, 0, W * 0.3, -L);
  gr.addColorStop(0, gray(v * 0.8));
  gr.addColorStop(1, gray(Math.min(1, v * 1.05)));
  ctx.fillStyle = gr;
  ctx.fill();
  if (vein && L > 14) {
    ctx.strokeStyle = gray(v * 0.65, 0.8);
    ctx.lineWidth = Math.max(0.8, L * 0.03);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, -L * 0.85);
    ctx.stroke();
  }
}

function stroke(ctx: Ctx2D, pts: number[], w: number, v: number, a = 1) {
  ctx.strokeStyle = gray(v, a);
  ctx.lineWidth = w;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(pts[0], pts[1]);
  if (pts.length === 6) ctx.quadraticCurveTo(pts[2], pts[3], pts[4], pts[5]);
  else for (let i = 2; i < pts.length; i += 2) ctx.lineTo(pts[i], pts[i + 1]);
  ctx.stroke();
}

/** Cluster of leaves on a twig rising from the bottom-center of a cell. */
function leafCluster(ctx: Ctx2D, x: number, y: number, s: number, rng: Rng, shape: Shape, n: number, lf: number, wf: number) {
  const tx = x + rng.range(-0.08, 0.08) * s, ty = y - s * 0.86;
  const mx = x + rng.range(-0.12, 0.12) * s, my = y - s * 0.45;
  stroke(ctx, [x, y, mx, my, tx, ty], s * 0.02, 0.35);
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < n / 2; i++) {
      const t = rng.range(0.12, 1);
      const u = 1 - t;
      const px = u * u * x + 2 * u * t * mx + t * t * tx;
      const py = u * u * y + 2 * u * t * my + t * t * ty;
      const side = rng.chance(0.5) ? 1 : -1;
      const ang = side * rng.range(0.35, 1.25) * (1 - t * 0.5) + rng.range(-0.15, 0.15);
      const L = s * lf * rng.range(0.75, 1.1) * (1 - t * 0.25);
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(ang);
      fillLeaf(ctx, shape, L, L * wf, pass === 0 ? rng.range(0.62, 0.75) : rng.range(0.82, 1));
      ctx.restore();
    }
  }
}

function petals(ctx: Ctx2D, x: number, y: number, r: number, n: number, rot: number, v: number, width = 0.55, center = 0.25) {
  for (let i = 0; i < n; i++) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot + (i / n) * Math.PI * 2);
    leafPath(ctx, 'obovate', r, r * width);
    ctx.fillStyle = gray(v * (0.9 + 0.1 * ((i * 7) % 3) / 2));
    ctx.fill();
    ctx.restore();
  }
  if (center > 0) {
    ctx.fillStyle = gray(v * 0.7);
    ctx.beginPath();
    ctx.arc(x, y, r * center, 0, Math.PI * 2);
    ctx.fill();
  }
}

function dot(ctx: Ctx2D, x: number, y: number, r: number, fill: string) {
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.arc(x, y, Math.max(0.5, r), 0, Math.PI * 2);
  ctx.fill();
}

// ---------------------------------------------------------------- leaf atlases

function drawLeaf(ctx: Ctx2D, kind: LeafKind, cell: number, x0: number, y0: number, w: number, h: number, rng: Rng) {
  const cx = x0 + w / 2, by = y0 + h - 4;
  switch (kind) {
    case 'broadleaf':
    case 'lobed':
    case 'narrow':
    case 'round': {
      const shape: Shape =
        kind === 'broadleaf' ? (cell % 2 ? 'ovate' : 'obovate')
        : kind === 'narrow' ? 'lance'
        : kind === 'round' ? (cell % 2 ? 'round' : 'cordate')
        : cell < 2 ? 'palmate' : 'oak';
      const wf = kind === 'narrow' ? 0.22 : kind === 'round' ? 0.5 : kind === 'lobed' ? 0.5 : 0.36;
      const lf = kind === 'narrow' ? 0.36 : kind === 'lobed' ? 0.3 : 0.28;
      leafCluster(ctx, cx, by, h * 0.98, rng, shape, kind === 'narrow' ? 26 : 20, lf, wf);
      break;
    }
    case 'compound': {
      for (let k = 0; k < 4; k++) {
        const ang = rng.range(-0.9, 0.9);
        const L = h * rng.range(0.6, 0.85);
        ctx.save();
        ctx.translate(cx + rng.range(-10, 10), by);
        ctx.rotate(ang);
        stroke(ctx, [0, 0, 0, -L], 2, 0.4);
        const n = 9;
        for (let i = 1; i <= n; i++) {
          const yy = -L * (0.2 + (0.78 * i) / n);
          const ll = h * 0.09 * (1 - i / (n + 4));
          for (const sgn of [-1, 1]) {
            ctx.save();
            ctx.translate(0, yy);
            ctx.rotate(sgn * 1.15);
            fillLeaf(ctx, 'ovate', ll, ll * 0.42, rng.range(0.7, 1), false);
            ctx.restore();
          }
        }
        ctx.save();
        ctx.translate(0, -L);
        fillLeaf(ctx, 'ovate', h * 0.08, h * 0.035, 0.9, false);
        ctx.restore();
        ctx.restore();
      }
      break;
    }
    case 'smallleaf':
    case 'succulent': {
      const R = Math.min(w, h) * 0.46;
      const n = kind === 'smallleaf' ? 360 : 70;
      const ls = kind === 'smallleaf' ? R * 0.11 : R * 0.22;
      stroke(ctx, [cx, by, cx + 10, y0 + h * 0.5, cx - 5, y0 + h * 0.15], 3, 0.35);
      for (let i = 0; i < n; i++) {
        const a = rng.range(0, Math.PI * 2);
        const rr = R * Math.sqrt(rng.float()) * (0.85 + 0.15 * Math.sin(a * 5 + cell));
        const px = cx + Math.cos(a) * rr, py = y0 + h * 0.52 + Math.sin(a) * rr;
        ctx.save();
        ctx.translate(px, py);
        ctx.rotate(rng.range(0, Math.PI * 2));
        const v = rng.range(0.6, 1) * (0.8 + 0.2 * (1 - rr / R));
        if (kind === 'succulent') {
          const gr = ctx.createRadialGradient(0, -ls * 0.5, 0, 0, -ls * 0.5, ls * 0.6);
          gr.addColorStop(0, gray(Math.min(1, v * 1.1)));
          gr.addColorStop(1, gray(v * 0.7));
          leafPath(ctx, 'obovate', ls, ls * 0.6);
          ctx.fillStyle = gr;
          ctx.fill();
        } else fillLeaf(ctx, cell % 2 ? 'ovate' : 'round', ls, ls * 0.5, v, false);
        ctx.restore();
      }
      break;
    }
    case 'needle': {
      const tufts = [[cx, y0 + h * 0.42, 1]];
      if (cell % 2 === 1) tufts.push([cx - w * 0.22, y0 + h * 0.62, 0.65], [cx + w * 0.24, y0 + h * 0.58, 0.7]);
      stroke(ctx, [cx, by, cx, y0 + h * 0.6, tufts[0][0], tufts[0][1]], 4, 0.3);
      for (const [tx, ty, sc] of tufts) {
        const n = Math.round(110 * sc);
        for (let i = 0; i < n; i++) {
          const a = -Math.PI / 2 + rng.range(-1.6, 1.6) * (i % 3 === 0 ? 1.25 : 1);
          const L = h * 0.42 * sc * rng.range(0.7, 1);
          const ex = tx + Math.cos(a) * L, ey = ty + Math.sin(a) * L * 0.95;
          stroke(ctx, [tx, ty, (tx + ex) / 2 + rng.range(-4, 4), (ty + ey) / 2 + 3, ex, ey], 1.7, rng.range(0.62, 1));
        }
      }
      break;
    }
    case 'conifer': {
      const soft = cell >= 2;
      const top = y0 + 8;
      stroke(ctx, [cx, by, cx + rng.range(-8, 8), (by + top) / 2, cx, top], 3, 0.35);
      const nb = soft ? 7 : 6;
      for (let i = 0; i < nb; i++) {
        const t = 0.12 + (0.8 * i) / nb;
        const py = by - (by - top) * t;
        for (const sgn of [-1, 1]) {
          const L = w * 0.42 * (1 - t * 0.55) * rng.range(0.85, 1.1);
          const ang = sgn * (soft ? 1.15 : 0.9);
          const ex = cx + Math.sin(ang) * L, ey = py - Math.cos(ang) * L;
          stroke(ctx, [cx, py, ex, ey], 2, 0.4);
          const nn = Math.round(L / (soft ? 3 : 2.4));
          for (let j = 0; j < nn; j++) {
            const q = j / nn;
            const px = cx + (ex - cx) * q, qy = py + (ey - py) * q;
            const nl = (soft ? 11 : 9) * (1 - q * 0.4);
            for (const s2 of [-1, 1]) {
              const na = ang + s2 * (soft ? 1.35 : 0.75);
              stroke(ctx, [px, qy, px + Math.sin(na) * nl, qy - Math.cos(na) * nl], soft ? 2 : 1.6, rng.range(0.65, 1));
            }
          }
        }
      }
      // tip needles on the main axis
      for (let j = 0; j < 30; j++) {
        const py = top + (by - top) * (j / 30) * 0.3;
        for (const s2 of [-1, 1]) stroke(ctx, [cx, py, cx + s2 * 9, py - 6], 1.6, rng.range(0.7, 1));
      }
      break;
    }
    case 'scale': {
      const spray = (x: number, y: number, ang: number, len: number, depth: number) => {
        const n = Math.max(3, Math.round(len / 5));
        let px = x, py = y;
        for (let i = 0; i < n; i++) {
          const t = i / n;
          px += Math.sin(ang) * (len / n);
          py -= Math.cos(ang) * (len / n);
          const r = (depth + 1.5) * 2.2 * (1 - t * 0.5);
          ctx.fillStyle = gray(rng.range(0.66, 1));
          ctx.beginPath();
          ctx.ellipse(px, py, r * 0.7, r, ang, 0, Math.PI * 2);
          ctx.fill();
          if (depth > 0 && i % 2 === 1 && t < 0.85) {
            const s2 = i % 4 === 1 ? 1 : -1;
            spray(px, py, ang + s2 * rng.range(0.6, 0.95), len * 0.45 * (1 - t * 0.5), depth - 1);
          }
        }
      };
      for (let k = 0; k < 2; k++) spray(cx + rng.range(-12, 12), by, rng.range(-0.35, 0.35), h * 0.85, 2);
      break;
    }
    case 'grass': {
      if (cell === 3) {
        // single wide strap blade
        ctx.beginPath();
        ctx.moveTo(cx - w * 0.36, by);
        ctx.quadraticCurveTo(cx - w * 0.3, y0 + h * 0.4, cx, y0 + 4);
        ctx.quadraticCurveTo(cx + w * 0.3, y0 + h * 0.4, cx + w * 0.36, by);
        ctx.closePath();
        const gr = ctx.createLinearGradient(cx - w * 0.4, 0, cx + w * 0.4, 0);
        gr.addColorStop(0, gray(0.72));
        gr.addColorStop(0.5, gray(1));
        gr.addColorStop(1, gray(0.78));
        ctx.fillStyle = gr;
        ctx.fill();
        break;
      }
      const n = 5;
      for (let i = 0; i < n; i++) {
        const bx = cx + (i - (n - 1) / 2) * w * 0.08;
        const tipX = cx + (i - (n - 1) / 2) * w * rng.range(0.12, 0.2);
        const tipY = y0 + rng.range(4, h * 0.22);
        const bw = w * rng.range(0.07, 0.1);
        ctx.beginPath();
        ctx.moveTo(bx - bw, by);
        ctx.quadraticCurveTo((bx + tipX) / 2 - bw * 0.6, (by + tipY) / 2, tipX, tipY);
        ctx.quadraticCurveTo((bx + tipX) / 2 + bw * 0.6, (by + tipY) / 2, bx + bw, by);
        ctx.closePath();
        ctx.fillStyle = gray(rng.range(0.72, 1));
        ctx.fill();
      }
      break;
    }
    case 'palm-feather':
    case 'fern': {
      const top = y0 + 6;
      const len = by - top;
      const fern = kind === 'fern';
      stroke(ctx, [cx, by, cx, top], fern ? 2.5 : 4, 0.45);
      const n = fern ? 30 : 46;
      for (let i = 0; i < n; i++) {
        const t = 0.08 + (0.9 * i) / n;
        const py = by - len * t;
        const prof = fern ? Math.pow(Math.sin(Math.PI * Math.min(1, t * 1.15)), 0.8) : Math.pow(Math.sin(Math.PI * (0.06 + 0.92 * t)), 0.75);
        const L = (w / 2 - 6) * prof * (fern ? 0.98 : 1);
        for (const sgn of [-1, 1]) {
          const ang = sgn * (fern ? 1.3 : cell === 0 ? 0.95 + rng.range(-0.2, 0.2) : 0.85);
          ctx.save();
          ctx.translate(cx, py);
          ctx.rotate(ang);
          if (fern && cell === 1) {
            stroke(ctx, [0, 0, 0, -L], 1, 0.5);
            const m2 = Math.max(2, Math.round(L / 7));
            for (let j = 0; j < m2; j++) {
              const q = (j + 0.5) / m2;
              const pl = 7 * (1 - q * 0.6);
              for (const s3 of [-1, 1]) {
                ctx.save();
                ctx.translate(0, -L * q);
                ctx.rotate(s3 * 1.0);
                fillLeaf(ctx, 'ovate', pl, pl * 0.6, rng.range(0.72, 1), false);
                ctx.restore();
              }
            }
          } else if (fern) {
            fillLeaf(ctx, 'lance', L, Math.max(3, L * 0.16), rng.range(0.75, 1), false);
          } else {
            const droop = cell === 0 ? rng.range(4, 14) : 0;
            ctx.beginPath();
            ctx.moveTo(-2.2, 0);
            ctx.quadraticCurveTo(-3.5 + droop, -L * 0.5, droop * 1.4, -L);
            ctx.quadraticCurveTo(3.5 + droop, -L * 0.5, 2.2, 0);
            ctx.closePath();
            ctx.fillStyle = gray(rng.range(0.7, 1));
            ctx.fill();
          }
          ctx.restore();
        }
      }
      break;
    }
    case 'palm-fan': {
      // Fan: center bottom of cell, segments radiate between 10 and 170 degrees.
      const fcx = x0 + w / 2, fcy = y0 + h * 0.97, R = Math.min(w * 0.47, h * 0.92);
      const n = cell === 0 ? 56 : 44;
      ctx.fillStyle = gray(0.8);
      ctx.beginPath();
      ctx.arc(fcx, fcy, R * 0.25, Math.PI, Math.PI * 2);
      ctx.fill();
      for (let i = 0; i < n; i++) {
        const a0 = Math.PI * (10 / 180 + ((160 / 180) * i) / n);
        const a1 = Math.PI * (10 / 180 + ((160 / 180) * (i + 1)) / n);
        const am = (a0 + a1) / 2;
        const split = cell === 0 ? 0.72 : 0.5;
        const rr = R * rng.range(0.9, 1);
        const p = (a: number, r: number): [number, number] => [fcx + Math.cos(a) * r, fcy - Math.sin(a) * r];
        ctx.beginPath();
        ctx.moveTo(...p(a0, R * 0.1));
        ctx.lineTo(...p(a0 + (a1 - a0) * 0.05, R * split));
        ctx.lineTo(...p(am - (a1 - a0) * 0.12, rr));
        ctx.lineTo(...p(am, rr * 0.88));
        ctx.lineTo(...p(am + (a1 - a0) * 0.12, rr));
        ctx.lineTo(...p(a1 - (a1 - a0) * 0.05, R * split));
        ctx.lineTo(...p(a1, R * 0.1));
        ctx.closePath();
        ctx.fillStyle = gray(i % 2 ? 0.88 : 0.98);
        ctx.fill();
      }
      break;
    }
    case 'bigleaf': {
      const L = h * 0.9, W = w * 0.42;
      ctx.save();
      ctx.translate(cx, by);
      const shape: Shape = cell === 0 ? 'cordate' : cell === 2 ? 'round' : 'ovate';
      if (cell === 1) {
        // sagittate: arrowhead with basal lobes
        ctx.beginPath();
        ctx.moveTo(0, -L * 0.2);
        ctx.bezierCurveTo(W * 0.6, -L * 0.05, W * 1.0, -L * 0.15, W * 0.55, L * 0.0 - 4);
        ctx.bezierCurveTo(W * 1.3, -L * 0.45, W * 0.6, -L * 0.85, 0, -L);
        ctx.bezierCurveTo(-W * 0.6, -L * 0.85, -W * 1.3, -L * 0.45, -W * 0.55, -4);
        ctx.bezierCurveTo(-W * 1.0, -L * 0.15, -W * 0.6, -L * 0.05, 0, -L * 0.2);
        ctx.closePath();
        ctx.fillStyle = gray(0.9);
        ctx.fill();
      } else if (cell === 3) {
        leafPath(ctx, 'oak', L, W * 1.05);
        ctx.fillStyle = gray(0.9);
        ctx.fill();
      } else {
        leafPath(ctx, shape, L, W);
        ctx.fillStyle = gray(0.92);
        ctx.fill();
      }
      ctx.strokeStyle = gray(0.62, 0.9);
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(0, -L * 0.9);
      ctx.stroke();
      ctx.lineWidth = 1.5;
      for (let i = 1; i < 8; i++) {
        const yy = -L * (0.1 + i * 0.1);
        for (const s of [-1, 1]) {
          ctx.beginPath();
          ctx.moveTo(0, yy);
          ctx.quadraticCurveTo(s * W * 0.45, yy - L * 0.05, s * W * 0.7 * Math.sin((Math.PI * i) / 8.5), yy - L * 0.16);
          ctx.stroke();
        }
      }
      ctx.restore();
      break;
    }
    case 'banana': {
      const L = h - 12, W = w * 0.44;
      ctx.save();
      ctx.translate(cx, by);
      ctx.beginPath();
      ctx.moveTo(-W * 0.25, 0);
      ctx.bezierCurveTo(-W * 1.05, -L * 0.1, -W * 1.05, -L * 0.85, 0, -L);
      ctx.bezierCurveTo(W * 1.05, -L * 0.85, W * 1.05, -L * 0.1, W * 0.25, 0);
      ctx.closePath();
      ctx.fillStyle = gray(0.92);
      ctx.fill();
      ctx.strokeStyle = gray(0.75, 0.6);
      ctx.lineWidth = 1;
      for (let i = 0; i < 40; i++) {
        const yy = -L * (0.05 + i * 0.023);
        ctx.beginPath();
        ctx.moveTo(0, yy);
        ctx.lineTo(-W, yy - L * 0.06);
        ctx.moveTo(0, yy);
        ctx.lineTo(W, yy - L * 0.06);
        ctx.stroke();
      }
      stroke(ctx, [0, 0, 0, -L * 0.97], 5, 1);
      if (cell === 0) {
        ctx.globalCompositeOperation = 'destination-out';
        for (let i = 0; i < 14; i++) {
          const yy = -L * rng.range(0.1, 0.9);
          const s = rng.chance(0.5) ? 1 : -1;
          ctx.fillStyle = 'rgba(0,0,0,1)';
          ctx.beginPath();
          ctx.moveTo(s * W * 1.1, yy - 3);
          ctx.lineTo(s * rng.range(5, W * 0.5), yy - L * 0.03);
          ctx.lineTo(s * W * 1.1, yy - 1);
          ctx.closePath();
          ctx.fill();
        }
        ctx.globalCompositeOperation = 'source-over';
      }
      ctx.restore();
      break;
    }
  }
}

// ---------------------------------------------------------------- flower atlases

const YELLOW = 'rgba(232,184,48,1)';
const BROWN = 'rgba(120,64,28,1)';
const DARK = 'rgba(52,30,18,1)';

function drawFlower(ctx: Ctx2D, kind: FlowerKind, cell: number, x0: number, y0: number, w: number, h: number, rng: Rng) {
  const cx = x0 + w / 2, cy = y0 + h / 2;
  switch (kind) {
    case 'blossom': {
      if (cell === 0 || cell === 1) {
        const n = cell === 0 ? 34 : 7;
        const R = w * 0.42;
        for (let i = 0; i < n; i++) {
          const a = rng.range(0, Math.PI * 2), rr = R * Math.sqrt(rng.float()) * (cell === 0 ? 1 : 0.75);
          const r = cell === 0 ? rng.range(14, 22) : rng.range(30, 40);
          petals(ctx, cx + Math.cos(a) * rr, cy + Math.sin(a) * rr, r, cell === 0 ? 5 : 6, rng.range(0, 6), rng.range(0.85, 1), 0.85, 0);
          dot(ctx, cx + Math.cos(a) * rr, cy + Math.sin(a) * rr, r * 0.22, 'rgba(236,204,96,1)');
        }
      } else if (cell === 2) {
        for (let k = 0; k < 5; k++) {
          const sx = x0 + w * rng.range(0.2, 0.8), sy = y0 + h - 4;
          const ex = x0 + w * rng.range(0.1, 0.9), ey = y0 + rng.range(8, 40);
          stroke(ctx, [sx, sy, ex, ey], 2.5, 0.3);
          for (let i = 0; i < 26; i++) {
            const t = rng.range(0.15, 1);
            const px = sx + (ex - sx) * t + rng.range(-7, 7), py = sy + (ey - sy) * t + rng.range(-5, 5);
            dot(ctx, px, py, rng.range(4, 7), gray(rng.range(0.82, 1)));
          }
        }
      } else {
        for (let i = 0; i < 8; i++) {
          const a = rng.range(0, Math.PI * 2), rr = w * 0.3 * Math.sqrt(rng.float());
          const x = cx + Math.cos(a) * rr, y = cy + Math.sin(a) * rr, r = rng.range(28, 38);
          petals(ctx, x, y, r, 4, rng.range(0, 6), rng.range(0.88, 1), 0.95, 0);
          dot(ctx, x, y, r * 0.2, 'rgba(176,190,96,1)');
        }
      }
      break;
    }
    case 'daisy': {
      if (cell === 3) {
        for (let i = 0; i < 9; i++) {
          const a = rng.range(0, Math.PI * 2), rr = w * 0.3 * Math.sqrt(rng.float());
          const x = cx + Math.cos(a) * rr, y = cy + Math.sin(a) * rr, r = rng.range(24, 34);
          petals(ctx, x, y, r, 12, rng.range(0, 6), rng.range(0.85, 1), 0.35, 0);
          dot(ctx, x, y, r * 0.3, YELLOW);
        }
        break;
      }
      const R = w * 0.46;
      petals(ctx, cx, cy, R, cell === 2 ? 22 : 16, rng.range(0, 1), 1, cell === 1 ? 0.3 : 0.32, 0);
      const cr = R * (cell === 1 ? 0.34 : 0.3);
      const gr = ctx.createRadialGradient(cx - cr * 0.3, cy - cr * 0.3, 0, cx, cy, cr);
      const base = cell === 0 ? [236, 188, 40] : cell === 1 ? [176, 92, 30] : [58, 34, 20];
      gr.addColorStop(0, `rgba(${base[0] + 20},${base[1] + 20},${base[2] + 10},1)`);
      gr.addColorStop(1, `rgba(${base[0] * 0.7},${base[1] * 0.7},${base[2] * 0.7},1)`);
      ctx.fillStyle = gr;
      ctx.beginPath();
      ctx.arc(cx, cy, cr, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'cluster': {
      const R = w * 0.42;
      if (cell === 0) {
        for (let i = 0; i < 18; i++) {
          const a = rng.range(0, Math.PI * 2), rr = R * Math.sqrt(rng.float());
          const x = cx + Math.cos(a) * rr, y = cy + Math.sin(a) * rr;
          petals(ctx, x, y, rng.range(18, 26), 5, rng.range(0, 6), rng.range(0.84, 1), 0.9, 0.18);
        }
      } else if (cell === 1) {
        for (let i = 0; i < 260; i++) {
          const a = rng.range(0, Math.PI * 2), rr = R * Math.sqrt(rng.float()) * (0.8 + 0.2 * Math.sin(a * 4));
          petals(ctx, cx + Math.cos(a) * rr, cy + Math.sin(a) * rr, rng.range(4, 7), 5, rng.range(0, 6), rng.range(0.78, 1), 0.7, 0);
        }
      } else if (cell === 2) {
        for (let i = 0; i < 22; i++) {
          const a = rng.range(0, Math.PI * 2), rr = R * Math.sqrt(rng.float());
          const x = cx + Math.cos(a) * rr, y = cy + Math.sin(a) * rr;
          ctx.save();
          ctx.translate(x, y);
          ctx.rotate(rng.range(-0.8, 0.8) + Math.PI);
          leafPath(ctx, 'obovate', rng.range(22, 32), 9);
          ctx.fillStyle = gray(rng.range(0.82, 1));
          ctx.fill();
          ctx.restore();
        }
      } else {
        for (let k = 0; k < 7; k++) {
          const a = rng.range(0, Math.PI * 2), rr = R * 0.7 * Math.sqrt(rng.float());
          const hx = cx + Math.cos(a) * rr, hy = cy + Math.sin(a) * rr, hr = rng.range(26, 36);
          for (let i = 0; i < 40; i++) {
            const b = rng.range(0, Math.PI * 2), q = hr * Math.sqrt(rng.float());
            dot(ctx, hx + Math.cos(b) * q, hy + Math.sin(b) * q, rng.range(3, 5.5), gray((0.75 + 0.25 * (1 - q / hr)) * rng.range(0.9, 1)));
          }
        }
      }
      break;
    }
    case 'spike': {
      const top = y0 + 8, bot = y0 + h - 4;
      stroke(ctx, [cx, bot, cx, top], 3, 0.4);
      const start = cell === 3 ? 0.45 : cell === 2 ? 0.35 : 0.5;
      const sTop = top, sBot = top + (bot - top) * start;
      if (cell === 2) {
        for (let i = 0; i < 26; i++) {
          const t = i / 26;
          const y = sTop + (sBot - sTop) * t;
          const L = w * 0.42 * (0.25 + 0.75 * t);
          for (const s of [-1, 1]) {
            stroke(ctx, [cx, y, cx + s * L, y - 6], 1, 0.6);
            for (let j = 0; j < 6; j++) dot(ctx, cx + s * L * ((j + 1) / 6), y - 6 * ((j + 1) / 6), 2.6, gray(rng.range(0.8, 1)));
          }
        }
      } else {
        const n = cell === 0 ? 70 : cell === 3 ? 160 : 60;
        for (let i = 0; i < n; i++) {
          const t = rng.float();
          const y = sTop + (sBot - sTop) * t;
          const halfW = cell === 3 ? w * 0.34 : cell === 0 ? w * 0.18 * (0.5 + 0.5 * t) : w * 0.3 * (0.4 + 0.6 * t);
          const x = cx + rng.range(-1, 1) * halfW;
          if (cell === 3) stroke(ctx, [cx, y, x, y + rng.range(2, 8)], 2.2, rng.range(0.8, 1));
          else if (cell === 0 && (i % 10) < 3) continue;
          else petals(ctx, x, y, cell === 0 ? rng.range(4, 6) : rng.range(6, 9), 5, rng.range(0, 6), rng.range(0.8, 1), 0.8, 0);
        }
      }
      break;
    }
    case 'ball': {
      const R = w * 0.44;
      if (cell === 0 || cell === 3) {
        if (cell === 3) {
          for (let ring = 5; ring >= 1; ring--) {
            const rr = R * (ring / 5);
            const n = 3 + ring * 2;
            for (let i = 0; i < n; i++) {
              const a = (i / n) * Math.PI * 2 + ring;
              ctx.fillStyle = gray(0.6 + ring * 0.08);
              ctx.beginPath();
              ctx.ellipse(cx + Math.cos(a) * rr * 0.45, cy + Math.sin(a) * rr * 0.45, rr * 0.6, rr * 0.45, a, 0, Math.PI * 2);
              ctx.fill();
            }
          }
        } else {
          for (let i = 0; i < 110; i++) {
            const a = rng.range(0, Math.PI * 2), rr = R * Math.sqrt(rng.float());
            const x = cx + Math.cos(a) * rr, y = cy + Math.sin(a) * rr;
            const shade = 0.75 + 0.25 * (1 - (x - cx + y - cy + 2 * R) / (4 * R));
            petals(ctx, x, y, rng.range(9, 13), 4, rng.range(0, 6), shade, 0.95, 0.15);
          }
        }
      } else if (cell === 1) {
        for (let i = 0; i < 200; i++) {
          const t = Math.sqrt(rng.float());
          const y = y0 + 10 + (h - 30) * t;
          const half = w * 0.4 * t;
          const x = cx + rng.range(-1, 1) * half;
          petals(ctx, x, y, rng.range(6, 9), 4, rng.range(0, 6), rng.range(0.78, 1) * (0.85 + 0.15 * (1 - t)), 0.9, 0);
        }
      } else {
        for (let i = 0; i < 46; i++) {
          const a = rng.range(0, Math.PI * 2), rr = R * rng.range(0.55, 1);
          const x = cx + Math.cos(a) * rr, y = cy + Math.sin(a) * rr;
          stroke(ctx, [cx, cy, x, y], 1.2, 0.55);
          petals(ctx, x, y, rng.range(8, 12), 6, rng.range(0, 6), rng.range(0.85, 1), 0.5, 0);
        }
      }
      break;
    }
    case 'trumpet': {
      const R = w * 0.45;
      if (cell === 3) {
        // bird of paradise: beak + crest
        ctx.fillStyle = gray(0.45);
        ctx.beginPath();
        ctx.moveTo(x0 + w * 0.08, cy + 10);
        ctx.quadraticCurveTo(cx, cy + 30, x0 + w * 0.9, cy + 4);
        ctx.lineTo(x0 + w * 0.9, cy + 14);
        ctx.quadraticCurveTo(cx, cy + 46, x0 + w * 0.08, cy + 14);
        ctx.fill();
        for (let i = 0; i < 4; i++) {
          ctx.save();
          ctx.translate(cx + 10, cy + 8);
          ctx.rotate(-0.5 - i * 0.28);
          leafPath(ctx, 'lance', R * 1.05, R * 0.16);
          ctx.fillStyle = gray(0.95);
          ctx.fill();
          ctx.restore();
        }
        ctx.save();
        ctx.translate(cx + 6, cy + 8);
        ctx.rotate(-0.25);
        leafPath(ctx, 'lance', R * 0.8, R * 0.1);
        ctx.fillStyle = 'rgba(60,70,170,1)';
        ctx.fill();
        ctx.restore();
        break;
      }
      const n = cell === 0 ? 6 : cell === 1 ? 5 : 8;
      petals(ctx, cx, cy, R, n, rng.range(0, 1), 1, cell === 0 ? 0.42 : cell === 1 ? 0.95 : 0.6, 0);
      const gr = ctx.createRadialGradient(cx, cy, 0, cx, cy, R * 0.45);
      gr.addColorStop(0, gray(cell === 1 ? 0.35 : 0.6));
      gr.addColorStop(1, gray(1, 0));
      ctx.fillStyle = gr;
      ctx.beginPath();
      ctx.arc(cx, cy, R * 0.45, 0, Math.PI * 2);
      ctx.fill();
      if (cell === 1) stroke(ctx, [cx, cy, cx + R * 0.5, cy - R * 0.4], 4, 0.95);
      else dot(ctx, cx, cy, R * 0.08, YELLOW);
      break;
    }
    case 'plume': {
      const top = y0 + 8, bot = y0 + h - 4;
      const pBot = top + (bot - top) * (cell === 2 ? 0.7 : 0.55);
      stroke(ctx, [cx, bot, cx, top], 2, 0.6);
      if (cell === 0) {
        for (let i = 0; i < 28; i++) {
          const a = rng.range(-0.35, 0.35);
          const L = (pBot - top) * rng.range(0.6, 1);
          const sy = pBot - rng.range(0, 30);
          stroke(ctx, [cx, sy, cx + Math.sin(a) * L * 0.6 + rng.range(-6, 6), sy - L * 0.5, cx + Math.sin(a) * L, sy - L], 2, rng.range(0.75, 1));
        }
      } else if (cell === 1) {
        for (let i = 0; i < 120; i++) {
          const y = top + (pBot - top) * rng.float();
          dot(ctx, cx + rng.range(-1, 1) * w * 0.09, y, rng.range(2, 4), gray(rng.range(0.75, 1)));
        }
      } else if (cell === 2) {
        for (let i = 0; i < 40; i++) {
          const y = top + (pBot - top) * rng.float();
          const L = w * 0.45 * rng.range(0.4, 1);
          const s = rng.chance(0.5) ? 1 : -1;
          stroke(ctx, [cx, y + 10, cx + s * L, y], 0.9, 0.7, 0.9);
          for (let j = 0; j < 5; j++) dot(ctx, cx + s * L * rng.range(0.3, 1), y + rng.range(-6, 8), 1.8, gray(rng.range(0.8, 1)));
        }
      } else {
        for (let i = 0; i < 260; i++) {
          const y = top + (pBot - top) * rng.float();
          const a = rng.range(0, Math.PI * 2);
          stroke(ctx, [cx, y, cx + Math.cos(a) * w * 0.3, y + Math.sin(a) * 6 - 6], 1.1, rng.range(0.75, 1));
        }
      }
      break;
    }
  }
}

// ---------------------------------------------------------------- texture finalize

interface Mip {
  data: Uint8Array;
  width: number;
  height: number;
}

/**
 * Builds a full mip chain. With `coverage`, alpha of each level is rescaled so the fraction of texels
 * passing alphaTest 0.5 matches level 0 (keeps foliage density at a distance).
 */
function buildMips(base: Uint8Array, w: number, h: number, coverage: boolean): Mip[] {
  const mips: Mip[] = [{ data: base, width: w, height: h }];
  let src = new Float32Array(base.length);
  for (let i = 0; i < base.length; i++) src[i] = base[i] / 255;
  const cov = (a: Float32Array, s: number) => {
    let n = 0;
    for (let i = 3; i < a.length; i += 4) if (a[i] * s >= 0.5) n++;
    return n / (a.length / 4);
  };
  const target = coverage ? cov(src, 1) : 0;
  let cw = w, ch = h;
  while (cw > 1 || ch > 1) {
    const nw = Math.max(1, cw >> 1), nh = Math.max(1, ch >> 1);
    const dst = new Float32Array(nw * nh * 4);
    for (let y = 0; y < nh; y++)
      for (let x = 0; x < nw; x++) {
        let r = 0, g = 0, b = 0, a = 0, pr = 0, pg = 0, pb = 0;
        for (let dy = 0; dy < 2; dy++)
          for (let dx = 0; dx < 2; dx++) {
            const sx = Math.min(cw - 1, x * 2 + dx), sy = Math.min(ch - 1, y * 2 + dy);
            const k = (sy * cw + sx) * 4;
            const al = src[k + 3];
            r += src[k] * al; g += src[k + 1] * al; b += src[k + 2] * al; a += al;
            pr += src[k]; pg += src[k + 1]; pb += src[k + 2];
          }
        const k = (y * nw + x) * 4;
        if (a > 1e-4) { dst[k] = r / a; dst[k + 1] = g / a; dst[k + 2] = b / a; }
        else { dst[k] = pr / 4; dst[k + 1] = pg / 4; dst[k + 2] = pb / 4; }
        dst[k + 3] = a / 4;
      }
    let scale = 1;
    if (coverage && target > 0) {
      let lo = 1, hi = 4;
      for (let it = 0; it < 12; it++) {
        const mid = (lo + hi) / 2;
        if (cov(dst, mid) < target) lo = mid; else hi = mid;
      }
      scale = (lo + hi) / 2;
    }
    const out = new Uint8Array(dst.length);
    for (let i = 0; i < dst.length; i += 4) {
      out[i] = Math.round(dst[i] * 255);
      out[i + 1] = Math.round(dst[i + 1] * 255);
      out[i + 2] = Math.round(dst[i + 2] * 255);
      out[i + 3] = Math.round(Math.min(1, dst[i + 3] * scale) * 255);
    }
    mips.push({ data: out, width: nw, height: nh });
    src = dst;
    cw = nw;
    ch = nh;
  }
  return mips;
}

function toTexture(data: Uint8Array, w: number, h: number, opts: { alpha: boolean; repeat: boolean }): THREE.DataTexture {
  if (opts.alpha) {
    // Give fully transparent texels the average opaque color so filtering never bleeds black.
    let r = 0, g = 0, b = 0, n = 0;
    for (let i = 0; i < data.length; i += 4)
      if (data[i + 3] > 128) { r += data[i]; g += data[i + 1]; b += data[i + 2]; n++; }
    if (n > 0) {
      r /= n; g /= n; b /= n;
      for (let i = 0; i < data.length; i += 4)
        if (data[i + 3] < 8) { data[i] = r; data[i + 1] = g; data[i + 2] = b; }
    }
  } else for (let i = 3; i < data.length; i += 4) data[i] = 255;
  const mips = buildMips(data, w, h, opts.alpha);
  const tex = new THREE.DataTexture(data, w, h, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.mipmaps = mips as unknown as THREE.DataTexture['mipmaps'];
  tex.generateMipmaps = false;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.wrapS = tex.wrapT = opts.repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function atlasTexture(layout: Layout, seed: string, draw: (ctx: Ctx2D, cell: number, x: number, y: number, w: number, h: number, rng: Rng) => void) {
  const ctx = makeCanvas(SIZE, SIZE);
  const cw = SIZE / layout.cols, ch = SIZE / layout.rows;
  for (let i = 0; i < layout.cols * layout.rows; i++) {
    const x = (i % layout.cols) * cw, y = Math.floor(i / layout.cols) * ch;
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, cw, ch);
    ctx.clip();
    draw(ctx, i, x, y, cw, ch, new Rng(seed + i));
    ctx.restore();
  }
  const img = ctx.getImageData(0, 0, SIZE, SIZE);
  return toTexture(new Uint8Array(img.data), SIZE, SIZE, { alpha: true, repeat: false });
}

// ---------------------------------------------------------------- per-pixel textures

function barkData(kind: BarkKind): { color: Uint8Array; normal: Uint8Array; size: number } {
  const N = 256;
  const height = new Float32Array(N * N);
  const out = new Uint8Array(N * N * 4);
  const vn = new ValueNoise2D(77);
  const wn = new Worley2D(6, 5);
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const u = x / N, v = y / N;
      let val = 0.85;
      switch (kind) {
        case 'rough': {
          const n = vn.fbm(u * 8, v * 2, 4, 8);
          const ridge = 1 - Math.abs(n - 0.5) * 2;
          val = 0.48 + 0.52 * Math.pow(ridge, 0.6) - 0.14 * vn.noise(u * 18, v * 16, 18);
          break;
        }
        case 'smooth':
          val = 0.82 + 0.15 * vn.fbm(u * 4, v * 4, 3, 4) - (vn.noise(u * 6, v * 40, 6) > 0.86 ? 0.25 : 0);
          break;
        case 'birch': {
          const lent = vn.noise(u * 5, v * 36, 5);
          val = 0.95 - (lent > 0.8 ? 0.75 : 0) - (vn.fbm(u * 3, v * 3, 3, 3) > 0.68 ? 0.55 : 0);
          break;
        }
        case 'mottled': {
          const [f1, , id] = wn.sample(u, v);
          const tone = [0.62, 0.8, 0.95, 0.72][id % 4];
          val = tone - 0.12 * Math.min(1, f1) + 0.06 * vn.noise(u * 12, v * 12, 12);
          break;
        }
        case 'palm-ring': {
          const ring = Math.abs(((v * 8) % 1) - 0.5) * 2;
          val = 0.62 + 0.3 * Math.pow(ring, 0.4) + 0.08 * vn.noise(u * 24, v * 3, 24);
          break;
        }
        case 'palm-boot': {
          const a = (u * 6 + v * 6) % 1, b = (u * 6 - v * 6 + 10) % 1;
          const d = Math.min(Math.abs(a - 0.5), Math.abs(b - 0.5)) * 2;
          val = 0.45 + 0.5 * Math.min(1, d * 1.6) + 0.06 * vn.noise(u * 20, v * 20, 20);
          break;
        }
        case 'fibrous':
          val = 0.5 + 0.45 * vn.fbm(u * 24, v * 4, 3, 24) * (0.8 + 0.2 * vn.noise(u * 50, v * 50, 50));
          break;
      }
      height[y * N + x] = val;
      const c = Math.max(0, Math.min(255, Math.round(val * 255)));
      const k = (y * N + x) * 4;
      out[k] = out[k + 1] = out[k + 2] = c;
      out[k + 3] = 255;
    }

  // Derive tactile bark normal map from height field
  const norm = new Uint8Array(N * N * 4);
  const str = kind === 'smooth' || kind === 'birch' ? 1.4 : 3.2;
  for (let y = 0; y < N; y++) {
    const ym = (y - 1 + N) % N;
    const yp = (y + 1) % N;
    for (let x = 0; x < N; x++) {
      const xm = (x - 1 + N) % N;
      const xp = (x + 1) % N;
      const dx = (height[y * N + xp] - height[y * N + xm]) * str;
      const dy = (height[yp * N + x] - height[ym * N + x]) * str;
      const len = Math.hypot(dx, dy, 1);
      const k = (y * N + x) * 4;
      norm[k] = Math.round(((-dx / len) * 0.5 + 0.5) * 255);
      norm[k + 1] = Math.round(((-dy / len) * 0.5 + 0.5) * 255);
      norm[k + 2] = Math.round(((1 / len) * 0.5 + 0.5) * 255);
      norm[k + 3] = 255;
    }
  }
  return { color: out, normal: norm, size: N };
}

function shellData(kind: ShellKind): Uint8Array {
  const N = 256;
  const ctx = makeCanvas(N, N);
  ctx.fillStyle = gray(0.28);
  ctx.fillRect(0, 0, N, N);
  const rng = new Rng('shell-' + kind);
  const n = kind === 'leaf' ? 900 : 2200;
  for (let i = 0; i < n; i++) {
    const x = rng.range(0, N), y = rng.range(0, N);
    const ang = rng.range(0, Math.PI * 2);
    const v = rng.range(0.55, 1);
    for (const ox of [-N, 0, N])
      for (const oy of [-N, 0, N]) {
        const px = x + ox, py = y + oy;
        if (px < -20 || py < -20 || px > N + 20 || py > N + 20) continue;
        ctx.save();
        ctx.translate(px, py);
        ctx.rotate(ang);
        if (kind === 'leaf') fillLeaf(ctx, 'ovate', 13, 6, v, false);
        else stroke(ctx, [0, 0, 0, -9], 1.6, v);
        ctx.restore();
      }
  }
  const img = ctx.getImageData(0, 0, N, N);
  return new Uint8Array(img.data);
}

// ---------------------------------------------------------------- caches

const texCache = new Map<string, THREE.Texture>();
const matCache = new Map<string, THREE.Material>();

function cachedTex(key: string, make: () => THREE.Texture): THREE.Texture {
  let t = texCache.get(key);
  if (!t) {
    t = make();
    t.name = 'plant-' + key;
    texCache.set(key, t);
  }
  return t;
}

export function leafTexture(kind: LeafKind): THREE.Texture {
  return cachedTex('leaf:' + kind, () =>
    atlasTexture(leafLayout(kind), 'leaf-' + kind, (ctx, cell, x, y, w, h, rng) => drawLeaf(ctx, kind, cell, x, y, w, h, rng)),
  );
}

export function flowerTexture(kind: FlowerKind): THREE.Texture {
  return cachedTex('flower:' + kind, () =>
    atlasTexture(flowerLayout(kind), 'flower-' + kind, (ctx, cell, x, y, w, h, rng) => drawFlower(ctx, kind, cell, x, y, w, h, rng)),
  );
}

const barkCache = new Map<BarkKind, { map: THREE.DataTexture; normal: THREE.DataTexture }>();
function barkTextures(kind: BarkKind): { map: THREE.DataTexture; normal: THREE.DataTexture } {
  let hit = barkCache.get(kind);
  if (!hit) {
    const b = barkData(kind);
    const map = toTexture(b.color, b.size, b.size, { alpha: false, repeat: true });
    map.name = 'plant-bark-' + kind;
    const normal = new THREE.DataTexture(b.normal, b.size, b.size, THREE.RGBAFormat);
    normal.wrapS = normal.wrapT = THREE.RepeatWrapping;
    normal.colorSpace = THREE.NoColorSpace;
    normal.generateMipmaps = true;
    normal.minFilter = THREE.LinearMipmapLinearFilter;
    normal.magFilter = THREE.LinearFilter;
    normal.anisotropy = 4;
    normal.needsUpdate = true;
    normal.name = 'plant-bark-norm-' + kind;
    hit = { map, normal };
    barkCache.set(kind, hit);
  }
  return hit;
}

export function barkTexture(kind: BarkKind): THREE.Texture {
  return barkTextures(kind).map;
}

export function shellTexture(kind: ShellKind): THREE.Texture {
  return cachedTex('shell:' + kind, () => toTexture(shellData(kind), 256, 256, { alpha: false, repeat: true }));
}

/**
 * Enhances foliage materials with:
 * 1) Outward canopy normals on both sides (no harsh dark backfaces)
 * 2) Subtle organic wind sway anchored at ground/trunk
 * 3) Sun-backlit subsurface translucency so leaves glow warmly in sunlight
 */
function patchFoliageShader(shader: THREE.WebGLProgramParametersWithUniforms) {
  shader.uniforms.uLeafTime = effectUniforms.time;
  shader.uniforms.uLeafSunDir = effectUniforms.sunDir;
  shader.uniforms.uLeafSunCol = effectUniforms.sunColor;
  shader.uniforms.uLeafNight = effectUniforms.night;

  shader.vertexShader = shader.vertexShader
    .replace(
      '#include <common>',
      `#include <common>
      uniform float uLeafTime;
      varying vec3 vLeafWorld;`,
    )
    .replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      vec4 lWp = modelMatrix * vec4(transformed, 1.0);
      float swayMask = smoothstep(0.18, 2.4, transformed.y) * (0.35 + 0.65 * clamp(length(transformed.xz) * 0.6, 0.0, 1.2));
      float phase = modelMatrix[3].x * 0.73 + modelMatrix[3].z * 0.51;
      float w1 = sin(uLeafTime * 1.45 + phase + lWp.x * 0.45 + lWp.z * 0.32);
      float w2 = sin(uLeafTime * 2.9 + phase * 1.7 + lWp.y * 1.3) * 0.35;
      transformed.x += (w1 + w2) * 0.036 * swayMask;
      transformed.z += (w1 * 0.6 - w2 * 0.5) * 0.028 * swayMask;
      vLeafWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;`,
    );

  shader.fragmentShader = shader.fragmentShader
    .replace(
      '#include <common>',
      `#include <common>
      uniform vec3 uLeafSunDir;
      uniform vec3 uLeafSunCol;
      uniform float uLeafNight;
      varying vec3 vLeafWorld;`,
    )
    .replace(
      '#include <normal_fragment_begin>',
      THREE.ShaderChunk.normal_fragment_begin.replace('normal *= faceDirection;', ''),
    )
    .replace(
      '#include <lights_fragment_end>',
      `#include <lights_fragment_end>
      {
        // Warm sun-backlit subsurface transmission through thin foliage & flower petals
        vec3 viewDirW = normalize(cameraPosition - vLeafWorld);
        float back = pow(clamp(dot(viewDirW, -uLeafSunDir), 0.0, 1.0), 2.8);
        float sunUp = clamp(uLeafSunDir.y * 2.2, 0.0, 1.0) * (1.0 - uLeafNight);
        float sss = (0.12 + back * 0.52) * sunUp;
        reflectedLight.directDiffuse += diffuseColor.rgb * uLeafSunCol * vec3(1.05, 1.15, 0.68) * sss * 0.55;
      }`,
    );
}

/**
 * Material keys: 'leaf:<LeafKind>', 'flower:<FlowerKind>', 'bark:<BarkKind>', 'shell:<ShellKind>',
 * 'solid' (closed solids), 'solid-ds' (thin double-sided strips).
 */
export function getPlantMaterial(key: string): THREE.Material {
  const hit = matCache.get(key);
  if (hit) return hit;
  const [type, kind] = key.split(':');
  let m: THREE.MeshStandardMaterial;
  if (type === 'leaf' || type === 'flower') {
    m = new THREE.MeshStandardMaterial({
      map: type === 'leaf' ? leafTexture(kind as LeafKind) : flowerTexture(kind as FlowerKind),
      vertexColors: true,
      alphaTest: 0.48,
      transparent: false,
      side: THREE.DoubleSide,
      roughness: type === 'leaf' ? 0.64 : 0.58,
      metalness: 0,
      envMapIntensity: 0.72,
    });
    m.userData.foliageNormals = true;
    m.onBeforeCompile = patchFoliageShader;
  } else if (type === 'bark') {
    const bt = barkTextures(kind as BarkKind);
    m = new THREE.MeshStandardMaterial({
      map: bt.map,
      normalMap: bt.normal,
      normalScale: new THREE.Vector2(1.15, 1.15),
      vertexColors: true,
      roughness: 0.92,
      metalness: 0,
    });
  } else if (type === 'shell') {
    m = new THREE.MeshStandardMaterial({ map: shellTexture(kind as ShellKind), vertexColors: true, roughness: 0.85, metalness: 0 });
  } else {
    m = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.56,
      metalness: 0,
      side: key === 'solid-ds' ? THREE.DoubleSide : THREE.FrontSide,
    });
  }
  m.name = 'plant-' + key;
  matCache.set(key, m);
  return m;
}
