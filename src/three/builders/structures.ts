// Pergolas / patio covers and free-standing steps.
import * as THREE from 'three';
import type { PergolaObj, StairsObj, Vec2 } from '../../model/types';
import type { SiteModel } from '../../model/site';
import { prepared } from '../../model/site';
import { Multi, beam, box, cylinder, topFace, sideBand } from './geo';
import { clipPolylines, offsetShape } from '../../geom/clip';
import { colorMat, uvScale } from '../materials';
import { buildRailing } from './fence';

export function pergolaFrame(o: PergolaObj) {
  const pr = prepared(o);
  const a = (o.angle * Math.PI) / 180;
  const R = { x: Math.cos(a), y: Math.sin(a) };
  const Bd = { x: -R.y, y: R.x };
  return { pr, R, B: Bd };
}

export function pergolaPosts(o: PergolaObj): Vec2[] {
  const pr = prepared(o);
  const ring = pr.outer;
  const inset = o.posts.size / 2 + 0.02;
  const inner = offsetShape(ring, [], -inset)[0]?.outer ?? ring;
  const out: Vec2[] = [];
  const n = o.points.length;
  // posts at inner ring vertices + along long edges
  for (let i = 0; i < inner.length; i++) {
    const p = inner[i],
      q = inner[(i + 1) % inner.length];
    // skip attached edge: find closest source edge
    if (o.posts.attachedEdge >= 0 && n > 1) {
      const sa = o.points[o.posts.attachedEdge % n],
        sb = o.points[(o.posts.attachedEdge + 1) % n];
      const near = (v: Vec2) => {
        const L = Math.hypot(sb.x - sa.x, sb.y - sa.y) || 1;
        const t = ((v.x - sa.x) * (sb.x - sa.x) + (v.y - sa.y) * (sb.y - sa.y)) / (L * L);
        const cx = sa.x + (sb.x - sa.x) * t,
          cy = sa.y + (sb.y - sa.y) * t;
        return Math.hypot(v.x - cx, v.y - cy) < inset + 0.15 && t > -0.2 && t < 1.2;
      };
      if (near(p)) continue;
    }
    out.push(p);
    const L = Math.hypot(q.x - p.x, q.y - p.y);
    const k = Math.ceil(L / Math.max(1.5, o.posts.spacing) - 1e-6);
    for (let j = 1; j < k; j++) {
      const f = j / k;
      const v = { x: p.x + (q.x - p.x) * f, y: p.y + (q.y - p.y) * f };
      if (o.posts.attachedEdge >= 0) {
        const sa = o.points[o.posts.attachedEdge % n],
          sb = o.points[(o.posts.attachedEdge + 1) % n];
        const Ls = Math.hypot(sb.x - sa.x, sb.y - sa.y) || 1;
        const t = ((v.x - sa.x) * (sb.x - sa.x) + (v.y - sa.y) * (sb.y - sa.y)) / (Ls * Ls);
        const cx = sa.x + (sb.x - sa.x) * t,
          cy = sa.y + (sb.y - sa.y) * t;
        if (Math.hypot(v.x - cx, v.y - cy) < inset + 0.15) continue;
      }
      out.push(v);
    }
  }
  return out;
}

export function buildPergola(o: PergolaObj, site: SiteModel): THREE.Group {
  const { pr, R, B } = pergolaFrame(o);
  const multi = new Multi();
  const base = site.pergolaBase(o);
  const wood = multi.mat(o.material);
  const uvs = uvScale(o.material);
  const H = base + o.height;
  const bd = o.beams.depth,
    rd = o.rafters.depth,
    sd = o.slats.depth;
  const beamBot = H,
    beamTop = H + bd;
  const rafBot = beamTop,
    rafTop = beamTop + rd;
  // posts
  const posts = pergolaPosts(o);
  for (const p of posts) {
    const g = site.surfaceAt(p.x, p.y, o.id).h;
    if (o.posts.round) cylinder(wood, p.x, p.y, g - 0.05, beamTop, o.posts.size / 2, 14);
    else box(wood, p.x, p.y, g - 0.05, beamTop, o.posts.size, o.posts.size, Math.atan2(R.y, R.x), uvs);
    // post base trim
    box(wood, p.x, p.y, g - 0.05, g + 0.15, o.posts.size + 0.05, o.posts.size + 0.05, Math.atan2(R.y, R.x), uvs);
  }
  // beams: along polygon edges that run roughly perpendicular to rafters (parallel to B)
  const n = pr.outer.length;
  const inset = o.posts.size / 2 + 0.02;
  const inner = offsetShape(pr.outer, [], -inset)[0]?.outer ?? pr.outer;
  for (let i = 0; i < inner.length; i++) {
    const p = inner[i],
      q = inner[(i + 1) % inner.length];
    const L = Math.hypot(q.x - p.x, q.y - p.y);
    if (L < 0.1) continue;
    const dx = (q.x - p.x) / L,
      dy = (q.y - p.y) / L;
    const along = Math.abs(dx * B.x + dy * B.y);
    const isAttached = o.posts.attachedEdge >= 0 && isNearEdge(o, (p.x + q.x) / 2, (p.y + q.y) / 2, inset);
    if (along < 0.7 && !isAttached) continue;
    const ov = isAttached ? 0 : o.beams.overhang;
    const a = { x: p.x - dx * ov, y: p.y - dy * ov },
      c = { x: q.x + dx * ov, y: q.y + dy * ov };
    const nx = -dy,
      ny = dx;
    const offs = o.beams.double && !isAttached ? [-(o.posts.size / 2 + o.beams.width / 2), o.posts.size / 2 + o.beams.width / 2] : [0];
    for (const off of offs) beam(wood, a.x + nx * off, a.y + ny * off, (beamBot + beamTop) / 2, c.x + nx * off, c.y + ny * off, (beamBot + beamTop) / 2, o.beams.width, bd, uvs);
  }
  void n;
  // rafters along R, spaced across B, clipped to polygon expanded by rafter overhang
  const grown = offsetShape(pr.outer, [], o.rafters.overhang);
  const rings = grown.map((g) => g.outer);
  let minB = Infinity,
    maxB = -Infinity,
    minR = Infinity,
    maxR = -Infinity;
  const c0 = pr.centroid;
  for (const r of rings)
    for (const p of r) {
      const db = (p.x - c0.x) * B.x + (p.y - c0.y) * B.y;
      const dr = (p.x - c0.x) * R.x + (p.y - c0.y) * R.y;
      minB = Math.min(minB, db);
      maxB = Math.max(maxB, db);
      minR = Math.min(minR, dr);
      maxR = Math.max(maxR, dr);
    }
  const big = Math.max(maxR - minR, maxB - minB) + 2;
  const rLines: Vec2[][] = [];
  const nR = Math.max(1, Math.round((maxB - minB - 0.1) / o.rafters.spacing));
  for (let k = 0; k <= nR; k++) {
    const db = minB + 0.05 + ((maxB - minB - 0.1) * k) / nR;
    const c = { x: c0.x + B.x * db, y: c0.y + B.y * db };
    rLines.push([
      { x: c.x - R.x * big, y: c.y - R.y * big },
      { x: c.x + R.x * big, y: c.y + R.y * big },
    ]);
  }
  const tilt = (o.cover.tilt * Math.PI) / 180;
  const slopeZ = (p: Vec2) => Math.tan(tilt) * ((p.x - c0.x) * R.x + (p.y - c0.y) * R.y - minR) * -1 + Math.tan(tilt) * (maxR - minR);
  for (const l of clipPolylines(rLines, rings, true)) {
    if (l.length < 2) continue;
    const a = l[0],
      c = l[l.length - 1];
    const za = (rafBot + rafTop) / 2 + (tilt ? slopeZ(a) : 0),
      zc = (rafBot + rafTop) / 2 + (tilt ? slopeZ(c) : 0);
    beam(wood, a.x, a.y, za, c.x, c.y, zc, o.rafters.width, rd, uvs);
    if (o.rafters.tail === 'angled') {
      // small angled tail cut suggestion: a wedge block at both ends
      for (const [p, z] of [
        [a, za],
        [c, zc],
      ] as [Vec2, number][]) {
        const geo = new THREE.BoxGeometry(o.rafters.width, rd * 0.5, 0.12);
        geo.rotateX(0.6);
        geo.rotateY(Math.atan2(R.x, R.y));
        geo.translate(p.x, z - rd * 0.25, -p.y);
        void geo;
      }
    }
  }
  // slats across rafters (along B), spaced along R
  if (o.slats.enabled && o.cover.kind === 'none') {
    const sLines: Vec2[][] = [];
    const nS = Math.max(1, Math.round((maxR - minR - 0.2) / o.slats.spacing));
    for (let k = 0; k <= nS; k++) {
      const dr = minR + 0.1 + ((maxR - minR - 0.2) * k) / nS;
      const c = { x: c0.x + R.x * dr, y: c0.y + R.y * dr };
      sLines.push([
        { x: c.x - B.x * big, y: c.y - B.y * big },
        { x: c.x + B.x * big, y: c.y + B.y * big },
      ]);
    }
    const slatRings = offsetShape(pr.outer, [], Math.max(0.05, o.rafters.overhang * 0.6)).map((g) => g.outer);
    for (const l of clipPolylines(sLines, slatRings, true)) {
      if (l.length < 2) continue;
      const a = l[0],
        c = l[l.length - 1];
      const za = rafTop + sd / 2 + (tilt ? slopeZ(a) : 0),
        zc = rafTop + sd / 2 + (tilt ? slopeZ(c) : 0);
      beam(wood, a.x, a.y, za, c.x, c.y, zc, o.slats.width, sd, uvs);
    }
  }
  // covers
  if (o.cover.kind !== 'none') {
    const coverRing = offsetShape(pr.outer, [], o.rafters.overhang + 0.02)[0]?.outer ?? pr.outer;
    const z0 = rafTop + 0.005;
    const zf = (x: number, y: number) => z0 + (tilt ? slopeZ({ x, y }) : 0);
    if (o.cover.kind === 'solid') {
      const g = multi.mat(o.cover.material);
      topFace(g, coverRing, [], (x, y) => zf(x, y) + 0.04, o.cover.material);
      topFace(g, coverRing, [], zf, o.cover.material, 0, true);
      sideBand(g, coverRing, (x, y) => zf(x, y) + 0.04, zf, o.cover.material);
    } else if (o.cover.kind === 'polycarbonate' || o.cover.kind === 'shade-cloth') {
      const mat =
        o.cover.kind === 'polycarbonate'
          ? colorMat('#dfe9ec', 0.15, 0, { transparent: true, opacity: 0.45, side: THREE.DoubleSide, depthWrite: false })
          : colorMat('#cdbb9a', 0.95, 0, { transparent: true, opacity: 0.8, side: THREE.DoubleSide });
      const g = multi.geo(mat, 'cover-' + o.cover.kind);
      topFace(g, coverRing, [], zf, undefined);
    } else if (o.cover.kind === 'louvers') {
      const la = (o.cover.louverAngle * Math.PI) / 180;
      const lw = 0.2;
      const lLines: Vec2[][] = [];
      const nL = Math.max(1, Math.round((maxR - minR) / (lw * 0.95)));
      for (let k = 0; k <= nL; k++) {
        const dr = minR + ((maxR - minR) * k) / nL;
        const c = { x: c0.x + R.x * dr, y: c0.y + R.y * dr };
        lLines.push([
          { x: c.x - B.x * big, y: c.y - B.y * big },
          { x: c.x + B.x * big, y: c.y + B.y * big },
        ]);
      }
      const lg = multi.geo(colorMat('#e9e6df', 0.5, 0.3), 'louver');
      for (const l of clipPolylines(lLines, [coverRing], true)) {
        if (l.length < 2) continue;
        const a = l[0],
          c = l[l.length - 1];
        const L = Math.hypot(c.x - a.x, c.y - a.y);
        const geo = new THREE.BoxGeometry(L, 0.02, lw);
        geo.rotateX(la);
        const dir = Math.atan2(c.y - a.y, c.x - a.x);
        geo.rotateY(dir);
        geo.translate((a.x + c.x) / 2, z0 + 0.05, -(a.y + c.y) / 2);
        lg.addGeometry(geo);
        geo.dispose();
      }
    }
  }
  return multi.toGroup('pergola');
}

function isNearEdge(o: PergolaObj, x: number, y: number, inset: number) {
  const n = o.points.length;
  const sa = o.points[o.posts.attachedEdge % n],
    sb = o.points[(o.posts.attachedEdge + 1) % n];
  const L = Math.hypot(sb.x - sa.x, sb.y - sa.y) || 1;
  const t = ((x - sa.x) * (sb.x - sa.x) + (y - sa.y) * (sb.y - sa.y)) / (L * L);
  const cx = sa.x + (sb.x - sa.x) * t,
    cy = sa.y + (sb.y - sa.y) * t;
  return Math.hypot(x - cx, y - cy) < inset + 0.15 && t > -0.1 && t < 1.1;
}

export function buildStairs(o: StairsObj, site: SiteModel): THREE.Group {
  const multi = new Multi();
  const top = site.stairsTop(o);
  const g = multi.mat(o.material);
  const uvs = uvScale(o.material);
  const dir = { x: Math.cos(o.rotation), y: Math.sin(o.rotation) };
  const perp = { x: -dir.y, y: dir.x };
  const t = site.terrain;
  if (o.sweep > 1) {
    // curved steps: annular sectors around a center offset to the left
    const sweep = (o.sweep * Math.PI) / 180;
    const center = { x: o.x + perp.x * (o.radius + o.width / 2), y: o.y + perp.y * (o.radius + o.width / 2) };
    const a0 = Math.atan2(o.y - center.y, o.x - center.x);
    for (let k = 1; k <= o.steps; k++) {
      const z = top - (k - 1) * o.riser;
      const s0 = a0 - (sweep * (k - 1)) / o.steps,
        s1 = a0 - (sweep * k) / o.steps;
      const ring: Vec2[] = [];
      const segs = 8;
      for (let i = 0; i <= segs; i++) {
        const aa = s0 + ((s1 - s0) * i) / segs;
        ring.push({ x: center.x + Math.cos(aa) * (o.radius + o.width), y: center.y + Math.sin(aa) * (o.radius + o.width) });
      }
      for (let i = segs; i >= 0; i--) {
        const aa = s0 + ((s1 - s0) * i) / segs;
        ring.push({ x: center.x + Math.cos(aa) * o.radius, y: center.y + Math.sin(aa) * o.radius });
      }
      const ccw = ring.slice().reverse();
      topFace(g, ccw, [], z - o.riser + o.riser, o.material);
      sideBand(g, ccw, z, (x, y) => t.heightAt(x, y) - 0.1, o.material);
    }
    return multi.toGroup('stairs');
  }
  const prot = Math.atan2(perp.y, perp.x);
  for (let k = 1; k <= o.steps; k++) {
    const treadTop = top - k * o.riser;
    const d0 = (k - 1) * o.tread,
      d1 = k * o.tread;
    const c = { x: o.x + dir.x * (d0 + d1) / 2, y: o.y + dir.y * (d0 + d1) / 2 };
    const ground = Math.min(t.heightAt(c.x, c.y), treadTop) - 0.12;
    const cap = Math.min(0.05, o.riser * 0.4);
    box(g, c.x, c.y, ground, treadTop - cap, o.width, o.tread, prot, uvs);
    // tread cap with a 1" nosing overhang
    box(g, c.x - dir.x * 0.0125, c.y - dir.y * 0.0125, treadTop - cap, treadTop, o.width + 0.03, o.tread + 0.025, prot, uvs);
  }
  // first tread starts at top - riser; correct heights by re-adding top tread surfaces
  const run = o.steps * o.tread;
  if (o.sides.kind !== 'none') {
    const sg = multi.mat(o.sides.material);
    const suv = uvScale(o.sides.material);
    for (const s of [-1, 1]) {
      const off = s * (o.width / 2 + o.sides.thickness / 2);
      const n = o.steps;
      for (let k = 1; k <= n; k++) {
        const d0 = (k - 1) * o.tread,
          d1 = k * o.tread;
        const c = { x: o.x + dir.x * (d0 + d1) / 2 + perp.x * off, y: o.y + dir.y * (d0 + d1) / 2 + perp.y * off };
        const zTop = o.sides.kind === 'wall' ? top + 0.05 : top - (k - 1) * o.riser + 0.1;
        box(sg, c.x, c.y, t.heightAt(c.x, c.y) - 0.1, zTop, o.sides.thickness, o.tread + 0.001, Math.atan2(perp.y, perp.x), suv);
      }
    }
  }
  const group = multi.toGroup('stairs');
  if (o.railing.enabled) {
    const sides = o.railing.sides === 'both' ? [-1, 1] : o.railing.sides === 'left' ? [1] : [-1];
    for (const s of sides) {
      const off = s * (o.width / 2 - 0.06);
      const a = { x: o.x + perp.x * off, y: o.y + perp.y * off };
      const b = { x: a.x + dir.x * (run - o.tread / 2), y: a.y + dir.y * (run - o.tread / 2) };
      const zA = top,
        zB = top - (o.steps - 0.5) * o.riser;
      group.add(
        buildRailing([a, b], false, (x, y) => {
          const f = Math.hypot(x - a.x, y - a.y) / (Math.hypot(b.x - a.x, b.y - a.y) || 1);
          return zA + (zB - zA) * Math.max(0, Math.min(1, f));
        }, 0.9, o.railing.style, o.railing.color, []),
      );
    }
  }
  return group;
}
