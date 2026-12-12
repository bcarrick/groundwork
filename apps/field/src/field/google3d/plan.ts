// What Landscape Logics Field's 3D views are and how they're described, shared by the Google 3D views page
// (page.ts) and its tests. Kept free of three.js. The phones take the "quick" plan by default: 16 views,
// landscape first (wide views of the lot and its trees), then the yard from above, then the house.

import { isKeyOrbit3D, ORBIT3D_FOV, orbit3DFileName, orbit3DFraming, orbit3DPlan, type Orbit3DRing, type Orbit3DShot } from '@landscapelogics/studio/gis/orbit3d';

export interface View3DRequest {
  apiKey: string;
  /** The visit's origin: the house center, as in the exported metadata.json. */
  lat: number;
  lon: number;
  /** House outline and lot line in meters from the origin, x east and y north. */
  footprint?: [number, number][];
  parcelOutline?: [number, number][];
  coverage?: 'quick' | 'standard';
  /** Tile detail (lower is sharper) and tile cache size; the defaults suit phones. */
  errorTarget?: number;
  maxCacheMB?: number;
}

export interface View3DInfo {
  file: string;
  source: string;
  ring: Orbit3DRing;
  description: string;
  headingDeg: number;
  lookDownDeg: number;
  fovDeg: number;
  key: boolean;
}

export type View3DMessage =
  | { type: 'ready' }
  | { type: 'status'; message: string }
  | (View3DInfo & { type: 'shot'; index: number; total: number; distanceM: number; camera: [number, number, number]; attribution: string; jpegBase64: string })
  | { type: 'done'; saved: number; error?: string; cancelled?: boolean; notes: string[]; sources: string[] };

export const GOOGLE_3D_SOURCE = 'Google Photorealistic 3D Tiles';

export function planGoogle3D(req: Pick<View3DRequest, 'footprint' | 'parcelOutline' | 'coverage'>) {
  const { target, baseDistance } = orbit3DFraming({ footprint: req.footprint, parcelOutline: req.parcelOutline });
  return { target, baseDistance, shots: orbit3DPlan(req.coverage ?? 'quick') };
}

const COMPASS = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'];
const compass = (deg: number) => COMPASS[Math.round((((deg % 360) + 360) % 360) / 45) % 8];

export function describeView3D(shot: Orbit3DShot, baseDistance: number): View3DInfo {
  const from = compass(shot.headingDeg + 180);
  const description =
    shot.ring === 'landscape'
      ? `Wide view of the lot, its trees and the neighbors, from the ${from}`
      : shot.ring === 'yard'
        ? `The yard from above, from the ${from}: beds, lawn and plantings`
        : shot.ring === 'yard-low'
          ? `The yard at a low angle, from the ${from}: plant masses, heights and edges`
          : `The house and its foundation plantings, from the ${from}`;
  return {
    file: orbit3DFileName(shot, baseDistance),
    source: GOOGLE_3D_SOURCE,
    ring: shot.ring,
    description,
    headingDeg: shot.headingDeg,
    lookDownDeg: shot.lookDownDeg,
    fovDeg: ORBIT3D_FOV,
    key: isKeyOrbit3D(shot),
  };
}

/** The source line and notes the apps add to the visit's metadata.json and context.md. */
export function google3DNotes(target: [number, number], attribution: string, lowDetail: boolean) {
  const sources = [`3D views: ${GOOGLE_3D_SOURCE} (Map Tiles API, used with your API key; Google's terms apply)${attribution ? `. Data: ${attribution}` : ''}`];
  const notes = [
    `Google 3D views (3d-orbit/orbit_*.jpg) are Google's photogrammetry mesh, aimed at the ground ${target[0] || target[1] ? `at the lot's center (${target[0]}, ${target[1]})` : 'at the house'} and taken landscape first: wide views, the yard from above, then the house. Use them for where beds, lawn, hardscape and plant masses are and how tall they are; trees and shrubs look melted in the mesh, so name species from the field photos. Camera positions are meters from the house center, z above the ground at the aim point.`,
  ];
  if (lowDetail) notes.push('Some Google 3D views were saved before every detailed tile loaded, so they may look soft.');
  return { sources, notes };
}
