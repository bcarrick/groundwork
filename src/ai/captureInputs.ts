// Inputs for the capture brief (src/ai/captureBrief.ts), kept on the project as `project.capture`:
//  - compactCaptureReport(): a small copy of a Property Capture report (metadata.json). Set when a capture
//    builds its design (projectFromReport in src/gis/captureDesign.ts).
//  - captureFromFieldVisitMetadata(): the report and the field photos from a Groundwork Field visit package.
//    Field writes "<title>.groundwork/metadata.json" into the ZIP: a PropertyReport whose images[] lists its
//    photos (source "Groundwork Field", kind "street"), plus fieldVisit { photos[], notes[], zones... }.
//    That package (Firebase Storage users/{uid}/fieldVisits/{visitId}/{packageId}) is where field photos
//    reach a project; src/app/fieldVisitImport.ts reads it on import.
// Pure: no I/O.
import type { CaptureImageRef, CaptureReportLite, FieldPhotoRef, ProjectCapture } from '../model/types';
import { FIELD_PHOTO_SOURCE } from './captureBrief';

type Json = Record<string, any>;
const isObj = (v: unknown): v is Json => !!v && typeof v === 'object' && !Array.isArray(v);
const str = (v: unknown, max = 300): string | undefined => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined);
const r1 = (n: number) => Math.round(n * 10) / 10;
const KINDS = new Set(['aerial', 'map', 'street', 'contact-sheet']);
const MAX_NOTES = 20;

function points(v: unknown): [number, number][] | undefined {
  if (!Array.isArray(v)) return undefined;
  const out = v
    .filter((p): p is [number, number] => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]))
    .map(([x, y]) => [r1(x), r1(y)] as [number, number]);
  return out.length ? out : undefined;
}

function heights(v: unknown): { heightM: number }[] {
  return Array.isArray(v) ? v.filter((t) => isObj(t) && Number.isFinite(t.heightM)).map((t) => ({ heightM: r1(t.heightM) })) : [];
}

function image(v: unknown): CaptureImageRef | null {
  if (!isObj(v) || !str(v.file) || !KINDS.has(v.kind)) return null;
  const im: CaptureImageRef = { file: str(v.file)!, kind: v.kind, source: str(v.source, 120) ?? '' };
  if (typeof v.key === 'boolean') im.key = v.key;
  if (str(v.date, 40)) im.date = str(v.date, 40);
  if (str(v.description, 160)) im.description = str(v.description, 160);
  return im;
}

/** A small copy of a capture report: what the brief reads, with point lists rounded and lidar reduced to heights. */
export function compactCaptureReport(r: CaptureReportLite | Json): CaptureReportLite {
  const src = r as Json;
  const out: CaptureReportLite = {
    address: str(src.address) ?? str(src.resolvedAddress) ?? '',
    images: Array.isArray(src.images) ? src.images.map(image).filter((im): im is CaptureImageRef => !!im) : [],
  };
  if (str(src.resolvedAddress)) out.resolvedAddress = str(src.resolvedAddress);
  if (str(src.createdAt, 40)) out.createdAt = str(src.createdAt, 40);
  if (Array.isArray(src.notes)) out.notes = src.notes.map((n: unknown) => str(n)).filter(Boolean).slice(0, MAX_NOTES) as string[];
  if (Array.isArray(src.sources)) out.sources = src.sources.map((n: unknown) => str(n, 160)).filter(Boolean).slice(0, MAX_NOTES) as string[];
  if (str(src.osmLookupError)) out.osmLookupError = str(src.osmLookupError);
  const fp = points(src.footprint);
  if (fp) out.footprint = fp;
  if (isObj(src.parcel)) {
    const parcel = { source: str(src.parcel.source, 160), address: str(src.parcel.address, 160), parcelID: str(src.parcel.parcelID, 80) };
    out.parcel = Object.fromEntries(Object.entries(parcel).filter(([, v]) => v !== undefined));
  }
  const lot = points(src.parcelOutline);
  if (lot) out.parcelOutline = lot;
  if (isObj(src.lidar) && typeof src.lidar.survey === 'string') {
    out.lidar = { survey: src.lidar.survey.slice(0, 120), trees: heights(src.lidar.trees), shrubs: heights(src.lidar.shrubs) };
    if (Array.isArray(src.lidar.notes)) out.lidar.notes = src.lidar.notes.map((n: unknown) => str(n)).filter(Boolean).slice(0, 5) as string[];
  }
  if (str(src.terrainSource, 160)) out.terrainSource = str(src.terrainSource, 160);
  const c = src.addressCheck;
  if (isObj(c) && (c.verdict === 'confirmed' || c.verdict === 'mismatch' || c.verdict === 'unverified')) {
    out.addressCheck = { verdict: c.verdict, summary: str(c.summary, 400) ?? '' };
  }
  if (str(src.designFile)) out.designFile = str(src.designFile);
  return out;
}

const isoFromMs = (v: unknown): string | undefined => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? new Date(v).toISOString() : undefined);

/**
 * The capture inputs in a Groundwork Field package's metadata.json: the report (without the field photos in
 * images[]) and the photos with their dates, zone/checkpoint captions and same-zone notes. Null if it isn't one.
 */
export function captureFromFieldVisitMetadata(meta: unknown): ProjectCapture | null {
  if (!isObj(meta) || !Array.isArray(meta.images)) return null;
  const fv = isObj(meta.fieldVisit) ? meta.fieldVisit : {};
  const byFile = new Map<string, Json>();
  for (const im of meta.images) if (isObj(im) && typeof im.file === 'string') byFile.set(im.file, im);

  const notesByZone = new Map<string, string[]>();
  for (const n of Array.isArray(fv.notes) ? fv.notes : []) {
    const text = isObj(n) ? str(n.text, 200) : undefined;
    if (!text || typeof n.zoneId !== 'string') continue;
    notesByZone.set(n.zoneId, [...(notesByZone.get(n.zoneId) ?? []), text]);
  }

  const photos: FieldPhotoRef[] = [];
  const seen = new Set<string>();
  const add = (file: string, date?: string, caption?: string, note?: string) => {
    if (seen.has(file)) return;
    seen.add(file);
    const p: FieldPhotoRef = { file };
    if (date) p.date = date;
    if (caption) p.caption = caption;
    if (note) p.note = note;
    photos.push(p);
  };
  for (const ph of Array.isArray(fv.photos) ? fv.photos : []) {
    if (!isObj(ph)) continue;
    const file = str(ph.file) ?? (str(ph.id, 80) ? `photos/${str(ph.id, 80)}.jpg` : undefined);
    if (!file) continue;
    const im = byFile.get(file);
    const zoneNotes = typeof ph.zoneId === 'string' ? notesByZone.get(ph.zoneId) : undefined;
    add(file, isoFromMs(ph.created) ?? str(im?.date, 40), str(im?.description, 120), zoneNotes?.join(' / ').slice(0, 200));
  }
  // Older packages without fieldVisit.photos: the photos are still in images[], marked by their source.
  for (const im of meta.images) {
    if (isObj(im) && im.source === FIELD_PHOTO_SOURCE && str(im.file)) add(str(im.file)!, str(im.date, 40), str(im.description, 120));
  }

  const report = compactCaptureReport(meta);
  report.images = report.images.filter((im) => im.source !== FIELD_PHOTO_SOURCE && !seen.has(im.file));
  if (!report.address) report.address = str(fv.title) ?? '';
  return { report, fieldPhotos: photos, fieldPhotoSource: 'field-visit' };
}

/**
 * A visit's capture combined with the linked project's: a richer Property Capture report on the linked project
 * (street views, lidar) is kept, with the visit's notes added; the field photos always come from the visit.
 */
export function mergeCaptures(visit: ProjectCapture | null, linked?: ProjectCapture | null): ProjectCapture | undefined {
  if (!visit) return linked ?? undefined;
  if (!linked?.report) return visit;
  const notes = [...(linked.report.notes ?? []), ...(visit.report.notes ?? [])].slice(0, MAX_NOTES);
  return {
    report: { ...linked.report, notes },
    fieldPhotos: [...visit.fieldPhotos, ...(linked.fieldPhotos ?? []).filter((p) => !visit.fieldPhotos.some((v) => v.file === p.file))],
    fieldPhotoSource: 'field-visit',
  };
}
