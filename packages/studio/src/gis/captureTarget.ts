// Target building selection and address verification for Property Capture,
// ported from Landscape Logics for Mac's CaptureTarget.swift, PropertyReport.swift, and StreetViewShots.swift.

import { centroid, distToPolyline, pointInPolygon } from '../geom/path';
import type { Vec2 } from '../model/types';
import { ParsedAddress, titleCaseWords, type BuildingRecord } from './publicRecords';

export type AddressCheckVerdict = 'confirmed' | 'mismatch' | 'unverified';

export interface AddressSighting {
  file: string;
  numbers: string[];
  /** The building the photo was aimed at ("target" or neighbor address), when known. */
  building?: string;
}

export interface AddressCheck {
  typedNumber?: string;
  /** Address on the building record chosen as the target. */
  recordAddress?: string;
  parcelAddress?: string;
  /** House numbers read in street-level photos. */
  sightings: AddressSighting[];
  /** Addresses of surrounding buildings for orientation. */
  neighborAddresses: string[];
  verdict: AddressCheckVerdict;
  summary: string;
}

export interface TargetChoice {
  outline?: Vec2[];
  tags: Record<string, string>;
  record?: BuildingRecord;
  /** Index of the OpenStreetMap building used or matched, if any. */
  osmIndex?: number;
  method: string;
  note?: string;
}

/** "472" or "12B" -> itself; single digits, leading zero, years/phone fragments -> undefined. */
export function houseNumberToken(raw: string): string | undefined {
  const m = raw.match(/^([1-9][0-9]{1,5})([A-Z]?)$/);
  return m ? raw : undefined;
}

/** Same length and differing in exactly one character (e.g. "412" vs "472"): likely OCR misread. */
export function probablyMisread(a: string, b: string): boolean {
  if (a.length !== b.length || a === b) return false;
  let diffs = 0;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) diffs++;
  }
  return diffs === 1;
}

/**
 * Picks the target building outline.
 * Priority:
 * 1) Explicit map pick (`pick`) -> USA Structures within 15 m, else OpenStreetMap within 15 m
 * 2) USA Structures building record matching the typed street number & street name
 * 3) USA Structures building containing or within 35 m of the geocoded point, with OpenStreetMap as fallback
 * Whenever a USA Structures outline is chosen and an OpenStreetMap building overlaps it, OSM tags
 * (roof:shape, building:material, building:levels, etc.) are merged onto `choice.tags`.
 */
export function chooseCaptureTarget(params: {
  address: string;
  pick?: Vec2;
  osm: Array<{ outline: Vec2[]; tags: Record<string, string> }>;
  records: Array<{ record: BuildingRecord; outline: Vec2[] }>;
}): TargetChoice {
  const { address, pick, osm, records } = params;
  const typed = new ParsedAddress(address);

  const near = (p: Vec2, list: Vec2[][], within: number): number | undefined => {
    const insideIdx = list.findIndex((poly) => poly.length >= 3 && pointInPolygon(p, poly));
    if (insideIdx >= 0) return insideIdx;
    let bestIdx = -1;
    let bestDist = Infinity;
    for (let i = 0; i < list.length; i++) {
      if (list[i].length < 3) continue;
      const d = distToPolyline(p, list[i], true);
      if (d < bestDist) {
        bestDist = d;
        bestIdx = i;
      }
    }
    return bestIdx >= 0 && bestDist <= within ? bestIdx : undefined;
  };

  const osmFor = (outline: Vec2[]): number | undefined => {
    const c = centroid(outline);
    const idx = osm.findIndex((o) => o.outline.length >= 3 && (pointInPolygon(c, o.outline) || pointInPolygon(centroid(o.outline), outline)));
    return idx >= 0 ? idx : undefined;
  };

  const choice: TargetChoice = { tags: {}, method: '' };

  const takeRecord = (i: number) => {
    choice.record = records[i].record;
    choice.outline = records[i].outline;
    const o = osmFor(records[i].outline);
    if (o !== undefined) {
      choice.osmIndex = o;
      choice.tags = osm[o].tags;
    }
  };

  const takeOsm = (i: number) => {
    choice.osmIndex = i;
    choice.outline = osm[i].outline;
    choice.tags = osm[i].tags;
    const c = centroid(osm[i].outline);
    const r = records.findIndex((rec) => rec.outline.length >= 3 && pointInPolygon(c, rec.outline));
    if (r >= 0) choice.record = records[r].record;
  };

  if (pick) {
    choice.method = 'picked on the map';
    const recIdx = near(pick, records.map((r) => r.outline), 15);
    if (recIdx !== undefined) {
      takeRecord(recIdx);
    } else {
      const osmIdx = near(pick, osm.map((o) => o.outline), 15);
      if (osmIdx !== undefined) takeOsm(osmIdx);
    }
    return choice;
  }

  if (typed.number !== undefined) {
    const addrIdx = records.findIndex((r) => (r.record.address ? new ParsedAddress(r.record.address).same(typed) : false));
    if (addrIdx >= 0) {
      takeRecord(addrIdx);
      choice.method = 'building record with this address (USA Structures)';
      return choice;
    }
  }

  const origin: Vec2 = { x: 0, y: 0 };
  const recNearIdx = near(origin, records.map((r) => r.outline), 35);
  if (recNearIdx !== undefined) {
    takeRecord(recNearIdx);
  } else {
    const osmNearIdx = near(origin, osm.map((o) => o.outline), 35);
    if (osmNearIdx !== undefined) takeOsm(osmNearIdx);
  }
  choice.method = choice.outline === undefined ? 'geocoded point (no building found)' : 'nearest building to the geocoded address';

  if (typed.number !== undefined && records.length > 0) {
    const sameStreet = records
      .map((r) => r.record.address)
      .filter((a): a is string => Boolean(a) && new ParsedAddress(a!).sameStreet(typed));
    const numbers = Array.from(
      new Set(
        sameStreet
          .map((a) => new ParsedAddress(a).number)
          .filter((n): n is string => Boolean(n)),
      ),
    ).sort((a, b) => ( parseInt(a, 10) || 0 ) - ( parseInt(b, 10) || 0 ));
    if (numbers.length > 0) {
      const streetLabel = typed.street ? titleCaseWords(typed.street) : 'this street';
      const recSuffix = choice.record?.address ? ` (${choice.record.address})` : '';
      choice.note =
        `No building record near here has the number ${typed.number} on ${streetLabel}; ` +
        `nearby buildings on that street are numbered ${numbers.slice(0, 10).join(', ')}. ` +
        `Images aim at the building nearest to the geocoded address${recSuffix}. ` +
        `Check that it is the right house, or pick it on the map.`;
    }
  }

  return choice;
}

/** Weighs the building record, tax parcel, and any house numbers read in photos. */
export function judgeAddressCheck(input: Partial<AddressCheck>, typed: string): AddressCheck {
  const c: AddressCheck = {
    typedNumber: input.typedNumber,
    recordAddress: input.recordAddress,
    parcelAddress: input.parcelAddress,
    sightings: input.sightings ? [...input.sightings] : [],
    neighborAddresses: input.neighborAddresses ? [...input.neighborAddresses] : [],
    verdict: input.verdict ?? 'unverified',
    summary: input.summary ?? '',
  };
  const t = new ParsedAddress(typed);
  const n = t.number;
  if (!n) {
    c.verdict = 'unverified';
    c.summary = "No house number was typed, so the address couldn't be checked.";
    return c;
  }

  const lines: string[] = [];
  const recordSame = c.recordAddress !== undefined ? new ParsedAddress(c.recordAddress).same(t) : undefined;
  const parcelSame = c.parcelAddress !== undefined ? new ParsedAddress(c.parcelAddress).same(t) : undefined;
  const onTarget = c.sightings.filter((s) => s.building === 'target');
  const photoSame = onTarget.some((s) => s.numbers.includes(n));
  const readOther = onTarget.flatMap((s) => s.numbers).filter((num) => num !== n);
  const misreads = readOther.filter((num) => probablyMisread(num, n));
  const photoOther = readOther.filter((num) => !probablyMisread(num, n));

  if (c.recordAddress !== undefined) {
    lines.push(`Building record: ${c.recordAddress}${recordSame ? ' (matches)' : ` (does not match ${n})`}`);
  }
  if (c.parcelAddress !== undefined) {
    lines.push(`Tax parcel: ${c.parcelAddress}${parcelSame ? ' (matches)' : ` (does not match ${n})`}`);
  }
  if (photoSame) {
    lines.push(`House number ${n} read in a close-up photo of this building`);
  }
  if (!photoSame && photoOther.length > 0) {
    lines.push(`A close-up photo of this building shows the number ${photoOther[0]}`);
  }
  if (!photoSame && photoOther.length === 0 && misreads.length > 0) {
    lines.push(`A close-up photo of this building reads ${misreads[0]}, probably ${n} misread`);
  }

  if ((recordSame === true || parcelSame === true || photoSame) && (photoSame || photoOther.length === 0)) {
    c.verdict = 'confirmed';
  } else if (recordSame === false || parcelSame === false || photoOther.length > 0) {
    c.verdict = 'mismatch';
  } else {
    c.verdict = 'unverified';
    lines.push(`No building record, parcel or photo confirmed the number ${n}`);
  }
  c.summary = `${lines.join('. ')}.`;
  return c;
}
