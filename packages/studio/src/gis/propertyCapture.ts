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
import { isKeyOrbit3D, ORBIT3D_FOV, orbit3DDescription, orbit3DFileName, orbit3DFraming, orbit3DPlan, type Orbit3DShot } from './orbit3d';
import { metersPerPixel, toLocal } from './gis';
import { buildCaptureDesign, CAPTURE_FOLDER_SUFFIX } from './captureDesign';
import { projectFileText } from '../app/interop';
import { closestOnSegment, polyArea, centroid, ensureCCWPath } from '../geom/path';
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

/** The plain-text copies of the two messages, next to context.md. */
export const SURVEY_PROMPT_FILE = 'prompt-1-survey.txt';
export const BUILD_PROMPT_FILE = 'prompt-2-build.txt';

const FIELD_SOURCE = 'Groundwork Field';

function captureSurveyYear(survey: string): number | undefined {
  const years = (survey.match(/(?:19|20)\d{2}/g) ?? []).map(Number).filter((y) => y >= 1995 && y <= 2100);
  return years.length ? Math.max(...years) : undefined;
}

function hasPlantIDs(report: PropertyReport): boolean {
  return Boolean(report.lidar && (report.lidar.trees.length || report.lidar.shrubs?.length));
}

export interface CaptureWall {
  index: number;
  start: Vec2;
  end: Vec2;
  length: number;
  facesDeg: number;
  /** front, back or side, as seen from the street. */
  side?: string;
}

/** The house's walls, numbered like the design's house edges (the footprint, counter-clockwise). */
export function captureWalls(report: Pick<PropertyReport, 'footprint' | 'street'>): CaptureWall[] {
  const fp = report.footprint;
  if (!fp || fp.length < 3) return [];
  const pts = ensureCCWPath(fp.map(([x, y]) => ({ x, y })));
  const b = report.street ? (report.street.bearingDeg * Math.PI) / 180 : undefined;
  const walls: CaptureWall[] = [];
  pts.forEach((a, i) => {
    const e = pts[(i + 1) % pts.length];
    const length = Math.hypot(e.x - a.x, e.y - a.y);
    if (length <= 0.05) return;
    const n = { x: (e.y - a.y) / length, y: -(e.x - a.x) / length };
    let side: string | undefined;
    if (b !== undefined) {
      const d = n.x * Math.sin(b) + n.y * Math.cos(b);
      side = d > 0.45 ? 'front' : d < -0.45 ? 'back' : 'side';
    }
    walls.push({ index: i, start: { x: a.x, y: a.y }, end: { x: e.x, y: e.y }, length, facesDeg: bearingDeg({ x: 0, y: 0 }, n), side });
  });
  return walls;
}

/**
 * Message 1: Claude reads the photos and writes down the landscape, the yard and the house without
 * touching the design, so the person can check it before anything is built.
 */
export function surveyCapturePrompt(report: PropertyReport): string {
  const ids = hasPlantIDs(report);
  const field = report.images.some((im) => im.source === FIELD_SOURCE);
  const street = report.images.some((im) => im.kind === 'street' && im.source !== FIELD_SOURCE);
  const orbit = report.images.some((im) => im.kind === 'orbit');
  const year = report.lidar ? captureSurveyYear(report.lidar.survey) : undefined;
  const p: string[] = [];
  if (report.addressCheck?.verdict === 'mismatch') {
    p.push(`First: the address check found a mismatch (${report.addressCheck.summary}). Tell me whether the photos show the right house before anything else.`);
    p.push('');
  }
  p.push(
    "Survey this property for a Groundwork design. Don't change the design yet: from the attached photos and the property context (context.md), write the survey below. Priority: the landscape first, then the yard, then the house. Mark anything you're guessing.",
  );
  const trust = [
    field ? 'Field photos taken on site outrank everything else.' : '',
    street || orbit ? `Trust the Street View${orbit ? ' and Google 3D' : ''} photos for what is there.` : '',
    `Use the aerial, lidar${year ? ` (flown ${year}; plants may have changed since)` : ''} and records for positions and sizes.`,
  ].filter(Boolean);
  p.push(trust.join(' '));
  p.push('');
  p.push(
    '1. Plants. ' +
      (ids
        ? "A table of every tree (T1…) and shrub patch (S1…) in the Landscape section: ID, species (common and botanical name), confidence (high when a photo shows leaves or bark clearly, low when only the aerial does) and what you saw: leaves, needles, bark, form, flowers or fruit."
        : "A table of every tree and shrub you can see: species (common and botanical name), confidence (high, medium, low), what you saw, x, y and rough height.") +
      ' Then list plants lidar missed (perennials, groundcovers, small shrubs) with species and x, y.',
  );
  p.push(
    `2. Yard. Each bed, lawn, driveway, walk, patio, fence and garden wall: kind, outline corners as x, y in meters (measure them on the aerial; it has a scale bar)${orbit ? ', using the Google 3D views (`3d-orbit/orbit_yard_*`) for the back and side yards' : ''}, material, edging, and what grows in each bed.`,
  );
  p.push(
    '3. House. For each wall the photos show (E numbers from the House section): every window, door and garage door with kind, offset from the wall\'s start corner, width, height and sill above the floor. Then the siding, trim and roof: materials and colors.',
  );
  p.push('4. Gaps. What no photo shows, and anything in context.md the photos contradict.');
  return p.join('\n');
}

/** Message 2: build the surveyed property in the open Groundwork design through Groundwork's MCP tools. */
export function buildCapturePrompt(report: PropertyReport): string {
  const ids = hasPlantIDs(report);
  const design = report.designFile ? `\`${report.designFile}\`` : "the capture's Groundwork design";
  const field = report.images.some((im) => im.source === FIELD_SOURCE);
  const p: string[] = [];
  p.push(
    'Now build it with the Groundwork tools, from your survey and my corrections. Give every length and position with a unit, like "4.2m" (the design may be in feet); positions are x east, y north, in meters from the house center.',
  );
  p.push('');
  p.push(
    `0. Call \`get_design\`. It should be ${design}, which already has the terrain, the aerial photo, the lot lines, the house from its outline with estimated windows${ids ? ' and each measured tree and shrub as a placeholder named after its ID ("T1 (species to confirm)")' : ''}. If a different design is open, stop and ask me to open that file in Groundwork and connect Claude.`,
  );
  p.push(
    '1. Plants. ' +
      (ids
        ? 'For each surveyed plant, `delete_objects` its placeholder, `place_plants` the species (its catalog id from `search_catalog`) at the same x, y with scale = measured height ÷ the species\' mature height, and `update_object` its name to "<ID> <common name> (<confidence>)". Then place the plants lidar missed.'
        : (field ? 'Trees marked on the field visit are already placed as placeholders: `delete_objects` each and place its species at the same point. ' : '') +
          '`place_plants` each surveyed plant at its x, y with a scale that matches its size.'),
  );
  p.push(
    `2. Yard. ${field ? 'The field zones are already in the design; fix them to match the survey. ' : ''}\`add_object\` type hardscape for each surveyed area, kind bed, lawn, driveway, walkway, patio or gravel, with a matching material; fences and garden walls with type fence or wall.`,
  );
  p.push(
    '3. House. Clear the estimated windows with `update_object` on the house and `properties: {"openings": []}`, then `add_opening` each surveyed window, door and garage door (house id, `edge` = the E number, offset, width, height, sill, kind: window, picture, door, french, slider or garage). Give walls no photo shows windows in the style of the others. Set the siding and roof materials with `update_object`.',
  );
  p.push(
    `4. Check. \`render_3d\` each saved view named "${field ? 'Field photo · …' : 'Photo: …'}" and compare it with the photo of the same name, and \`render_plan\` against the aerial. Fix what differs: plants first, then beds, then the house.`,
  );
  p.push('5. `save_project`, then list what is still a guess.');
  return p.join('\n');
}

const quote = (text: string) => text.split('\n').map((l) => (l ? `> ${l}` : '>'));

/**
 * context.md: only what helps the assistant build the model, landscape first. Everything else the
 * capture found, including each photo's camera, stays in metadata.json.
 */
export function renderContextMarkdown(report: PropertyReport): string {
  const f = (v: number, digits = 1) => v.toFixed(digits);
  const md: string[] = [];
  md.push(`# Property context: ${report.address}`);
  md.push('');
  if (report.resolvedAddress !== report.address) {
    md.push(`Matched as: ${report.resolvedAddress}.`);
    md.push('');
  }
  md.push(
    `Captured by Groundwork on ${report.createdAt.slice(0, 10)} from public map sources, for building this property as it is today in Groundwork through its MCP tools. Positions are meters from the center of the house at ground level: x = east, y = north, z = up, the design's own coordinates (give them with an \`m\` unit, like "4.2m", since the design may be in feet). Everything else the capture found, including each photo's camera, is in \`metadata.json\`.`,
  );
  md.push('');

  const check = report.addressCheck;
  if (check && check.verdict !== 'confirmed') {
    md.push('## Address check');
    md.push('');
    md.push(
      check.verdict === 'mismatch'
        ? `**Warning: this may not be ${report.address}.** ${check.summary} Check the street-level photos before modeling, and recapture with the right address or pick the house on the map.`
        : `**Not verified.** ${check.summary}`,
    );
    md.push('');
  }

  const design = report.designFile ? `\`${report.designFile}\`` : "the capture's Groundwork design";
  md.push('## How to use this file');
  md.push('');
  md.push(`Open ${design} in Groundwork and connect Claude (Assistants). Then, in one Claude chat:`);
  md.push('');
  md.push(
    `1. Attach this file and the images under "Images to attach", and paste the survey message (\`${SURVEY_PROMPT_FILE}\` holds it as plain text). Claude reads the photos and writes down what is there, without changing the design.`,
  );
  md.push(
    `2. Check the survey and correct anything wrong in a reply. Then paste the build message (\`${BUILD_PROMPT_FILE}\`): Claude builds the design from the survey with the Groundwork tools.`,
  );
  md.push('');
  md.push('### Message 1: survey');
  md.push('');
  md.push(...quote(surveyCapturePrompt(report)));
  md.push('');
  md.push('### Message 2: build');
  md.push('');
  md.push(...quote(buildCapturePrompt(report)));
  md.push('');

  const keys = startImages(report);
  if (keys.length) {
    md.push('## Images to attach');
    md.push('');
    md.push('In this order: the landscape first, then the yard, then the house.');
    md.push('');
    for (const im of keys) md.push(`- \`${im.file}\`: ${im.description}`);
    md.push('');
  }

  // Landscape
  const l = report.lidar;
  const osmTrees = report.features.filter((ft) => ft.kind.startsWith('tree'));
  if (l || osmTrees.length) {
    md.push('## Landscape');
    md.push('');
    if (l) {
      md.push(
        `Lidar (USGS 3DEP, survey ${l.survey}) measured where each plant is, how tall and how wide; it can't tell species, and plants may have grown or gone since. Every tree has an ID (T1…) and every shrub patch one (S1…); the design holds each one as a placeholder named "T1 (species to confirm)".`,
      );
      for (const n of l.notes ?? []) {
        md.push('');
        md.push(n);
      }
      md.push('');
      // Already in ID order (on the lot, then nearest); older captures without IDs sort by distance.
      const lotTrees = l.trees
        .filter((t) => t.onLot ?? Math.hypot(t.x, t.y) < 30)
        .sort((a, b) => (a.id && b.id ? 0 : Math.hypot(a.x, a.y) - Math.hypot(b.x, b.y)));
      if (lotTrees.length) {
        md.push(`Trees ${l.trees[0]?.onLot !== undefined ? 'on the lot' : 'within 30 m'}:`);
        md.push('');
        md.push('| ID | Where | x, y | Height | Crown spread |');
        md.push('|---|---|---|---|---|');
        for (const t of lotTrees.slice(0, 30)) {
          md.push(`| ${t.id ?? ''} | ${yardDescription(report, t.x, t.y)} | (${f(t.x)}, ${f(t.y)}) | ${f(t.heightM)} m | ${f(t.crownRadiusM * 2)} m |`);
        }
        md.push('');
      }
      if (l.shrubs?.length) {
        md.push("Shrubs, hedges and bed plantings 0.5–3 m tall (lidar can't tell these from fences or parked cars, so check the photos):");
        md.push('');
        md.push('| ID | Where | x, y | Height | Size |');
        md.push('|---|---|---|---|---|');
        for (const sh of l.shrubs.slice(0, 25)) {
          md.push(
            `| ${sh.id ?? ''} | ${yardDescription(report, sh.x, sh.y)} | (${f(sh.x)}, ${f(sh.y)}) | ${f(sh.heightM)} m | ${f(sh.areaM2, 0)} m², ${f(sh.lengthM)} m long |`,
          );
        }
        md.push('');
      }
    } else {
      md.push(`Trees mapped in OpenStreetMap: ${osmTrees.slice(0, 10).map((t) => `${t.kind}, ${f(t.distanceM, 0)} m ${compass(t.bearingDeg)}`).join('; ')}.`);
      md.push('');
    }
  }

  // Yard
  md.push('## Yard');
  md.push('');
  if (report.street) {
    md.push(
      `- Street: ${report.street.name ?? 'unnamed'}, ${f(report.street.distanceM, 0)} m to the ${compass(report.street.bearingDeg)}. The front of the house most likely faces ${compass(report.street.bearingDeg)}; confirm with the street-level photos.`,
    );
  }
  if (report.slope) {
    const s = report.slope;
    md.push(
      s.downhillBearingDeg !== undefined
        ? `- Terrain: about ${f(s.gradePercent)} % grade falling toward the ${compass(s.downhillBearingDeg)}, ${f(s.rangeM)} m of relief (already in the design${report.terrainSource && /coarse|terrarium/i.test(report.terrainSource) ? '; coarse data, so approximate' : ''}).`
        : `- Terrain: essentially flat, ${f(s.rangeM)} m of relief.`,
    );
  }
  const p = report.parcel;
  if (p?.acres !== undefined) md.push(`- Lot: ${f(p.acres, 2)} acres (${f(p.acres * 4046.86, 0)} m²)${p.parcelID ? `, parcel ${p.parcelID}` : ''}.`);
  if (report.parcelOutline && report.parcelOutline.length > 2) {
    md.push('- Lot lines (x, y), already in the design:');
    md.push('');
    md.push('```');
    md.push(report.parcelOutline.map(([x, y]) => `(${f(x)}, ${f(y)})`).join(', '));
    md.push('```');
  } else {
    md.push('- No lot lines were found: keep new work well inside the visible yard.');
  }
  md.push('');

  // House
  md.push('## House');
  md.push('');
  const facts: string[] = [];
  if (report.stats) {
    const s = report.stats;
    facts.push(
      `Footprint: ${f(s.areaM2, 0)} m², ${f(s.lengthM)} m × ${f(s.widthM)} m, long side running ${compass(s.longAxisBearingDeg)}–${compass(s.longAxisBearingDeg + 180)} (traced from aerial imagery; usually within about a meter)`,
    );
  } else {
    facts.push(
      report.osmLookupError && !report.buildingRecord
        ? 'No building outline: the OpenStreetMap lookup failed, so estimate the size from the aerial (it has a scale bar)'
        : 'No building outline was found: estimate the size from the aerial (it has a scale bar)',
    );
  }
  const tags = report.buildingTags;
  const rawLevels = tags['building:levels'] ? parseFloat(tags['building:levels']) : NaN;
  const levels = Number.isFinite(rawLevels) ? rawLevels : p?.stories;
  const rawHeight = tags['height'] ? parseFloat(tags['height']) : NaN;
  const bld = l?.building;
  if (bld) facts.push(`Height (lidar): roof ridge ${f(bld.ridgeM)} m${bld.eaveM != null ? `, eaves about ${f(bld.eaveM)} m` : ''} above the ground`);
  else if (Number.isFinite(rawHeight)) facts.push(`Height (mapped): ${f(rawHeight)} m to the top of the roof`);
  else if (levels !== undefined) facts.push(`Height: none measured. With ${f(levels, 0)} level${levels === 1 ? '' : 's'}, expect about ${f(levels * 3)} m to the eaves plus the roof`);
  else facts.push('Height: none measured; count floors in the photos and allow about 2.7–3 m per floor');
  const record: string[] = [];
  if (levels !== undefined) record.push(`${f(levels, levels === Math.round(levels) ? 0 : 1)} stor${levels === 1 ? 'y' : 'ies'}`);
  if (p?.style) record.push(p.style);
  if (p?.yearBuilt !== undefined) record.push(`built ${p.yearBuilt}`);
  if (p?.exteriorWall) record.push(`${p.exteriorWall} walls`);
  for (const [k, label] of [['roof:shape', 'roof'], ['roof:material', 'roof material'], ['building:material', 'wall material'], ['building:colour', 'wall color']]) {
    if (tags[k]) record.push(`${label} ${tags[k]}`);
  }
  if (record.length) facts.push(`On record: ${record.join(', ')} (records can lag behind renovations; trust the photos)`);
  for (const fact of facts) md.push(`- ${fact}.`);
  if (bld?.roofPlanes.length) {
    md.push('');
    md.push('Roof planes from lidar (opposite planes mark a gable or hip ridge between them; four similar planes facing all sides mean a hip roof):');
    md.push('');
    md.push('| Faces | Pitch | Area |');
    md.push('|---|---|---|');
    for (const rp of bld.roofPlanes) {
      const faces = rp.facesDeg != null ? `${f(rp.facesDeg, 0)}° ${compass(rp.facesDeg)}` : 'flat';
      md.push(`| ${faces} | ${f(rp.pitchDeg, 0)}°${rp.pitch12 != null ? ` (${f(rp.pitch12, 1)}/12)` : ''} | ${f(rp.areaM2, 0)} m² |`);
    }
  }
  md.push('');
  const walls = captureWalls(report);
  if (walls.length) {
    md.push(
      "Walls, numbered as Groundwork numbers the house's edges. An opening sits at an **offset**: meters from the wall's start corner to the opening's center. The floor is about 0.3 m above the ground, and sills are measured from the floor.",
    );
    md.push('');
    md.push('| Wall | Start (x, y) | End (x, y) | Length | Faces | Seen as |');
    md.push('|---|---|---|---|---|---|');
    for (const w of walls) {
      md.push(`| E${w.index} | (${f(w.start.x)}, ${f(w.start.y)}) | (${f(w.end.x)}, ${f(w.end.y)}) | ${f(w.length)} m | ${f(w.facesDeg, 0)}° ${compass(w.facesDeg)} | ${w.side ?? ''} |`);
    }
    md.push('');
  }

  const notes = [...report.notes];
  if (report.osmLookupError) notes.push(`The OpenStreetMap lookup failed (${report.osmLookupError}): a missing outline or feature means unknown, not absent.`);
  if (notes.length) {
    md.push('## Notes from the capture');
    md.push('');
    for (const n of notes) md.push(`- ${n}`);
    md.push('');
  }

  md.push('## Sources');
  md.push('');
  md.push(`${report.sources.length ? `${report.sources.join('; ')}. ` : ''}Imagery stays subject to its provider's terms: keep it for your own reference and modeling, and don't republish it.`);
  md.push('');
  return md.join('\n');
}

/** Images to attach, most useful for the landscape first, at most 19 (a claude.ai message takes 20 files, counting context.md). */
export function startImages(report: PropertyReport): CapturedImage[] {
  const rank = (im: CapturedImage): number | undefined => {
    const file = im.file;
    // Photos taken on site outrank every map source.
    if (im.source === FIELD_SOURCE) return 1;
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
    .slice(0, 19)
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
    // The two messages as plain text, to paste into Claude without the quote marks.
    await writeCaptureFileNative(folder, SURVEY_PROMPT_FILE, { text: surveyCapturePrompt(report) });
    await writeCaptureFileNative(folder, BUILD_PROMPT_FILE, { text: buildCapturePrompt(report) });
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
          const what = orbit3DDescription(shot);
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
