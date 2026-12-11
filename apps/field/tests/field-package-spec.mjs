// Field visit packages against the spec (docs/field-visit-package.md, checked by src/field/packageSpec.ts):
// the sample packages from Field for iOS and this web app conform and open in Studio, the web writer still
// produces a conforming package, and broken packages are caught. Pass more ZIPs to check them too, such as a
// package exported from Field for Android:
//   node tests/field-package-spec.mjs [visit.zip ...]
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import { createServer } from 'vite';

const fixtures = new URL('./fixtures/field-visit/', import.meta.url);
const samples = { ios: 'ios-practice.zip', web: 'web-practice.zip' };
const extra = process.argv.slice(2);

const server = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' });
const { checkVisitPackage } = await server.ssrLoadModule('/src/field/packageSpec.ts');
const { decodeVisit, exportVisit, visitPackageText } = await server.ssrLoadModule('/src/field/files.ts');
const { practiceVisit } = await server.ssrLoadModule('/src/field/practice.ts');
const read = async (name) => new Uint8Array(await readFile(new URL(name, fixtures)));

test('the sample packages conform to the spec', async () => {
  for (const [writer, name] of Object.entries(samples)) assert.deepEqual(checkVisitPackage(await read(name)), [], `${writer} sample`);
});

test('Studio opens both samples with their zones, photo, memo, checklist and terrain', async () => {
  for (const [writer, name] of Object.entries(samples)) {
    const { visit, terrain } = await decodeVisit(new Blob([await read(name)]));
    assert.equal(visit.title, 'Practice property', writer);
    assert.ok(visit.zones.length >= 3, `${writer}: zones`);
    assert.equal(visit.photos.length, 1, `${writer}: photo`);
    assert.ok(visit.photos[0].blob.size > 0, `${writer}: photo file`);
    assert.equal(visit.notes.length, 1, `${writer}: note`);
    assert.ok(visit.notes[0].audio?.size > 0, `${writer}: memo file`);
    assert.deepEqual(visit.tasks.map((t) => t.tag), ['Drainage issue', 'Client wants patio'], `${writer}: checklist`);
    assert.ok(terrain, `${writer}: terrain`);
  }
});

test('the web writer produces a conforming package', async () => {
  const { visit, pack } = practiceVisit();
  const [lawn, bed] = visit.zones;
  visit.photos.push({ id: crypto.randomUUID(), blob: new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xd9])], { type: 'image/jpeg' }), created: Date.now(),
    fix: { point: visit.target, accuracy: 4, altitude: null, time: Date.now() }, zoneId: lawn.id, parcelId: 'training', checkpointId: null,
    parcelMatch: 'gps', heading: 20, lookDown: 6, reference: 'true', fovDeg: 63 });
  visit.notes.push({ id: crypto.randomUUID(), zoneId: bed.id, created: Date.now(), text: 'Bed edge is sinking.', audio: new Blob([new Uint8Array([1, 2, 3])], { type: 'audio/mp4' }), transcription: 'transcribed' });
  visit.tasks.push({ zoneId: lawn.id, tag: 'Drainage issue', done: false });
  const zip = new Uint8Array(await (await exportVisit(visit, pack)).arrayBuffer());
  assert.deepEqual(checkVisitPackage(zip), []);
});

test('broken packages are reported', async () => {
  const original = unzipSync(await read(samples.ios));
  const root = Object.keys(original).find((n) => n.endsWith('/metadata.json')).slice(0, -'metadata.json'.length);
  const broken = (change) => {
    const files = { ...original };
    change(files);
    return checkVisitPackage(zipSync(files));
  };
  const editJson = (name, edit) => (files) => {
    const value = JSON.parse(strFromU8(files[root + name]));
    edit(value);
    files[root + name] = strToU8(JSON.stringify(value));
  };
  const has = (problems, text) => assert.ok(problems.some((p) => p.includes(text)), `expected "${text}" in ${JSON.stringify(problems)}`);

  has(checkVisitPackage(new Uint8Array([1, 2, 3])), 'Not a readable ZIP');
  has(broken((f) => delete f[root + 'zones.geojson']), 'Missing zones.geojson');
  const photo = Object.keys(original).find((n) => n.includes('/photos/'));
  has(broken((f) => delete f[photo]), 'is missing from the package');
  has(broken((f) => { f[root + 'notes.txt'] = strToU8('x'); }), 'Unexpected file "notes.txt"');
  has(broken((f) => { f[root + 'Copy.gwnative'] = original[Object.keys(original).find((n) => n.endsWith('.gwnative'))]; }), 'Expected one .gwnative');
  has(broken(editJson('zones.geojson', (z) => { z.features[0].properties.kind = 'pond'; })), 'unknown kind "pond"');
  has(broken(editJson('zones.geojson', (z) => { z.features[0].geometry = { type: 'Point', coordinates: [-77.6, 43.1] }; })), 'must be a Polygon');
  has(broken(editJson('metadata.json', (m) => { m.fieldVisit.id = m.fieldVisit.id.toUpperCase(); })), 'lowercase UUID');
  has(broken(editJson('metadata.json', (m) => { m.fieldVisit.version = 2; })), 'fieldVisit.version must be 1');
  has(broken(editJson('metadata.json', (m) => { m.fieldVisit.tasks[0].tag = 'Regrade'; })), 'tag "Regrade"');
  has(broken(editJson('metadata.json', (m) => { m.fieldVisit.photos[0].zoneId = 'no-such-zone'; })), 'zoneId must be the id of a zone');
  has(broken(editJson('metadata.json', (m) => { m.designFile = 'Other.gwnative'; })), 'designFile');
});

test('3D views from the phones conform, and stray or broken ones are reported', async () => {
  const original = unzipSync(await read(samples.ios));
  const root = Object.keys(original).find((n) => n.endsWith('/metadata.json')).slice(0, -'metadata.json'.length);
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
  const view = (file, ring) => ({ file, ring, description: 'The yard from above, from the south', headingDeg: 0, lookDownDeg: 60, fovDeg: 45, distanceM: 60, camera: [0, -30, 52], key: true });
  const withViews = (edit = () => {}) => {
    const files = { ...original };
    const meta = JSON.parse(strFromU8(files[root + 'metadata.json']));
    meta.fieldVisit.views3d = [
      { source: 'Apple Maps 3D Flyover', captured: Date.now(), views: [view('3d-orbit/flyover_landscape_d264_tilt50_h000.jpg', 'landscape')], sources: ['Apple'], notes: ['Flat where Apple has no 3D.'] },
      { source: 'Google Photorealistic 3D Tiles', captured: Date.now(), views: [view('3d-orbit/orbit_yard_d060_tilt60_h000.jpg', 'yard')], sources: ['Google'], notes: [] },
    ];
    files[root + '3d-orbit/flyover_landscape_d264_tilt50_h000.jpg'] = jpeg;
    files[root + '3d-orbit/orbit_yard_d060_tilt60_h000.jpg'] = jpeg;
    edit(files, meta);
    files[root + 'metadata.json'] = strToU8(JSON.stringify(meta));
    return checkVisitPackage(zipSync(files));
  };
  const has = (problems, text) => assert.ok(problems.some((p) => p.includes(text)), `expected "${text}" in ${JSON.stringify(problems)}`);
  assert.deepEqual(withViews(), []);
  has(withViews((f) => { f[root + '3d-orbit/orbit_house_d045_tilt22_h000.jpg'] = jpeg; }), "isn't referenced");
  has(withViews((f) => { delete f[root + '3d-orbit/orbit_yard_d060_tilt60_h000.jpg']; }), 'is missing from the package');
  has(withViews((_, m) => { m.fieldVisit.views3d[1].views[0].ring = 'roof'; }), 'ring must be');
  has(withViews((_, m) => { m.fieldVisit.views3d[1].views[0].camera = [1, 2]; }), 'camera must be');
  // Studio opens the package; it skips the 3D views it doesn't import.
  const files = { ...original };
  files[root + '3d-orbit/orbit_yard_d060_tilt60_h000.jpg'] = jpeg;
  const { visit } = await decodeVisit(new Blob([zipSync(files)]));
  assert.equal(visit.title, 'Practice property');
});

test('a phone-shaped visit (media as files, with 3D views) writes a conforming package from the shared code', async () => {
  // The iPhone and Android apps call visitPackageText through their engine page (window.gwFieldPackage) with
  // their stored visit JSON, then add the media files it lists.
  const { visit, pack } = practiceVisit();
  const [lawn, bed] = visit.zones;
  const photoId = crypto.randomUUID(), noteId = crypto.randomUUID();
  const view = (file, ring) => ({ file, ring, description: `The ${ring}`, headingDeg: 0, lookDownDeg: 50, fovDeg: 45, distanceM: 60, camera: [0, -30, 40], key: true });
  const phone = {
    ...visit,
    photos: [{ id: photoId, file: `photos/${photoId}.jpg`, created: Date.now(), fix: { point: visit.target, accuracy: 4, altitude: null, time: Date.now() },
      zoneId: lawn.id, parcelId: 'training', checkpointId: null, parcelMatch: 'gps', heading: 20, lookDown: 6, reference: 'true', fovDeg: 63 }],
    notes: [{ id: noteId, zoneId: bed.id, created: Date.now(), text: 'Bed edge is sinking.', file: `memos/${noteId}.m4a`, transcription: 'recorded' }],
    tasks: [{ zoneId: lawn.id, tag: 'Drainage issue', done: false }],
    views3d: [
      { source: 'Google Photorealistic 3D Tiles', captured: Date.now(), views: [view('3d-orbit/orbit_house_d045_tilt22_h000.jpg', 'house'), view('3d-orbit/orbit_landscape_d200_tilt45_h000.jpg', 'landscape')], sources: ['Google Photorealistic 3D Tiles'], notes: ['Google 3D note.'] },
      { source: 'Apple Maps 3D Flyover', captured: Date.now(), views: [view('3d-orbit/flyover_yard_d060_tilt60_h000.jpg', 'yard')], sources: ['Apple Maps'], notes: [] },
    ],
  };
  const tilesFree = { ...pack, tiles: pack.tiles.map(({ blob: _b, ...t }) => t) };
  const out = JSON.parse(JSON.stringify(visitPackageText(JSON.parse(JSON.stringify(phone)), JSON.parse(JSON.stringify(tilesFree)))));
  assert.equal(out.folder, 'Practice property.groundwork');
  assert.deepEqual(out.media, [`photos/${photoId}.jpg`, '3d-orbit/orbit_landscape_d200_tilt45_h000.jpg', '3d-orbit/flyover_yard_d060_tilt60_h000.jpg', '3d-orbit/orbit_house_d045_tilt22_h000.jpg', `memos/${noteId}.m4a`]);
  const files = {};
  for (const [name, body] of Object.entries(out.files)) files[name] = strToU8(body);
  for (const name of out.media) files[name] = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
  assert.deepEqual(checkVisitPackage(zipSync({ [out.folder]: files })), []);
  const context = out.files['context.md'];
  assert.match(context, /### 3D views \(landscape, yard, then house\)/);
  assert.match(context, /Google 3D/);
  assert.ok(!/Blender/.test(context), 'no Blender in context.md');
  const meta = JSON.parse(out.files['metadata.json']);
  assert.deepEqual(meta.images.map((i) => i.kind), ['street', 'orbit', 'orbit', 'orbit']);
  assert.equal(meta.fieldVisit.views3d.length, 2);
  assert.ok(meta.sources.includes('Apple Maps'));
});

for (const path of extra) {
  test(`${path} conforms to the spec`, async () => {
    assert.deepEqual(checkVisitPackage(new Uint8Array(await readFile(path))), []);
  });
}

test.after(() => server.close());
