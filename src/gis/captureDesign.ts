// Turns a Property Capture into a Groundwork design, the Windows port of Groundwork Native's
// CaptureImport: the house from its outline, neighboring buildings, the aerial photo and terrain,
// and a saved view matching each Street View photo. It is written into the capture folder as
// "<address>.gwnative" (the same JSON as .groundwork.json, readable by the Mac and Windows apps).

import type { HouseObj, Opening, Project, SavedCamera } from '../model/types';
import { newHouse, newOpening, newProject } from '../model/defaults';
import { ensureCCWPath, pathCentroid } from '../geom/path';
import { decodeF32, sampleSiteGrid } from '../terrain/terrain';
import { loadGis } from './gis';
import type { PropertyReport } from './propertyCapture';

/** The design file written into a capture folder: a Groundwork Native design (.gwnative, JSON inside). */
export const DESIGN_EXTENSION = 'gwnative';
/** Capture folders are named "<address>.groundwork", like Groundwork Native's. */
export const CAPTURE_FOLDER_SUFFIX = '.groundwork';

/** Folder-safe name for an address (Groundwork Native's PropertyCapture.folderName, plus the characters
 *  Windows does not allow in file names). Must match sanitize_folder_name in src-tauri/src/lib.rs. */
export function captureFolderName(address: string): string {
  let s = address.replace(/[<>:"/\\|?*\r\n]/g, '-');
  // eslint-disable-next-line no-control-regex
  s = s.replace(/[\u0000-\u001f]/g, '');
  s = s.split(/\s+/).filter(Boolean).join(' ');
  s = s.replace(/^[ ,.]+|[ ,.]+$/g, '');
  if (s.length > 120) s = s.slice(0, 120).replace(/[ ,.]+$/g, '');
  return s || 'Property';
}

export function designFileName(address: string): string {
  return `${captureFolderName(address)}.${DESIGN_EXTENSION}`;
}

const isUS = (r: PropertyReport) => /united states|\busa\b/i.test(r.resolvedAddress);

/** Eave height above the floor from the floor count (OpenStreetMap), else two storeys. */
function wallHeight(r: PropertyReport): number {
  const levels = Number(r.buildingTags['building:levels']);
  const stories = Number.isFinite(levels) && levels > 0 ? levels : 2;
  return stories * 2.75;
}

/** Roof style from OpenStreetMap's roof:shape tag (hip when unknown, as on the Mac). */
function roofGuess(r: PropertyReport): HouseObj['roof']['style'] {
  switch (r.buildingTags['roof:shape']) {
    case 'gabled':
    case 'saltbox':
    case 'gambrel':
      return 'gable';
    case 'flat':
      return 'flat';
    case 'skillion':
    case 'lean_to':
      return 'shed';
    default:
      return 'hip';
  }
}

function hexColor(raw?: string): string | undefined {
  return raw && /^#[0-9a-fA-F]{6}$/.test(raw) ? raw : undefined;
}

/** Materials from the building tags plus windows on every wall and a door on the street side
 *  (Groundwork Native's CaptureFacade.detailFacade). */
function detailFacade(house: HouseObj, r: PropertyReport) {
  const tags = r.buildingTags;
  const walls: Record<string, string> = {
    brick: 'brick-wall-red', stone: 'stacked-stone-gray', wood: 'siding-lap-cedar',
    concrete: 'concrete-smooth', plaster: 'stucco-white', vinyl: 'siding-lap-white',
  };
  const roofs: Record<string, string> = {
    tiles: 'roof-tile-terracotta', metal: 'roof-metal-gray', slate: 'roof-shingle-slate',
    asphalt: 'roof-shingle-charcoal', shingles: 'roof-shingle-charcoal',
  };
  const recordedWall = tags['building:material']?.toLowerCase();
  if (recordedWall) {
    const key = Object.keys(walls).sort().find((k) => recordedWall.includes(k));
    if (key) house.wall = { id: walls[key] };
  }
  const roofMat = tags['roof:material'] && roofs[tags['roof:material']];
  if (roofMat) house.roofMat = { id: roofMat };
  const wallTint = hexColor(tags['building:colour']);
  if (wallTint) house.wall = { ...house.wall, tint: wallTint };
  const roofTint = hexColor(tags['roof:colour']);
  if (roofTint) house.roofMat = { ...house.roofMat, tint: roofTint };
  house.facadeDetail = true;

  const ring = house.points;
  if (ring.length < 3 || house.wallHeight < 2.2 || tags.building === 'garage' || tags.building === 'shed') return;
  const levels = Number(tags['building:levels']);
  const count = Number.isFinite(levels) && levels > 0 ? levels : house.wallHeight / 2.75;
  const stories = Math.max(1, Math.min(6, Math.floor(count), Math.floor(house.wallHeight / 2.2)));
  const levelHeight = house.wallHeight / stories;

  let entrance: number | undefined;
  if (r.street) {
    const a0 = (r.street.bearingDeg * Math.PI) / 180;
    const dir = { x: Math.sin(a0), y: Math.cos(a0) };
    const mid = pathCentroid(ring, true);
    const dist = Math.max(12, r.street.distanceM ?? 12);
    const street = { x: dir.x * dist, y: dir.y * dist };
    let best = Infinity;
    ring.forEach((a, edge) => {
      const b = ring[(edge + 1) % ring.length];
      const dx = b.x - a.x, dy = b.y - a.y, length = Math.hypot(dx, dy);
      if (length <= 2) return;
      const facing = (dy * dir.x - dx * dir.y) / length;
      if (facing <= 0.45) return;
      const p = { x: (a.x + b.x) / 2 - mid.x, y: (a.y + b.y) / 2 - mid.y };
      const score = Math.hypot(p.x - street.x, p.y - street.y) + (1 - facing) * 6 - Math.min(12, length) * 0.22;
      if (score < best) {
        best = score;
        entrance = edge;
      }
    });
  }

  ring.forEach((a, edge) => {
    const b = ring[(edge + 1) % ring.length];
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    if (length < 2.2) return;
    const bays = Math.max(1, Math.min(12, Math.round(length / 3)));
    for (let story = 0; story < stories; story++) {
      for (let bay = 0; bay < bays; bay++) {
        const offset = (length * (bay + 0.5)) / bays;
        const isEntrance = edge === entrance && story === 0 && bay === Math.floor(bays / 2);
        const o: Opening = newOpening(isEntrance ? 'door' : 'window', edge, offset);
        o.recess = 0.13;
        if (!isEntrance) {
          o.width = Math.min(1.42, (length / bays) * 0.45);
          o.height = Math.min(1.45, levelHeight - 1.03);
          o.sill = story * levelHeight + 0.86;
          o.grid = [2, 2];
        }
        house.openings.push(o);
      }
    }
  });
}

const r3 = (v: number) => Math.round(v * 1000) / 1000;

/** A saved view for each Street View photo, from its camera, heading, pitch and field of view. */
function photoViews(r: PropertyReport): SavedCamera[] {
  const shots = r.images.filter((im) => im.source === 'Google Street View' && im.camera && im.headingDeg !== undefined && !im.file.includes('/numbers/'));
  const chosen = [...shots.filter((im) => im.file.includes('/closeups/')), ...shots.filter((im) => !im.file.includes('/closeups/'))].slice(0, 24);
  return chosen.map((im, i) => {
    const c = im.camera!;
    const h = (im.headingDeg! * Math.PI) / 180;
    const pitch = (-(im.lookDownDeg ?? 0) * Math.PI) / 180;
    const eye: [number, number, number] = [c[0], c.length > 2 ? c[2] : 2.5, -c[1]];
    const dir = [Math.sin(h) * Math.cos(pitch), Math.sin(pitch), -Math.cos(h) * Math.cos(pitch)];
    const target = eye.map((v, k) => r3(v + dir[k] * 20)) as [number, number, number];
    const name = (im.file.split('/').pop() ?? im.file).replace('.jpg', '');
    return { id: `capture-${i + 1}`, name: `Photo: ${name}`, position: eye.map(r3) as [number, number, number], target, fov: im.fovDeg ?? 60 };
  });
}

/** An overview from the street side of the house, 25 degrees off its front. */
function propertyView(r: PropertyReport): SavedCamera | null {
  const fp = r.footprint;
  if (!fp || fp.length < 3) return null;
  const xs = fp.map((p) => p[0]), ys = fp.map((p) => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const length = Math.max(x1 - x0, y1 - y0);
  if (length <= 1) return null;
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  const angle = (((r.street?.bearingDeg ?? 185) - 25) * Math.PI) / 180;
  const distance = Math.max(10, length * 1.72);
  const x = cx + Math.sin(angle) * distance, y = cy + Math.cos(angle) * distance;
  return {
    id: 'property-approach',
    name: 'Property Approach',
    position: [r3(x), r3(Math.max(2.5, length * 0.2)), r3(-y)],
    target: [r3(cx), r3(Math.max(1.4, wallHeight(r) * 0.48)), r3(-cy)],
    fov: 50,
  };
}

/** Builds the design. The site is centered on the building, the report's origin. */
export function projectFromReport(r: PropertyReport): Project {
  const p = newProject(r.address);
  p.units = isUS(r) ? 'imperial' : 'metric';
  p.env.time = 15.5;
  p.env.sky = 'partly-cloudy';
  p.env.fog = 0.05;
  if (r.neighbors?.length) p.env.surroundings = 'meadow';

  let ext = 20;
  for (const pt of r.footprint ?? []) ext = Math.max(ext, Math.abs(pt[0]), Math.abs(pt[1]));
  const side = Math.min(160, Math.max(50, ext * 2 + 16));
  p.site = { ...p.site, x: -side / 2, y: -side / 2, width: side, depth: side, lat: r.lat, lon: r.lon, address: r.resolvedAddress };
  p.info.address = r.resolvedAddress;
  p.terrain.slope.points = [{ d: -side / 2, h: 0 }, { d: side / 2, h: 0 }];
  const inside = (x: number, y: number) => Math.abs(x) < side / 2 - 0.5 && Math.abs(y) < side / 2 - 0.5;

  if (r.footprint && r.footprint.length > 2) {
    const h = newHouse(ensureCCWPath(r.footprint.map(([x, y]) => ({ x, y }))));
    h.name = 'House (from the capture)';
    h.wallHeight = wallHeight(r);
    h.floorHeight = 0.3;
    h.roof.style = roofGuess(r);
    detailFacade(h, r);
    p.objects.push(h);
  }
  for (const n of r.neighbors ?? []) {
    if (n.outline.length < 3 || !n.outline.every(([x, y]) => inside(x, y))) continue;
    const h = newHouse(ensureCCWPath(n.outline.map(([x, y]) => ({ x, y }))));
    h.name = n.address ?? 'Neighbor';
    h.wallHeight = n.heightM ? n.heightM * 0.6 : 5.5;
    h.floorHeight = 0.3;
    h.roof.style = 'hip';
    h.roof.pitch = 6 / 12;
    p.objects.push(h);
  }

  const views = photoViews(r);
  const overview = propertyView(r);
  if (overview) {
    views.push(overview);
    p.initialCameraID = 'property-approach';
  }
  p.cameras = views;
  return p;
}

/** Puts the design on its terrain: each house's floor sits a little above the highest ground along its
 *  walls (Groundwork measures a house's floor from the ground at its center), and each saved view
 *  stands at camera height above the ground. */
function settle(p: Project) {
  const g = p.terrain.gis;
  if (!g) return;
  const data = decodeF32(g.data);
  const at = (x: number, y: number) => sampleSiteGrid(p.site, g, data, x, y);
  for (const o of p.objects) {
    if (o.type !== 'house' || o.points.length < 3) continue;
    const c = pathCentroid(o.points, true);
    let high = -Infinity;
    o.points.forEach((a, k) => {
      const b = o.points[(k + 1) % o.points.length];
      for (let t = 0; t < 1; t += 0.25) high = Math.max(high, at(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t));
    });
    if (Number.isFinite(high)) o.floorHeight = Math.max(0.15, high + 0.3 - at(c.x, c.y));
  }
  p.cameras = p.cameras.map((cam) => {
    const ground = at(cam.position[0], -cam.position[2]);
    return {
      ...cam,
      position: [cam.position[0], r3(cam.position[1] + ground), cam.position[2]],
      target: [cam.target[0], r3(cam.target[1] + ground), cam.target[2]],
    };
  });
}

/** Builds the design, adds the aerial photo and terrain, and returns it with its file name. */
export async function buildCaptureDesign(r: PropertyReport, progress: (s: string) => void = () => {}): Promise<{ project: Project; fileName: string }> {
  const p = projectFromReport(r);
  const geo = { lat: r.lat, lon: r.lon, label: r.resolvedAddress };
  try {
    const gis = await loadGis(p, geo, { imagery: true, source: 'esri', terrain: true, buildings: false }, progress);
    if (gis.site) p.site = gis.site;
    if (gis.background) p.background = { ...gis.background, show3d: false };   // kept for tracing in plan
    if (gis.terrain) p.terrain = gis.terrain;
  } catch (e) {
    progress('Aerial or terrain unavailable for the design: ' + (e as Error).message);
  }
  settle(p);
  return { project: p, fileName: designFileName(r.address) };
}
