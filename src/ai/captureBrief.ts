// Capture brief: a short, plain-text note for the AI design steps (the layout step in runDesignAgent and
// planProposals) saying which property inputs exist, which are missing or failed, and how much to trust each.
// Built in code from the capture report and the field-visit photo list; no model call and no images here
// (reviewing the images themselves stays with the frontier model upstream). Pure: no I/O, no store.
//
// Trust order: 1) field-visit photos taken on site, 2) Google Street View and other paid imagery,
// 3) cheap public data (aerial tiles, OpenStreetMap, USGS 3DEP lidar and terrain, county parcels).
import type { CaptureImageRef, CaptureReportLite, FieldPhotoRef, Project } from '../model/types';

export interface CaptureBriefInput {
  /** The PropertyReport (metadata.json) or the trimmed copy kept on the project. */
  report: CaptureReportLite;
  /** Photos taken by hand on site. Empty when there was no field visit. */
  fieldPhotos: FieldPhotoRef[];
}

/** Images Groundwork Field writes into its package's images[] (kind 'street', but taken on site). */
export const FIELD_PHOTO_SOURCE = 'Groundwork Field';

const MAX_LINES = 15;

const day = (iso?: string) => (iso ? iso.slice(0, 10) : '');
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const isPaid = (im: CaptureImageRef) => /google/i.test(im.source);

/** The year a 3DEP survey was flown, when its name carries one (e.g. "NY_FEMA_R2_Central_2018"). */
export function surveyYear(survey: string): number | undefined {
  const years = (survey.match(/(?:19|20)\d{2}/g) ?? []).map(Number).filter((y) => y >= 1995 && y <= 2100);
  return years.length ? Math.max(...years) : undefined;
}

/** Coarse terrain: the ~5 m Terrarium fallback rather than 1 m 3DEP bare earth. */
export function isCoarseTerrain(source?: string): boolean {
  return !!source && /coarse|terrarium/i.test(source);
}

function photoLabel(p: FieldPhotoRef): string {
  const extra = [day(p.date), p.caption && clip(p.caption, 50), p.note && `note: ${clip(p.note, 70)}`].filter(Boolean);
  return extra.length ? `${p.file} (${extra.join(', ')})` : p.file;
}

function imageLabel(im: CaptureImageRef): string {
  const d = day(im.date);
  return d ? `${im.file} (${d})` : im.file;
}

/** The capture brief, 10-15 short lines, or '' when there is nothing captured to describe. */
export function buildCaptureBrief(input: CaptureBriefInput): string {
  const r = input.report;
  const photos = input.fieldPhotos.filter((p) => p && typeof p.file === 'string' && p.file);
  const photoFiles = new Set(photos.map((p) => p.file));
  const images = (r.images ?? []).filter((im) => im && im.file && !photoFiles.has(im.file) && im.source !== FIELD_PHOTO_SOURCE);
  const street = images.filter((im) => im.kind === 'street');
  const paidAerial = images.filter((im) => (im.kind === 'aerial' || im.kind === 'map') && isPaid(im));
  const publicAerial = images.filter((im) => (im.kind === 'aerial' || im.kind === 'map') && !isPaid(im));
  const sheets = images.filter((im) => im.kind === 'contact-sheet');

  const hasPhotos = photos.length > 0;
  const hasStreet = street.length > 0;
  const hasFootprint = (r.footprint?.length ?? 0) > 2;
  const hasParcelLine = (r.parcelOutline?.length ?? 0) > 2;
  const lidar = r.lidar;
  const year = lidar ? surveyYear(lidar.survey) : undefined;
  const coarse = isCoarseTerrain(r.terrainSource);
  const check = r.addressCheck;
  const mismatch = check?.verdict === 'mismatch';

  const head: string[] = [];
  if (mismatch) {
    head.push(`WARNING: the address check found a mismatch: ${clip(check.summary || 'the records and photos disagree on the house number', 180)} Confirm this is the right property before designing; until then don't trust the parcel, outline or street views as this lot's.`);
  }
  const when = day(r.createdAt);
  head.push(`Capture of ${r.resolvedAddress || r.address}${when ? `, ${when}` : ''}${hasPhotos ? ', plus a field visit' : ''}.`);
  head.push('Task: use Groundwork (via its MCP server tools) to build and render a 3D landscaping design for this property from the inputs below.');

  // What's there
  const have: string[] = [];
  if (hasPhotos) have.push(plural(photos.length, 'field-visit photo'));
  if (hasStreet) have.push(plural(street.length, 'Street View photo'));
  if (paidAerial.length) have.push(plural(paidAerial.length, 'Google satellite image'));
  if (publicAerial.length) have.push(plural(publicAerial.length, 'public aerial/map image'));
  if (hasFootprint) have.push('building outline');
  if (hasParcelLine) have.push(`parcel outline${r.parcel?.source ? ` (${clip(r.parcel.source, 40)})` : ''}`);
  if (lidar) have.push(`lidar (${clip(lidar.survey, 50)}${year ? `, ${year}` : ''}; ${plural(lidar.trees.length, 'tree')})`);
  if (r.terrainSource) have.push(`terrain: ${clip(r.terrainSource, 60)}`);
  if (check?.verdict === 'confirmed') have.push('address confirmed');
  head.push(`Available: ${have.length ? have.join('; ') : 'nothing beyond the address'}.`);

  // What's not
  const missing: string[] = [];
  if (!hasPhotos) missing.push('field-visit photos');
  if (!hasStreet) missing.push('street views');
  if (!publicAerial.length && !paidAerial.length) missing.push('aerial imagery');
  if (!hasFootprint) missing.push('building outline');
  if (!hasParcelLine) missing.push('parcel outline');
  if (!lidar) missing.push('lidar');
  if (!r.terrainSource) missing.push('terrain source');
  head.push(`Missing: ${missing.length ? missing.join(', ') : 'nothing major'}.`);

  // What failed or is flagged
  const flagged: string[] = [];
  if (r.osmLookupError) flagged.push(`OpenStreetMap lookup failed (${clip(r.osmLookupError, 80)})`);
  if (coarse) flagged.push('terrain is the coarse fallback, not 1 m lidar bare earth');
  if (check?.verdict === 'unverified') flagged.push(`address unverified${check.summary ? ` (${clip(check.summary, 80)})` : ''}`);
  if (flagged.length) head.push(`Failed or flagged: ${flagged.join('; ')}.`);

  // Trust order
  const order = [
    'Trust order:',
    hasPhotos
      ? `1) HIGHEST, field-visit photos taken on site: the most landscaping detail (existing plants and their condition, beds, edging, hardscape materials, grades, drainage, fences, problem areas). Where they conflict with anything else, trust them.`
      : `1) HIGHEST, field-visit photos taken on site: none for this property.`,
    hasStreet || paidAerial.length
      ? `2) HIGH, Street View and other paid imagery (costly to reacquire): use for the facade, entries, the street-facing yard and anything the field photos don't cover.`
      : `2) HIGH, Street View and other paid imagery: none captured.`,
    `3) LOW, cheap public backup (aerial tiles, OpenStreetMap, USGS 3DEP lidar and terrain, county parcel): use for geometry, positions, sizes, grades and lot lines. ${lidar ? (year ? `Lidar was flown in ${year}; plants may have grown or gone since.` : 'Lidar survey date unknown; plants may have changed since.') : ''} OpenStreetMap misses small things (beds, edging, shrubs, small trees, fences).`.replace(/\s+/g, ' '),
  ];

  // Adaptive rules
  const rules: string[] = [];
  if (!hasPhotos && hasStreet) rules.push('No field photos: rely on the street views for landscaping detail and keep plant and bed changes conservative.');
  if (!hasPhotos && !hasStreet) rules.push("No field photos or street views: rely on the aerial plus lidar and don't assume facade or planting details; keep plant and bed changes conservative.");
  if (hasPhotos && !hasStreet) rules.push('No street views: use the field photos for the facade and street side where they show it; elsewhere rely on the aerial.');
  if (!lidar) rules.push('No lidar: treat building heights and tree sizes as estimates.');
  if (!hasParcelLine) rules.push('No parcel outline: keep new work well inside the visible yard, clear of where the lot lines could be.');
  if (coarse) rules.push('Coarse terrain: treat grades and slopes as approximate.');
  if (r.osmLookupError) rules.push('OpenStreetMap failed: a missing outline or feature means unknown, not absent.');

  // File names, so the model never invents one
  const files: string[] = [];
  if (hasPhotos) files.push(`Field photo files: ${photos.map(photoLabel).join('; ')}.`);
  if (hasStreet) files.push(`Street View files: ${street.map(imageLabel).join('; ')}.`);
  const aerialFiles = [...paidAerial, ...publicAerial].map(imageLabel);
  if (aerialFiles.length || sheets.length) {
    files.push(`Aerial/map files: ${aerialFiles.join('; ') || 'none'}${sheets.length ? `. Contact sheets (overviews only): ${sheets.map((s) => s.file).join('; ')}` : ''}.`);
  }
  files.push(files.length ? 'Refer to images only by the file names above; do not invent others.' : 'No image files were captured; do not refer to any image by name.');

  // Keep it to MAX_LINES: fold the rules into one line if there are too many.
  const fixed = head.length + order.length + files.length;
  const ruleLines = fixed + rules.length > MAX_LINES && rules.length > 1 ? [`Rules: ${rules.join(' ')}`] : rules;
  return [...head, ...order, ...ruleLines, ...files].join('\n');
}

/** The brief for an open design, or '' when it has no capture (older projects, hand-drawn designs). */
export function captureBriefForProject(p: Pick<Project, 'capture'>): string {
  const c = p.capture;
  if (!c || !c.report || !Array.isArray(c.report.images)) return '';
  return buildCaptureBrief({ report: c.report, fieldPhotos: Array.isArray(c.fieldPhotos) ? c.fieldPhotos : [] });
}
