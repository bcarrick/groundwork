// Public records for Property Capture, ported from Landscape Logics for Mac's PublicRecords.swift:
// - Building outlines with addresses from FEMA / ORNL / USGS USA Structures (ArcGIS FeatureServer)
// - County tax parcels & assessor details (Monroe County, NY known layer + ArcGIS Online discovery)
// Property owner fields are intentionally never read or stored.

import { nativeFetchText } from '@landscapelogics/platform';

export interface ArcGISFeature {
  attributes: Record<string, string>;
  /** Outer ring first, as [lon, lat] pairs in WGS84. */
  rings: number[][][];
}

export interface ArcGISQueryOptions {
  point?: { lat: number; lon: number };
  envelope?: { minLon: number; minLat: number; maxLon: number; maxLat: number };
  where?: string;
  fields?: string;
  geometry?: boolean;
  timeoutSecs?: number;
}

/** Queries an ArcGIS REST FeatureServer/MapServer layer by point or WGS84 envelope. */
export async function queryArcGIS(layer: string, opts: ArcGISQueryOptions = {}): Promise<ArcGISFeature[]> {
  const base = layer.endsWith('/query') ? layer : `${layer}/query`;
  const params = new URLSearchParams();
  params.set('outFields', opts.fields ?? '*');
  params.set('returnGeometry', (opts.geometry ?? true) ? 'true' : 'false');
  params.set('outSR', '4326');
  params.set('f', 'json');
  if (opts.point) {
    params.set('geometry', `${opts.point.lon},${opts.point.lat}`);
    params.set('geometryType', 'esriGeometryPoint');
    params.set('inSR', '4326');
    params.set('spatialRel', 'esriSpatialRelIntersects');
  } else if (opts.envelope) {
    const e = opts.envelope;
    params.set('geometry', `${e.minLon},${e.minLat},${e.maxLon},${e.maxLat}`);
    params.set('geometryType', 'esriGeometryEnvelope');
    params.set('inSR', '4326');
    params.set('spatialRel', 'esriSpatialRelIntersects');
  }
  params.set('where', opts.where ?? '1=1');

  const res = await nativeFetchText(`${base}?${params.toString()}`, {
    timeoutSecs: opts.timeoutSecs ?? 30,
  });
  if (res.status !== 200) {
    throw new Error(`The service returned HTTP ${res.status}.`);
  }
  let obj: Record<string, unknown>;
  try {
    obj = JSON.parse(res.text) as Record<string, unknown>;
  } catch {
    throw new Error('The service returned no JSON.');
  }
  if (obj.error && typeof obj.error === 'object') {
    const msg = (obj.error as Record<string, unknown>).message;
    throw new Error(`The service failed: ${typeof msg === 'string' ? msg : 'unknown error'}`);
  }
  const feats = Array.isArray(obj.features) ? (obj.features as Array<Record<string, unknown>>) : [];
  return feats.map((f) => {
    const attrs: Record<string, string> = {};
    const rawAttrs = f.attributes && typeof f.attributes === 'object' ? (f.attributes as Record<string, unknown>) : {};
    for (const [k, v] of Object.entries(rawAttrs)) {
      if (v === null || v === undefined) continue;
      attrs[k] = String(v);
    }
    const g = f.geometry && typeof f.geometry === 'object' ? (f.geometry as Record<string, unknown>) : undefined;
    const rings = Array.isArray(g?.rings) ? (g.rings as number[][][]) : [];
    return { attributes: attrs, rings };
  });
}

// ---------------------------------------------------------------- Addresses

const STREET_SUFFIXES = new Set([
  'LANE', 'LN', 'ROAD', 'RD', 'STREET', 'ST', 'DRIVE', 'DR', 'AVENUE', 'AVE', 'AV', 'COURT', 'CT',
  'CIRCLE', 'CIR', 'BOULEVARD', 'BLVD', 'PLACE', 'PL', 'WAY', 'TERRACE', 'TER', 'TRAIL', 'TRL',
  'PARKWAY', 'PKWY', 'RISE', 'RUN', 'HIGHWAY', 'HWY', 'LOOP', 'PATH', 'PIKE', 'ROW', 'SQUARE', 'SQ',
  'CROSSING', 'XING', 'COVE', 'CV', 'POINT', 'PT',
]);

const DIRECTIONS = new Set(['N', 'S', 'E', 'W', 'NE', 'NW', 'SE', 'SW', 'NORTH', 'SOUTH', 'EAST', 'WEST']);

export function titleCaseWords(s: string): string {
  return s
    .toLowerCase()
    .replace(/(?:^|[\s-])([a-z])/g, (m) => m.toUpperCase());
}

/** Parses the first line of an address: "478 Aria Lane, Webster NY" -> number "478", street "ARIA". */
export class ParsedAddress {
  readonly number?: string;
  readonly street?: string;

  constructor(address: string) {
    const commaIdx = address.indexOf(',');
    const first = commaIdx >= 0 ? address.slice(0, commaIdx) : address;
    const words = first
      .toUpperCase()
      .replace(/\./g, ' ')
      .split(/[ \t]+/)
      .filter(Boolean);

    if (words.length > 0 && /^[0-9]/.test(words[0])) {
      const m = words[0].match(/^[0-9A-Z-]+/);
      this.number = m ? m[0] : words[0];
      words.shift();
    }
    if (words.length > 1 && DIRECTIONS.has(words[0])) {
      words.shift();
    }
    while (words.length > 1 && (STREET_SUFFIXES.has(words[words.length - 1]) || DIRECTIONS.has(words[words.length - 1]))) {
      words.pop();
    }
    this.street = words.length > 0 ? words.join(' ') : undefined;
  }

  sameStreet(other: ParsedAddress): boolean {
    if (!this.street || !other.street) return false;
    return this.street === other.street || this.street.startsWith(other.street) || other.street.startsWith(this.street);
  }

  same(other: ParsedAddress): boolean {
    return this.number !== undefined && this.number === other.number && this.sameStreet(other);
  }
}

// ---------------------------------------------------------------- Buildings (Esri / FEMA USA Structures)

export interface BuildingRecord {
  address?: string;
  lat: number;
  lon: number;
  /** Building outline as [lat, lon] pairs in WGS84. */
  outline: [number, number][];
  areaM2?: number;
  heightM?: number;
  occupancy?: string;
  county?: string;
  state?: string;
  source: string;
}

export const USA_STRUCTURES_LAYER =
  'https://services2.arcgis.com/FiaPA4ga0iQKduv3/arcgis/rest/services/USA_Structures_View/FeatureServer/0';

export const USA_STRUCTURES_CREDIT =
  'Building outlines and addresses: USA Structures (FEMA, ORNL, USGS; public domain)';

const USA_STRUCTURES_FIELDS =
  'PROP_ADDR,PROP_CITY,PROP_ST,PROP_CNTY,HEIGHT,SQMETERS,OCC_CLS,PRIM_OCC,OUTBLDG,LATITUDE,LONGITUDE';

/** Converts ArcGIS USA Structures features into BuildingRecord items. */
export function buildingRecordsFromFeatures(feats: ArcGISFeature[]): BuildingRecord[] {
  const out: BuildingRecord[] = [];
  for (const f of feats) {
    const ring = f.rings[0];
    if (!ring || ring.length < 4) continue;
    const a = f.attributes;
    const outline: [number, number][] = ring.map((pt) => [pt[1], pt[0]]);
    let sumLat = 0;
    let sumLon = 0;
    for (const [la, lo] of outline) {
      sumLat += la;
      sumLon += lo;
    }
    const parsedLat = a.LATITUDE ? Number(a.LATITUDE) : NaN;
    const parsedLon = a.LONGITUDE ? Number(a.LONGITUDE) : NaN;
    const lat = Number.isFinite(parsedLat) ? parsedLat : sumLat / outline.length;
    const lon = Number.isFinite(parsedLon) ? parsedLon : sumLon / outline.length;
    const rawAddr = a.PROP_ADDR?.trim();
    const address = rawAddr ? titleCaseWords(rawAddr) : undefined;
    const occ = [a.PRIM_OCC, a.OUTBLDG].find((v) => v && v.trim().length > 0);
    const sqMeters = a.SQMETERS ? Number(a.SQMETERS) : NaN;
    const height = a.HEIGHT ? Number(a.HEIGHT) : NaN;
    out.push({
      address,
      lat,
      lon,
      outline,
      areaM2: Number.isFinite(sqMeters) ? sqMeters : undefined,
      heightM: Number.isFinite(height) && height > 0 ? height : undefined,
      occupancy: occ || undefined,
      county: a.PROP_CNTY || undefined,
      state: a.PROP_ST || undefined,
      source: 'USA Structures',
    });
  }
  return out;
}

/** Buildings within `radiusM` meters of a WGS84 point (US only), with assigned street addresses. */
export async function fetchUSAStructuresNear(lat: number, lon: number, radiusM: number): Promise<BuildingRecord[]> {
  const dLat = radiusM / 111320;
  const dLon = radiusM / (111320 * Math.cos((lat * Math.PI) / 180));
  const feats = await queryArcGIS(USA_STRUCTURES_LAYER, {
    envelope: {
      minLon: lon - dLon,
      minLat: lat - dLat,
      maxLon: lon + dLon,
      maxLat: lat + dLat,
    },
    fields: USA_STRUCTURES_FIELDS,
  });
  return buildingRecordsFromFeatures(feats);
}

// ---------------------------------------------------------------- Parcels (Monroe County, NY + ArcGIS Online)

export interface ParcelRecord {
  address?: string;
  /** Lot outline as [lat, lon] pairs (outer ring). */
  outline: [number, number][];
  acres?: number;
  yearBuilt?: number;
  stories?: number;
  livingAreaSqFt?: number;
  style?: string;
  exteriorWall?: string;
  bedrooms?: number;
  fullBaths?: number;
  halfBaths?: number;
  basement?: string;
  propertyClass?: string;
  lotDescription?: string;
  frontageFt?: number;
  depthFt?: number;
  parcelID?: string;
  source: string;
  serviceURL: string;
}

export const MONROE_COUNTY_PARCELS_URL =
  'https://services1.arcgis.com/yisUfwZZ4fyubK3R/arcgis/rest/services/Monroe_County_Parcels/FeatureServer/0';

/** Known county parcel layers checked first before searching ArcGIS Online. */
export const KNOWN_PARCEL_LAYERS: Array<{ name: string; url: string }> = [
  {
    name: 'Monroe County, NY',
    url: MONROE_COUNTY_PARCELS_URL,
  },
];

/** Attribute names tried for each field, in order (case-insensitive). Owner fields are never read. */
const PARCEL_FIELD_NAMES: Record<string, string[]> = {
  address: ['PARCELADDRESS', 'SITEADDRESS', 'SITE_ADDR', 'SITUS_ADDR', 'SITUSADDR', 'PROPADDR', 'PROP_ADDR', 'ADDRESS', 'FULLADDR', 'LOC_ADDR', 'PHYADDR'],
  number: ['PARCELADDRESSNUMBER', 'ADDRNUM', 'ADD_NUM', 'HOUSENUM', 'SITUSNUM', 'ST_NUM', 'STREETNUM', 'LOC_ST_NBR'],
  acres: ['ACRES', 'CALC_ACRES', 'ACREAGE', 'GISACRES', 'DEED_ACRES', 'ACRES_CALC', 'LANDACRES'],
  year: ['YEARBUILT', 'YEAR_BUILT', 'YR_BUILT', 'YRBUILT', 'ACTUALYEARBUILT'],
  stories: ['NUMBEROFSTORIES', 'STORIES', 'NUM_STORIES', 'STORY_HGT', 'NO_STORIES'],
  living: ['SQUAREFEETLIVINGAREA', 'SFLA', 'LIVING_AREA', 'LIVINGAREA', 'SQFT_LIV', 'BLDG_SQFT', 'FINISHEDAREA', 'GLA', 'TOTAL_LIVING_AREA'],
  style: ['BUILDINGSTYLE', 'BLDG_STYLE', 'STYLE', 'ARCH_STYLE'],
  wall: ['EXTERIORWALLMATERIAL', 'EXT_WALL', 'EXTWALL', 'EXTERIOR'],
  beds: ['NUMBEROFBEDROOMS', 'BEDROOMS', 'BEDS', 'NUM_BEDS'],
  full: ['NUMBEROFFULLBATHROOMS', 'FULL_BATHS', 'FULLBATHS', 'BATHS_FULL'],
  half: ['NUMBEROFHALFBATHROOMS', 'HALF_BATHS', 'HALFBATHS', 'BATHS_HALF'],
  basement: ['BASEMENTTYPE', 'BASEMENT', 'BSMT_TYPE'],
  class: ['PROPERTYCLASSDESCRIPTION', 'PROP_CLASS_DESC', 'CLASSDSCRP', 'LANDUSE_DESC', 'USE_DESC', 'PROPERTYCLASS', 'PROP_CLASS', 'LANDUSE'],
  lot: ['DESCRIPTION3', 'LEGAL_DESC', 'LEGALDESC', 'SUBDIVISION', 'DESCRIPTION2'],
  frontage: ['FRONTAGEFEET', 'FRONTAGE', 'FRONT_FT'],
  depth: ['DEPTHFEET', 'DEPTH', 'DEPTH_FT'],
  id: ['PRINTKEY', 'PARCEL_ID', 'PARCELID', 'PIN', 'APN', 'SBL', 'TAXPIN', 'PARCELNUMB', 'PARCEL_NUM', 'SBL_ID'],
};

function parcelFieldValue(attrs: Record<string, string>, key: string): string | undefined {
  const upper: Record<string, string> = {};
  for (const [k, v] of Object.entries(attrs)) {
    const uk = k.toUpperCase();
    if (!(uk in upper)) upper[uk] = v;
  }
  for (const name of PARCEL_FIELD_NAMES[key] ?? []) {
    const v = upper[name]?.trim();
    if (v && v !== '0' && v.toUpperCase() !== 'NULL') return v;
  }
  return undefined;
}

export function parcelRecordFromFeature(f: ArcGISFeature, source: string, serviceURL: string): ParcelRecord | undefined {
  const ring = f.rings[0];
  if (!ring || ring.length < 4) return undefined;
  const a = f.attributes;
  const num = (key: string): number | undefined => {
    const raw = parcelFieldValue(a, key);
    if (!raw) return undefined;
    const n = Number(raw.replace(/,/g, ''));
    return Number.isFinite(n) ? n : undefined;
  };
  let addr = parcelFieldValue(a, 'address');
  const houseNum = parcelFieldValue(a, 'number');
  if (houseNum && addr && !addr.startsWith(houseNum)) {
    addr = `${houseNum} ${addr}`;
  }
  const year = num('year');
  const beds = num('beds');
  const full = num('full');
  const half = num('half');
  return {
    address: addr,
    outline: ring.map((pt) => [pt[1], pt[0]]),
    acres: num('acres'),
    yearBuilt: year !== undefined ? Math.trunc(year) : undefined,
    stories: num('stories'),
    livingAreaSqFt: num('living'),
    style: parcelFieldValue(a, 'style'),
    exteriorWall: parcelFieldValue(a, 'wall'),
    bedrooms: beds !== undefined ? Math.trunc(beds) : undefined,
    fullBaths: full !== undefined ? Math.trunc(full) : undefined,
    halfBaths: half !== undefined ? Math.trunc(half) : undefined,
    basement: parcelFieldValue(a, 'basement'),
    propertyClass: parcelFieldValue(a, 'class'),
    lotDescription: parcelFieldValue(a, 'lot'),
    frontageFt: num('frontage'),
    depthFt: num('depth'),
    parcelID: parcelFieldValue(a, 'id'),
    source,
    serviceURL,
  };
}

/** Searches ArcGIS Online for public county parcel FeatureServer/MapServer layers. */
export async function discoverCountyParcelLayers(county: string, state?: string): Promise<string[]> {
  const q = `${county} County ${state ?? ''} parcels type:"Feature Service"`;
  const params = new URLSearchParams({ q, num: '8', f: 'json' });
  try {
    const res = await nativeFetchText(`https://www.arcgis.com/sharing/rest/search?${params.toString()}`, { timeoutSecs: 15 });
    if (res.status !== 200) return [];
    const obj = JSON.parse(res.text) as { results?: Array<Record<string, unknown>> };
    if (!Array.isArray(obj.results)) return [];
    const countyWord = county.toLowerCase();
    const urls: string[] = [];
    for (const r of obj.results) {
      const url = typeof r.url === 'string' ? r.url : '';
      const title = typeof r.title === 'string' ? r.title.toLowerCase() : '';
      const snippet = typeof r.snippet === 'string' ? r.snippet.toLowerCase() : '';
      if (!url || !title.includes('parcel') || title.includes('vacant')) continue;
      if (!title.includes(countyWord) && !snippet.includes(countyWord)) continue;
      urls.push(url.endsWith('FeatureServer') || url.endsWith('MapServer') ? `${url}/0` : url);
    }
    return urls;
  } catch {
    return [];
  }
}

/** Looks up the tax parcel containing (lat, lon): Monroe County & known layers first, then ArcGIS Online discovery. */
export async function fetchParcelAt(
  lat: number,
  lon: number,
  county?: string,
  state?: string,
): Promise<ParcelRecord | undefined> {
  for (const k of KNOWN_PARCEL_LAYERS) {
    try {
      const feats = await queryArcGIS(k.url, { point: { lat, lon }, timeoutSecs: 20 });
      if (feats.length > 0) {
        const rec = parcelRecordFromFeature(feats[0], `${k.name} tax parcels`, k.url);
        if (rec) return rec;
      }
    } catch {
      /* try next layer */
    }
  }
  const cleanCounty = county?.trim();
  if (!cleanCounty) return undefined;
  const discovered = await discoverCountyParcelLayers(cleanCounty, state);
  for (const url of discovered) {
    try {
      const feats = await queryArcGIS(url, { point: { lat, lon }, timeoutSecs: 15 });
      if (feats.length > 0) {
        const rec = parcelRecordFromFeature(feats[0], `${cleanCounty} County parcels (found on ArcGIS Online)`, url);
        if (rec && (rec.address !== undefined || rec.acres !== undefined)) {
          if (!KNOWN_PARCEL_LAYERS.some((k) => k.url === url)) {
            KNOWN_PARCEL_LAYERS.unshift({ name: `${cleanCounty} County`, url });
          }
          return rec;
        }
      }
    } catch {
      /* try next discovered service */
    }
  }
  return undefined;
}
