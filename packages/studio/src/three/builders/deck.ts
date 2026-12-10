// Wood decks: surface boards (with picture frame), framing (joists, beams, posts), fascia, skirt,
// railings, and stairs.
import * as THREE from 'three';
import type { DeckObj, Vec2, DeckStair } from '../../model/types';
import type { SiteModel } from '../../model/site';
import { prepared } from '../../model/site';
import { Multi, beam, box, sideBand, topFace } from './geo';
import { boolean, clipPolylines, offsetShape, exRings } from '../../geom/clip';
import { boundsOf } from '../../geom/path';
import { materials, uvScale } from '../materials';
import { buildRailing } from './fence';

export interface StairGeom {
  /** top edge center on the deck edge */
  top: Vec2;
  dir: Vec2;
  width: number;
  risers: number;
  riser: number;
  tread: number;
  run: number;
}

export function deckStairGeom(o: DeckObj, s: DeckStair, site: SiteModel, top: number): StairGeom | null {
  const pr = prepared(o);
  const ring = pr.outer;
  const n = ring.length;
  // map stair edge (source points) to tessellated ring via nearest segment to the source edge midpoint
  const pA = o.points[s.edge % o.points.length],
    pB = o.points[(s.edge + 1) % o.points.length];
  if (!pA || !pB) return null;
  const L = Math.hypot(pB.x - pA.x, pB.y - pA.y);
  if (L < 0.3) return null;
  const ex = (pB.x - pA.x) / L,
    ey = (pB.y - pA.y) / L;
  // outward normal: ring is CCW after preparation; determine by testing a point
  let nx = ey,
    ny = -ex;
  const mid = { x: pA.x + ex * s.offset, y: pA.y + ey * s.offset };
  // ensure outward: point slightly along normal should be outside polygon
  const test = { x: mid.x + nx * 0.05, y: mid.y + ny * 0.05 };
  let inside = false;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const a = ring[i],
      b = ring[j];
    if (a.y > test.y !== b.y > test.y && test.x < ((b.x - a.x) * (test.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  if (inside) {
    nx = -nx;
    ny = -ny;
  }
  const riserMax = 0.19,
    tread = 0.28;
  let ground = site.terrain.heightAt(mid.x + nx, mid.y + ny);
  let risers = Math.max(1, Math.ceil((top - ground) / riserMax));
  for (let it = 0; it < 3; it++) {
    const run = (risers - 1) * tread + tread;
    ground = site.surfaceAt(mid.x + nx * run, mid.y + ny * run, o.id).h;
    risers = Math.max(1, Math.ceil((top - ground) / riserMax));
  }
  const riser = (top - ground) / risers;
  return { top: mid, dir: { x: nx, y: ny }, width: s.width, risers, riser, tread, run: risers * tread };
}

export function buildDeck(o: DeckObj, site: SiteModel): THREE.Group {
  const pr = prepared(o);
  const multi = new Multi();
  const top = site.deckTop(o);
  const t = site.terrain;
  const B = o.boards;
  const boardRef = { ...B.material, rot: B.angle };
  const bg = multi.mat(boardRef);
  const boardBottom = top - B.thickness;
  const ang = (B.angle * Math.PI) / 180;
  const ux = Math.cos(ang),
    uy = Math.sin(ang);

  // picture frame border
  let field = [{ outer: pr.outer, holes: pr.holes }];
  if (B.pictureFrame) {
    const inner = offsetShape(pr.outer, pr.holes, -B.width);
    const ring = boolean(exRings(field), exRings(inner), 'difference');
    const fg = multi.mat({ ...B.material, rot: B.angle + 90 });
    for (const e of ring) {
      topFace(fg, e.outer, e.holes, top, { ...B.material, rot: B.angle + 90 });
      sideBand(fg, e.outer, top, boardBottom, B.material);
    }
    field = inner.map((e) => ({ outer: e.outer, holes: e.holes }));
  }
  // field boards: strips perpendicular to `ang` direction? boards run along (ux,uy)
  const b = boundsOf(pr.outer);
  const cx = (b.minX + b.maxX) / 2,
    cy = (b.minY + b.maxY) / 2;
  const R = Math.hypot(b.maxX - b.minX, b.maxY - b.minY) / 2 + 0.5;
  const pitch = B.width + B.gap;
  const nB = Math.ceil((R * 2) / pitch);
  const fieldRings = exRings(field);
  const strips: Vec2[][] = [];
  for (let k = 0; k <= nB; k++) {
    const off = -R + k * pitch;
    const px = -uy,
      py = ux;
    const c0 = { x: cx + px * off, y: cy + py * off };
    const c1 = { x: cx + px * (off + B.width), y: cy + py * (off + B.width) };
    strips.push([
      { x: c0.x - ux * R, y: c0.y - uy * R },
      { x: c0.x + ux * R, y: c0.y + uy * R },
      { x: c1.x + ux * R, y: c1.y + uy * R },
      { x: c1.x - ux * R, y: c1.y - uy * R },
    ]);
  }
  for (const s of strips) {
    const pieces = boolean([s], fieldRings, 'intersection');
    for (const e of pieces) {
      topFace(bg, e.outer, e.holes, top, boardRef);
      sideBand(bg, e.outer, top, boardBottom, B.material);
    }
  }
  // underside of the surface (dark gap shadow)
  const under = multi.geo(new THREE.MeshStandardMaterial({ color: '#2b241d', roughness: 1 }), 'under');
  topFace(under, pr.outer, pr.holes, boardBottom - 0.002, undefined, 0, true);

  const F = o.framing;
  const joistTop = boardBottom;
  const joistBot = joistTop - F.joistDepth;
  const frame = multi.mat(F.material);
  const fuv = uvScale(F.material);
  // fascia
  if (o.fascia.enabled) {
    const fg = multi.mat(o.fascia.material);
    sideBand(fg, offsetShape(pr.outer, [], 0.02)[0]?.outer ?? pr.outer, top - 0.005, joistBot - 0.02, o.fascia.material);
  }
  // joists perpendicular to boards
  const inner = offsetShape(pr.outer, pr.holes, -0.06);
  const innerRings = exRings(inner);
  const jx = -uy,
    jy = ux; // joist direction
  const jl: Vec2[][] = [];
  for (let off = -R; off <= R; off += F.joistSpacing) {
    const c = { x: cx + ux * off, y: cy + uy * off };
    jl.push([
      { x: c.x - jx * R, y: c.y - jy * R },
      { x: c.x + jx * R, y: c.y + jy * R },
    ]);
  }
  for (const l of clipPolylines(jl, innerRings, true)) {
    if (l.length < 2) continue;
    const a = l[0],
      c = l[l.length - 1];
    beam(frame, a.x, a.y, (joistTop + joistBot) / 2, c.x, c.y, (joistTop + joistBot) / 2, 0.038, F.joistDepth, fuv);
  }
  // rim joists
  for (const e of inner) sideBand(frame, e.outer, joistTop, joistBot, F.material);
  // beams parallel to boards, spaced along joist direction
  const spanJ: number[] = [];
  const ringPts = pr.outer;
  let minJ = Infinity,
    maxJ = -Infinity;
  for (const p of ringPts) {
    const d = (p.x - cx) * jx + (p.y - cy) * jy;
    minJ = Math.min(minJ, d);
    maxJ = Math.max(maxJ, d);
  }
  const spanLen = maxJ - minJ;
  const nBeams = Math.max(2, Math.ceil(spanLen / 3.6) + 1);
  for (let k = 0; k < nBeams; k++) spanJ.push(minJ + 0.45 + ((spanLen - 0.9) * k) / (nBeams - 1));
  const beamTop = joistBot,
    beamBot = beamTop - F.beamDepth;
  const beamLines: Vec2[][] = spanJ.map((d) => {
    const c = { x: cx + jx * d, y: cy + jy * d };
    return [
      { x: c.x - ux * R, y: c.y - uy * R },
      { x: c.x + ux * R, y: c.y + uy * R },
    ];
  });
  const beamClipped = clipPolylines(beamLines, innerRings, true);
  const posts: Vec2[] = [];
  for (const l of beamClipped) {
    if (l.length < 2) continue;
    const a = l[0],
      c = l[l.length - 1];
    beam(frame, a.x, a.y, (beamTop + beamBot) / 2, c.x, c.y, (beamTop + beamBot) / 2, 0.09, F.beamDepth, fuv);
    const L = Math.hypot(c.x - a.x, c.y - a.y);
    const n = Math.max(1, Math.ceil(L / F.postSpacing));
    for (let k = 0; k <= n; k++) {
      const f = k / n;
      posts.push({ x: a.x + (c.x - a.x) * f, y: a.y + (c.y - a.y) * f });
    }
  }
  for (const p of posts) {
    const g0 = t.heightAt(p.x, p.y);
    if (beamBot - g0 < 0.05) continue;
    box(frame, p.x, p.y, g0 - 0.3, beamBot, F.postSize, F.postSize, ang, fuv);
    // concrete footing
    const foot = multi.mat({ id: 'concrete-smooth' });
    box(foot, p.x, p.y, g0 - 0.3, g0 + 0.05, F.postSize + 0.12, F.postSize + 0.12, ang, 1);
  }
  // skirt
  if (o.skirt.enabled) {
    const sg = multi.mat(o.skirt.material);
    const skirtRing = offsetShape(pr.outer, [], -0.01)[0]?.outer ?? pr.outer;
    if (o.skirt.style === 'lattice') {
      const mat = new THREE.MeshStandardMaterial({ color: '#ddd3c2', roughness: 0.85, side: THREE.DoubleSide });
      void mat;
    }
    sideBand(sg, skirtRing, joistBot - 0.02, (x, y) => t.heightAt(x, y) - 0.05, o.skirt.material);
  }
  const group = multi.toGroup('deck');

  // stairs
  const stairGaps = new Map<number, [number, number][]>();
  for (const s of o.stairs) {
    const sgm = deckStairGeom(o, s, site, top);
    if (!sgm) continue;
    group.add(buildStairRun(sgm, o, site));
    const arr = stairGaps.get(s.edge) ?? [];
    arr.push([s.offset - s.width / 2, s.offset + s.width / 2]);
    stairGaps.set(s.edge, arr);
  }
  // railings per source edge (skip edges and stair gaps)
  if (o.railing.enabled) {
    const n = o.points.length;
    for (let i = 0; i < n; i++) {
      if (o.railing.skipEdges.includes(i)) continue;
      const a = o.points[i],
        c = o.points[(i + 1) % n];
      const L = Math.hypot(c.x - a.x, c.y - a.y);
      if (L < 0.2) continue;
      // inset slightly
      const ex = (c.x - a.x) / L,
        ey = (c.y - a.y) / L;
      const inward = insideNormal(pr.outer, a, c);
      const ins = 0.06;
      const p0 = { x: a.x + inward.x * ins, y: a.y + inward.y * ins };
      const p1 = { x: c.x + inward.x * ins, y: c.y + inward.y * ins };
      void ex;
      void ey;
      const gaps = stairGaps.get(i) ?? [];
      group.add(buildRailing([p0, p1], false, () => top, o.railing.height, o.railing.style, o.railing.color, gaps));
    }
  }
  return group;
}

function insideNormal(ring: Vec2[], a: Vec2, c: Vec2): Vec2 {
  const L = Math.hypot(c.x - a.x, c.y - a.y) || 1;
  let nx = -(c.y - a.y) / L,
    ny = (c.x - a.x) / L;
  const mid = { x: (a.x + c.x) / 2 + nx * 0.05, y: (a.y + c.y) / 2 + ny * 0.05 };
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const p = ring[i],
      q = ring[j];
    if (p.y > mid.y !== q.y > mid.y && mid.x < ((q.x - p.x) * (mid.y - p.y)) / (q.y - p.y) + p.x) inside = !inside;
  }
  if (!inside) {
    nx = -nx;
    ny = -ny;
  }
  return { x: nx, y: ny };
}

function buildStairRun(s: StairGeom, o: DeckObj, site: SiteModel): THREE.Group {
  const multi = new Multi();
  const top = site.deckTop(o);
  const boardRef = { ...o.boards.material, rot: Math.atan2(-s.dir.x, s.dir.y) * (180 / Math.PI) };
  const tg = multi.mat(boardRef);
  const fr = multi.mat(o.framing.material);
  const fuv = uvScale(o.framing.material);
  const px = -s.dir.y,
    py = s.dir.x;
  const rot = Math.atan2(py, px);
  for (let k = 1; k < s.risers; k++) {
    const z = top - k * s.riser;
    const d0 = (k - 1) * s.tread,
      d1 = k * s.tread;
    const c = { x: s.top.x + s.dir.x * (d0 + d1) / 2, y: s.top.y + s.dir.y * (d0 + d1) / 2 };
    box(tg, c.x, c.y, z - 0.035, z, s.width, s.tread + 0.02, rot, uvScale(boardRef));
    // riser board
    const rc = { x: s.top.x + s.dir.x * d0, y: s.top.y + s.dir.y * d0 };
    box(tg, rc.x, rc.y, z, z + s.riser - 0.035, s.width, 0.02, rot, uvScale(boardRef));
  }
  // stringers
  const bottomG = top - s.risers * s.riser;
  for (const f of [-0.5, 0, 0.5]) {
    const off = f * (s.width - 0.06);
    const a = { x: s.top.x + px * off, y: s.top.y + py * off };
    const b = { x: a.x + s.dir.x * s.run, y: a.y + s.dir.y * s.run };
    beam(fr, a.x, a.y, top - 0.15, b.x, b.y, bottomG + 0.08, 0.04, 0.25, fuv);
  }
  const group = multi.toGroup('stairs');
  if (o.railing.enabled && o.stairs.find((x) => x.railing)) {
    for (const side of [-1, 1]) {
      const off = side * (s.width / 2 - 0.05);
      const a = { x: s.top.x + px * off, y: s.top.y + py * off };
      const b = { x: a.x + s.dir.x * (s.run - s.tread * 0.5), y: a.y + s.dir.y * (s.run - s.tread * 0.5) };
      const zA = top,
        zB = top - (s.risers - 0.5) * s.riser;
      group.add(
        buildRailing([a, b], false, (x, y) => {
          const f = Math.hypot(x - a.x, y - a.y) / (Math.hypot(b.x - a.x, b.y - a.y) || 1);
          return zA + (zB - zA) * Math.max(0, Math.min(1, f));
        }, o.railing.height, o.railing.style, o.railing.color, []),
      );
    }
  }
  void materials;
  return group;
}
