// Landscape-first capture extras, the geometry: where Street View should aim for the house close-ups
// and each tree, how a photo's recorded camera places a point of the property in it (for drawing wall
// rulers and tree markers), and how the yard splits into zones for the zone boards. Pure math, no DOM,
// so it runs and tests anywhere; captureDrawing.ts draws with it, and propertyCapture.ts runs the steps.
//
// Ported from Landscape Logics for Mac (CaptureWalls.swift, PlantShots.swift, StreetViewShots.swift,
// ZoneBoards.swift), so every app captures the same way.

import type { Vec2 } from '../model/types';
import type { LidarTree } from './lidar';
import { bearingDeg, captureWalls, type CapturedImage, type CaptureWall, type PropertyReport } from './captureReport';
import type { CoverageLevel } from './propertyCapture';

const DEG = 180 / Math.PI;

/** How many trees get their own Street View photos (two each: the whole tree and its crown). */
export function treePhotoLimit(c: CoverageLevel): number {
  return c === 'quick' ? 4 : c === 'detailed' ? 12 : 8;
}

// MARK: Street View camera

/** A Street View camera: where the panorama sits, how the shot is aimed, and its square image size. */
export interface StreetCamera {
  x: number;
  y: number;
  /** Lens height above the house's ground. */
  z: number;
  /** Compass heading the camera looks toward. */
  heading: number;
  /** Degrees above the horizon (Street View's pitch). */
  pitch: number;
  fovDeg: number;
  sizePx: number;
}

/** The camera that took a street photo, from its recorded metadata; undefined without one. */
export function streetCamera(im: CapturedImage): StreetCamera | undefined {
  const c = im.camera;
  if (!c || c.length < 2 || im.headingDeg === undefined || im.fovDeg === undefined) return undefined;
  return { x: c[0], y: c[1], z: c.length > 2 ? c[2] : 2.5, heading: im.headingDeg, pitch: -(im.lookDownDeg ?? 0), fovDeg: im.fovDeg, sizePx: 640 };
}

/** Where a point (x east, y north, z up, meters) lands in the image, in pixels from the top left; undefined behind the camera. */
export function projectPoint(cam: StreetCamera, px: number, py: number, pz: number): { x: number; y: number } | undefined {
  const h = cam.heading / DEG;
  const p = cam.pitch / DEG;
  const dx = px - cam.x;
  const dy = py - cam.y;
  const dz = pz - cam.z;
  const forward = [Math.sin(h) * Math.cos(p), Math.cos(h) * Math.cos(p), Math.sin(p)];
  const right = [Math.cos(h), -Math.sin(h), 0];
  const up = [-Math.sin(h) * Math.sin(p), -Math.cos(h) * Math.sin(p), Math.cos(p)];
  const depth = dx * forward[0] + dy * forward[1] + dz * forward[2];
  if (depth <= 0.3) return undefined;
  const cx = dx * right[0] + dy * right[1] + dz * right[2];
  const cy = dx * up[0] + dy * up[1] + dz * up[2];
  const focal = cam.sizePx / 2 / Math.tan(cam.fovDeg / 2 / DEG);
  return { x: cam.sizePx / 2 + (focal * cx) / depth, y: cam.sizePx / 2 - (focal * cy) / depth };
}

/** True when the straight line from a to b passes through the polygon (a building in the way). */
export function blocked(a: Vec2, b: Vec2, polygon: Vec2[]): boolean {
  if (polygon.length < 3) return false;
  const cross = (o: Vec2, p: Vec2, q: Vec2) => (p.x - o.x) * (q.y - o.y) - (p.y - o.y) * (q.x - o.x);
  for (let i = 0; i < polygon.length; i++) {
    const c = polygon[i];
    const d = polygon[(i + 1) % polygon.length];
    if (cross(a, b, c) * cross(a, b, d) < 0 && cross(c, d, a) * cross(c, d, b) < 0) return true;
  }
  return false;
}

// MARK: House close-ups

export interface FrontGeometry {
  /** Unit vector from the house toward the street. */
  toStreet: Vec2;
  /** The front line's center and its left and right ends, as seen from the street. */
  center: Vec2;
  left: Vec2;
  right: Vec2;
  width: number;
}

/** The street side of the house, in the report's meters; undefined without a footprint. */
export function frontGeometry(report: Pick<PropertyReport, 'footprint' | 'street'>): FrontGeometry | undefined {
  const fp = report.footprint;
  if (!fp || fp.length < 3) return undefined;
  const b = (report.street?.bearingDeg ?? 180) / DEG;
  const s = { x: Math.sin(b), y: Math.cos(b) };
  const t = { x: s.y, y: -s.x }; // +t is the viewer's left, facing the house from the street
  const ps = fp.map(([x, y]) => x * s.x + y * s.y);
  const pt = fp.map(([x, y]) => x * t.x + y * t.y);
  const front = Math.max(...ps);
  const lo = Math.min(...pt);
  const hi = Math.max(...pt);
  const at = (u: number): Vec2 => ({ x: s.x * front + t.x * u, y: s.y * front + t.y * u });
  return { toStreet: s, center: at((lo + hi) / 2), left: at(hi), right: at(lo), width: hi - lo };
}

/** Where to look for the three close-up panoramas: in front of the house, then front left and front right. */
export function closeupProbePoints(report: Pick<PropertyReport, 'footprint' | 'street'>): Vec2[] {
  const g = frontGeometry(report);
  if (!g) return [];
  const back = Math.max(5, (report.street?.distanceM ?? 20) - 2);
  const t = { x: g.toStreet.y, y: -g.toStreet.x };
  return [0, -1, 1].map((side) => ({
    x: g.center.x + g.toStreet.x * back + t.x * side * 18,
    y: g.center.y + g.toStreet.y * back + t.y * side * 18,
  }));
}

export interface AimedShot {
  heading: number;
  pitch: number;
  fov: number;
  file: string;
  description: string;
  key: boolean;
}

/** Aimed close-ups from one panorama (0 = in front, 1 = front left, 2 = front right) at `pano` meters. */
export function closeupShots(report: Pick<PropertyReport, 'footprint' | 'street'>, index: number, pano: Vec2): AimedShot[] {
  const g = frontGeometry(report);
  if (!g) return [];
  const d = Math.hypot(g.center.x - pano.x, g.center.y - pano.y);
  const heading = (v: Vec2) => bearingDeg(pano, v);
  const spanDeg = Math.abs(((heading(g.left) - heading(g.right) + 540) % 360) - 180);
  const where = index === 0 ? 'in front' : index === 1 ? 'front left' : 'front right';
  const mid = (a: Vec2, b: Vec2): Vec2 => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  const shots: Array<[number, number, number, string, string, boolean]> = [
    [heading(g.center), 4, Math.min(90, Math.max(30, spanDeg + 14)), 'front', 'the whole front of the house', index === 0],
    [heading(mid(g.center, g.left)), 3, 28, 'front-left', 'the left half of the front, close up', false],
    [heading(mid(g.center, g.right)), 3, 28, 'front-right', 'the right half of the front, close up', false],
    [heading(g.center), -Math.atan2(2.5, d) * DEG - 2, 42, 'beds', 'the foundation planting beds along the front', index === 0],
  ];
  if (index === 0) {
    shots.push([heading(g.center), -18, 75, 'yard', 'the front yard between the street and the house', false]);
  } else {
    // The side yard on this panorama's side, past the front corner.
    const t = { x: g.toStreet.y, y: -g.toStreet.x };
    const corner = index === 1 ? g.left : g.right;
    const sign = index === 1 ? 1 : -1;
    const past = { x: corner.x - g.toStreet.x * 8 + sign * t.x * 4, y: corner.y - g.toStreet.y * 8 + sign * t.y * 4 };
    const side = index === 1 ? 'left' : 'right';
    shots.push([heading(past), -3, 45, `${side}-side`, `the ${side} side yard (as seen from the street)`, false]);
  }
  return shots.map(([h, pitch, fov, name, what, key]) => ({
    heading: h,
    pitch,
    fov,
    file: `street-level/closeups/pano${index + 1}_${name}.jpg`,
    description: `Close-up from the street ${where} of the house (${d.toFixed(0)} m away): ${what}`,
    key,
  }));
}

// MARK: House numbers

/** The bearing range (unwrapped around its center) a building outline spans from a panorama, and its distance. */
export function angularSpan(pano: Vec2, outline: Vec2[]): { center: number; width: number; distance: number } {
  const c = { x: outline.reduce((s, p) => s + p.x, 0) / outline.length, y: outline.reduce((s, p) => s + p.y, 0) / outline.length };
  const toCenter = bearingDeg(pano, c);
  let lo = 0;
  let hi = 0;
  for (const v of outline) {
    let d = bearingDeg(pano, v) - toCenter;
    if (d > 180) d -= 360;
    if (d < -180) d += 360;
    lo = Math.min(lo, d);
    hi = Math.max(hi, d);
  }
  return { center: toCenter + (lo + hi) / 2, width: hi - lo, distance: Math.hypot(c.x - pano.x, c.y - pano.y) };
}

/**
 * Narrow shots at door height across the street side of a building, for reading its house number:
 * numbers are a few inches tall, so only a field of view under about 10° makes them readable.
 * `which` names the files: "target", "neighbor1"…
 */
export function houseNumberShots(pano: Vec2, outline: Vec2[], which: string, what: string): AimedShot[] {
  const span = angularSpan(pano, outline);
  const fov = Math.min(12, Math.max(6, (8 * 30) / Math.max(span.distance, 10)));
  const step = fov * 0.85;
  const n = Math.min(7, Math.max(1, Math.ceil((span.width + 2) / step)));
  const start = span.center - ((n - 1) * step) / 2;
  return Array.from({ length: n }, (_, i) => ({
    heading: start + i * step,
    pitch: 0,
    fov,
    file: `street-level/numbers/${which}_${i + 1}.jpg`,
    description: `Narrow shot across the front of ${what}, for reading the house number`,
    key: false,
  }));
}

// MARK: Tree photos

/** Lidar trees on the lot (or within 30 m when the lot is unknown), in ID order. */
export function lotTrees(report: Pick<PropertyReport, 'lidar'>): LidarTree[] {
  return (report.lidar?.trees ?? []).filter((t) => t.onLot ?? Math.hypot(t.x, t.y) < 30);
}

/** The trees worth photographing: on the lot, at least 3 m tall, with an ID, biggest first. */
export function treePhotoCandidates(report: Pick<PropertyReport, 'lidar'>): LidarTree[] {
  return lotTrees(report)
    .filter((t) => t.heightM >= 3 && t.id)
    .sort((a, b) => b.heightM - a.heightM);
}

/** The buildings a panorama can't see through: the neighbors and the house. */
export function obstacles(report: Pick<PropertyReport, 'neighbors' | 'footprint'>): Vec2[][] {
  const out = (report.neighbors ?? []).map((n) => n.outline.map(([x, y]) => ({ x, y })));
  if (report.footprint) out.push(report.footprint.map(([x, y]) => ({ x, y })));
  return out;
}

/**
 * The two shots of a tree from a panorama at `pano`: the whole tree, then its crown. Undefined when the
 * panorama is too close, too far, or a building is in the way.
 */
export function treeShots(
  report: Pick<PropertyReport, 'neighbors' | 'footprint' | 'street'>,
  t: LidarTree,
  pano: Vec2,
  where: string,
): { distance: number; whole: AimedShot; crown: AimedShot } | undefined {
  const id = t.id;
  if (!id) return undefined;
  const tp = { x: t.x, y: t.y };
  const d = Math.hypot(t.x - pano.x, t.y - pano.y);
  if (d <= 3 || d >= 60 || obstacles(report).some((o) => blocked(pano, tp, o))) return undefined;
  const heading = bearingDeg(pano, tp);
  const top = Math.atan2(t.heightM - 2.5, d) * DEG;
  const bottom = Math.atan2(-2.5, d) * DEG;
  const across = 2 * Math.atan2(t.crownRadiusM, d) * DEG;
  const fov = Math.min(110, Math.max(25, Math.max(top - bottom, across) * 1.2 + 4));
  const pitch = Math.min(40, Math.max(-10, (top + bottom) / 2));
  const crownZ = t.heightM * 0.65;
  return {
    distance: d,
    whole: {
      heading,
      pitch,
      fov,
      file: `street-level/trees/${id}_whole.jpg`,
      description: `${id}: the whole tree (${t.heightM.toFixed(0)} m tall, ${(t.crownRadiusM * 2).toFixed(0)} m crown, ${where}), from the street ${d.toFixed(0)} m away, for naming the species`,
      key: false,
    },
    crown: {
      heading,
      pitch: Math.min(45, Math.atan2(crownZ - 2.5, d) * DEG),
      fov: Math.min(35, Math.max(12, 2 * Math.atan2(t.crownRadiusM * 0.7, d) * DEG)),
      file: `street-level/trees/${id}_crown.jpg`,
      description: `${id}: closer view of the crown, for leaves, needles, flowers or fruit`,
      key: false,
    },
  };
}

/** Where to draw a tree's marker in its photo (pixels from the top left of a `sizePx` image): a bracket from the ground to the top beside the trunk. */
export function treeMarker(cam: StreetCamera, t: LidarTree): { x: number; top: number; bottom: number } | undefined {
  const top = projectPoint(cam, t.x, t.y, t.heightM);
  const base = projectPoint(cam, t.x, t.y, 0);
  if (!top || !base) return undefined;
  const dist = Math.max(1, Math.hypot(t.x - cam.x, t.y - cam.y));
  const halfCrownPx = ((t.crownRadiusM / dist) * cam.sizePx) / (2 * Math.tan(cam.fovDeg / 2 / DEG));
  return { x: Math.min(cam.sizePx - 8, top.x + Math.max(14, halfCrownPx * 1.05)), top: top.y, bottom: base.y };
}

// MARK: Wall rulers

/** Close-ups that get a ruled copy: the whole front and its halves. */
export function isRulerSource(im: CapturedImage): boolean {
  return im.file.includes('/closeups/') && ['_front.jpg', '_front-left.jpg', '_front-right.jpg'].some((s) => im.file.endsWith(s));
}

export interface WallRuler {
  wall: CaptureWall;
  /** Ground and eave lines sampled every 25 cm; undefined where a sample is behind the camera. */
  ground: Array<{ x: number; y: number } | undefined>;
  top: Array<{ x: number; y: number } | undefined>;
  corners: Array<[{ x: number; y: number }, { x: number; y: number }]>;
  /** A tick every meter from the start corner; `label` on the ones far enough apart to read. */
  ticks: Array<{ at: { x: number; y: number }; to: { x: number; y: number }; label?: string }>;
  /** Where "E0 start" goes. */
  startLabel?: { x: number; y: number };
}

/** The walls a camera faces (at least 1.5 m long), with their rulers in image pixels; walls entirely off the image are left out. */
export function wallRulers(walls: CaptureWall[], eave: number, cam: StreetCamera): WallRuler[] {
  const size = cam.sizePx;
  const onImage = (p?: { x: number; y: number }) => !!p && p.x > -20 && p.x < size + 20 && p.y > -20 && p.y < size + 20;
  const along = (w: CaptureWall, m: number): Vec2 => {
    const t = m / w.length;
    return { x: w.start.x + (w.end.x - w.start.x) * t, y: w.start.y + (w.end.y - w.start.y) * t };
  };
  const pt = (v: Vec2, z: number) => projectPoint(cam, v.x, v.y, z);
  const out: WallRuler[] = [];
  for (const w of walls) {
    const mid = { x: (w.start.x + w.end.x) / 2, y: (w.start.y + w.end.y) / 2 };
    const n = { x: (w.end.y - w.start.y) / w.length, y: -(w.end.x - w.start.x) / w.length };
    if (w.length < 1.5 || n.x * (cam.x - mid.x) + n.y * (cam.y - mid.y) <= 0.5) continue;
    const steps = Math.max(2, Math.floor(w.length / 0.25));
    const sample = (z: number) => Array.from({ length: steps + 1 }, (_, i) => pt(along(w, (w.length * i) / steps), z));
    const ground = sample(0);
    const top = sample(eave);
    if (!ground.some(onImage) && !top.some(onImage)) continue;
    const corners: WallRuler['corners'] = [];
    for (const v of [w.start, w.end]) {
      const a = pt(v, 0);
      const b = pt(v, eave);
      if (a && b) corners.push([a, b]);
    }
    let spacing = 0;
    for (let i = 0; i < steps; i++) {
      const a = ground[i];
      const b = ground[i + 1];
      if (a && b) spacing = Math.max(spacing, (Math.hypot(b.x - a.x, b.y - a.y) * steps) / w.length);
    }
    const every = spacing > 22 ? 1 : spacing > 11 ? 2 : 5;
    const ticks: WallRuler['ticks'] = [];
    for (let m = 0; m <= w.length + 0.01; m++) {
      const v = along(w, m);
      const a = pt(v, 0);
      const b = pt(v, 0.45);
      if (a && b && onImage(a)) ticks.push({ at: a, to: b, label: m % every === 0 && m > 0 ? String(m) : undefined });
    }
    const s = pt(w.start, eave + 0.3);
    out.push({ wall: w, ground, top, corners, ticks, startLabel: onImage(s) ? s : undefined });
  }
  return out;
}

// MARK: Zone boards

/** A part of the yard, as an axis-aligned box in the report's meters (x east, y north). */
export interface YardZone {
  /** front, left, right or back (left and right as seen from the street). */
  key: 'front' | 'left' | 'right' | 'back';
  title: string;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  /** Compass direction from the house toward the zone. */
  bearingDeg: number;
  file: string;
}

/**
 * The yard split into front, sides and back around the house, out to the lot lines (or a typical
 * suburban lot when the lot is unknown), each with a 2 m margin.
 */
export function yardZones(report: Pick<PropertyReport, 'footprint' | 'street' | 'parcelOutline'>): YardZone[] {
  const fp = report.footprint;
  if (!fp || fp.length < 3) return [];
  const b = (report.street?.bearingDeg ?? 180) / DEG;
  const s = { x: Math.sin(b), y: Math.cos(b) };
  const t = { x: s.y, y: -s.x };
  const ps = (p: [number, number]) => p[0] * s.x + p[1] * s.y;
  const pt = (p: [number, number]) => p[0] * t.x + p[1] * t.y;
  const hs = fp.map(ps);
  const ht = fp.map(pt);
  const houseS: [number, number] = [Math.min(...hs), Math.max(...hs)];
  const houseT: [number, number] = [Math.min(...ht), Math.max(...ht)];
  let lotS: [number, number] = [houseS[0] - 20, houseS[1] + 15];
  let lotT: [number, number] = [houseT[0] - 8, houseT[1] + 8];
  const lot = report.parcelOutline;
  if (lot && lot.length > 2) {
    // The lot, but no more than 40 m past the house: long rural lots would shrink everything else.
    const ls = lot.map(ps);
    const lt = lot.map(pt);
    lotS = [Math.max(houseS[0] - 40, Math.min(houseS[0] - 1, Math.min(...ls))), Math.min(houseS[1] + 40, Math.max(houseS[1] + 1, Math.max(...ls)))];
    lotT = [Math.max(houseT[0] - 40, Math.min(houseT[0] - 1, Math.min(...lt))), Math.min(houseT[1] + 40, Math.max(houseT[1] + 1, Math.max(...lt)))];
  }
  const specs: Array<[YardZone['key'], string, [number, number], [number, number], Vec2]> = [
    ['front', 'Front yard', [houseS[1], lotS[1]], lotT, s],
    ['left', 'Left side yard (as seen from the street)', houseS, [houseT[1], lotT[1]], t],
    ['right', 'Right side yard (as seen from the street)', houseS, [lotT[0], houseT[0]], { x: -t.x, y: -t.y }],
    ['back', 'Back yard', [lotS[0], houseS[0]], lotT, { x: -s.x, y: -s.y }],
  ];
  const zones: YardZone[] = [];
  for (const [key, title, sr, tr, dir] of specs) {
    if (sr[1] - sr[0] < 1.5 || tr[1] - tr[0] < 1.5) continue;
    const corners = [
      [sr[0], tr[0]],
      [sr[0], tr[1]],
      [sr[1], tr[0]],
      [sr[1], tr[1]],
    ].map(([u, v]) => ({ x: s.x * u + t.x * v, y: s.y * u + t.y * v }));
    zones.push({
      key,
      title,
      minX: Math.min(...corners.map((c) => c.x)) - 2,
      minY: Math.min(...corners.map((c) => c.y)) - 2,
      maxX: Math.max(...corners.map((c) => c.x)) + 2,
      maxY: Math.max(...corners.map((c) => c.y)) + 2,
      bearingDeg: bearingDeg({ x: 0, y: 0 }, dir),
      file: `boards/zone_${key}.jpg`,
    });
  }
  return zones;
}

/** The street close-up that shows the zone, then the 3D views that look at it most squarely from that side: two images in all. */
export function boardPhotos(report: Pick<PropertyReport, 'images'>, zone: YardZone): CapturedImage[] {
  const out: CapturedImage[] = [];
  const closeup = ({ front: '_yard.jpg', left: '_left-side.jpg', right: '_right-side.jpg' } as Record<string, string>)[zone.key];
  const street = closeup && report.images.find((im) => im.file.includes('/closeups/') && im.file.endsWith(closeup));
  if (street) out.push(street);
  const off = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180);
  const orbits = report.images
    .filter((im) => im.kind === 'orbit' && im.camera && Math.hypot(im.camera[0], im.camera[1]) > 1)
    .map((im) => {
      const c = im.camera!;
      // Facing the zone squarely, looking down about 40°, from the nearer rings.
      const side = off(bearingDeg({ x: 0, y: 0 }, { x: c[0], y: c[1] }), zone.bearingDeg);
      const tilt = Math.abs((im.lookDownDeg ?? 40) - 40);
      return { im, score: side + tilt * 0.5 + (im.distanceM ?? 0) / 40 };
    })
    .sort((a, b) => a.score - b.score);
  for (const { im } of orbits) if (out.length < 2) out.push(im);
  return out;
}

export { captureWalls };
