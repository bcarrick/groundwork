import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from 'fflate';
import { ensureCCWPath } from '@landscapelogics/studio/geom/path';
import { captureFolderName, designFileName, projectFromReport, settleCaptureProject } from '@landscapelogics/studio/gis/captureDesign';
import { computeFootprintStats, renderContextMarkdown, type CapturedImage, type PropertyReport } from '@landscapelogics/studio/gis/propertyCapture';
import { newGuide, newHardscape, newLabel, newPlant, newPropertyLine } from '@landscapelogics/studio/model/defaults';
import type { FieldChecklistItem } from '@landscapelogics/studio/crm/types';
import { defaultProjectCrm } from '@landscapelogics/studio/crm/types';
import { SiteModel } from '@landscapelogics/studio/model/site';
import type { Project, SavedCamera } from '@landscapelogics/studio/model/types';
import { projectFileText } from '@landscapelogics/studio/app/interop';
import { encodeF32 } from '@landscapelogics/studio/terrain/terrain';
import { buildingsOnSite } from './gis';
import { closedRing, dimensions, distance, kinds, openRing, projectPoint, terrainAt, validPosition, type FieldNote, type FieldPhoto, type JobPack, type Position, type TerrainPatch, type Visit, type Zone } from './model';

export const archiveLimit = 120 * 1024 * 1024;
const mediaType = (name: string) => name.endsWith('.jpg') ? 'image/jpeg' : name.endsWith('.png') ? 'image/png' :
  name.endsWith('.webp') ? 'image/webp' : name.endsWith('.m4a') ? 'audio/mp4' : 'audio/webm';
const imageExt = (blob: Blob) => blob.type === 'image/png' ? 'png' : blob.type === 'image/webp' ? 'webp' : 'jpg';

/** One 3D view the phones captured (Google Photorealistic 3D or Apple Flyover), stored in 3d-orbit/. */
export interface View3D {
  file: string; ring: string; description: string; headingDeg: number; lookDownDeg: number; fovDeg?: number;
  distanceM: number; camera: number[]; key: boolean; attribution?: string;
}
export interface Views3DSet { source: string; captured: number; views: View3D[]; sources: string[]; notes: string[] }
/** A visit as any writer holds it: this web app keeps media as blobs, the phone apps as files under the visit. */
export type PackagePhoto = Omit<FieldPhoto, 'blob'> & { blob?: Blob; file?: string };
export type PackageNote = Omit<FieldNote, 'audio'> & { audio?: Blob | { type: string }; file?: string };
export type PackageVisit = Omit<Visit, 'photos' | 'notes'> & { photos: PackagePhoto[]; notes: PackageNote[]; views3d?: Views3DSet[] };
export type PackagePack = Omit<JobPack, 'tiles'> & { tiles: unknown[] };
const ringOrder = ['landscape', 'yard', 'yard-low', 'house'];
const photoFile = (photo: PackagePhoto) => photo.file ?? `photos/${photo.id}.${imageExt(photo.blob!)}`;
const noteFile = (note: PackageNote) => note.file ?? (note.audio ? `memos/${note.id}${note.audio.type.includes('mp4') ? '.m4a' : '.webm'}` : undefined);
/** 3D views after the photos (readers match images to photos by position), landscape first. */
const views3D = (visit: PackageVisit) => (visit.views3d ?? []).flatMap((set) => set.views.map((view) => ({ set, view })))
  .sort((a, b) => ((ringOrder.indexOf(a.view.ring) + 10) % 10) - ((ringOrder.indexOf(b.view.ring) + 10) % 10) || a.set.source.localeCompare(b.set.source));

const fileBlob = (bytes: Uint8Array, mime: string) => new Blob([Uint8Array.from(bytes)], { type: mime });

export function visitReport(visit: PackageVisit, pack?: PackagePack) {
  const buildings = buildingsOnSite(visit as Visit, pack as JobPack);
  const main = buildings[0];
  const outline = main?.points;
  const origin: Position = outline
    ? outline.reduce<Position>((sum, p) => [sum[0] + p[0] / outline.length, sum[1] + p[1] / outline.length], [0, 0])
    : visit.target;
  const ground = pack?.terrain ? terrainAt(pack.terrain, origin) : null;
  const local = (p: Position): [number, number] => {
    const { x, y } = projectPoint(origin, p);
    return [x, y];
  };
  const photos = visit.photos.map((photo) => {
    const height = photo.fix && pack?.terrain ? terrainAt(pack.terrain, photo.fix.point) : null;
    return {
      file: photoFile(photo), source: 'Landscape Logics Field', kind: 'street',
      date: new Date(photo.created).toISOString(), key: true,
      description: [visit.zones.find((z) => z.id === photo.zoneId)?.name ?? 'Site photo',
        photo.checkpointId ? `Perimeter ${photo.checkpointId}` : null].filter(Boolean).join(' · '),
      headingDeg: photo.heading ?? undefined, lookDownDeg: photo.lookDown ?? undefined, fovDeg: photo.fovDeg,
      camera: photo.fix ? [...local(photo.fix.point), height !== null && ground !== null ? height - ground + 1.6 : 1.6] : undefined,
    } satisfies CapturedImage;
  });
  const orbits = views3D(visit).map(({ set, view }) => ({
    file: view.file, source: set.source, kind: 'orbit', description: view.description, key: view.key,
    headingDeg: view.headingDeg, lookDownDeg: view.lookDownDeg, distanceM: view.distanceM, fovDeg: view.fovDeg,
    camera: view.camera.length === 3 ? view.camera as [number, number, number] : undefined,
    attribution: view.attribution || undefined,
  } satisfies CapturedImage));
  const footprint = outline?.map(local);
  const report: PropertyReport = {
    address: visit.title, resolvedAddress: visit.parcel?.record.address || visit.title,
    lat: origin[1], lon: origin[0], geocodedLat: visit.target[1], geocodedLon: visit.target[0],
    buildingTags: {}, createdAt: new Date(visit.created).toISOString().replace(/\.\d{3}Z$/, 'Z'), footprint,
    stats: footprint ? computeFootprintStats(footprint.map(([x, y]) => ({ x, y }))) : undefined,
    targetMethod: main ? main.record.source : 'Field visit location',
    buildingRecord: main?.record, parcel: visit.parcel?.record,
    parcelOutline: visit.parcel?.rings[0] ? openRing(visit.parcel.rings[0]).map(local) : undefined,
    nearbyBuildings: Math.max(0, buildings.length - 1),
    neighbors: buildings.slice(1).map(({ record, points }) => ({
      address: record.address, center: local([record.lon, record.lat]), outline: points.map(local), areaM2: record.areaM2, heightM: record.heightM,
    })),
    features: [], images: [...photos, ...orbits],
    notes: [...visit.notes.filter((n) => n.text).map((n) => n.text), ...(visit.views3d ?? []).flatMap((set) => set.notes)],
    sources: [...new Set([visit.parcel?.record.source, pack?.tiles.length ? pack.imagery : undefined,
      pack?.terrain ? 'USGS 3DEP bare-earth DEM' : undefined, ...buildings.map((b) => b.record.source),
      ...(visit.views3d ?? []).flatMap((set) => set.sources)]
      .filter((s): s is string => Boolean(s)))],
    terrainSource: pack?.terrain ? 'USGS 3DEP bare-earth DEM' : undefined,
    designFile: designFileName(visit.title),
  };
  return { report, origin };
}

function featureFor(zone: Zone, origin: Position) {
  const shape = kinds[zone.kind].shape;
  const { feet, sqFt } = dimensions(zone.points, shape === 'polygon');
  const points = shape === 'polygon' ? closedRing(zone.points) : zone.points;
  return {
    type: 'Feature', id: zone.id,
    geometry: shape === 'polygon' ? { type: 'Polygon', coordinates: [points] }
      : shape === 'line' ? { type: 'LineString', coordinates: points }
      : { type: 'Point', coordinates: points[0] },
    properties: { name: zone.name, kind: zone.kind, method: zone.method, mapFeet: feet, mapSqFt: sqFt,
      tapeFeet: zone.tapeFeet, tapeSqFt: zone.tapeSqFt, traceAccuracyM: zone.traceAccuracyM,
      localMeters: points.map((p) => { const { x, y } = projectPoint(origin, p); return [x, y]; }),
    },
  };
}

function fieldSummary(visit: PackageVisit, report: PropertyReport) {
  const nameFor = (id: string | null) => visit.zones.find((z) => z.id === id)?.name ?? 'Whole property';
  const oneLine = (s: string) => s.replace(/[\r\n]+/g, ' ').trim();
  return [
    '## Field visit', '',
    'Use `zones.geojson` for feature geometry. Its coordinates are WGS84 and each feature also carries `localMeters` in this report’s east/north frame.',
    'Use the field photos below to verify site conditions. Compass references are recorded individually. Camera heights are estimates.', '',
    '### Proposal checklist', '',
    ...visit.tasks.map((task) => `- [${task.done ? 'x' : ' '}] ${nameFor(task.zoneId)} · ${task.tag}`),
    '', '### Zone measurements', '',
    ...visit.zones.map((zone) => {
      const shape = kinds[zone.kind].shape;
      const { feet, sqFt } = dimensions(zone.points, shape === 'polygon');
      const map = shape === 'point' ? '' : ` · map ${feet.toFixed(1)} ft${shape === 'polygon' ? ` · ${sqFt.toFixed(1)} sq ft` : ''}`;
      const tape = [zone.tapeFeet === undefined ? '' : `tape ${zone.tapeFeet} ft`, zone.tapeSqFt === undefined ? '' : `tape ${zone.tapeSqFt} sq ft`].filter(Boolean);
      return `- ${oneLine(zone.name)} · ${kinds[zone.kind].name}${map}${tape.length ? ' · ' + tape.join(' · ') : ''}`;
    }),
    '', '### Notes and voice memos', '',
    ...visit.notes.map((note) => `- ${oneLine(nameFor(note.zoneId))} · ${oneLine(note.text) || 'Audio memo'}${noteFile(note) ? ` · [Recording](${noteFile(note)})` : ''}`),
    '', '### Field photos', '',
    ...visit.photos.map((photo, i) => {
      const geo = photo.fix ? `${photo.fix.point[1].toFixed(6)}, ${photo.fix.point[0].toFixed(6)} (±${photo.fix.accuracy.toFixed(1)} m)` : 'GPS unavailable';
      const heading = photo.heading === null ? 'heading unavailable' : `${photo.heading.toFixed(1)}° ${photo.reference ?? ''}`;
      const tilt = photo.lookDown === null ? 'tilt unavailable' : `${photo.lookDown.toFixed(1)}° look-down`;
      return `- [${oneLine(report.images[i].description)}](${report.images[i].file}) · ${geo} · ${heading} · ${tilt}`;
    }),
    ...(visit.views3d?.length ? ['', '### 3D views (landscape, yard, then house)', '',
      ...visit.views3d.flatMap((set) => set.notes.map((n) => `- ${oneLine(n)}`)),
      ...views3D(visit).map(({ set, view }) => `- [${oneLine(view.description)}](${view.file}) · ${set.source} · camera ${view.camera.map((c) => c.toFixed(1)).join(', ')} m`)] : []),
    '',
    '### Landscape Logics field visit instructions', '',
    'Paste the two messages under "Prompt: build this property in Landscape Logics" into Claude: the survey, then the build. Field photos and tape measurements outrank every map source; the field zones and trees are already in the design at their recorded points. Mark what is existing and what is proposed work.', '',
  ].join('\n');
}

function zoneObjects(visit: PackageVisit, origin: Position) {
  return visit.zones.flatMap<Project['objects'][number]>((zone) => {
    const pts = zone.points.map((p) => projectPoint(origin, p));
    const id = `field-${visit.id}-${zone.id}`;
    const shape = kinds[zone.kind].shape;
    if (shape === 'polygon') {
      const obj = newHardscape(ensureCCWPath(pts), zone.kind === 'hardscape' ? 'other' : zone.kind as 'bed' | 'lawn');
      return [{ ...obj, id, followTerrain: true, name: zone.name }];
    }
    if (shape === 'line') {
      return pts.slice(0, -1).map((p, i) => ({ ...newGuide(p, pts[i + 1]), id: `${id}-${i}`, name: zone.name }));
    }
    if (zone.kind === 'tree') {
      return [{ ...newPlant('red-maple', pts[0].x, pts[0].y), id, name: zone.name, estimatedExisting: true }];
    }
    return [{ ...newLabel(pts[0].x, pts[0].y, zone.name), id, name: zone.name, show3d: true }];
  });
}

function fieldCameras(visit: PackageVisit, report: PropertyReport, height: (photo: PackagePhoto, camera: [number, number, number]) => number): SavedCamera[] {
  return visit.photos.flatMap((photo, i) => {
    const image = report.images[i];
    if (!image.camera || photo.heading === null || photo.lookDown === null) return [];
    const [x, y] = image.camera;
    const z = height(photo, image.camera);
    const az = photo.heading * Math.PI / 180, tilt = -photo.lookDown * Math.PI / 180, d = 15;
    return [{
      id: `field-${visit.id}-${photo.id}`, name: `Field photo · ${image.description}${photo.reference === 'magnetic' ? ' (magnetic)' : ''}`,
      position: [x, z, -y],
      target: [x + d * Math.sin(az) * Math.cos(tilt), z + d * Math.sin(tilt), -y - d * Math.cos(az) * Math.cos(tilt)],
      fov: photo.fovDeg ?? 55,
    }];
  });
}

function assignTerrain(project: Project, terrain: TerrainPatch, origin: Position) {
  const n = Math.min(161, terrain.size), samples = new Float32Array(n * n);
  const unitLat = projectPoint(origin, [origin[0], origin[1] + 0.001]).y * 1000;
  const unitLon = projectPoint(origin, [origin[0] + 0.001, origin[1]]).x * 1000;
  const ground = terrainAt(terrain, origin) ?? 0;
  for (let row = 0; row < n; row++) {
    for (let col = 0; col < n; col++) {
      const lon = origin[0] + (project.site.x + project.site.width * col / (n - 1)) / unitLon;
      const lat = origin[1] + (project.site.y + project.site.depth * row / (n - 1)) / unitLat;
      const [w, s, e, t] = terrain.bounds;
      const h = terrainAt(terrain, [Math.max(w, Math.min(e, lon)), Math.max(s, Math.min(t, lat))]);
      samples[row * n + col] = (h ?? ground) - ground;
    }
  }
  project.terrain.gis = { nx: n, ny: n, data: encodeF32(samples) };
  settleCaptureProject(project);
}

function proposalChecklist(visit: PackageVisit): FieldChecklistItem[] {
  return visit.tasks.map((task) => ({
    visitId: visit.id, id: `${task.zoneId ?? 'site'}-${task.tag}`,
    zone: visit.zones.find((z) => z.id === task.zoneId)?.name ?? 'Whole property', text: task.tag, done: task.done,
  }));
}

function designForVisit(visit: PackageVisit, pack: PackagePack | undefined, report: PropertyReport, origin: Position, summary: string) {
  const project = projectFromReport({ ...report, parcelOutline: undefined });
  const outlines = visit.parcel?.rings ?? [];
  const xy = [...outlines.flat(), ...visit.zones.flatMap((z) => z.points)].map((p) => projectPoint(origin, p));
  const span = Math.max(project.site.width, ...xy.map(({ x, y }) => Math.max(Math.abs(x), Math.abs(y)) * 2 + 12));
  Object.assign(project.site, { width: span, depth: span, x: -span / 2, y: -span / 2 });
  project.info.notes = summary;
  project.crm = { ...defaultProjectCrm(project.id), ...project.crm, fieldChecklist: proposalChecklist(visit) };
  project.objects.push(...outlines.map((ring) => ({
    ...newPropertyLine(openRing(ring).map((p) => projectPoint(origin, p)), true), name: 'Monroe County parcel boundary',
  })), ...zoneObjects(visit, origin));
  if (pack?.terrain) assignTerrain(project, pack.terrain, origin);
  project.cameras.push(...fieldCameras(visit, report, (_, camera) => camera[2]));
  return project;
}

/**
 * Every text file of a visit package (metadata.json, context.md, zones.geojson, the design and elevation.json),
 * by its name inside `<folder>/`, and the media files it lists. This web app and the Field phone apps (through
 * their engine page, src/field/google3d/page.ts) all write packages with it, so they match.
 */
export function visitPackageText(visit: PackageVisit, pack?: PackagePack) {
  const { report, origin } = visitReport(visit, pack);
  const summary = fieldSummary(visit, report);
  const project = designForVisit(visit, pack, report, origin, summary);
  const zones = { type: 'FeatureCollection', features: visit.zones.map((zone) => featureFor(zone, origin)) };
  const fieldVisit = {
    version: 1, id: visit.id, revision: visit.revision, updated: visit.updated, created: visit.created,
    title: visit.title, target: visit.target, origin, parcel: visit.parcel, projectId: visit.projectId, projectName: visit.projectName,
    photos: visit.photos.map(({ blob: _blob, ...photo }, i) => ({ ...photo, file: report.images[i].file })),
    notes: visit.notes.map(({ audio: _audio, ...note }, i) => ({ ...note, file: noteFile(visit.notes[i]) })),
    tasks: visit.tasks,
    views3d: visit.views3d?.length ? visit.views3d : undefined,
  };
  const files: Record<string, string> = {
    'metadata.json': JSON.stringify({ ...report, fieldVisit }, null, 2),
    'context.md': renderContextMarkdown(report)
      .replace('from public map sources', 'from site observations and public map sources') + '\n\n' + summary,
    'zones.geojson': JSON.stringify(zones, null, 2),
    [report.designFile!]: projectFileText(project),
  };
  if (pack?.terrain) files['elevation.json'] = JSON.stringify(pack.terrain);
  const media = [...fieldVisit.photos.map((p) => p.file), ...views3D(visit).map(({ view }) => view.file),
    ...fieldVisit.notes.flatMap((n) => n.file ? [n.file] : [])];
  return { folder: captureFolderName(visit.title) + '.groundwork', files, media };
}

export async function exportVisit(visit: Visit, pack?: JobPack) {
  const { folder, files: text } = visitPackageText(visit, pack);
  const files: Zippable = {};
  for (const [name, body] of Object.entries(text)) files[name] = strToU8(body);
  const media = [
    ...visit.photos.map((photo) => ({ file: photoFile(photo), blob: photo.blob })),
    ...visit.notes.flatMap((note) => note.audio ? [{ file: noteFile(note)!, blob: note.audio }] : []),
  ];
  if (media.reduce((size, m) => size + m.blob.size, 0) >= archiveLimit) throw new Error('This visit exceeds the 120 MB handoff limit.');
  for (const asset of media) files[asset.file] = [new Uint8Array(await asset.blob.arrayBuffer()), { level: 0 }];
  const bytes = zipSync({ [folder]: files }, { level: 3 });
  if (bytes.byteLength > archiveLimit) throw new Error('This visit exceeds the 120 MB handoff limit.');
  return fileBlob(bytes, 'application/zip');
}

export interface ImportedVisit { visit: Visit; report: PropertyReport; context: string; terrain?: TerrainPatch }
export async function decodeVisit(blob: Blob): Promise<ImportedVisit> {
  if (blob.size > archiveLimit) throw new Error('This Landscape Logics ZIP exceeds the 120 MB handoff limit.');
  let expandedSize = 0;
  const all = unzipSync(new Uint8Array(await blob.arrayBuffer()), {
    filter: (file) => {
      if (!/^[^/]+\.groundwork\/(?:metadata\.json|context\.md|zones\.geojson|elevation\.json|[^/]+\.gwnative|(?:photos|memos)\/[a-z0-9-]+\.(?:jpg|png|webp|m4a|webm))$/i.test(file.name)) return false;
      expandedSize += file.originalSize;
      if (expandedSize > archiveLimit * 2) throw new Error('This ZIP expands beyond the import limit.');
      return true;
    },
  });
  const index = Object.keys(all).filter((name) => name.endsWith('/metadata.json'));
  if (index.length !== 1) throw new Error('Choose a Landscape Logics Field visit ZIP.');
  const root = index[0].slice(0, -'metadata.json'.length);
  const json = (key: string) => all[root + key] ? JSON.parse(strFromU8(all[root + key])) : undefined;
  const report = json('metadata.json') as PropertyReport & { fieldVisit?: Record<string, unknown> };
  const meta = report.fieldVisit as (Omit<Visit, 'zones' | 'photos' | 'notes'> & { version: number; photos: (Omit<FieldPhoto, 'blob'> & { file: string })[]; notes: (Omit<Visit['notes'][number], 'audio'> & { file?: string })[] }) | undefined;
  if (!meta || meta.version !== 1 || typeof meta.id !== 'string' || !/^[a-f0-9-]{36}$/i.test(meta.id) || !validPosition(meta.target) || !Array.isArray(meta.photos) || !Array.isArray(meta.notes) || !Array.isArray(meta.tasks) ||
    !validPosition([report.lon, report.lat]) || typeof meta.title !== 'string') throw new Error('The ZIP is missing valid field visit metadata.');
  const geometry = json('zones.geojson')?.features as ReturnType<typeof featureFor>[] | undefined;
  if (!Array.isArray(geometry)) throw new Error('The visit ZIP is missing zones.geojson.');
  const zones: Zone[] = geometry.map((feature) => {
    const kind = feature.properties?.kind;
    if (!Object.hasOwn(kinds, kind) || typeof feature.id !== 'string' || typeof feature.properties.name !== 'string') throw new Error('The ZIP contains an invalid zone.');
    const coordinates = feature.geometry?.coordinates;
    const points = feature.geometry?.type === 'Polygon' ? openRing((coordinates as Position[][])[0] ?? [])
      : feature.geometry?.type === 'LineString' ? coordinates as Position[] : [coordinates as Position];
    const min = kinds[kind].shape === 'point' ? 1 : kinds[kind].shape === 'polygon' ? 3 : 2;
    if (!Array.isArray(points) || points.length < min || !points.every(validPosition)) throw new Error('The ZIP contains invalid zone coordinates.');
    return { id: feature.id, points, ...feature.properties };
  });
  const media = (file: string) => {
    if (!all[root + file]) throw new Error('A photo or audio memo is missing from the ZIP.');
    return fileBlob(all[root + file], mediaType(file));
  };
  const visit: Visit = { ...meta, zones,
    photos: meta.photos.map(({ file, ...photo }) => ({ ...photo, blob: media(file) })),
    notes: meta.notes.map(({ file, ...note }) => ({ ...note, audio: file ? media(file) : undefined })),
  };
  const context = all[root + 'context.md'] ? strFromU8(all[root + 'context.md']) : '';
  const terrain = json('elevation.json') as TerrainPatch | undefined;
  const usableTerrain = terrain && Array.isArray(terrain.bounds) && terrain.bounds.length === 4 &&
    terrain.bounds.every(Number.isFinite) && terrain.bounds[0] < terrain.bounds[2] && terrain.bounds[1] < terrain.bounds[3] &&
    Number.isInteger(terrain.size) && terrain.size > 1 && terrain.size <= 361 &&
    Array.isArray(terrain.values) && terrain.values.length === terrain.size ** 2 && terrain.values.every(Number.isFinite);
  return { visit, report, context, terrain: usableTerrain ? terrain : undefined };
}

export function mergeVisit(project: Project, data: ImportedVisit) {
  const { visit, report } = data;
  if (project.site.lat == null || project.site.lon == null) throw new Error('Set this project’s geographic location before importing a field visit.');
  const origin: Position = [project.site.lon, project.site.lat];
  const gap = distance(origin, [report.lon, report.lat]);
  if (gap > Math.max(80, Math.hypot(project.site.width, project.site.depth))) throw new Error('This visit is outside the project’s site. Choose the matching property or open it as a new design.');
  const prefix = `field-${visit.id}-`;
  const cx = project.site.x + project.site.width / 2, cy = project.site.y + project.site.depth / 2;
  // The Landscape Logics GIS loaders store geographic north along +Y and offset the origin to the site center.
  const objects = zoneObjects(visit, origin);
  for (const object of objects) {
    if (object.type === 'hardscape') object.points = object.points.map((p) => ({ ...p, x: p.x + cx, y: p.y + cy }));
    if (object.type === 'plant' || object.type === 'label') { object.x += cx; object.y += cy; }
    if (object.type === 'guide') { object.a.x += cx; object.a.y += cy; object.b.x += cx; object.b.y += cy; }
  }
  const offset = projectPoint(origin, [report.lon, report.lat]);
  const site = new SiteModel(project);
  const cameras = fieldCameras(visit, report, (_, camera) =>
    site.surfaceAt(camera[0] + offset.x + cx, camera[1] + offset.y + cy).h + 1.6);
  for (const camera of cameras) {
    camera.position[0] += offset.x + cx;
    camera.position[2] -= offset.y + cy;
    camera.target[0] += offset.x + cx;
    camera.target[2] -= offset.y + cy;
  }
  const start = `[Field visit ${visit.id}]`;
  const end = `[/Field visit ${visit.id}]`;
  const oldNotes = project.info.notes;
  const previous = oldNotes.indexOf(start), last = oldNotes.indexOf(end, previous + start.length);
  const base = previous >= 0 && last >= 0 ? oldNotes.slice(0, previous) + oldNotes.slice(last + end.length) : oldNotes;
  const summary = fieldSummary(visit, report);
  return {
    ...project,
    objects: [...project.objects.filter((o) => !o.id.startsWith(prefix)), ...objects],
    cameras: [...project.cameras.filter((c) => !c.id.startsWith(prefix)), ...cameras],
    crm: { ...defaultProjectCrm(project.id), ...project.crm, fieldChecklist: [
      ...(project.crm?.fieldChecklist ?? []).filter((item) => item.visitId !== visit.id), ...proposalChecklist(visit),
    ] },
    info: { ...project.info, notes: [base.trim(), start, summary, end].filter(Boolean).join('\n\n') },
  };
}

export function newProjectFromVisit(data: ImportedVisit, pack?: JobPack) {
  const terrainPack = data.terrain ? { bounds: data.terrain.bounds, terrain: data.terrain, tiles: [], buildings: null, imagery: '' } : undefined;
  return designForVisit(data.visit, pack ?? terrainPack, data.report, [data.report.lon, data.report.lat], fieldSummary(data.visit, data.report));
}
