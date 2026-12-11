// Windows Property Capture Engine:
// Collects publicly available imagery, building footprints & addresses (Esri USA Structures with
// OpenStreetMap fallback), county tax parcels & assessor records (Monroe County, NY + ArcGIS Online),
// site features, 1 m USGS 3DEP bare-earth elevation (with Terrarium fallback), and USGS 3DEP LiDAR
// point clouds from The National Map into "<address>.groundwork" with `context.md`, `metadata.json`,
// labeled contact sheets, and a Groundwork design "<address>.gwnative".

import { queryOverpass } from './overpass';
import {
  createUniqueFolderNative,
  nativeFetchBytes,
  nativeFetchDataUrl,
  nativeFetchText,
  writeCaptureFileNative,
} from '@groundwork/platform';
import { isKeyOrbit3D, ORBIT3D_FOV, orbit3DFileName, orbit3DFraming, orbit3DPlan, type Orbit3DShot } from './orbit3d';
import { metersPerPixel, toLocal } from './gis';
import { buildCaptureDesign, CAPTURE_FOLDER_SUFFIX } from './captureDesign';
import { projectFileText } from '../app/interop';
import { closestOnSegment, polyArea, centroid } from '../geom/path';
import type { Project, Vec2 } from '../model/types';
import {
  fetchParcelAt,
  fetchUSAStructuresNear,
  ParsedAddress,
  USA_STRUCTURES_CREDIT,
  type BuildingRecord,
  type ParcelRecord,
} from './publicRecords';
import {
  chooseCaptureTarget,
  judgeAddressCheck,
  type AddressCheck,
} from './captureTarget';
import {
  analyzeLidar,
  assignPlantIDs,
  fetch3DEP,
  USGS_3DEP_TERRAIN_CREDIT,
  type LidarSummary,
} from './lidar';

export {
  ParsedAddress,
  USA_STRUCTURES_LAYER,
  USA_STRUCTURES_CREDIT,
  MONROE_COUNTY_PARCELS_URL,
  KNOWN_PARCEL_LAYERS,
  queryArcGIS,
  fetchUSAStructuresNear,
  fetchParcelAt,
  parcelRecordFromFeature,
  buildingRecordsFromFeatures,
  discoverCountyParcelLayers,
  type ArcGISFeature,
  type BuildingRecord,
  type ParcelRecord,
} from './publicRecords';

export {
  chooseCaptureTarget,
  judgeAddressCheck,
  houseNumberToken,
  probablyMisread,
  type AddressCheck,
  type AddressSighting,
  type AddressCheckVerdict,
  type TargetChoice,
} from './captureTarget';

export {
  fetch3DEP,
  floatTIFF,
  analyzeLidar,
  USGS_3DEP_EXPORT_URL,
  USGS_3DEP_TERRAIN_CREDIT,
  type LidarSummary,
  type LidarBuilding,
  type LidarRoofPlane,
  type LidarTree,
  type LidarShrub,
} from './lidar';

export type CoverageLevel = 'quick' | 'standard' | 'detailed';

export interface CaptureOptions {
  siteInfo: boolean;
  aerial: boolean;
  usgsAerial: boolean;
  osmMap: boolean;
  streetView: boolean;
  googleSatellite: boolean;
  /** Google Photorealistic 3D Tiles views around the property (Map Tiles API, uses the Google key). */
  google3d?: boolean;
  coverage: CoverageLevel;
  /** USGS 3DEP LiDAR point cloud from The National Map (US only; sets up Python on first use). */
  lidar?: boolean;
  /** Optional building point picked on the map; undefined to resolve from address/records. */
  targetLat?: number;
  targetLon?: number;
}

export interface AddressMatch {
  id: string;
  lat: number;
  lon: number;
  label: string;
  source: string;
}

export interface CapturedImage {
  file: string;
  source: string;
  kind: 'aerial' | 'map' | 'street' | 'orbit' | 'contact-sheet';
  description: string;
  headingDeg?: number;
  lookDownDeg?: number;
  distanceM?: number;
  camera?: [number, number, number];
  fovDeg?: number;
  key: boolean;
  date?: string;
  panoID?: string;
  panoLatLon?: [number, number];
  focalPx?: number;
  numbers?: string[];
}

export interface FootprintStats {
  areaM2: number;
  perimeterM: number;
  lengthM: number;
  widthM: number;
  longAxisBearingDeg: number;
  vertexCount: number;
}

export interface SiteFeature {
  kind: string;
  name?: string;
  distanceM: number;
  bearingDeg: number;
}

/** A building near the target, relative to its center (Groundwork Native's NearbyBuilding). */
export interface NearbyBuilding {
  address?: string;
  center: [number, number];
  outline: [number, number][];
  areaM2?: number;
  heightM?: number;
}

export interface SlopeInfo {
  rangeM: number;
  gradePercent: number;
  downhillBearingDeg?: number;
  sampledSizeM: number;
}

export interface PropertyReport {
  address: string;
  resolvedAddress: string;
  lat: number;
  lon: number;
  geocodedLat: number;
  geocodedLon: number;
  createdAt: string;
  footprint?: [number, number][];
  buildingTags: Record<string, string>;
  /** Set when every OpenStreetMap server failed (so a missing outline means "unknown", not "none"). */
  osmLookupError?: string;
  stats?: FootprintStats;
  nearbyBuildings: number;
  neighbors?: NearbyBuilding[];
  street?: SiteFeature;
  features: SiteFeature[];
  slope?: SlopeInfo;
  images: CapturedImage[];
  notes: string[];
  sources: string[];
  /** How the target building was chosen (USA Structures address match, map pick, or nearest outline). */
  targetMethod?: string;
  /** Addressed building record from FEMA/ORNL/USGS USA Structures when matched. */
  buildingRecord?: BuildingRecord;
  /** County tax parcel & assessor record (Monroe County, NY + ArcGIS Online). */
  parcel?: ParcelRecord;
  /** Lot outline in local meters (x east, y north from building center). */
  parcelOutline?: [number, number][];
  /** Verification of the typed house number against building record, parcel, and street photos. */
  addressCheck?: AddressCheck;
  /** USGS 3DEP LiDAR point-cloud measurements when captured. */
  lidar?: LidarSummary;
  /** Elevation source description ("USGS 3DEP lidar-derived bare earth, 1 m" or coarse fallback). */
  terrainSource?: string;
  /** The Groundwork design written into the capture folder ("<address>.gwnative"). */
  designFile?: string;
}

export interface CaptureEvent {
  done: number;
  total: number;
  message: string;
  previewDataUrl?: string;
  file?: string;
  /** Live status of the background USGS LiDAR analysis when running or completed. */
  background?: string;
}

const EARTH_R = 6378137.0;

export function bearingDeg(a: Vec2, b: Vec2): number {
  let d = (Math.atan2(b.x - a.x, b.y - a.y) * 180) / Math.PI;
  if (d < 0) d += 360;
  return d;
}

export function compass(deg: number): string {
  const names = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'];
  const d = ((deg % 360) + 360) % 360;
  return names[Math.floor((d + 22.5) / 45) % 8];
}

export function offsetLatLon(lat: number, lon: number, bearing: number, meters: number): { lat: number; lon: number } {
  const b = (bearing * Math.PI) / 180;
  return {
    lat: lat + ((meters * Math.cos(b)) / EARTH_R) * (180 / Math.PI),
    lon: lon + ((meters * Math.sin(b)) / (EARTH_R * Math.cos((lat * Math.PI) / 180))) * (180 / Math.PI),
  };
}

function lonLatToPixel(lon: number, lat: number, z: number): { x: number; y: number } {
  const n = 256 * Math.pow(2, z);
  const x = ((lon + 180) / 360) * n;
  const s = Math.sin((lat * Math.PI) / 180);
  const y = (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n;
  return { x, y };
}

export function ringPoints(c: CoverageLevel): Array<{ bearing: number; meters: number }> {
  const rings: Array<[number, number]> =
    c === 'quick' ? [[25, 4]] : c === 'standard' ? [[20, 8], [40, 4]] : [[15, 8], [30, 8], [50, 8]];
  const pts: Array<{ bearing: number; meters: number }> = [{ bearing: 0, meters: 0 }];
  for (const [meters, count] of rings) {
    for (let i = 0; i < count; i++) pts.push({ bearing: (i * 360) / count, meters });
  }
  return pts;
}

function streetViewPanoLimit(c: CoverageLevel): number {
  return c === 'quick' ? 3 : c === 'standard' ? 6 : 10;
}

export function computeFootprintStats(pts: Vec2[]): FootprintStats | undefined {
  if (pts.length < 3) return undefined;
  let perimeterM = 0;
  for (let i = 0; i < pts.length; i++) {
    const q = pts[(i + 1) % pts.length];
    perimeterM += Math.hypot(q.x - pts[i].x, q.y - pts[i].y);
  }
  let best: { area: number; a: number; b: number; dir: Vec2 } | null = null;
  for (let i = 0; i < pts.length; i++) {
    const q = pts[(i + 1) % pts.length];
    const len = Math.hypot(q.x - pts[i].x, q.y - pts[i].y);
    if (len < 1e-6) continue;
    const u = { x: (q.x - pts[i].x) / len, y: (q.y - pts[i].y) / len };
    const v = { x: -u.y, y: u.x };
    let minU = Infinity,
      maxU = -Infinity,
      minV = Infinity,
      maxV = -Infinity;
    for (const p of pts) {
      const pu = p.x * u.x + p.y * u.y;
      const pv = p.x * v.x + p.y * v.y;
      if (pu < minU) minU = pu;
      if (pu > maxU) maxU = pu;
      if (pv < minV) minV = pv;
      if (pv > maxV) maxV = pv;
    }
    const a = maxU - minU;
    const b = maxV - minV;
    if (!best || a * b < best.area - 1e-9) best = { area: a * b, a, b, dir: u };
  }
  if (!best) return undefined;
  const longDir = best.a >= best.b ? best.dir : { x: -best.dir.y, y: best.dir.x };
  let bearing = bearingDeg({ x: 0, y: 0 }, longDir) % 180;
  if (bearing < 0) bearing += 180;
  return {
    areaM2: Math.abs(polyArea(pts)),
    perimeterM,
    lengthM: Math.max(best.a, best.b),
    widthM: Math.min(best.a, best.b),
    longAxisBearingDeg: bearing,
    vertexCount: pts.length,
  };
}

export function fitSlope(grid: Float32Array, nx: number, ny: number, sizeM: number): SlopeInfo | undefined {
  if (nx < 2 || ny < 2 || grid.length !== nx * ny) return undefined;
  let mn = Infinity,
    mx = -Infinity;
  let sxz = 0,
    syz = 0,
    sxx = 0,
    syy = 0;
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const x = -sizeM / 2 + (sizeM * i) / (nx - 1);
      const y = -sizeM / 2 + (sizeM * j) / (ny - 1);
      const z = grid[j * nx + i];
      if (z < mn) mn = z;
      if (z > mx) mx = z;
      sxz += x * z;
      syz += y * z;
      sxx += x * x;
      syy += y * y;
    }
  }
  const a = sxz / (sxx || 1);
  const b = syz / (syy || 1);
  const grade = Math.hypot(a, b) * 100;
  return {
    rangeM: mx - mn,
    gradePercent: grade,
    downhillBearingDeg: grade < 0.5 ? undefined : bearingDeg({ x: 0, y: 0 }, { x: -a, y: -b }),
    sampledSizeM: sizeM,
  };
}

/**
 * Describes where a point (x east, y north in meters) sits relative to the house
 * (front yard, back yard, left/right side yard as seen from the street, or against the house).
 */
export function yardDescription(
  report: Pick<PropertyReport, 'footprint' | 'street'>,
  x: number,
  y: number,
): string {
  const d = Math.hypot(x, y);
  const dir = compass(bearingDeg({ x: 0, y: 0 }, { x, y }));
  const fp = report.footprint;
  if (!fp || fp.length <= 2) return `${d.toFixed(0)} m ${dir} of the house`;
  const b = ((report.street?.bearingDeg ?? 180) * Math.PI) / 180;
  const sx = Math.sin(b);
  const sy = Math.cos(b);
  const tx = sy;
  const ty = -sx;
  const ps = fp.map((p) => p[0] * sx + p[1] * sy);
  const pt = fp.map((p) => p[0] * tx + p[1] * ty);
  const along = x * sx + y * sy;
  const across = x * tx + y * ty;
  let zone: string;
  if (along > Math.max(...ps) + 0.5) zone = 'front yard';
  else if (along < Math.min(...ps) - 0.5) zone = 'back yard';
  else if (across > Math.max(...pt)) zone = 'left side yard';
  else if (across < Math.min(...pt)) zone = 'right side yard';
  else zone = 'against the house';
  return `${zone}, ${d.toFixed(0)} m ${dir} of the house center`;
}

function loadImgFromDataUrl(dataUrl: string): Promise<HTMLImageElement> {
  return new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => res(img);
    img.onerror = () => rej(new Error('Image decode failed'));
    img.src = dataUrl;
  });
}

async function fetchImageSafe(url: string): Promise<HTMLImageElement | null> {
  try {
    const res = await nativeFetchDataUrl(url);
    if (res.status < 200 || res.status >= 300) return null;
    return await loadImgFromDataUrl(res.dataUrl);
  } catch {
    return null;
  }
}

async function stitchTiles(
  lat: number,
  lon: number,
  sizeM: number,
  urlTemplate: string,
  maxZoom: number,
  bgColor = '#7a8a6a',
): Promise<{ canvas: HTMLCanvasElement; mpp: number; px: number; loaded: number }> {
  let z = maxZoom;
  while (z > 12 && sizeM / metersPerPixel(lat, z) > 1600) z--;
  const mpp = metersPerPixel(lat, z);
  const half = sizeM / 2 / mpp;
  const c = lonLatToPixel(lon, lat, z);
  const x0 = c.x - half;
  const y0 = c.y - half;
  const px = Math.max(256, Math.ceil(half * 2));
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = px;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = bgColor;
  ctx.fillRect(0, 0, px, px);

  const tx0 = Math.floor(x0 / 256);
  const ty0 = Math.floor(y0 / 256);
  const tx1 = Math.floor((x0 + px) / 256);
  const ty1 = Math.floor((y0 + px) / 256);

  let loaded = 0;
  const jobs: Promise<void>[] = [];
  for (let ty = ty0; ty <= ty1; ty++) {
    for (let tx = tx0; tx <= tx1; tx++) {
      const url = urlTemplate.replace('{z}', String(z)).replace('{x}', String(tx)).replace('{y}', String(ty));
      jobs.push(
        fetchImageSafe(url).then((img) => {
          if (img) {
            ctx.drawImage(img, tx * 256 - x0, ty * 256 - y0);
            loaded++;
          }
        }),
      );
    }
  }
  await Promise.all(jobs);
  return { canvas, mpp, px, loaded };
}

function annotateAerial(
  src: HTMLCanvasElement,
  mpp: number,
  footprint?: [number, number][],
  parcelOutline?: [number, number][],
  neighbors?: NearbyBuilding[],
): HTMLCanvasElement {
  const w = src.width;
  const h = src.height;
  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  const ctx = out.getContext('2d')!;
  ctx.drawImage(src, 0, 0);
  const cx = w / 2;
  const cy = h / 2;
  const s = w / 1000;

  // Neighbors thin white, lot lines dashed yellow, main house red on top (matching Groundwork Native).
  if (neighbors && neighbors.length > 0) {
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.7)';
    ctx.lineWidth = Math.max(1, 1.5 * s);
    for (const n of neighbors) {
      if (n.outline.length <= 2) continue;
      ctx.beginPath();
      n.outline.forEach(([x, y], i) => {
        const px = cx + x / mpp;
        const py = cy - y / mpp;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.closePath();
      ctx.stroke();
    }
  }

  if (parcelOutline && parcelOutline.length > 2) {
    ctx.strokeStyle = 'rgba(255, 217, 25, 1)';
    ctx.lineWidth = Math.max(2, 2.5 * s);
    ctx.setLineDash([10 * s, 6 * s]);
    ctx.beginPath();
    parcelOutline.forEach(([x, y], i) => {
      const px = cx + x / mpp;
      const py = cy - y / mpp;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.closePath();
    ctx.stroke();
    ctx.setLineDash([]);
  }

  if (footprint && footprint.length > 2) {
    ctx.strokeStyle = 'rgba(255, 38, 25, 0.95)';
    ctx.lineWidth = Math.max(2, 3 * s);
    ctx.beginPath();
    footprint.forEach(([x, y], i) => {
      const px = cx + x / mpp;
      const py = cy - y / mpp;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.closePath();
    ctx.stroke();
  }

  // Scale bar (bottom left)
  const meters = w * mpp > 150 ? 20 : 10;
  const len = meters / mpp;
  const x0 = 24 * s;
  const y0 = h - 42 * s;
  ctx.fillStyle = 'rgba(255,255,255,0.88)';
  ctx.fillRect(x0 - 8 * s, y0 - 24 * s, len + 16 * s, 44 * s);
  ctx.fillStyle = '#111111';
  ctx.fillRect(x0, y0, len, 6 * s);
  ctx.font = `bold ${Math.round(18 * s)}px system-ui, sans-serif`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'bottom';
  ctx.fillText(`${meters} m`, x0, y0 - 4 * s);

  // North arrow (top right)
  const ax = w - 44 * s;
  const ay = 52 * s;
  ctx.fillStyle = 'rgba(255,255,255,0.88)';
  ctx.beginPath();
  ctx.ellipse(ax, ay, 26 * s, 32 * s, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#111111';
  ctx.beginPath();
  ctx.moveTo(ax, ay - 22 * s);
  ctx.lineTo(ax - 10 * s, ay + 6 * s);
  ctx.lineTo(ax + 10 * s, ay + 6 * s);
  ctx.closePath();
  ctx.fill();
  ctx.font = `bold ${Math.round(18 * s)}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillText('N', ax, ay + 8 * s);

  return out;
}

function drawPinOnMap(src: HTMLCanvasElement): HTMLCanvasElement {
  const out = document.createElement('canvas');
  out.width = src.width;
  out.height = src.height;
  const ctx = out.getContext('2d')!;
  ctx.drawImage(src, 0, 0);
  const cx = out.width / 2;
  const cy = out.height / 2;
  ctx.beginPath();
  ctx.arc(cx, cy, 10, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(220, 38, 38, 0.9)';
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = '#ffffff';
  ctx.stroke();
  return out;
}

async function fetchTerrariumGrid(lat: number, lon: number, sizeM: number, nx = 17, ny = 17): Promise<Float32Array | null> {
  const z = 15;
  const cache = new Map<string, ImageData | null>();
  const getTile = async (tx: number, ty: number) => {
    const key = `${tx}/${ty}`;
    if (cache.has(key)) return cache.get(key)!;
    const img = await fetchImageSafe(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${tx}/${ty}.png`);
    if (!img) {
      cache.set(key, null);
      return null;
    }
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    const ctx = c.getContext('2d')!;
    ctx.drawImage(img, 0, 0);
    const id = ctx.getImageData(0, 0, 256, 256);
    cache.set(key, id);
    return id;
  };
  const data = new Float32Array(nx * ny);
  const mPerDegLat = (Math.PI / 180) * EARTH_R;
  const mPerDegLon = mPerDegLat * Math.cos((lat * Math.PI) / 180);
  let valid = 0;
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const x = -sizeM / 2 + (sizeM * i) / (nx - 1);
      const y = -sizeM / 2 + (sizeM * j) / (ny - 1);
      const p = lonLatToPixel(lon + x / mPerDegLon, lat + y / mPerDegLat, z);
      const tx = Math.floor(p.x / 256);
      const ty = Math.floor(p.y / 256);
      const tile = await getTile(tx, ty);
      if (!tile) continue;
      const px = Math.min(255, Math.max(0, Math.floor(p.x - tx * 256)));
      const py = Math.min(255, Math.max(0, Math.floor(p.y - ty * 256)));
      const k = (py * 256 + px) * 4;
      const elev = tile.data[k] * 256 + tile.data[k + 1] + tile.data[k + 2] / 256 - 32768;
      data[j * nx + i] = elev;
      valid++;
    }
  }
  return valid > (nx * ny) / 2 ? data : null;
}

function canvasToJpegDataUrl(c: HTMLCanvasElement, quality = 0.9): string {
  return c.toDataURL('image/jpeg', quality);
}

function dataUrlToBase64(dataUrl: string): string {
  const i = dataUrl.indexOf(',');
  return i >= 0 ? dataUrl.slice(i + 1) : dataUrl;
}

async function buildContactSheet(entries: Array<{ name: string; dataUrl: string }>): Promise<string | null> {
  if (entries.length < 2) return null;
  const cols = entries.length > 30 ? 8 : entries.length > 12 ? 6 : 4;
  const tw = 400;
  const th = 300;
  const labelH = 28;
  const rows = Math.ceil(entries.length / cols);
  const c = document.createElement('canvas');
  c.width = cols * tw;
  c.height = rows * (th + labelH);
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#1f1f1f';
  ctx.fillRect(0, 0, c.width, c.height);

  for (let i = 0; i < entries.length; i++) {
    const col = i % cols;
    const row = Math.floor(i / cols);
    const x = col * tw;
    const y = row * (th + labelH);
    const img = await loadImgFromDataUrl(entries[i].dataUrl).catch(() => null);
    if (img) {
      const k = Math.min((tw - 8) / img.naturalWidth, (th - 8) / img.naturalHeight);
      const dw = img.naturalWidth * k;
      const dh = img.naturalHeight * k;
      ctx.drawImage(img, x + (tw - dw) / 2, y + (th - dh) / 2, dw, dh);
    }
    ctx.fillStyle = '#ffffff';
    ctx.font = '500 13px Consolas, monospace';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(entries[i].name, x + 8, y + th + labelH / 2);
  }
  return canvasToJpegDataUrl(c, 0.88);
}

export async function searchAddresses(query: string): Promise<AddressMatch[]> {
  const q = query.trim();
  if (!q) return [];
  const url = `https://nominatim.openstreetmap.org/search?format=json&limit=6&addressdetails=1&q=${encodeURIComponent(q)}`;
  const res = await nativeFetchText(url);
  if (res.status < 200 || res.status >= 300) throw new Error(`Address search failed (HTTP ${res.status})`);
  const rows = JSON.parse(res.text) as Array<{ lat: string; lon: string; display_name: string }>;
  return rows.map((r, i) => ({
    id: `osm:${r.lat},${r.lon}:${i}`,
    lat: Number(r.lat),
    lon: Number(r.lon),
    label: r.display_name,
    source: 'OpenStreetMap',
  }));
}

const isPaidImage = (im: CapturedImage) => /google/i.test(im.source);

function captureSurveyYear(survey: string): number | undefined {
  const years = (survey.match(/(?:19|20)\d{2}/g) ?? []).map(Number).filter((y) => y >= 1995 && y <= 2100);
  return years.length ? Math.max(...years) : undefined;
}

function isCoarseTerrainSource(source?: string): boolean {
  return !!source && /coarse|terrarium/i.test(source);
}

/**
 * Adaptive Groundwork AI prompt built from what was actually captured, with a strict trust order
 * (field photos > Street View / paid imagery > public aerials, OSM, lidar, parcel) and exact file names.
 */
export function buildCapturePrompt(report: PropertyReport): string {
  const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
  const day = (iso?: string) => (iso ? iso.slice(0, 10) : '');
  const imageLabel = (im: CapturedImage) => {
    const d = day(im.date);
    return d ? `${im.file} (${d})` : im.file;
  };

  const street = report.images.filter((im) => im.kind === 'street');
  const orbit = report.images.filter((im) => im.kind === 'orbit');
  const paidAerial = report.images.filter((im) => (im.kind === 'aerial' || im.kind === 'map') && isPaidImage(im));
  const publicAerial = report.images.filter((im) => (im.kind === 'aerial' || im.kind === 'map') && !isPaidImage(im));
  const sheets = report.images.filter((im) => im.kind === 'contact-sheet');

  const hasStreet = street.length > 0;
  const hasFootprint = (report.footprint?.length ?? 0) > 2;
  const hasParcelLine = (report.parcelOutline?.length ?? 0) > 2;
  const lidar = report.lidar;
  const year = lidar ? captureSurveyYear(lidar.survey) : undefined;
  const coarse = isCoarseTerrainSource(report.terrainSource);
  const check = report.addressCheck;

  const lines: string[] = [];
  if (check?.verdict === 'mismatch') {
    lines.push(
      `WARNING: the address check found a mismatch: ${check.summary || 'the records and photos disagree on the house number'} Confirm this is the right property before designing; until then don't trust the parcel, outline or street views as this lot's.`,
    );
  }

  const when = day(report.createdAt);
  lines.push(`Capture of ${report.resolvedAddress || report.address}${when ? `, ${when}` : ''}.`);
  lines.push(
    'Task: use Groundwork (via its MCP server tools) to build and render a 3D landscaping design for this property from the inputs below and the attached context.md and photos.',
  );
  lines.push(
    'Positions in context.md are meters from the house center (x east, y north), the design\'s own coordinates; give every length and position with a unit, like "4.2m", since the design may be in feet. Compare your work with each saved view named "Photo: …" using render_3d, and save_project when done.',
  );
  lines.push(
    lidar && lidar.trees.length
      ? 'Priority: the existing landscape first, then the yard, then the house. 1) For each tree (T1…) and shrub patch (S1…) in the Landscape inventory, name the species from the photos with a confidence (high, medium, low), and swap the design\'s placeholder species (plants named "T1 (species to confirm)"…) for the closest catalog species, keeping their measured positions and sizes. 2) Trace beds, lawn, driveway, walks, patios and fences from the aerial. 3) Only then fix the house: place the windows, doors and garage doors you see in the street photos on the right walls, replacing the evenly spaced estimates.'
      : 'Priority: the existing landscape first (each tree and shrub with its species and a confidence), then the yard (beds, lawn, driveway, walks, fences), then the house (windows, doors and garage doors where the street photos show them).',
  );

  const have: string[] = [];
  if (hasStreet) have.push(plural(street.length, 'Street View photo'));
  if (orbit.length) have.push(plural(orbit.length, 'Google 3D view'));
  if (paidAerial.length) have.push(plural(paidAerial.length, 'Google satellite image'));
  if (publicAerial.length) have.push(plural(publicAerial.length, 'public aerial/map image'));
  if (hasFootprint) have.push('building outline');
  if (hasParcelLine) have.push(`parcel outline${report.parcel?.source ? ` (${report.parcel.source})` : ''}`);
  if (lidar) have.push(`lidar (${lidar.survey}${year ? `, ${year}` : ''}; ${plural(lidar.trees.length, 'tree')})`);
  if (report.terrainSource) have.push(`terrain: ${report.terrainSource}`);
  if (check?.verdict === 'confirmed') have.push('address confirmed');
  lines.push(`Available: ${have.length ? have.join('; ') : 'nothing beyond the address'}.`);

  const missing: string[] = ['field-visit photos'];
  if (!hasStreet) missing.push('street views');
  if (!publicAerial.length && !paidAerial.length) missing.push('aerial imagery');
  if (!hasFootprint) missing.push('building outline');
  if (!hasParcelLine) missing.push('parcel outline');
  if (!lidar) missing.push('lidar');
  if (!report.terrainSource) missing.push('terrain source');
  lines.push(`Missing: ${missing.join(', ')}.`);

  const flagged: string[] = [];
  if (report.osmLookupError) flagged.push(`OpenStreetMap lookup failed (${report.osmLookupError})`);
  if (coarse) flagged.push('terrain is the coarse fallback, not 1 m lidar bare earth');
  if (check?.verdict === 'unverified') flagged.push(`address unverified${check.summary ? ` (${check.summary})` : ''}`);
  if (flagged.length) lines.push(`Failed or flagged: ${flagged.join('; ')}.`);

  lines.push('Trust order:');
  lines.push('1) HIGHEST, field-visit photos taken on site: none in this capture (if the user attaches on-site photos, trust them over everything else).');
  lines.push(
    hasStreet || paidAerial.length || orbit.length
      ? `2) HIGH, Street View${orbit.length ? ', Google 3D views' : ''} and other paid imagery (costly to reacquire): use for the facade, entries, the street-facing yard${orbit.length ? ', the back and side yards the street can\'t see' : ''} and anything field photos don't cover.`
      : '2) HIGH, Street View and other paid imagery: none captured.',
  );
  lines.push(
    `3) LOW, cheap public backup (aerial tiles, OpenStreetMap, USGS 3DEP lidar and terrain, county parcel): use for geometry, positions, sizes, grades and lot lines. ${lidar ? (year ? `Lidar was flown in ${year}; plants may have grown or gone since.` : 'Lidar survey date unknown; plants may have changed since.') : ''} OpenStreetMap misses small things (beds, edging, shrubs, small trees, fences).`.replace(/\s+/g, ' '),
  );

  if (hasStreet) lines.push('No field photos: rely on the street views for landscaping detail and keep plant and bed changes conservative.');
  else lines.push("No field photos or street views: rely on the aerial plus lidar and don't assume facade or planting details; keep plant and bed changes conservative.");
  if (!lidar) lines.push('No lidar: treat building heights and tree sizes as estimates.');
  if (!hasParcelLine) lines.push('No parcel outline: keep new work well inside the visible yard, clear of where the lot lines could be.');
  if (coarse) lines.push('Coarse terrain: treat grades and slopes as approximate.');
  if (report.osmLookupError) lines.push('OpenStreetMap failed: a missing outline or feature means unknown, not absent.');

  if (hasStreet) lines.push(`Street View files: ${street.map(imageLabel).join('; ')}.`);
  if (orbit.length) {
    lines.push(
      `Google 3D view files (photogrammetry mesh, landscape first; use them for where beds, lawn, hardscape and plant masses sit and how tall they are, not for species): ${orbit.map(imageLabel).join('; ')}.`,
    );
  }
  const aerialFiles = [...paidAerial, ...publicAerial].map(imageLabel);
  if (aerialFiles.length || sheets.length) {
    lines.push(
      `Aerial/map files: ${aerialFiles.join('; ') || 'none'}${sheets.length ? `. Contact sheets (overviews only): ${sheets.map((s) => s.file).join('; ')}` : ''}.`,
    );
  }
  lines.push(
    aerialFiles.length || hasStreet || orbit.length || sheets.length
      ? 'Refer to images only by the file names above; do not invent others.'
      : 'No image files were captured; do not refer to any image by name.',
  );

  return lines.join('\n');
}

export function renderContextMarkdown(report: PropertyReport): string {
  const f = (v: number, digits = 1) => v.toFixed(digits);
  const md: string[] = [];
  const date = report.createdAt.slice(0, 10);
  md.push(`# Property context: ${report.address}`);
  md.push('');
  md.push(
    `Collected by Groundwork on ${date} from public map sources, for building this property as it is today in Groundwork, through Groundwork's MCP tools. The images are in the folders next to this file; \`metadata.json\` holds the same information for scripts.`,
  );
  md.push('');

  md.push('## Location');
  md.push('');
  md.push(`- Address: ${report.address}`);
  if (report.resolvedAddress !== report.address) md.push(`- Matched as: ${report.resolvedAddress}`);
  md.push(
    `- Coordinates: ${f(report.lat, 6)}, ${f(report.lon, 6)}${report.footprint ? ' (center of the main building)' : ' (geocoded point; no building outline was found)'}`,
  );
  md.push(
    `- 3D views to look around in (online; Google's terms don't allow exporting its 3D models, so use the lidar files for measurements): [Google Earth](https://earth.google.com/web/@${f(report.lat, 6)},${f(report.lon, 6)},${f((report.lidar?.groundZ ?? 100) + 10, 0)}a,150d,35y,0h,60t,0r) · [Google Maps 3D](https://www.google.com/maps/@${f(report.lat, 6)},${f(report.lon, 6)},120a,35y,0h,60t/data=!3m1!1e3) · [Apple Maps](https://maps.apple.com/?ll=${f(report.lat, 6)},${f(report.lon, 6)}&t=k&z=19)`,
  );
  md.push(
    `- Maps: [Google Maps](https://www.google.com/maps/@${f(report.lat, 6)},${f(report.lon, 6)},40m/data=!3m1!1e3) · [OpenStreetMap](https://www.openstreetmap.org/?mlat=${f(report.lat, 6)}&mlon=${f(report.lon, 6)}#map=19/${f(report.lat, 6)}/${f(report.lon, 6)})`,
  );
  md.push('');

  if (report.addressCheck) {
    const c = report.addressCheck;
    md.push('## Address check');
    md.push('');
    if (c.verdict === 'confirmed') {
      md.push(`**Confirmed:** this is ${report.address}. ${c.summary}`);
    } else if (c.verdict === 'mismatch') {
      md.push(
        `**Warning: this may not be ${report.address}.** ${c.summary} Check the street-level photos before modeling, and recapture with the right address or pick the house on the map.`,
      );
    } else {
      md.push(`**Not verified.** ${c.summary}`);
    }
    if (report.targetMethod) {
      md.push('');
      md.push(`Target building chosen by: ${report.targetMethod}.`);
    }
    if (c.sightings.length > 0) {
      md.push('');
      md.push('House numbers read in photos:');
      md.push('');
      for (const s of c.sightings.slice(0, 20)) {
        const aim =
          s.building === 'target' ? ' (aimed at this building)' : s.building ? ` (aimed at ${s.building})` : '';
        md.push(`- \`${s.file}\`: ${s.numbers.join(', ')}${aim}`);
      }
    }
    if (c.neighborAddresses.length > 0) {
      md.push('');
      md.push(`Neighboring buildings by record: ${c.neighborAddresses.join('; ')}.`);
    }
    md.push('');
  }

  md.push('## Coordinate system');
  md.push('');
  md.push(
    'All positions are in meters from the center of the main building\'s footprint at ground level: **x = east, y = north, z = up**. These are the Groundwork design\'s own coordinates, so a position here goes straight into a Groundwork tool call (add an `m` unit, as in "4.2m", since the design may be in feet). Headings are compass bearings (0° north, 90° east) of the direction the camera looks. "Look-down" is how far below the horizon the camera points (0° level, 90° straight down).',
  );
  md.push('');

  md.push('## Main building');
  md.push('');
  if (report.stats) {
    const s = report.stats;
    const isPureUsaStructures = Boolean(report.buildingRecord) && Object.keys(report.buildingTags).length === 0;
    md.push(
      isPureUsaStructures
        ? 'From the USA Structures outline (traced from recent aerial imagery; usually within about a meter, but check it against the images):'
        : 'From the mapped outline (traced from aerial imagery; usually within about a meter, but check it against the images):',
    );
    md.push('');
    md.push(`- Footprint area: ${f(s.areaM2, 0)} m² (${f(s.areaM2 * 10.7639, 0)} sq ft)`);
    md.push(
      `- Overall size: ${f(s.lengthM)} m × ${f(s.widthM)} m (${f(s.lengthM * 3.28084, 0)} ft × ${f(s.widthM * 3.28084, 0)} ft), smallest enclosing rectangle`,
    );
    md.push(
      `- Long side runs ${f(s.longAxisBearingDeg, 0)}° / ${f(s.longAxisBearingDeg + 180, 0)}° (${compass(s.longAxisBearingDeg)}–${compass(s.longAxisBearingDeg + 180)})`,
    );
    md.push(`- Perimeter: ${f(s.perimeterM)} m, ${s.vertexCount} corners`);
  } else {
    md.push(
      report.osmLookupError && !report.buildingRecord
        ? 'The OpenStreetMap lookup failed during this capture, so there is no building outline (it may exist in OpenStreetMap - try capturing again later). Estimate the size from `aerial/` and `maps/` (the annotated Esri image has a scale bar).'
        : 'No building outline was found at this address. Estimate the size from `aerial/` (the annotated Esri image has a scale bar).',
    );
  }

  const interesting = [
    'building',
    'building:levels',
    'roof:levels',
    'height',
    'roof:height',
    'roof:shape',
    'roof:orientation',
    'roof:material',
    'roof:colour',
    'building:material',
    'building:colour',
    'building:facade:material',
    'start_date',
    'building:architecture',
  ];
  const tagLines = interesting.filter((k) => report.buildingTags[k]).map((k) => `- \`${k}\`: ${report.buildingTags[k]}`);
  if (tagLines.length) {
    md.push('');
    md.push('OpenStreetMap tags on the building:');
    md.push('');
    md.push(...tagLines);
  }
  const lidarBld = report.lidar?.building;
  const rawHeight = report.buildingTags['height'] ? parseFloat(report.buildingTags['height']) : NaN;
  const rawLevels = report.buildingTags['building:levels'] ? parseFloat(report.buildingTags['building:levels']) : NaN;
  const levels = Number.isFinite(rawLevels) ? rawLevels : (report.parcel?.stories ?? NaN);
  if (lidarBld && report.lidar) {
    md.push('');
    const eavePart =
      lidarBld.eaveM != null
        ? `, eaves about ${f(lidarBld.eaveM)} m (${f(lidarBld.eaveM * 3.28084, 0)} ft)`
        : '';
    md.push(
      `Measured by USGS lidar (${report.lidar.survey}): roof ridge ${f(lidarBld.ridgeM)} m (${f(lidarBld.ridgeM * 3.28084, 0)} ft) above the ground at the house${eavePart}. See "Lidar measurements" below for the roof planes.`,
    );
  } else if (Number.isFinite(rawHeight)) {
    md.push('');
    md.push(`Mapped height: ${f(rawHeight)} m to the top of the roof.`);
  } else if (Number.isFinite(levels)) {
    md.push('');
    md.push(
      `No height is mapped. With ${f(levels, 0)} level${levels === 1 ? '' : 's'}, expect about ${f(levels * 3)} m to the eaves plus the roof (≈2.7–3 m per floor for houses); confirm in the street views.`,
    );
  } else {
    md.push('');
    md.push('No height or floor count is mapped: count floors in the street-level views and allow about 2.7–3 m per floor.');
  }

  if (report.footprint && report.footprint.length) {
    md.push('');
    md.push('Footprint outline (x, y in meters, counter-clockwise):');
    md.push('');
    md.push('```');
    md.push(report.footprint.map(([x, y]) => `(${f(x, 2)}, ${f(y, 2)})`).join(', '));
    md.push('```');
  }
  md.push('');

  if (report.parcel) {
    const p = report.parcel;
    md.push('## Lot and assessor record');
    md.push('');
    md.push(
      `From ${p.source}${p.parcelID ? `, parcel ${p.parcelID}` : ''}. Assessor data can lag behind renovations; trust the photos for what you see.`,
    );
    md.push('');
    const facts: string[] = [];
    if (p.address) facts.push(`Parcel address: ${p.address}`);
    if (p.acres !== undefined) {
      facts.push(`Lot: ${f(p.acres, 2)} acres (${f(p.acres * 4046.86, 0)} m², ${f(p.acres * 43560, 0)} sq ft)`);
    }
    if (p.frontageFt !== undefined && p.depthFt !== undefined) {
      facts.push(`Frontage × depth: ${f(p.frontageFt, 0)} ft × ${f(p.depthFt, 0)} ft`);
    }
    if (p.yearBuilt !== undefined) facts.push(`Year built: ${p.yearBuilt}`);
    if (p.style) facts.push(`Style: ${p.style}`);
    if (p.stories !== undefined) {
      facts.push(`Stories: ${f(p.stories, p.stories === Math.round(p.stories) ? 0 : 1)}`);
    }
    if (p.livingAreaSqFt !== undefined) {
      facts.push(`Living area: ${f(p.livingAreaSqFt, 0)} sq ft (${f(p.livingAreaSqFt / 10.7639, 0)} m²)`);
    }
    if (p.exteriorWall) facts.push(`Exterior walls: ${p.exteriorWall}`);
    if (p.bedrooms !== undefined) facts.push(`Bedrooms: ${p.bedrooms}`);
    if (p.fullBaths !== undefined || p.halfBaths !== undefined) {
      facts.push(`Bathrooms: ${p.fullBaths ?? 0} full, ${p.halfBaths ?? 0} half`);
    }
    if (p.basement) facts.push(`Basement: ${p.basement}`);
    if (p.propertyClass) facts.push(`Property class: ${p.propertyClass}`);
    if (p.lotDescription) facts.push(`Recorded as: ${p.lotDescription}`);
    for (const fact of facts) md.push(`- ${fact}`);
    if (report.parcelOutline && report.parcelOutline.length > 2) {
      md.push('');
      md.push(
        `Lot lines (x, y in meters from the building center, ${report.parcelOutline.length} points; curved fronts have many points):`,
      );
      md.push('');
      md.push('```');
      md.push(report.parcelOutline.map(([x, y]) => `(${f(x, 1)}, ${f(y, 1)})`).join(', '));
      md.push('```');
    }
    md.push('');
  }

  md.push('## Site');
  md.push('');
  if (report.street) {
    md.push(
      `- Nearest street: ${report.street.name ?? 'unnamed'}, ${f(report.street.distanceM, 0)} m to the ${compass(report.street.bearingDeg)} (bearing ${f(report.street.bearingDeg, 0)}°). The front of the house most likely faces ${compass(report.street.bearingDeg)}; confirm with the street-level images.`,
    );
  }
  if (report.slope) {
    const terrainLabel = report.terrainSource ?? 'public elevation data';
    if (report.slope.downhillBearingDeg !== undefined) {
      md.push(
        `- Terrain: about ${f(report.slope.gradePercent)} % average grade falling toward the ${compass(report.slope.downhillBearingDeg)}, ${f(report.slope.rangeM)} m of relief over ${f(report.slope.sampledSizeM, 0)} m square (${terrainLabel}).`,
      );
    } else {
      md.push(
        `- Terrain: essentially flat (${f(report.slope.rangeM)} m of relief over ${f(report.slope.sampledSizeM, 0)} m square, ${terrainLabel}).`,
      );
    }
  }
  if (report.neighbors && report.neighbors.length > 0) {
    md.push('- Nearby buildings (center x, y from this building; outlines are in `metadata.json`):');
    for (const n of report.neighbors.slice(0, 12)) {
      const dist = Math.hypot(n.center[0], n.center[1]);
      const dir = compass(bearingDeg({ x: 0, y: 0 }, { x: n.center[0], y: n.center[1] }));
      const areaSuffix = n.areaM2 !== undefined ? `, ${f(n.areaM2, 0)} m² footprint` : '';
      md.push(
        `  - ${n.address ?? 'unaddressed building'}: (${f(n.center[0], 0)}, ${f(n.center[1], 0)}), ${f(dist, 0)} m ${dir}${areaSuffix}`,
      );
    }
  } else if (report.nearbyBuildings > 0) {
    md.push(`- Other buildings within 60 m: ${report.nearbyBuildings}`);
  }
  if (report.features.length) {
    md.push('- Mapped features nearby (OpenStreetMap; small things like trees and fences are often missing):');
    for (const ft of report.features.slice(0, 25)) {
      md.push(`  - ${ft.kind}${ft.name ? ` "${ft.name}"` : ''}: ${f(ft.distanceM, 0)} m ${compass(ft.bearingDeg)}`);
    }
  }
  if (!report.street && !report.slope && !report.features.length && report.nearbyBuildings === 0 && !report.neighbors?.length) {
    md.push('No site information was collected.');
  }
  md.push('');

  if (report.lidar) {
    const l = report.lidar;
    md.push('## Lidar measurements');
    md.push('');
    md.push(
      `USGS 3DEP lidar, survey ${l.survey}: ${l.pointCount} points within ${f(l.radiusM, 0)} m. Heights are above the ground at the house; positions use this file's coordinates. Lidar shows the property as it was on the survey date, so newer trees and additions won't be in it.`,
    );
    for (const n of l.notes ?? []) {
      md.push('');
      md.push(n);
    }
    md.push('');
    if (l.building) {
      const b = l.building;
      const eaveTxt = b.eaveM != null ? `; eaves about ${f(b.eaveM)} m (${f(b.eaveM * 3.28084, 0)} ft)` : '';
      md.push(
        `- Roof ridge: ${f(b.ridgeM)} m (${f(b.ridgeM * 3.28084, 0)} ft); average roof surface ${f(b.meanRoofM)} m${eaveTxt}`,
      );
      if (b.roofPlanes.length > 0) {
        md.push(`- Roof planes (the faces of the roof, from ${b.roofPoints} roof points):`);
        md.push('');
        md.push('| Faces | Pitch | Rise per 12 | Area |');
        md.push('|---|---|---|---|');
        for (const p of b.roofPlanes) {
          const faces = p.facesDeg != null ? `${f(p.facesDeg, 0)}° ${compass(p.facesDeg)}` : 'flat';
          const rise = p.pitch12 != null ? `${f(p.pitch12, 1)}/12` : '';
          md.push(`| ${faces} | ${f(p.pitchDeg, 0)}° | ${rise} | ${f(p.areaM2, 0)} m² |`);
        }
        md.push('');
        md.push(
          '  Large planes facing opposite directions mark a gable or hip ridge running between them; four similar planes facing all sides mean a hip roof.',
        );
      }
    }
    md.push(`- Ground: ${f(l.terrainRangeM)} m of relief within ${f(l.radiusM, 0)} m; the bare-earth mesh is \`lidar/terrain_1m.obj\`.`);
    if (l.trees.length > 0) {
      const near = l.trees
        .filter((t) => Math.hypot(t.x, t.y) < 35)
        .sort((a, b) => Math.hypot(a.x, a.y) - Math.hypot(b.x, b.y));
      const tallest = Math.max(...l.trees.map((t) => t.heightM));
      md.push(`- Trees: ${l.trees.length} treetops found (tallest ${f(tallest)} m). Nearest the house:`);
      md.push('');
      md.push('| x, y (m) | Height | Crown radius |');
      md.push('|---|---|---|');
      for (const t of near.slice(0, 25)) {
        md.push(`| (${f(t.x)}, ${f(t.y)}) | ${f(t.heightM)} m | ${f(t.crownRadiusM)} m |`);
      }
      md.push('');
      md.push('  All trees are in `metadata.json` under `lidar.trees`.');
    }
    md.push(
      "- Files: `lidar/points.ply` (point cloud colored by class: ground brown, buildings red, vegetation green) and `lidar/terrain_1m.obj`, both in this file's coordinates with z = 0 at the ground by the house.",
    );
    md.push('');
  }

  const hasOsmTrees = report.features.some((ft) => ft.kind.startsWith('tree'));
  const hasCloseups = report.images.some((im) => im.file.includes('/closeups/'));
  if (report.lidar || hasOsmTrees || hasCloseups) {
    md.push('## Landscape inventory');
    md.push('');
    md.push(
      "The landscape matters most in this model, so start here. Lidar measured each plant's position, height and spread; it can't tell species. Every tree has an ID (T1…) and every shrub patch an ID (S1…); use them when naming species.",
    );
    md.push('');
    if (report.lidar) {
      const l = report.lidar;
      if (l.canopyOnLotPercent != null) {
        md.push(`- Tree canopy covers about ${f(l.canopyOnLotPercent, 0)} % of the lot.`);
      }
      // Already in ID order (on the lot, then nearest); older captures without IDs sort by distance.
      const lotTrees = l.trees
        .filter((t) => t.onLot ?? Math.hypot(t.x, t.y) < 30)
        .sort((a, b) => (a.id && b.id ? 0 : Math.hypot(a.x, a.y) - Math.hypot(b.x, b.y)));
      if (lotTrees.length > 0) {
        const whereHdr = l.trees[0]?.onLot !== undefined ? 'on the lot' : 'within 30 m';
        md.push(`- Trees ${whereHdr} (${lotTrees.length}), nearest first:`);
        md.push('');
        md.push('| ID | Where | x, y (m) | Height | Crown spread |');
        md.push('|---|---|---|---|---|');
        for (const t of lotTrees.slice(0, 30)) {
          md.push(
            `| ${t.id ?? ''} | ${yardDescription(report, t.x, t.y)} | (${f(t.x)}, ${f(t.y)}) | ${f(t.heightM)} m (${f(t.heightM * 3.28084, 0)} ft) | ${f(t.crownRadiusM * 2)} m |`,
          );
        }
        md.push('');
      }
      if (l.shrubs && l.shrubs.length > 0) {
        md.push(
          "- Low plantings (0.5–3 m tall: shrubs, hedges, bed plantings; lidar can't tell these from fences or parked cars, so check the photos):",
        );
        md.push('');
        md.push('| ID | Where | x, y (m) | Height | Size |');
        md.push('|---|---|---|---|---|');
        for (const sh of l.shrubs.slice(0, 25)) {
          md.push(
            `| ${sh.id ?? ''} | ${yardDescription(report, sh.x, sh.y)} | (${f(sh.x)}, ${f(sh.y)}) | ${f(sh.heightM)} m | ${f(sh.areaM2, 0)} m², ${f(sh.lengthM)} m long |`,
          );
        }
        md.push('');
      }
    }
    const osmTrees = report.features.filter((ft) => ft.kind.startsWith('tree'));
    if (osmTrees.length > 0) {
      md.push(
        `- Trees mapped in OpenStreetMap: ${osmTrees
          .slice(0, 10)
          .map((t) => `${t.kind}, ${f(t.distanceM, 0)} m ${compass(t.bearingDeg)}`)
          .join('; ')}.`,
      );
    }
    const closeups = report.images.filter((im) => im.file.includes('/closeups/'));
    if (closeups.length > 0) {
      md.push('- Photos for identifying plants and beds:');
      for (const im of closeups) {
        if (im.file.includes('beds') || im.file.includes('yard') || im.file.includes('side') || im.file.endsWith('front.jpg')) {
          md.push(`  - \`${im.file}\`: ${im.description}`);
        }
      }
    }
    md.push('');
    md.push(
      'For each tree and shrub, name the species from the photos (leaf shape, needles, bark, branching, form, flowers or fruit, fall color), with a confidence: high when a photo shows leaves or bark clearly, low when only the aerial shows it. Then describe each bed (outline, edging, mulch, what grows in it), the lawn, hedges and hardscape.',
    );
    md.push('');
  }

  if (report.designFile) {
    md.push('## Groundwork design');
    md.push('');
    const lidarHouse = report.lidar?.building ? ' and lidar heights' : '';
    const lidarPlants = report.lidar ? ', trees and shrubs at their measured positions and sizes (species are placeholders)' : '';
    md.push(
      `\`${report.designFile}\` in this folder opens in Groundwork on Windows and Mac with the aerial photo and terrain, the house from its outline${lidarHouse}, the lot lines, neighboring buildings${lidarPlants}, and a saved view matching each Street View photo.`,
    );
    md.push('');
  }

  const keys = startImages(report);
  if (keys.length) {
    md.push('## Start with these images');
    md.push('');
    md.push('Attach this file plus these, in this order: the landscape first, then the yard, then the house.');
    md.push('');
    for (const im of keys) md.push(`- \`${im.file}\`: ${im.description}`);
    md.push('');
  }

  md.push('## Image index');
  md.push('');
  const groups: Array<[CapturedImage['kind'], string]> = [
    ['aerial', 'Top-down aerial'],
    ['map', 'Maps'],
    ['street', 'Street level'],
    ['orbit', '3D views (landscape, yard, then house)'],
    ['contact-sheet', 'Contact sheets'],
  ];
  for (const [kind, title] of groups) {
    const list = report.images.filter((im) => im.kind === kind);
    if (!list.length) continue;
    md.push(`### ${title} (${list.length})`);
    md.push('');
    md.push('| File | Source | Heading | Look-down | Distance | Camera (x, y, z) | Notes |');
    md.push('|---|---|---|---|---|---|---|');
    for (const im of list) {
      const cam = im.camera ? `(${im.camera.map((n) => f(n)).join(', ')})` : '';
      const heading = im.headingDeg !== undefined ? `${f(im.headingDeg, 0)}° ${compass(im.headingDeg)}` : '';
      const look = im.lookDownDeg !== undefined ? `${f(im.lookDownDeg, 0)}°` : '';
      const dist = im.distanceM !== undefined ? `${f(im.distanceM, 0)} m` : '';
      const fovTxt = im.fovDeg !== undefined ? `; ${f(im.fovDeg, 0)}° field of view` : '';
      md.push(
        `| \`${im.file}\` | ${im.source} | ${heading} | ${look} | ${dist} | ${cam} | ${im.description}${fovTxt}${im.date ? ` (${im.date})` : ''} |`,
      );
    }
    md.push('');
  }
  if (!report.images.length) {
    md.push('No images were captured.');
    md.push('');
  }

  md.push('## Prompt to build the model');
  md.push('');
  md.push(`Open ${report.designFile ? `\`${report.designFile}\`` : "the capture's Groundwork design"} in Groundwork, connect Claude (Assistants), then attach this file and the images under "Start with these images" and paste:`);
  md.push('');
  for (const line of buildCapturePrompt(report).split('\n')) {
    md.push(`> ${line}`);
  }
  md.push('');

  if (report.notes.length) {
    md.push('## Notes from the capture');
    md.push('');
    for (const n of report.notes) md.push(`- ${n}`);
    md.push('');
  }

  md.push('## Sources and terms');
  md.push('');
  for (const s of report.sources) md.push(`- ${s}`);
  md.push("- Imagery stays subject to its provider's terms: keep it for your own reference and modeling, and don't republish it.");
  md.push('');
  return landscapeFirst(md).join('\n');
}

const SECTION_ORDER = [
  'Address check',
  'Prompt to build the model',
  'Start with these images',
  'Coordinate system',
  'Landscape inventory',
  'Site',
  'Lot and assessor record',
  'Main building',
  'Lidar measurements',
  'Location',
  'Groundwork design',
  'Image index',
  'Notes from the capture',
  'Sources and terms',
];

/** Puts context.md's sections in the order they matter: what to attach, then the landscape, the yard and the house, with reference material last (as Groundwork Native does). */
export function landscapeFirst(lines: string[]): string[] {
  const head: string[] = [];
  const sections: Array<{ title: string; lines: string[] }> = [];
  for (const line of lines) {
    if (line.startsWith('## ')) sections.push({ title: line.slice(3), lines: [line] });
    else if (!sections.length) head.push(line);
    else sections[sections.length - 1].lines.push(line);
  }
  const rank = (t: string) => {
    const i = SECTION_ORDER.indexOf(t);
    return i < 0 ? SECTION_ORDER.length : i;
  };
  const ranked = sections.map((sec, i) => ({ sec, i })).sort((a, b) => rank(a.sec.title) - rank(b.sec.title) || a.i - b.i);
  return [...head, ...ranked.flatMap((r) => r.sec.lines)];
}

/** Images to attach, most useful for the landscape first, at most 15 (one Claude message holds about 20). */
export function startImages(report: PropertyReport): CapturedImage[] {
  const rank = (im: CapturedImage): number | undefined => {
    const file = im.file;
    if (file.includes('/closeups/') && (file.includes('beds') || file.includes('yard') || file.includes('-side'))) return 2;
    if (file.includes('/closeups/') && file.endsWith('_front.jpg') && im.key) return 4;
    if (!im.key) return undefined;
    if (im.kind === 'aerial') return /annotated/.test(file) ? 0 : 6;
    if (im.kind === 'street') return 3;
    // The yard from above in 3D shows beds and plant masses better than the flat aerial.
    if (im.kind === 'orbit') return 5;
    if (im.kind === 'contact-sheet') return 9;
    return 8;
  };
  return report.images
    .map((im, i) => ({ im, i, r: rank(im) }))
    .filter((e): e is { im: CapturedImage; i: number; r: number } => e.r !== undefined)
    .sort((a, b) => a.r - b.r || a.i - b.i)
    .slice(0, 15)
    .map((e) => e.im);
}

export async function runPropertyCapture(params: {
  match: AddressMatch;
  address: string;
  options: CaptureOptions;
  googleKey?: string;
  baseFolder: string;
  signal: AbortSignal;
  onEvent: (ev: CaptureEvent) => void;
  /** Called once the output folder exists, so partial results can be saved after a cancel or error. */
  onFolder?: (folder: string) => void;
}): Promise<{ folder: string; report: PropertyReport; design?: Project }> {
  const { match, address, options, baseFolder, signal, onEvent } = params;
  const googleKey = params.googleKey?.trim() || '';
  const folder = await createUniqueFolderNative(baseFolder, address || match.label, CAPTURE_FOLDER_SUFFIX);
  params.onFolder?.(folder);

  const report: PropertyReport = {
    address: address || match.label,
    resolvedAddress: match.label,
    // A building picked on the map is the aim point until (and unless) an outline is found at it.
    lat: options.targetLat ?? match.lat,
    lon: options.targetLon ?? match.lon,
    geocodedLat: match.lat,
    geocodedLon: match.lon,
    createdAt: new Date().toISOString(),
    buildingTags: {},
    nearbyBuildings: 0,
    features: [],
    images: [],
    notes: [],
    sources: [`Address match: ${match.source}`],
  };

  const svRings = ringPoints(options.coverage);
  let done = 0;
  let total =
    (options.siteInfo ? 2 : 0) +
    (options.lidar ? 1 : 0) +
    (options.aerial ? 3 : 0) +
    (options.usgsAerial ? 1 : 0) +
    (options.osmMap ? 1 : 0) +
    (options.googleSatellite && googleKey ? 1 : 0) +
    (options.streetView && googleKey ? svRings.length + streetViewPanoLimit(options.coverage) * 4 : 0) +
    (options.google3d && googleKey ? orbit3DPlan(options.coverage).length : 0) +
    3;

  let lastMessage = '';
  let lidarStatus: string | undefined;
  let lidarRunning = false;

  const emit = (message: string, previewDataUrl?: string, file?: string) => {
    if (message) lastMessage = message;
    onEvent({ done, total: Math.max(total, done), message: lastMessage, previewDataUrl, file, background: lidarStatus });
  };
  const step = (message: string, previewDataUrl?: string, file?: string) => {
    done++;
    emit(message, previewDataUrl, file);
  };
  const checkAbort = () => {
    if (signal.aborted) throw new DOMException('Capture cancelled', 'AbortError');
  };

  const savedImages = new Map<string, string>();
  const saveJpeg = async (relativePath: string, dataUrl: string) => {
    await writeCaptureFileNative(folder, relativePath, { base64: dataUrlToBase64(dataUrl) });
    savedImages.set(relativePath, dataUrl);
  };
  const writeReportFiles = async () => {
    await writeCaptureFileNative(folder, 'metadata.json', { text: JSON.stringify(report, null, 2) });
    await writeCaptureFileNative(folder, 'context.md', { text: renderContextMarkdown(report) });
  };

  let buildingSize: number | undefined;

  /** Google 3D views: one billed root request per capture, every view framed on the lot. */
  const captureGoogle3D = async (coverage: CoverageLevel) => {
    const plan = orbit3DPlan(coverage);
    const { target, baseDistance } = orbit3DFraming(report);
    emit('Loading Google 3D tiles…');
    let saved = 0;
    try {
      const { captureGoogle3DViews } = await import('./google3dStudio');
      const res = await captureGoogle3DViews({
        apiKey: googleKey,
        lat: report.lat,
        lon: report.lon,
        target,
        baseDistance,
        shots: plan,
        fetchBytes: (url) => nativeFetchBytes(url, { timeoutSecs: 60 }),
        signal,
        onStatus: (m) => emit(m),
        onShot: async (r, shot: Orbit3DShot, i) => {
          if (!r) return step('3D view failed');
          const file = orbit3DFileName(shot, baseDistance);
          await saveJpeg(file, r.dataUrl);
          const from = compass(shot.headingDeg + 180);
          const what =
            shot.ring === 'landscape'
              ? `Wide view of the lot, its trees and the neighbors, from the ${from}`
              : shot.ring === 'yard'
                ? `The yard from above, from the ${from}: beds, lawn and plantings`
                : shot.ring === 'yard-low'
                  ? `The yard at a low angle, from the ${from}: plant masses, heights and edges`
                  : `The house and its foundation plantings, from the ${from}`;
          report.images.push({
            file,
            source: 'Google Photorealistic 3D Tiles',
            kind: 'orbit',
            description: what,
            headingDeg: shot.headingDeg,
            lookDownDeg: shot.lookDownDeg,
            distanceM: r.distanceM,
            camera: r.camera,
            fovDeg: ORBIT3D_FOV,
            key: isKeyOrbit3D(shot),
          });
          saved++;
          step(`3D view ${i + 1} of ${plan.length} saved (${shot.ring === 'yard-low' ? 'yard, low' : shot.ring})`, r.dataUrl, file);
        },
      });
      if (res.error) {
        report.notes.push(res.error);
        total -= plan.length - saved;
        step('Google 3D views unavailable');
        return;
      }
      report.sources.push(
        `3D views: Google Photorealistic 3D Tiles (Map Tiles API, used with your API key; Google's terms apply)${res.attribution ? `. Data: ${res.attribution}` : ''}`,
      );
      report.notes.push(
        `Google 3D views (3d-orbit/) are Google's photogrammetry mesh, aimed at the ground ${target[0] || target[1] ? `at the lot's center (${target[0]}, ${target[1]})` : 'at the house'} and taken landscape first: wide views, the yard from above and low, then the house. Use them for where beds, lawn, hardscape and plant masses are and how tall they are; trees and shrubs look melted in the mesh, so name species from the street photos. Camera positions are meters from the house center, z above the ground at the aim point.`,
      );
      if (res.lowDetail) report.notes.push('Some Google 3D views were saved before every detailed tile loaded, so they may look soft.');
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') throw e;
      report.notes.push(`Google 3D views failed: ${e instanceof Error ? e.message : String(e)}`);
      total -= plan.length - saved;
      step('Google 3D views failed');
    }
  };

  try {
    emit(`Starting capture of ${report.address}…`);

    // 1. Site info: USA Structures + OpenStreetMap fallback, Monroe County / ArcGIS parcels, USGS 3DEP 1 m elevation + Terrarium fallback
    if (options.siteInfo) {
      checkAbort();
      emit('Looking up the building in USA Structures and OpenStreetMap…');
      const lat0 = match.lat;
      const lon0 = match.lon;

      // Run FEMA/ORNL/USGS USA Structures in parallel with OpenStreetMap Overpass.
      const recordLookup = fetchUSAStructuresNear(lat0, lon0, 120).catch(() => [] as BuildingRecord[]);

      const around = (r: number) => `(around:${r},${lat0},${lon0})`;
      const q =
        `[out:json][timeout:25];(` +
        `way["building"]${around(70)};way["highway"]${around(90)};node["natural"="tree"]${around(50)};` +
        `way["natural"~"tree_row|water|wood|scrub"]${around(60)};way["barrier"]${around(50)};node["barrier"="gate"]${around(40)};` +
        `way["leisure"~"swimming_pool|garden|playground|pitch|park"]${around(60)};way["amenity"="parking"]${around(60)};` +
        `way["landuse"~"grass|forest|meadow"]${around(40)};);out tags geom;`;

      let elements: any[] = [];
      try {
        elements = await queryOverpass(q);
        report.sources.push('Building outline, tags and nearby features: © OpenStreetMap contributors (ODbL)');
      } catch (e) {
        const firstErr = e instanceof Error ? e.message : String(e);
        checkAbort();
        emit('OpenStreetMap was busy - retrying with buildings only…');
        try {
          elements = await queryOverpass(`[out:json][timeout:25];way["building"]${around(70)};out tags geom;`);
          report.sources.push('Building outline and tags: © OpenStreetMap contributors (ODbL)');
          report.notes.push(
            `OpenStreetMap feature lookup failed (${firstErr}); only building outlines were loaded, so roads, trees and other nearby features are missing.`,
          );
        } catch (e2) {
          report.osmLookupError = e2 instanceof Error ? e2.message : String(e2);
          report.notes.push(`OpenStreetMap lookup failed: ${report.osmLookupError}`);
        }
      }
      const records = await recordLookup;
      if (records.length > 0) {
        report.sources.push(USA_STRUCTURES_CREDIT);
      }
      checkAbort();

      const local = (geom: Array<{ lat: number; lon: number }>): Vec2[] => {
        const pts = geom.map((g) => toLocal(lat0, lon0, g.lat, g.lon));
        if (pts.length > 2 && Math.hypot(pts[0].x - pts[pts.length - 1].x, pts[0].y - pts[pts.length - 1].y) < 0.01) {
          pts.pop();
        }
        return pts;
      };
      const localLatLonRing = (ring: [number, number][]): Vec2[] => {
        const pts = ring.map(([la, lo]) => toLocal(lat0, lon0, la, lo));
        if (pts.length > 2 && Math.hypot(pts[0].x - pts[pts.length - 1].x, pts[0].y - pts[pts.length - 1].y) < 0.01) {
          pts.pop();
        }
        return pts;
      };
      const distToRing = (pt: Vec2, ring: Vec2[], closed: boolean): { d: number; nearest: Vec2 } => {
        let bestD = Infinity;
        let bestP = ring[0] ?? pt;
        const segs = closed ? ring.length : ring.length - 1;
        for (let i = 0; i < segs; i++) {
          const r = closestOnSegment(pt, ring[i], ring[(i + 1) % ring.length]);
          if (r.d < bestD) {
            bestD = r.d;
            bestP = r.point;
          }
        }
        return { d: bestD, nearest: bestP };
      };

      const buildings = elements.filter((el) => el.tags?.building && Array.isArray(el.geometry) && el.geometry.length >= 4);
      const pick =
        options.targetLat !== undefined && options.targetLon !== undefined
          ? toLocal(lat0, lon0, options.targetLat, options.targetLon)
          : undefined;

      const choice = chooseCaptureTarget({
        address: report.address,
        pick,
        osm: buildings.map((b) => ({ outline: local(b.geometry), tags: b.tags ?? {} })),
        records: records.map((r) => ({ record: r, outline: localLatLonRing(r.outline) })),
      });
      report.targetMethod = choice.method;
      if (choice.note) report.notes.push(choice.note);

      let center: Vec2 = pick ?? { x: 0, y: 0 };
      if (choice.outline && choice.outline.length >= 3) {
        let pts = [...choice.outline];
        if (polyArea(pts) < 0) pts = pts.reverse();
        center = centroid(pts);
        const relPts = pts.map((p) => ({ x: p.x - center.x, y: p.y - center.y }));
        report.footprint = relPts.map((p) => [Math.round(p.x * 100) / 100, Math.round(p.y * 100) / 100]);
        report.buildingTags = choice.tags;
        report.buildingRecord = choice.record;
        report.stats = computeFootprintStats(relPts);
        buildingSize = report.stats?.lengthM;
        report.lat = lat0 + (center.y / EARTH_R) * (180 / Math.PI);
        report.lon = lon0 + (center.x / (EARTH_R * Math.cos((lat0 * Math.PI) / 180))) * (180 / Math.PI);
        const shift = Math.hypot(center.x, center.y);
        if (shift > 3) {
          report.notes.push(`The address point was ${shift.toFixed(0)} m from the building's center; images aim at the building.`);
        }
      } else if (pick) {
        report.notes.push('No building outline was found within 15 m of the point picked on the map; images aim at the picked point.');
      } else if (elements.length > 0 || records.length > 0) {
        report.notes.push('No building outline was found at the address; images aim at the geocoded point.');
      }

      const c0 = center;
      const rel = (pts: Vec2[]): [number, number][] =>
        pts.map((q) => [Math.round((q.x - c0.x) * 100) / 100, Math.round((q.y - c0.y) * 100) / 100]);

      if (records.length > 0) {
        report.neighbors = records
          .filter((r) => r !== choice.record)
          .map((r): NearbyBuilding | null => {
            let pts = localLatLonRing(r.outline);
            if (pts.length < 3) return null;
            if (polyArea(pts) < 0) pts = pts.reverse();
            const c = centroid(pts);
            const d = Math.hypot(c.x - c0.x, c.y - c0.y);
            if (d <= 1 || d >= 110) return null;
            return {
              address: r.address,
              center: [Math.round((c.x - c0.x) * 10) / 10, Math.round((c.y - c0.y) * 10) / 10],
              outline: rel(pts),
              areaM2: r.areaM2,
              heightM: r.heightM,
            };
          })
          .filter((n): n is NearbyBuilding => n !== null)
          .sort((a, b) => Math.hypot(a.center[0], a.center[1]) - Math.hypot(b.center[0], b.center[1]));
      } else {
        const mainOsm = choice.osmIndex !== undefined ? buildings[choice.osmIndex] : undefined;
        report.neighbors = buildings
          .filter((el) => el !== mainOsm)
          .map((el): NearbyBuilding | null => {
            let pts = local(el.geometry);
            if (pts.length < 3) return null;
            if (polyArea(pts) < 0) pts = pts.reverse();
            const c = centroid(pts);
            const d = Math.hypot(c.x - c0.x, c.y - c0.y);
            if (d <= 1 || d >= 110) return null;
            const addr = [el.tags?.['addr:housenumber'], el.tags?.['addr:street']].filter(Boolean).join(' ');
            return {
              address: addr || undefined,
              center: [Math.round((c.x - c0.x) * 10) / 10, Math.round((c.y - c0.y) * 10) / 10],
              outline: rel(pts),
              areaM2: Math.round(Math.abs(polyArea(pts)) * 10) / 10,
            };
          })
          .filter((n): n is NearbyBuilding => n !== null)
          .sort((a, b) => Math.hypot(a.center[0], a.center[1]) - Math.hypot(b.center[0], b.center[1]));
      }
      report.nearbyBuildings = report.neighbors.length;

      report.addressCheck = {
        typedNumber: new ParsedAddress(report.address).number,
        recordAddress: choice.record?.address,
        sightings: [],
        neighborAddresses: report.neighbors
          .slice(0, 8)
          .map((n) => n.address)
          .filter((a): a is string => Boolean(a)),
        verdict: 'unverified',
        summary: '',
      };

      const streetTypes = new Set(['residential', 'living_street', 'unclassified', 'tertiary', 'secondary', 'primary', 'trunk', 'road']);
      const features: SiteFeature[] = [];
      const mainId = choice.osmIndex !== undefined ? buildings[choice.osmIndex]?.id : undefined;
      for (const el of elements) {
        if (mainId !== undefined && el.id === mainId) continue;
        const t = el.tags ?? {};
        if (t.building) continue;
        let pts: Vec2[] = [];
        if (Array.isArray(el.geometry) && el.geometry.length) pts = local(el.geometry);
        else if (typeof el.lat === 'number' && typeof el.lon === 'number') pts = [toLocal(lat0, lon0, el.lat, el.lon)];
        else continue;

        const closed =
          pts.length > 2 &&
          Array.isArray(el.geometry) &&
          el.geometry.length > 2 &&
          Math.hypot(
            el.geometry[0].lat - el.geometry[el.geometry.length - 1].lat,
            el.geometry[0].lon - el.geometry[el.geometry.length - 1].lon,
          ) < 1e-9;
        const near = pts.length > 1 ? distToRing(center, pts, closed).nearest : pts[0];
        const d = Math.hypot(near.x - center.x, near.y - center.y);
        const b = bearingDeg(center, near);

        let kind: string | null = null;
        if (t.highway) {
          if (streetTypes.has(t.highway)) {
            const ft: SiteFeature = { kind: 'street', name: t.name, distanceM: d, bearingDeg: b };
            if (t.name && (!report.street || d < report.street.distanceM)) report.street = ft;
            kind = 'street';
          } else if (t.highway === 'service') kind = t.service === 'driveway' ? 'driveway' : 'service road';
          else if (['footway', 'path', 'pedestrian', 'steps', 'cycleway'].includes(t.highway)) {
            kind = t.footway === 'sidewalk' ? 'sidewalk' : t.highway === 'steps' ? 'steps' : 'footpath';
          }
        } else if (t.natural === 'tree') kind = `tree${t.species ? ` (${t.species})` : t.leaf_type ? ` (${t.leaf_type})` : ''}`;
        else if (t.natural) kind = String(t.natural).replace(/_/g, ' ');
        else if (t.barrier) kind = String(t.barrier).replace(/_/g, ' ') + (t.material ? ` (${t.material})` : '');
        else if (t.leisure) kind = String(t.leisure).replace(/_/g, ' ');
        else if (t.amenity === 'parking') kind = 'parking';
        else if (t.landuse) kind = String(t.landuse);
        if (!kind) continue;
        features.push({ kind, name: t.name, distanceM: Math.round(d * 10) / 10, bearingDeg: Math.round(b) });
      }
      const seenStreets = new Set<string>();
      const perKind = new Map<string, number>();
      report.features = features
        .sort((a, b) => a.distanceM - b.distanceM)
        .filter((ft) => {
          if (ft.kind === 'street') {
            const key = ft.name ?? 'unnamed';
            if (seenStreets.has(key)) return false;
            seenStreets.add(key);
            return true;
          }
          const c = (perKind.get(ft.kind) ?? 0) + 1;
          perKind.set(ft.kind, c);
          return c <= 3;
        });
      step('Building and site features found');

      checkAbort();
      emit('Looking up tax parcel & USGS 3DEP 1 m terrain elevation…');
      const elevSize = 80;
      const county = choice.record?.county ?? records[0]?.county;
      const state = choice.record?.state ?? records[0]?.state;

      const [parcel, depGrid] = await Promise.all([
        fetchParcelAt(report.lat, report.lon, county, state),
        fetch3DEP(report.lat, report.lon, elevSize, 81),
      ]);
      checkAbort();

      if (parcel) {
        report.parcel = parcel;
        const lotLocal = localLatLonRing(parcel.outline);
        report.parcelOutline = rel(lotLocal);
        if (report.addressCheck) report.addressCheck.parcelAddress = parcel.address;
        report.sources.push(`Lot lines and assessor details: ${parcel.source} (public record)`);
      }
      if (report.addressCheck) {
        report.addressCheck = judgeAddressCheck(report.addressCheck, report.address);
      }

      if (depGrid) {
        report.slope = fitSlope(depGrid, 81, 81, elevSize);
        report.terrainSource = 'USGS 3DEP lidar-derived bare earth, 1 m';
        report.sources.push(USGS_3DEP_TERRAIN_CREDIT);
      } else {
        const elev = await fetchTerrariumGrid(report.lat, report.lon, elevSize, 17, 17);
        if (elev) {
          report.slope = fitSlope(elev, 17, 17, elevSize);
          report.terrainSource = 'coarse public elevation data, ~5 m';
          report.sources.push('Terrain elevation: Terrarium tiles (Mapzen / AWS open data, from USGS and other public sources)');
        } else {
          report.notes.push("Terrain elevation wasn't available.");
        }
      }
      step('Tax parcel & terrain elevation done');
      await writeReportFiles();
    }

    // Start USGS 3DEP LiDAR point-cloud analysis concurrently alongside imagery downloads
    let lidarTask: Promise<void> = Promise.resolve();
    if (options.lidar) {
      lidarRunning = true;
      lidarStatus = 'Starting…';
      emit('');
      const finishLidar = (status: string) => {
        lidarRunning = false;
        lidarStatus = status;
        done++;
        emit('');
      };
      const neighborOutlines = (report.neighbors ?? []).map((n) => n.outline);
      lidarTask = analyzeLidar({
        lat: report.lat,
        lon: report.lon,
        radiusM: 60,
        footprint: report.footprint,
        buildings: neighborOutlines,
        lot: report.parcelOutline,
        folder,
        signal,
        onProgress: (msg) => {
          if (!lidarRunning) return;
          lidarStatus = msg;
          emit('');
        },
      })
        .then((summary) => {
          report.lidar = assignPlantIDs(summary);
          report.sources.push(`Lidar: USGS 3DEP ${summary.survey} (public domain), read with laspy`);
          const ridgeTxt = summary.building ? `roof ridge ${summary.building.ridgeM.toFixed(1)} m, ` : '';
          finishLidar(`Done: ${ridgeTxt}${summary.trees.length} trees, survey ${summary.survey}`);
        })
        .catch((err) => {
          if (signal.aborted || (err as Error)?.name === 'AbortError') {
            finishLidar('Stopped');
            return;
          }
          const msg = err instanceof Error ? err.message : String(err);
          report.notes.push(`Lidar wasn't available: ${msg}`);
          finishLidar(`Unavailable: ${msg}`);
        });
    }

    // 2. Top-down Esri aerial + annotated + close-up
    const span = Math.max(80, (buildingSize ?? 18) * 4);
    if (options.aerial) {
      checkAbort();
      emit('Downloading Esri World Imagery aerial…');
      const esri = await stitchTiles(
        report.lat,
        report.lon,
        span,
        'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
        19,
      );
      if (esri.loaded > 0) {
        const plainUrl = canvasToJpegDataUrl(esri.canvas, 0.9);
        await saveJpeg('aerial/esri_top_down.jpg', plainUrl);
        report.images.push({
          file: 'aerial/esri_top_down.jpg',
          source: 'Esri World Imagery',
          kind: 'aerial',
          description: `Top-down aerial photo, north up, ${(esri.px * esri.mpp).toFixed(0)} m square, ${esri.mpp.toFixed(2)} m per pixel`,
          lookDownDeg: 90,
          key: false,
        });
        step('Esri aerial saved', plainUrl, 'aerial/esri_top_down.jpg');

        const annotatedCanvas = annotateAerial(
          esri.canvas,
          esri.mpp,
          report.footprint,
          report.parcelOutline,
          report.neighbors,
        );
        const annotatedUrl = canvasToJpegDataUrl(annotatedCanvas, 0.9);
        await saveJpeg('aerial/esri_top_down_annotated.jpg', annotatedUrl);
        const annotatedParts = [
          report.footprint ? 'the building outline (red)' : null,
          report.parcelOutline ? 'the lot lines (dashed yellow)' : null,
          report.neighbors?.length ? 'neighboring buildings (white)' : null,
          'a scale bar and a north arrow',
        ].filter(Boolean);
        report.images.push({
          file: 'aerial/esri_top_down_annotated.jpg',
          source: 'Esri World Imagery',
          kind: 'aerial',
          description: `Same aerial with ${annotatedParts.join(', ')}`,
          lookDownDeg: 90,
          key: true,
        });
        step('Annotated aerial saved', annotatedUrl, 'aerial/esri_top_down_annotated.jpg');

        checkAbort();
        emit('Downloading close-up roof & yard aerial…');
        const closeSpan = Math.max(32, (buildingSize ?? 14) * 2);
        const close = await stitchTiles(
          report.lat,
          report.lon,
          closeSpan,
          'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
          19,
        );
        if (close.loaded > 0) {
          const closeUrl = canvasToJpegDataUrl(close.canvas, 0.92);
          await saveJpeg('aerial/esri_closeup.jpg', closeUrl);
          report.images.push({
            file: 'aerial/esri_closeup.jpg',
            source: 'Esri World Imagery',
            kind: 'aerial',
            description: `Close-up top-down aerial, north up, ${(close.px * close.mpp).toFixed(0)} m square`,
            lookDownDeg: 90,
            key: true,
          });
          step('Close-up aerial saved', closeUrl, 'aerial/esri_closeup.jpg');
        } else {
          step('Close-up aerial unavailable');
        }
        report.sources.push('Top-down aerial: Esri World Imagery (Esri, Maxar, Earthstar Geographics and the GIS user community)');
      } else {
        report.notes.push("Esri aerial imagery wasn't available.");
        step('Esri aerial unavailable');
        step('');
        step('');
      }
      await writeReportFiles();
    }

    // 3. USGS National Map orthoimagery
    if (options.usgsAerial) {
      checkAbort();
      emit('Downloading USGS public-domain aerial…');
      const usgs = await stitchTiles(
        report.lat,
        report.lon,
        span,
        'https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/{z}/{y}/{x}',
        16,
      );
      if (usgs.loaded > 0) {
        const url = canvasToJpegDataUrl(usgs.canvas, 0.9);
        await saveJpeg('aerial/usgs_top_down.jpg', url);
        report.images.push({
          file: 'aerial/usgs_top_down.jpg',
          source: 'USGS National Map',
          kind: 'aerial',
          description: `USGS public-domain aerial, north up, ${(usgs.px * usgs.mpp).toFixed(0)} m square`,
          lookDownDeg: 90,
          key: false,
        });
        report.sources.push('US Orthoimagery: USGS The National Map (public domain)');
        step('USGS aerial saved', url, 'aerial/usgs_top_down.jpg');
      } else {
        step('USGS aerial unavailable');
      }
    }

    // 4. Optional Google Static Satellite (uses same Google API key)
    if (options.googleSatellite && googleKey) {
      checkAbort();
      emit('Downloading Google Static Satellite view…');
      const satUrl = `https://maps.googleapis.com/maps/api/staticmap?center=${report.lat},${report.lon}&zoom=19&size=640x640&scale=2&maptype=satellite&key=${encodeURIComponent(googleKey)}`;
      const res = await nativeFetchDataUrl(satUrl).catch(() => null);
      if (res && res.status === 200) {
        await saveJpeg('aerial/google_satellite_top_down.jpg', res.dataUrl);
        report.images.push({
          file: 'aerial/google_satellite_top_down.jpg',
          source: 'Google Static Maps',
          kind: 'aerial',
          description: 'Google Satellite top-down view, zoom 19, north up',
          lookDownDeg: 90,
          key: true,
        });
        report.sources.push("Satellite view: Google Maps Static API (used with your API key; Google's terms apply)");
        step('Google satellite saved', res.dataUrl, 'aerial/google_satellite_top_down.jpg');
      } else {
        report.notes.push('Google Satellite view was unavailable (check that Maps Static API is enabled on your key).');
        step('Google satellite unavailable');
      }
    }

    // 5. OpenStreetMap street map (300m)
    if (options.osmMap) {
      checkAbort();
      emit('Downloading OpenStreetMap street map (300 m)…');
      const osm = await stitchTiles(
        report.lat,
        report.lon,
        300,
        'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
        18,
        '#f2efe9',
      );
      if (osm.loaded > 0) {
        const pinned = drawPinOnMap(osm.canvas);
        const url = canvasToJpegDataUrl(pinned, 0.9);
        await saveJpeg('maps/osm_map_300m.jpg', url);
        report.images.push({
          file: 'maps/osm_map_300m.jpg',
          source: 'OpenStreetMap',
          kind: 'map',
          description: 'Street map, north up, 300 m square, centered on the building',
          key: false,
        });
        step('Street map saved', url, 'maps/osm_map_300m.jpg');
      } else {
        step('Street map unavailable');
      }
      await writeReportFiles();
    }

    // 6. Google Street View (with user's API key)
    if (options.streetView) {
      if (!googleKey) {
        report.notes.push('Google Street View was skipped: no API key was set.');
      } else {
        const panos: Array<{ id: string; lat: number; lon: number; date?: string }> = [];
        let denied = false;
        for (let i = 0; i < svRings.length; i++) {
          checkAbort();
          emit(`Finding Street View panoramas (${i + 1} of ${svRings.length})…`);
          const pt = svRings[i];
          const c = offsetLatLon(report.lat, report.lon, pt.bearing, pt.meters);
          const metaUrl = `https://maps.googleapis.com/maps/api/streetview/metadata?location=${c.lat},${c.lon}&radius=50&source=outdoor&key=${encodeURIComponent(googleKey)}`;
          try {
            const r = await nativeFetchText(metaUrl);
            const m = JSON.parse(r.text) as {
              status?: string;
              pano_id?: string;
              location?: { lat: number; lng: number };
              date?: string;
              error_message?: string;
            };
            if (m.status === 'REQUEST_DENIED' || m.status === 'OVER_QUERY_LIMIT') {
              report.notes.push(
                `Google Street View refused the request (${m.status}): ${m.error_message ?? 'check the API key and that Street View Static API is enabled'}.`,
              );
              total -= svRings.length - i - 1 + streetViewPanoLimit(options.coverage) * 4;
              step('Street View unavailable');
              denied = true;
              break;
            }
            if (m.status === 'OK' && m.pano_id && m.location && !panos.some((p) => p.id === m.pano_id)) {
              panos.push({ id: m.pano_id, lat: m.location.lat, lon: m.location.lng, date: m.date });
            }
          } catch {
            /* skip failed probe */
          }
          step('');
        }

        if (!denied) {
          const limit = streetViewPanoLimit(options.coverage);
          const chosen = panos
            .sort((a, b) => {
              const da = toLocal(report.lat, report.lon, a.lat, a.lon);
              const db = toLocal(report.lat, report.lon, b.lat, b.lon);
              return Math.hypot(da.x, da.y) - Math.hypot(db.x, db.y);
            })
            .slice(0, limit);
          total -= (limit - chosen.length) * 4;
          if (!chosen.length) {
            report.notes.push('Google Street View has no outdoor panoramas near this address.');
          } else {
            report.sources.push("Street-level photos: Google Street View (Street View Static API, used with your API key; Google's terms apply)");
            for (let n = 0; n < chosen.length; n++) {
              const p = chosen[n];
              const pos = toLocal(report.lat, report.lon, p.lat, p.lon);
              const toHouse = bearingDeg(pos, { x: 0, y: 0 });
              const dist = Math.hypot(pos.x, pos.y);
              const shots: Array<{ h: number; fov: number; pitch: number; what: string }> = [
                { h: toHouse, fov: 75, pitch: 8, what: 'facing the building' },
                { h: toHouse, fov: 40, pitch: 10, what: 'zoomed on the building' },
                { h: toHouse - 40, fov: 75, pitch: 5, what: 'left of the building' },
                { h: toHouse + 40, fov: 75, pitch: 5, what: 'right of the building' },
              ];
              for (const s of shots) {
                checkAbort();
                const h = ((s.h % 360) + 360) % 360;
                emit(`Street View panorama ${n + 1} of ${chosen.length}, heading ${Math.round(h)}°…`);
                const imgUrl =
                  `https://maps.googleapis.com/maps/api/streetview?size=640x640&pano=${encodeURIComponent(p.id)}` +
                  `&heading=${h.toFixed(1)}&pitch=${s.pitch}&fov=${s.fov}&return_error_code=true&key=${encodeURIComponent(googleKey)}`;
                const res = await nativeFetchDataUrl(imgUrl).catch(() => null);
                if (!res || res.status !== 200) {
                  step('Street View image unavailable');
                  continue;
                }
                const rel = `street-level/streetview_${String(n + 1).padStart(2, '0')}_h${String(Math.round(h)).padStart(3, '0')}_fov${String(Math.round(s.fov)).padStart(2, '0')}.jpg`;
                await saveJpeg(rel, res.dataUrl);
                report.images.push({
                  file: rel,
                  source: 'Google Street View',
                  kind: 'street',
                  description: `From the street ${Math.round(dist)} m ${compass(bearingDeg({ x: 0, y: 0 }, pos))} of the building, ${s.what}`,
                  headingDeg: Math.round(h),
                  lookDownDeg: -s.pitch,
                  distanceM: Math.round(dist),
                  camera: [Math.round(pos.x * 10) / 10, Math.round(pos.y * 10) / 10, 2.5],
                  fovDeg: s.fov,
                  key: n === 0 && s.fov === 75 && s.h === toHouse,
                  date: p.date,
                  panoID: p.id,
                  panoLatLon: [p.lat, p.lon],
                  focalPx: Math.round((320 / Math.tan(((s.fov / 2) * Math.PI) / 180)) * 10) / 10,
                });
                step('Street View image saved', res.dataUrl, rel);
              }
            }
          }
        }
        await writeReportFiles();
      }
    }

    // 7. Google 3D views (Photorealistic 3D Tiles), landscape first: neighborhood, yard from above, yard low, house
    if (options.google3d) {
      if (!googleKey) {
        report.notes.push('Google 3D views were skipped: no API key was set.');
      } else {
        checkAbort();
        await captureGoogle3D(options.coverage);
        await writeReportFiles();
      }
    }

    // Wait for background LiDAR analysis before building the Groundwork design
    checkAbort();
    if (lidarRunning) {
      emit('Waiting for the lidar analysis to finish…');
    }
    await lidarTask;
    checkAbort();
    if (report.lidar) {
      await writeReportFiles();
    }

    // 8. Contact sheets
    checkAbort();
    emit('Making contact sheets…');
    for (const [kind, fileName, title] of [
      ['aerial', 'contact_sheet_aerial.jpg', 'Aerial & Maps'],
      ['street', 'contact_sheet_street_level.jpg', 'Street level'],
      ['orbit', 'contact_sheet_3d_orbit.jpg', '3D views'],
    ] as const) {
      const list = report.images.filter((im) => im.kind === kind || (kind === 'aerial' && im.kind === 'map'));
      const entries = list
        .map((im) => ({ name: im.file.split('/').pop() ?? im.file, dataUrl: savedImages.get(im.file) ?? '' }))
        .filter((e) => !!e.dataUrl);
      const sheetUrl = await buildContactSheet(entries);
      if (sheetUrl) {
        await saveJpeg(fileName, sheetUrl);
        report.images.push({
          file: fileName,
          source: 'Groundwork',
          kind: 'contact-sheet',
          description: `${title}: all ${entries.length} images on one page, labeled with their file names`,
          key: true,
        });
        emit(`${title} contact sheet saved`, sheetUrl, fileName);
      }
    }
    step('Contact sheets done');

    // 9. Groundwork design: house, lot lines, neighbors, LiDAR trees/shrubs, aerial, 1 m 3DEP terrain, and Street View cameras
    checkAbort();
    let design: Project | undefined;
    emit('Writing the Groundwork design…');
    if (report.footprint) {
      report.notes.push(
        'The Groundwork model uses the recorded footprint and available height measurements. Doors, windows and façade details are editable estimates.',
      );
    }
    try {
      const built = await buildCaptureDesign(report, (s) => emit(s));
      design = built.project;
      await writeCaptureFileNative(folder, built.fileName, { text: projectFileText(built.project) });
      report.designFile = built.fileName;
    } catch (e) {
      report.notes.push(`The Groundwork design could not be written: ${e instanceof Error ? e.message : String(e)}`);
    }
    step(report.designFile ? `Groundwork design saved (${report.designFile})` : 'Groundwork design skipped');

    // 10. Final context.md + metadata.json
    report.notes.push(
      'Captured in Groundwork using USA Structures, OpenStreetMap, county tax parcels, USGS 3DEP, Esri, Terrarium, and optional Google APIs (Apple MapKit Flyover / Look Around are macOS-only; Google 3D views stand in for Flyover here).',
    );
    await writeReportFiles();
    step('Capture complete — context.md written');
    return { folder, report, design };
  } catch (err) {
    // Preserve partial results on cancel/error just like Groundwork Native
    try {
      await writeReportFiles();
    } catch {
      /* ignore */
    }
    throw err;
  }
}
