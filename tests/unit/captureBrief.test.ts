// Capture brief: which property inputs the AI layout step should trust, built in code from the capture report
// and the field-visit photos. Run: npm test. Everything here is fictional ("17 Larkspur Way" doesn't exist).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { zipSync, strToU8 } from 'fflate';
import type { CaptureReportLite, FieldPhotoRef } from '../../src/model/types';
import { buildCaptureBrief, captureBriefForProject, surveyYear, isCoarseTerrain } from '../../src/ai/captureBrief';
import { captureFromFieldVisitMetadata, compactCaptureReport, mergeCaptures } from '../../src/ai/captureInputs';
import { extractVisitPackage, importFieldVisit, type ImportDeps } from '../../src/app/fieldVisitImport';
import { migrate, parseProjectText } from '../../src/app/projectFile';
import { projectFileText } from '../../src/app/interop';
import { newProject } from '../../src/model/defaults';
import type { Project } from '../../src/model/types';

/** A full fictional Property Capture: street views, Google satellite, public aerials, outline, parcel, lidar. */
function fullReport(): CaptureReportLite {
  return {
    address: '17 Larkspur Way, Springfield',
    resolvedAddress: '17 Larkspur Way, Springfield, NY, United States',
    createdAt: '2026-11-20T14:05:00.000Z',
    images: [
      { file: 'aerial/esri_z20.jpg', kind: 'aerial', source: 'Esri World Imagery', key: true },
      { file: 'aerial/usgs_naip.jpg', kind: 'aerial', source: 'USGS NAIP', key: false },
      { file: 'aerial/google_satellite.jpg', kind: 'aerial', source: 'Google Maps Static API', key: true },
      { file: 'maps/osm.png', kind: 'map', source: 'OpenStreetMap', key: false },
      { file: 'street/sv_front_000.jpg', kind: 'street', source: 'Google Street View', key: true, date: '2024-07' },
      { file: 'street/sv_corner_090.jpg', kind: 'street', source: 'Google Street View', key: true, date: '2024-07' },
      { file: 'contact_sheet_street_level.jpg', kind: 'contact-sheet', source: 'Groundwork', key: true },
    ],
    notes: ['Fictional note.'],
    sources: ['Address match: fictional'],
    footprint: [[-6, -5], [6, -5], [6, 5], [-6, 5]],
    parcel: { source: 'Fictional County parcels', address: '17 LARKSPUR WAY' },
    parcelOutline: [[-20, -25], [20, -25], [20, 30], [-20, 30]],
    lidar: { survey: 'NY_Fictional_County_2019', trees: [{ heightM: 14 }, { heightM: 8 }], shrubs: [] },
    terrainSource: 'USGS 3DEP lidar-derived bare earth, 1 m',
    addressCheck: { verdict: 'confirmed', summary: 'House number 17 matches the building record and parcel.' },
    designFile: '17 Larkspur Way, Springfield.gwnative',
  };
}

const fieldPhotos = (): FieldPhotoRef[] => [
  { file: 'photos/a1.jpg', date: '2026-12-01T15:00:00.000Z', caption: 'Front bed · Perimeter 2', note: 'Boxwoods browning on the north side' },
  { file: 'photos/b2.jpg', date: '2026-12-01T15:04:00.000Z', caption: 'Back patio' },
];

const lines = (s: string) => s.split('\n');
function assertShape(brief: string) {
  const n = lines(brief).length;
  assert.ok(n >= 10 && n <= 15, `10-15 lines, got ${n}:\n${brief}`);
}
/** Every image-looking file name in the brief is one we gave it. */
function assertOnlyKnownFiles(brief: string, known: string[]) {
  const mentioned = brief.match(/[\w./-]+\.(?:jpe?g|png)\b/gi) ?? [];
  for (const f of mentioned) assert.ok(known.includes(f), `unknown file ${f} in brief`);
}

describe('buildCaptureBrief', () => {
  test('full capture with field photos: field photos first, every file listed, nothing missing', () => {
    const r = fullReport();
    const brief = buildCaptureBrief({ report: r, fieldPhotos: fieldPhotos() });
    assertShape(brief);
    const L = lines(brief);
    assert.match(L[0], /^Capture of 17 Larkspur Way, Springfield, NY, United States, 2026-11-20, plus a field visit\.$/);
    assert.match(L[1], /^Task: use Groundwork \(via its MCP server tools\) to build and render a 3D landscaping design/);
    assert.match(brief, /Available: 2 field-visit photos; 2 Street View photos; 1 Google satellite image; 3 public aerial\/map images; building outline; parcel outline/);
    assert.match(brief, /lidar \(NY_Fictional_County_2019, 2019; 2 trees\)/);
    assert.match(brief, /address confirmed/);
    assert.match(brief, /^Missing: nothing major\.$/m);
    assert.doesNotMatch(brief, /Failed or flagged/);
    // trust order, in order
    const i1 = brief.indexOf('1) HIGHEST, field-visit photos'), i2 = brief.indexOf('2) HIGH, Street View'), i3 = brief.indexOf('3) LOW, cheap public backup');
    assert.ok(i1 >= 0 && i1 < i2 && i2 < i3, 'tiers 1, 2, 3 in order');
    assert.match(brief, /Where they conflict with anything else, trust them\./);
    assert.match(brief, /Lidar was flown in 2019/);
    assert.match(brief, /OpenStreetMap misses small things/);
    // no adaptive "missing" rules
    assert.doesNotMatch(brief, /^No (field photos|street views|lidar|parcel outline)/m);
    // files
    assert.match(brief, /Field photo files: photos\/a1\.jpg \(2026-12-01, Front bed · Perimeter 2, note: Boxwoods browning on the north side\); photos\/b2\.jpg \(2026-12-01, Back patio\)\./);
    assert.match(brief, /Street View files: street\/sv_front_000\.jpg \(2024-07\); street\/sv_corner_090\.jpg \(2024-07\)\./);
    assert.match(brief, /Aerial\/map files: aerial\/google_satellite\.jpg; aerial\/esri_z20\.jpg; aerial\/usgs_naip\.jpg; maps\/osm\.png\. Contact sheets \(overviews only\): contact_sheet_street_level\.jpg\./);
    assert.equal(L.at(-1), 'Refer to images only by the file names above; do not invent others.');
    assertOnlyKnownFiles(brief, [...r.images.map((i) => i.file), ...fieldPhotos().map((p) => p.file)]);
  });

  test('no field photos: says so, leans on street views, keeps plant and bed changes conservative', () => {
    const brief = buildCaptureBrief({ report: fullReport(), fieldPhotos: [] });
    assertShape(brief);
    assert.match(brief, /^Missing: field-visit photos\.$/m);
    assert.match(brief, /1\) HIGHEST, field-visit photos taken on site: none for this property\./);
    assert.match(brief, /^No field photos: rely on the street views for landscaping detail and keep plant and bed changes conservative\.$/m);
    assert.doesNotMatch(brief, /Field photo files/);
    assert.doesNotMatch(brief, /plus a field visit/);
  });

  test('no street views (and no field photos): aerial plus lidar, no facade or planting assumptions', () => {
    const r = fullReport();
    r.images = r.images.filter((i) => i.kind !== 'street' && !/google/i.test(i.source));
    const brief = buildCaptureBrief({ report: r, fieldPhotos: [] });
    assertShape(brief);
    assert.match(brief, /^Missing: field-visit photos, street views\.$/m);
    assert.match(brief, /2\) HIGH, Street View and other paid imagery: none captured\./);
    assert.match(brief, /rely on the aerial plus lidar and don't assume facade or planting details/);
    assert.doesNotMatch(brief, /Street View files/);
    // with field photos instead, the field photos stand in for the street side
    const withPhotos = buildCaptureBrief({ report: r, fieldPhotos: fieldPhotos() });
    assertShape(withPhotos);
    assert.match(withPhotos, /^No street views: use the field photos for the facade and street side/m);
    assert.doesNotMatch(withPhotos, /don't assume facade/);
  });

  test('no lidar: heights and tree sizes are estimates', () => {
    const r = fullReport();
    delete r.lidar;
    const brief = buildCaptureBrief({ report: r, fieldPhotos: fieldPhotos() });
    assertShape(brief);
    assert.match(brief, /^Missing: lidar\.$/m);
    assert.match(brief, /^No lidar: treat building heights and tree sizes as estimates\.$/m);
    assert.doesNotMatch(brief, /Lidar was flown/);
  });

  test('OSM failure, coarse terrain and no parcel outline are reported and handled', () => {
    const r = fullReport();
    r.osmLookupError = 'All Overpass servers timed out';
    delete r.footprint;
    delete r.parcelOutline;
    r.terrainSource = 'coarse public elevation data, ~5 m';
    const brief = buildCaptureBrief({ report: r, fieldPhotos: [] });
    assertShape(brief);
    assert.match(brief, /^Missing: field-visit photos, building outline, parcel outline\.$/m);
    assert.match(brief, /^Failed or flagged: OpenStreetMap lookup failed \(All Overpass servers timed out\); terrain is the coarse fallback/m);
    assert.match(brief, /OpenStreetMap failed: a missing outline or feature means unknown, not absent\./);
    assert.match(brief, /No parcel outline: keep new work well inside the visible yard/);
    assert.match(brief, /Coarse terrain: treat grades and slopes as approximate\./);
  });

  test('address mismatch: the warning comes first', () => {
    const r = fullReport();
    r.addressCheck = { verdict: 'mismatch', summary: 'Typed 17, but the parcel and the Street View sign read 71.' };
    const brief = buildCaptureBrief({ report: r, fieldPhotos: fieldPhotos() });
    assertShape(brief);
    assert.match(lines(brief)[0], /^WARNING: the address check found a mismatch: Typed 17, but the parcel and the Street View sign read 71\. Confirm this is the right property/);
    assert.doesNotMatch(brief, /address confirmed/);
  });

  test('worst case stays within 15 lines; an empty capture names no files', () => {
    const brief = buildCaptureBrief({
      report: { address: '1 Nowhere Rd', images: [], osmLookupError: 'offline', terrainSource: 'coarse public elevation data, ~5 m', addressCheck: { verdict: 'mismatch', summary: 'No match.' } },
      fieldPhotos: [],
    });
    assert.ok(lines(brief).length <= 15, brief);
    assert.match(lines(brief)[0], /^WARNING/);
    assert.equal(lines(brief).at(-1), 'No image files were captured; do not refer to any image by name.');
    assertOnlyKnownFiles(brief, []);
  });

  test('Field photos listed in images[] (source Groundwork Field, kind street) never count as Street View', () => {
    const r = fullReport();
    r.images = r.images.filter((i) => i.kind !== 'street');
    r.images.push({ file: 'photos/a1.jpg', kind: 'street', source: 'Groundwork Field', key: true });
    const brief = buildCaptureBrief({ report: r, fieldPhotos: [] });
    assert.match(brief, /street views/);
    assert.doesNotMatch(brief, /Street View files/);
  });

  test('helpers', () => {
    assert.equal(surveyYear('NY_FEMA_R2_Central_2018_D19'), 2018);
    assert.equal(surveyYear('USGS_LPC_unknown'), undefined);
    assert.equal(isCoarseTerrain('coarse public elevation data, ~5 m'), true);
    assert.equal(isCoarseTerrain('USGS 3DEP lidar-derived bare earth, 1 m'), false);
  });
});

describe('capture inputs on the project', () => {
  test('old projects without a capture load fine and get no brief', () => {
    const p = parseProjectText(projectFileText(newProject('Old')));
    assert.equal(p.capture, undefined);
    assert.equal(captureBriefForProject(p), '');
    assert.equal(captureBriefForProject(migrate({ ...newProject(), capture: { report: null } } as never)), '');
  });

  test('a compact capture survives save and open, and gives the same brief', () => {
    const p = newProject('Larkspur');
    p.capture = { report: compactCaptureReport(fullReport()), fieldPhotos: fieldPhotos(), fieldPhotoSource: 'field-visit' };
    const reopened = parseProjectText(projectFileText(p));
    assert.deepEqual(reopened.capture, p.capture);
    assert.equal(captureBriefForProject(reopened), buildCaptureBrief({ report: fullReport(), fieldPhotos: fieldPhotos() }));
  });

  test('compactCaptureReport trims lidar to heights and drops image camera data', () => {
    const big = { ...fullReport(), lidar: { survey: 'X_2020', trees: [{ heightM: 12.345, x: 1, y: 2, crownRadiusM: 3 }], shrubs: [], tiles: ['a'], files: ['b'] }, images: [{ file: 'street/s.jpg', kind: 'street', source: 'Google Street View', key: true, camera: [1, 2, 3], panoID: 'p' }] };
    const c = compactCaptureReport(big);
    assert.deepEqual(c.lidar, { survey: 'X_2020', trees: [{ heightM: 12.3 }], shrubs: [] });
    assert.deepEqual(c.images, [{ file: 'street/s.jpg', kind: 'street', source: 'Google Street View', key: true }]);
  });
});

/** metadata.json as Groundwork Field writes it into a visit package (shape from FieldExport.swift / .java). */
function fieldMetadata() {
  return {
    address: '17 Larkspur Way',
    resolvedAddress: '17 Larkspur Way',
    createdAt: '2026-12-01T15:10:00.000Z',
    images: [
      { file: 'photos/a1.jpg', source: 'Groundwork Field', kind: 'street', date: '2026-12-01T15:00:00.000Z', key: true, description: 'Front bed · Perimeter 2' },
      { file: 'photos/b2.jpg', source: 'Groundwork Field', kind: 'street', date: '2026-12-01T15:04:00.000Z', key: true, description: 'Back patio' },
    ],
    notes: ['Boxwoods browning on the north side'],
    sources: ['Groundwork Field'],
    parcelOutline: [[-20, -25], [20, -25], [20, 30], [-20, 30]],
    terrainSource: 'USGS 3DEP bare-earth DEM',
    fieldVisit: {
      version: 1,
      id: 'visit-larkspur',
      title: '17 Larkspur Way',
      photos: [
        { id: 'a1', file: 'photos/a1.jpg', created: Date.UTC(2026, 11, 1, 15, 0), zoneId: 'z-front', checkpointId: '2' },
        { id: 'b2', file: 'photos/b2.jpg', created: Date.UTC(2026, 11, 1, 15, 4), zoneId: 'z-back' },
      ],
      notes: [{ id: 'n1', zoneId: 'z-front', created: 0, text: 'Boxwoods browning on the north side' }],
      tasks: [],
    },
  };
}

describe('field photos from a Groundwork Field visit package', () => {
  test('metadata.json gives the photos with dates, captions and zone notes, and a report without them', () => {
    const c = captureFromFieldVisitMetadata(fieldMetadata())!;
    assert.equal(c.fieldPhotoSource, 'field-visit');
    assert.deepEqual(c.fieldPhotos, fieldPhotos());
    assert.deepEqual(c.report.images, [], 'field photos are not left in images[] as street views');
    const brief = buildCaptureBrief(c);
    assert.match(brief, /Available: 2 field-visit photos/);
    assert.match(brief, /^Missing: street views, aerial imagery, building outline, lidar\.$/m);
    assert.equal(captureFromFieldVisitMetadata({ nope: true }), null);
  });

  test('a linked Property Capture keeps its street views and lidar; photos come from the visit', () => {
    const visit = captureFromFieldVisitMetadata(fieldMetadata())!;
    const linked = { report: compactCaptureReport(fullReport()), fieldPhotos: [] };
    const m = mergeCaptures(visit, linked)!;
    assert.equal(m.report.images.length, fullReport().images.length);
    assert.ok(m.report.lidar);
    assert.deepEqual(m.fieldPhotos, fieldPhotos());
    assert.deepEqual(m.report.notes, ['Fictional note.', 'Boxwoods browning on the north side']);
  });

  test('importing a visit package stores the capture on the new project', async () => {
    const design = newProject('Larkspur (field)');
    const zip = zipSync({
      '17 Larkspur Way.groundwork/17 Larkspur Way.gwnative': strToU8(projectFileText(design)),
      '17 Larkspur Way.groundwork/metadata.json': strToU8(JSON.stringify(fieldMetadata())),
      '17 Larkspur Way.groundwork/photos/a1.jpg': new Uint8Array([0xff, 0xd8, 0xff]),
    });
    const pkg = extractVisitPackage(zip);
    assert.ok(pkg.metadataText);
    const saved = new Map<string, Project>();
    const deps: ImportDeps = {
      getProject: async (id) => saved.get(id) ?? null,
      download: async () => zip,
      saveNewProject: async (p) => void saved.set(p.id, p),
      addActivityOnce: async () => {},
      now: () => 1,
    };
    const res = await importFieldVisit({ id: 'visit-larkspur', title: '17 Larkspur Way', revision: 1, projectId: '', updatedAt: 1, bytes: zip.length, packageId: 'pkg.zip' }, deps);
    assert.equal(res.status, 'imported');
    assert.deepEqual(res.project.capture?.fieldPhotos, fieldPhotos());
    assert.match(captureBriefForProject(res.project), /Field photo files: photos\/a1\.jpg/);
  });

  test('a package without metadata.json still imports, with no capture', async () => {
    const zip = zipSync({ 'Plain.gwnative': strToU8(projectFileText(newProject('Plain'))) });
    assert.equal(extractVisitPackage(zip).metadataText, undefined);
    const deps: ImportDeps = { getProject: async () => null, download: async () => zip, saveNewProject: async () => {}, addActivityOnce: async () => {} };
    const res = await importFieldVisit({ id: 'visit-plain', title: 'Plain', revision: 1, projectId: '', updatedAt: 1, bytes: 1, packageId: 'pkg.zip' }, deps);
    assert.equal(res.project.capture, undefined);
  });
});
