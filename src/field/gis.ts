import { nativeFetchBytes, nativeFetchText } from '../app/desktop';
import { fetchBuildings, IMAGERY_SOURCES } from '../gis/gis';
import { fetch3DEP } from '../gis/lidar';
import { fetchUSAStructuresNear, MONROE_COUNTY_PARCELS_URL, parcelRecordFromFeature, queryArcGIS } from '../gis/publicRecords';
import { contains, distance, inParcel, openRing, projectPoint, validPosition, type Bounds, type JobPack, type Parcel, type Position, type RasterTile, type Visit } from './model';

const NYS = 'https://orthos.its.ny.gov/arcgis/rest/services/wms/2023/MapServer';
const NYS_ADDRESS = 'https://gisservices.its.ny.gov/arcgis/rest/services/Locators/Street_and_Address_Composite/GeocodeServer';
export const NYS_CREDIT = 'NYS ITS Geospatial Services · 2023 orthoimagery';
const fields = 'OBJECTID,COUNTYSBL,PRINTKEY,PARCELADDRESS,PARCELADDRESSNUMBER,ACRES,YEARBUILT,NUMBEROFSTORIES';
const county = 'Monroe County, NY tax parcels';

export async function addressSearch(text: string) {
  const coord = text.trim().match(/^(-?\d+(?:\.\d+)?)\s*[, ]\s*(-?\d+(?:\.\d+)?)$/);
  if (coord) {
    const point: Position = [Number(coord[2]), Number(coord[1])];
    if (validPosition(point)) return [{ label: text, point }];
    throw new Error('Enter latitude and longitude in decimal degrees.');
  }
  if (text.trim().length < 4) throw new Error('Enter a street address or latitude, longitude.');
  const maxLocations = '6';
  const url = new URL(`${NYS_ADDRESS}/findAddressCandidates`);
  url.search = new URLSearchParams({ SingleLine: text, maxLocations, outSR: '4326', matchOutOfRange: 'false', f: 'json' }).toString();
  const response = await nativeFetchText(url.href, { timeoutSecs: 15 });
  if (response.status !== 200) throw new Error('Address lookup is unavailable. Try GPS or enter coordinates.');
  const body = JSON.parse(response.text) as { error?: unknown; candidates?: { address: string; score: number; location: { x: number; y: number } }[] };
  if (body.error) throw new Error('The NYS address service returned an error. Try GPS or enter coordinates.');
  return (body.candidates ?? []).filter((r) => r.score >= 80 && validPosition([r.location.x, r.location.y]))
    .map((r) => ({ label: r.address, point: [r.location.x, r.location.y] as Position }));
}

export async function parcelsAt(point: Position): Promise<Parcel[]> {
  const [lon, lat] = point;
  const features = await queryArcGIS(MONROE_COUNTY_PARCELS_URL, { point: { lat, lon }, fields, timeoutSecs: 15 });
  return features.flatMap((feature) => {
    const record = parcelRecordFromFeature(feature, county, MONROE_COUNTY_PARCELS_URL);
    const rings = feature.rings.filter((ring) => ring.length >= 4 && ring.every(validPosition)) as Position[][];
    if (!record || !rings.length) return [];
    const id = feature.attributes.COUNTYSBL || record.parcelID || feature.attributes.OBJECTID;
    return id ? [{ id, record, rings }] : [];
  });
}

export function packBounds(visit: Pick<Visit, 'target' | 'parcel'>): Bounds {
  const points = (visit.parcel?.rings.flat() ?? []).concat([visit.target]);
  const [lon, lat] = visit.target;
  const dy = 1 / 111320, dx = dy / Math.cos(lat * Math.PI / 180);
  return [
    Math.min(lon - dx * 32, ...points.map((p) => p[0] - dx * 12)),
    Math.min(lat - dy * 32, ...points.map((p) => p[1] - dy * 12)),
    Math.max(lon + dx * 32, ...points.map((p) => p[0] + dx * 12)),
    Math.max(lat + dy * 32, ...points.map((p) => p[1] + dy * 12)),
  ];
}

export async function fetchNysTiles(bounds: Bounds): Promise<RasterTile[]> {
  const [w, s, e, n] = bounds;
  const { x, y } = projectPoint([w, s], [e, n]);
  const columns = Math.min(4, Math.ceil(x / 115));
  const rows = Math.min(4, Math.ceil(y / 115));
  return Promise.all(Array.from({ length: rows * columns }, async (_, i) => {
    const column = i % columns, row = Math.floor(i / columns);
    const b: Bounds = [w + column / columns * (e - w), s + row / rows * (n - s),
      w + (column + 1) / columns * (e - w), s + (row + 1) / rows * (n - s)];
    const size = (meters: number) => Math.min(768, Math.max(128, Math.ceil(meters / 0.30)));
    const url = new URL(`${NYS}/export`);
    url.search = new URLSearchParams({
      bbox: b.join(','), bboxSR: '4326', imageSR: '4326',
      size: `${size(x / columns)},${size(y / rows)}`, format: 'png32', transparent: 'true', f: 'image',
    }).toString();
    // ArcGIS adjusts the bbox when the requested pixel and extent aspect ratios differ.
    // Read the matching returned extent to keep the imagery registered with the parcel.
    const descriptor = new URL(url);
    descriptor.searchParams.set('f', 'json');
    const [response, extentReply] = await Promise.all([
      nativeFetchBytes(url.href, { timeoutSecs: 30 }), nativeFetchText(descriptor.href, { timeoutSecs: 20 }),
    ]);
    if (response.status !== 200 || !response.contentType.startsWith('image/')) throw new Error('NYS orthoimagery is unavailable.');
    const blob = new Blob([response.bytes.buffer as ArrayBuffer], { type: response.contentType });
    const { extent } = JSON.parse(extentReply.text) as { extent?: { xmin: number; ymin: number; xmax: number; ymax: number } };
    if (!extent || ![extent.xmin, extent.ymin, extent.xmax, extent.ymax].every(Number.isFinite)) throw new Error('NYS imagery has no usable map extent.');
    return { id: `nys-${i}`, bounds: [extent.xmin, extent.ymin, extent.xmax, extent.ymax], blob };
  }));
}

const zoom = 19;
const tileCount = 2 ** zoom;
const esri = IMAGERY_SOURCES.find((source) => source.id === 'esri')!;
const latTile = (lat: number) => (1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * tileCount;
const tileLat = (y: number) => Math.atan(Math.sinh(Math.PI * (1 - 2 * y / tileCount))) * 180 / Math.PI;
const lonTile = (lon: number) => (lon + 180) / 360 * tileCount;
const tileLon = (x: number) => x / tileCount * 360 - 180;
export function esriTiles(bounds: Bounds) {
  const [w, s, e, n] = bounds;
  const left = Math.floor(lonTile(w)), top = Math.floor(latTile(n));
  const cols = Math.floor(lonTile(e)) - left + 1, rows = Math.floor(latTile(s)) - top + 1;
  if (cols * rows > 48) return [];
  return Array.from({ length: cols * rows }, (_, index) => {
    const x = left + index % cols, y = top + Math.floor(index / cols);
    return {
      id: `esri-${x}-${y}`, bounds: [tileLon(x), tileLat(y + 1), tileLon(x + 1), tileLat(y)] as Bounds,
      url: esri.url.replace('{z}', String(zoom)).replace('{x}', String(x)).replace('{y}', String(y)),
    };
  });
}

export async function downloadPack(visit: Visit, previous: JobPack | undefined, progress: (s: string) => void): Promise<JobPack> {
  const bounds = packBounds(visit);
  const [w, s, e, n] = bounds;
  const center: Position = [(w + e) / 2, (s + n) / 2];
  const { x, y } = projectPoint([w, s], [e, n]);
  const span = Math.max(x, y) + 3;
  const dLat = span / 2 / 111320;
  const dLon = dLat / Math.cos(center[1] * Math.PI / 180);
  const size = Math.min(361, Math.ceil(span) + 1);

  const buildings = async () => {
    const [lon, lat] = center;
    const radius = Math.hypot(x, y) / 2;
    try {
      const records = await fetchUSAStructuresNear(lat, lon, radius);
      if (records.length) return records;
      // The primary service successfully reported no footprints. Try the supplemental source too.
      try { return await osmBuildings(lat, lon, radius); } catch { return []; }
    } catch {
      return osmBuildings(lat, lon, radius);
    }
  };
  progress('Downloading imagery, terrain and footprints…');
  const [imagery, elevation, structures] = await Promise.allSettled([
    previous?.tiles.length ? previous.tiles : fetchNysTiles(bounds),
    previous?.terrain ?? fetch3DEP(center[1], center[0], span, size).then((grid) => grid ? {
      bounds: [center[0] - dLon, center[1] - dLat, center[0] + dLon, center[1] + dLat] as Bounds,
      size, values: Array.from(grid),
    } : null),
    previous?.buildings ?? buildings(),
  ]);
  const pack: JobPack = {
    bounds, imagery: NYS_CREDIT,
    tiles: imagery.status === 'fulfilled' ? imagery.value : [],
    buildings: structures.status === 'fulfilled' ? structures.value : null,
    terrain: elevation.status === 'fulfilled' ? elevation.value : null,
  };
  if (pack.tiles.length && pack.terrain && pack.buildings !== null && visit.parcel) pack.savedAt = Date.now();
  return pack;
}

async function osmBuildings(lat: number, lon: number, radius: number) {
  const rings = await fetchBuildings(lat, lon, radius);
  return rings.map((ring) => {
    const outline = ring.map(({ x, y }) => [lat + y / 111319.4908, lon + x / (111319.4908 * Math.cos(lat * Math.PI / 180))] as [number, number]);
    const center = outline.reduce(([a, b], [c, d]) => [a + c / outline.length, b + d / outline.length], [0, 0]);
    return { outline, lat: center[0], lon: center[1], source: 'OpenStreetMap' };
  });
}

export function buildingsOnSite(visit: Visit, pack?: JobPack) {
  return (pack?.buildings ?? []).map((record) => ({
    record,
    points: openRing(record.outline.map(([lat, lon]) => [lon, lat] as Position)),
  })).filter(({ points, record }) => {
    if (points.length < 3) return false;
    if (visit.parcel) return inParcel(visit.parcel, [record.lon, record.lat]) || points.some((p) => inParcel(visit.parcel!, p));
    return distance(visit.target, [record.lon, record.lat]) < 25;
  }).sort((a, b) => Number(contains(b.points, visit.target)) - Number(contains(a.points, visit.target))
    || distance([a.record.lon, a.record.lat], visit.target) - distance([b.record.lon, b.record.lat], visit.target));
}
