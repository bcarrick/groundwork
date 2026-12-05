// Windows Property Capture Engine:
// Collects publicly available imagery, building footprints, site features, and elevation data
// for any address into a folder named "<address>.groundwork" with `context.md`, `metadata.json`, labeled
// contact sheets and a Groundwork design "<address>.gwnative", matching Groundwork Native's format for
// Groundwork, Blender, Claude and ChatGPT workflows.

import { queryOverpass } from './overpass';
import {
  createUniqueFolderNative,
  nativeFetchDataUrl,
  nativeFetchText,
  writeCaptureFileNative,
} from '../app/desktop';
import { metersPerPixel, toLocal } from './gis';
import { buildCaptureDesign, CAPTURE_FOLDER_SUFFIX } from './captureDesign';
import { projectFileText } from '../app/interop';
import { closestOnSegment, pointInPolygon, polyArea, centroid } from '../geom/path';
import type { Project, Vec2 } from '../model/types';

export type CoverageLevel = 'quick' | 'standard' | 'detailed';

export interface CaptureOptions {
  siteInfo: boolean;
  aerial: boolean;
  usgsAerial: boolean;
  osmMap: boolean;
  streetView: boolean;
  googleSatellite: boolean;
  coverage: CoverageLevel;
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
  kind: 'aerial' | 'map' | 'street' | 'contact-sheet';
  description: string;
  headingDeg?: number;
  lookDownDeg?: number;
  distanceM?: number;
  camera?: [number, number, number];
  fovDeg?: number;
  key: boolean;
  date?: string;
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
  /** the Groundwork design written into the capture folder ("<address>.gwnative") */
  designFile?: string;
}

export interface CaptureEvent {
  done: number;
  total: number;
  message: string;
  previewDataUrl?: string;
  file?: string;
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

function offsetLatLon(lat: number, lon: number, bearing: number, meters: number): { lat: number; lon: number } {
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

function ringPoints(c: CoverageLevel): Array<{ bearing: number; meters: number }> {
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

function computeFootprintStats(pts: Vec2[]): FootprintStats | undefined {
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

function fitSlope(grid: Float32Array, nx: number, ny: number, sizeM: number): SlopeInfo | undefined {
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

function annotateAerial(src: HTMLCanvasElement, mpp: number, footprint?: [number, number][]): HTMLCanvasElement {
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

export function renderContextMarkdown(report: PropertyReport): string {
  const f = (v: number, digits = 1) => v.toFixed(digits);
  const md: string[] = [];
  const date = report.createdAt.slice(0, 10);
  md.push(`# Property context: ${report.address}`);
  md.push('');
  md.push(
    `Collected by Groundwork Windows on ${date} from public map sources, for building a 3D model of this property in Blender or another 3D app. The images are in the folders next to this file; \`metadata.json\` holds the same information for scripts.`,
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
    `- Maps: [Google Maps](https://www.google.com/maps/@${f(report.lat, 6)},${f(report.lon, 6)},40m/data=!3m1!1e3) · [OpenStreetMap](https://www.openstreetmap.org/?mlat=${f(report.lat, 6)}&mlon=${f(report.lon, 6)}#map=19/${f(report.lat, 6)}/${f(report.lon, 6)})`,
  );
  md.push('');

  md.push('## Coordinate system');
  md.push('');
  md.push(
    'All positions are in meters from the center of the main building\'s footprint at ground level: **x = east, y = north, z = up**. That matches Blender\'s axes (Z up, −Y is south), so a coordinate here can be used in Blender unchanged with north along +Y. Headings are compass bearings (0° north, 90° east) of the direction the camera looks. "Look-down" is how far below the horizon the camera points (0° level, 90° straight down).',
  );
  md.push('');

  md.push('## Main building');
  md.push('');
  if (report.stats) {
    const s = report.stats;
    md.push('From the OpenStreetMap outline (traced from aerial imagery; usually within about a meter, but check it against the images):');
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
      report.osmLookupError
        ? 'The OpenStreetMap lookup failed during this capture, so there is no building outline (it may exist in OpenStreetMap - try capturing again later). Estimate the size from `aerial/` and `maps/` (the annotated Esri image has a scale bar).'
        : 'No building outline was found in OpenStreetMap at this address. Estimate the size from `aerial/` (the annotated Esri image has a scale bar).',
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
  const rawHeight = report.buildingTags['height'] ? parseFloat(report.buildingTags['height']) : NaN;
  const rawLevels = report.buildingTags['building:levels'] ? parseFloat(report.buildingTags['building:levels']) : NaN;
  if (Number.isFinite(rawHeight)) {
    md.push('');
    md.push(`Mapped height: ${f(rawHeight)} m to the top of the roof.`);
  } else if (Number.isFinite(rawLevels)) {
    md.push('');
    md.push(
      `No height is mapped. With ${f(rawLevels, 0)} level${rawLevels === 1 ? '' : 's'}, expect about ${f(rawLevels * 3)} m to the eaves plus the roof (≈2.7–3 m per floor for houses); confirm in the street views.`,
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

  md.push('## Site');
  md.push('');
  if (report.street) {
    md.push(
      `- Nearest street: ${report.street.name ?? 'unnamed'}, ${f(report.street.distanceM, 0)} m to the ${compass(report.street.bearingDeg)} (bearing ${f(report.street.bearingDeg, 0)}°). The front of the house most likely faces ${compass(report.street.bearingDeg)}; confirm with the street-level images.`,
    );
  }
  if (report.slope) {
    if (report.slope.downhillBearingDeg !== undefined) {
      md.push(
        `- Terrain: about ${f(report.slope.gradePercent)} % average grade falling toward the ${compass(report.slope.downhillBearingDeg)}, ${f(report.slope.rangeM)} m of relief over ${f(report.slope.sampledSizeM, 0)} m square (coarse public elevation data, ~5 m resolution).`,
      );
    } else {
      md.push(
        `- Terrain: essentially flat (${f(report.slope.rangeM)} m of relief over ${f(report.slope.sampledSizeM, 0)} m square, coarse public elevation data).`,
      );
    }
  }
  if (report.nearbyBuildings > 0) md.push(`- Other buildings within 60 m: ${report.nearbyBuildings}`);
  if (report.features.length) {
    md.push('- Mapped features nearby (OpenStreetMap; small things like trees and fences are often missing):');
    for (const ft of report.features.slice(0, 25)) {
      md.push(`  - ${ft.kind}${ft.name ? ` "${ft.name}"` : ''}: ${f(ft.distanceM, 0)} m ${compass(ft.bearingDeg)}`);
    }
  }
  if (!report.street && !report.slope && !report.features.length && report.nearbyBuildings === 0) {
    md.push('No site information was collected.');
  }
  md.push('');

  if (report.designFile) {
    md.push('## Groundwork design');
    md.push('');
    md.push(`\`${report.designFile}\` in this folder is a Groundwork design of the property: the aerial photo and terrain, the house from its outline, neighboring buildings, and a saved view matching each Street View photo. It opens in Groundwork on Windows and Mac.`);
    md.push('');
  }

  const keys = report.images.filter((im) => im.key);
  if (keys.length) {
    md.push('## Start with these images');
    md.push('');
    md.push('If you can only attach a few files, attach this file plus these:');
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
      md.push(`| \`${im.file}\` | ${im.source} | ${heading} | ${look} | ${dist} | ${cam} | ${im.description}${im.date ? ` (${im.date})` : ''} |`);
    }
    md.push('');
  }
  if (!report.images.length) {
    md.push('No images were captured.');
    md.push('');
  }

  md.push('## Prompt to build the model');
  md.push('');
  md.push('Paste this to Claude or ChatGPT along with this file and the key images:');
  md.push('');
  md.push(
    '> Using the attached property context and photos, write a Blender 4.x Python script that builds a 3D model of this house and its lot. Use meters and the coordinate system described in the context (x east, y north, z up, origin at the building center). Extrude the footprint outline as the walls, estimate the wall height from the floor count and photos, and build the roof shape you see in the aerial and street views (note the ridge direction and pitch). Add windows, doors, garage, porch, chimney and other details visible in the street-level photos, with simple materials that match the colors. Add the ground plane with the terrain slope, the driveway and walks, and major trees, using the top-down aerial (it has a scale bar) for positions. Organize objects into collections (House, Roof, Openings, Site, Plants) and keep the script easy to adjust, with the key dimensions as variables at the top.',
  );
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
  return md.join('\n');
}

export async function runPropertyCapture(params: {
  match: AddressMatch;
  address: string;
  options: CaptureOptions;
  googleKey?: string;
  baseFolder: string;
  signal: AbortSignal;
  onEvent: (ev: CaptureEvent) => void;
}): Promise<{ folder: string; report: PropertyReport; design?: Project }> {
  const { match, address, options, baseFolder, signal, onEvent } = params;
  const googleKey = params.googleKey?.trim() || '';
  const folder = await createUniqueFolderNative(baseFolder, address || match.label, CAPTURE_FOLDER_SUFFIX);

  const report: PropertyReport = {
    address: address || match.label,
    resolvedAddress: match.label,
    lat: match.lat,
    lon: match.lon,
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
    (options.aerial ? 3 : 0) +
    (options.usgsAerial ? 1 : 0) +
    (options.osmMap ? 1 : 0) +
    (options.googleSatellite && googleKey ? 1 : 0) +
    (options.streetView && googleKey ? svRings.length + streetViewPanoLimit(options.coverage) * 4 : 0) +
    3;

  let lastMessage = '';
  const emit = (message: string, previewDataUrl?: string, file?: string) => {
    if (message) lastMessage = message;
    onEvent({ done, total: Math.max(total, done), message: lastMessage, previewDataUrl, file });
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

  try {
    emit(`Starting capture of ${report.address}…`);

    // 1. Site info & elevation
    if (options.siteInfo) {
      checkAbort();
      emit('Looking up building footprint & nearby features in OpenStreetMap…');
      const lat0 = match.lat;
      const lon0 = match.lon;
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
        // The full feature query is the heavy one; a busy server may still answer a buildings-only query.
        checkAbort();
        emit('OpenStreetMap was busy - retrying with buildings only…');
        try {
          elements = await queryOverpass(`[out:json][timeout:25];way["building"]${around(70)};out tags geom;`);
          report.sources.push('Building outline and tags: © OpenStreetMap contributors (ODbL)');
          report.notes.push(`OpenStreetMap feature lookup failed (${firstErr}); only building outlines were loaded, so roads, trees and other nearby features are missing.`);
        } catch (e2) {
          report.osmLookupError = e2 instanceof Error ? e2.message : String(e2);
          report.notes.push(`OpenStreetMap lookup failed: ${report.osmLookupError}`);
        }
      }
      checkAbort();

      const local = (geom: Array<{ lat: number; lon: number }>): Vec2[] => {
        const pts = geom.map((g) => toLocal(lat0, lon0, g.lat, g.lon));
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
      const origin: Vec2 = { x: 0, y: 0 };
      let main = buildings.find((el) => pointInPolygon(origin, local(el.geometry)));
      if (!main && buildings.length) {
        let bestDist = Infinity;
        for (const el of buildings) {
          const d = distToRing(origin, local(el.geometry), true).d;
          if (d < bestDist && d < 35) {
            bestDist = d;
            main = el;
          }
        }
      }

      let center: Vec2 = origin;
      if (main) {
        let pts = local(main.geometry);
        if (polyArea(pts) < 0) pts = pts.reverse();
        center = centroid(pts);
        const rel = pts.map((p) => ({ x: p.x - center.x, y: p.y - center.y }));
        report.footprint = rel.map((p) => [Math.round(p.x * 100) / 100, Math.round(p.y * 100) / 100]);
        report.buildingTags = main.tags ?? {};
        report.stats = computeFootprintStats(rel);
        buildingSize = report.stats?.lengthM;
        report.lat = lat0 + (center.y / EARTH_R) * (180 / Math.PI);
        report.lon = lon0 + (center.x / (EARTH_R * Math.cos((lat0 * Math.PI) / 180))) * (180 / Math.PI);
        const shift = Math.hypot(center.x, center.y);
        if (shift > 3) {
          report.notes.push(`The address point was ${shift.toFixed(0)} m from the building's center; images aim at the building.`);
        }
      } else if (elements.length) {
        report.notes.push('No building outline was found at the address in OpenStreetMap; images aim at the geocoded point.');
      }
      report.nearbyBuildings = buildings.length - (main ? 1 : 0);
      // Neighbors relative to the target's center, nearest first (outlines go into the design).
      const c0 = center;
      const rel = (pts: Vec2[]): [number, number][] =>
        pts.map((q) => [Math.round((q.x - c0.x) * 100) / 100, Math.round((q.y - c0.y) * 100) / 100]);
      report.neighbors = buildings
        .filter((el) => el !== main)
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

      const streetTypes = new Set(['residential', 'living_street', 'unclassified', 'tertiary', 'secondary', 'primary', 'trunk', 'road']);
      const features: SiteFeature[] = [];
      for (const el of elements) {
        if (main && el.id === main.id) continue;
        const t = el.tags ?? {};
        if (t.building) continue;
        let pts: Vec2[] = [];
        if (Array.isArray(el.geometry) && el.geometry.length) pts = local(el.geometry);
        else if (typeof el.lat === 'number' && typeof el.lon === 'number') pts = [toLocal(lat0, lon0, el.lat, el.lon)];
        else continue;

        const closed = pts.length > 2 && Array.isArray(el.geometry) && el.geometry.length > 2 && Math.hypot(el.geometry[0].lat - el.geometry[el.geometry.length - 1].lat, el.geometry[0].lon - el.geometry[el.geometry.length - 1].lon) < 1e-9;
        const near = pts.length > 1 ? distToRing(center, pts, closed).nearest : pts[0];
        const d = Math.hypot(near.x - center.x, near.y - center.y);
        const b = bearingDeg(center, near);

        let kind: string | null = null;
        if (t.highway) {
          if (streetTypes.has(t.highway)) {
            const f: SiteFeature = { kind: 'street', name: t.name, distanceM: d, bearingDeg: b };
            if (t.name && (!report.street || d < report.street.distanceM)) report.street = f;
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
      emit('Downloading Terrarium terrain elevation…');
      const elevSize = 80;
      const elev = await fetchTerrariumGrid(report.lat, report.lon, elevSize, 17, 17);
      if (elev) {
        report.slope = fitSlope(elev, 17, 17, elevSize);
        report.sources.push('Terrain elevation: Terrarium tiles (Mapzen / AWS open data, from USGS and other public sources)');
      } else {
        report.notes.push("Terrain elevation wasn't available.");
      }
      step('Terrain elevation done');
      await writeReportFiles();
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

        const annotatedCanvas = annotateAerial(esri.canvas, esri.mpp, report.footprint);
        const annotatedUrl = canvasToJpegDataUrl(annotatedCanvas, 0.9);
        await saveJpeg('aerial/esri_top_down_annotated.jpg', annotatedUrl);
        report.images.push({
          file: 'aerial/esri_top_down_annotated.jpg',
          source: 'Esri World Imagery',
          kind: 'aerial',
          description: report.footprint
            ? 'Same aerial with the OpenStreetMap building outline (red), scale bar, and north arrow'
            : 'Same aerial with a scale bar and north arrow',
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
            const m = JSON.parse(r.text) as { status?: string; pano_id?: string; location?: { lat: number; lng: number }; date?: string; error_message?: string };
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
                });
                step('Street View image saved', res.dataUrl, rel);
              }
            }
          }
        }
        await writeReportFiles();
      }
    }

    // 7. Contact sheets
    checkAbort();
    emit('Making contact sheets…');
    for (const [kind, fileName, title] of [
      ['aerial', 'contact_sheet_aerial.jpg', 'Aerial & Maps'],
      ['street', 'contact_sheet_street_level.jpg', 'Street level'],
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

    // 8. Groundwork design: house, neighbors, aerial, terrain and a saved view per Street View photo
    checkAbort();
    let design: Project | undefined;
    emit('Writing the Groundwork design…');
    try {
      const built = await buildCaptureDesign(report, (s) => emit(s));
      design = built.project;
      await writeCaptureFileNative(folder, built.fileName, { text: projectFileText(built.project) });
      report.designFile = built.fileName;
    } catch (e) {
      report.notes.push(`The Groundwork design could not be written: ${e instanceof Error ? e.message : String(e)}`);
    }
    step(report.designFile ? `Groundwork design saved (${report.designFile})` : 'Groundwork design skipped');

    // 9. Final context.md + metadata.json
    report.notes.push('Captured on Groundwork Windows using OpenStreetMap, Esri, USGS, Terrarium, and optional Google APIs (Apple MapKit Flyover / Look Around are macOS-only).');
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
