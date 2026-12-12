// The plan for Property Capture's Google 3D views (Photorealistic 3D Tiles), kept free of three.js so
// it can be unit tested. Landscape Logics for Mac orbits Apple's Flyover around the building from far out,
// because MapKit won't bring its camera close; Google's tiles have no such limit, so these views are
// framed on the lot and taken landscape first: the neighborhood and its trees, then the yard from
// above (beds and plantings over the roofline), then the yard from a low angle, and the house last.

import type { CoverageLevel } from './propertyCapture';

export type Orbit3DRing = 'landscape' | 'yard' | 'yard-low' | 'house';

export interface Orbit3DShot {
  ring: Orbit3DRing;
  /** Compass heading the camera faces, degrees clockwise from north. */
  headingDeg: number;
  /** Degrees below the horizon the camera looks (90 is straight down). */
  lookDownDeg: number;
  /** Multiple of the base distance. */
  distance: number;
}

const RINGS: Record<CoverageLevel, Array<{ ring: Orbit3DRing; lookDownDeg: number; count: number; distance: number }>> = {
  quick: [
    { ring: 'landscape', lookDownDeg: 45, count: 4, distance: 1.7 },
    { ring: 'yard', lookDownDeg: 60, count: 8, distance: 1 },
    { ring: 'house', lookDownDeg: 25, count: 4, distance: 0.75 },
  ],
  standard: [
    { ring: 'landscape', lookDownDeg: 45, count: 4, distance: 1.7 },
    { ring: 'yard', lookDownDeg: 60, count: 8, distance: 1 },
    { ring: 'yard-low', lookDownDeg: 35, count: 8, distance: 1 },
    { ring: 'house', lookDownDeg: 22, count: 8, distance: 0.75 },
  ],
  detailed: [
    { ring: 'landscape', lookDownDeg: 45, count: 8, distance: 1.7 },
    { ring: 'yard', lookDownDeg: 60, count: 12, distance: 1 },
    { ring: 'yard-low', lookDownDeg: 35, count: 12, distance: 1 },
    { ring: 'house', lookDownDeg: 22, count: 12, distance: 0.75 },
  ],
};

/** The views to take, in the order they are taken and listed: landscape, yard, then house. */
export function orbit3DPlan(c: CoverageLevel): Orbit3DShot[] {
  return RINGS[c].flatMap((r) =>
    Array.from({ length: r.count }, (_, i) => ({ ring: r.ring, headingDeg: (i * 360) / r.count, lookDownDeg: r.lookDownDeg, distance: r.distance })),
  );
}

/** Vertical field of view of the 3D views, degrees. */
export const ORBIT3D_FOV = 45;
export const ORBIT3D_SIZE = { width: 1024, height: 768 };

/** Where to aim (the lot's center, or the house when there is no lot line) and how far the camera
 *  sits so the lot fills the frame, in meters from the house center (x east, y north). */
export function orbit3DFraming(r: {
  footprint?: [number, number][];
  parcelOutline?: [number, number][];
}): { target: [number, number]; baseDistance: number } {
  const lot = r.parcelOutline && r.parcelOutline.length > 2 ? r.parcelOutline : undefined;
  const pts = lot ?? (r.footprint && r.footprint.length > 2 ? r.footprint : undefined);
  if (!pts) return { target: [0, 0], baseDistance: 60 };
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  // A huge parcel (farm, subdivision remainder) would push the camera out of sight of the house: aim
  // between the house and the lot's center and cap the radius.
  let tx = (Math.min(...xs) + Math.max(...xs)) / 2, ty = (Math.min(...ys) + Math.max(...ys)) / 2;
  if (Math.hypot(tx, ty) > 25) {
    const k = 25 / Math.hypot(tx, ty);
    tx *= k;
    ty *= k;
  }
  // The yard around the house: half the lot's diagonal, or room around the house when there is no lot.
  const half = Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) / 2;
  const radius = lot ? half : half + 15;
  const fit = radius / Math.tan(((ORBIT3D_FOV / 2) * Math.PI) / 180);
  return { target: [round1(tx), round1(ty)], baseDistance: Math.round(Math.min(140, Math.max(40, fit * 1.05))) };
}

/** Camera position for a shot, in meters from the house center (x east, y north, z above the ground at the target). */
export function orbit3DCamera(shot: Orbit3DShot, target: [number, number], baseDistance: number): [number, number, number] {
  const d = baseDistance * shot.distance;
  const h = (shot.headingDeg * Math.PI) / 180, p = (shot.lookDownDeg * Math.PI) / 180;
  const horiz = d * Math.cos(p);
  return [round1(target[0] - Math.sin(h) * horiz), round1(target[1] - Math.cos(h) * horiz), round1(d * Math.sin(p))];
}

export function orbit3DFileName(shot: Orbit3DShot, baseDistance: number): string {
  const pad = (n: number, w: number) => String(Math.round(n)).padStart(w, '0');
  return `3d-orbit/orbit_${shot.ring}_d${pad(baseDistance * shot.distance, 3)}_tilt${pad(shot.lookDownDeg, 2)}_h${pad(shot.headingDeg, 3)}.jpg`;
}

export function orbit3DDescription(shot: Orbit3DShot): string {
  const from = compassName(shot.headingDeg + 180);
  switch (shot.ring) {
    case 'landscape':
      return `Wide view of the lot, its trees and the neighbors, from the ${from}`;
    case 'yard':
      return `The yard from above, from the ${from}: beds, lawn and plantings`;
    case 'yard-low':
      return `The yard at a low angle, from the ${from}: plant masses, heights and edges`;
    default:
      return `The house and its foundation plantings, from the ${from}`;
  }
}

function compassName(deg: number): string {
  const names = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'];
  return names[Math.round((((deg % 360) + 360) % 360) / 45) % 8];
}

/** The views worth attaching: the yard from above at the four compass points. */
export function isKeyOrbit3D(shot: Orbit3DShot): boolean {
  return shot.ring === 'yard' && Math.round(shot.headingDeg) % 90 === 0;
}

/** Sorts glTF copyright strings ("Google;Airbus;…") the way Google asks: each source once, most used first. */
export function google3DAttribution(copyrights: string[]): string {
  const counts = new Map<string, number>();
  for (const c of copyrights) {
    for (const part of c.split(';')) {
      const s = part.trim();
      if (s) counts.set(s, (counts.get(s) ?? 0) + 1);
    }
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([s]) => s).join('; ');
}

function round1(v: number) {
  return Math.round(v * 10) / 10 + 0;
}
