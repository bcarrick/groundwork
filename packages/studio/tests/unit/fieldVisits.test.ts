// Field visits inbox: document parsing, ordering, account-scoped package paths, CRM links, ZIP extraction, the
// import rules (idempotent per revision, existing projects preserved) and the inbox's UI states.
// Run: npm test. Everything here is fictional: "Juniper Lane", "Maple Court" and their clients don't exist.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { zipSync, strToU8 } from 'fflate';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { Project } from '../../src/model/types';
import type { ActivityEntry } from '../../src/crm/types';
import { newProject } from '../../src/model/defaults';
import { projectFileText } from '../../src/app/interop';
import {
  importedProjectId,
  importedProjectName,
  downloadErrorMessage,
  packagePath,
  parseVisitDoc,
  resolveLink,
  sortVisits,
  type FieldVisit,
} from '../../src/cloud/fieldVisitModel';
import { extractDesignText, importFieldVisit, type ImportDeps } from '../../src/app/fieldVisitImport';
import { isFieldDesign, parseProjectText } from '../../src/app/projectFile';
import { FieldVisitsView, newVisitCount } from '../../src/ui/FieldVisitsView';
import type { FieldVisitsState } from '../../src/cloud/fieldVisits';

const ts = (ms: number) => ({ toMillis: () => ms });
const T0 = Date.UTC(2026, 10, 3, 15, 30);

function visitDoc(over: Record<string, unknown> = {}) {
  return { schemaVersion: 1, title: 'Juniper Lane backyard', revision: 1, projectId: '', updatedAt: ts(T0), bytes: 1234, packageId: 'pkg-1.zip', ...over };
}
function visit(over: Partial<FieldVisit> = {}): FieldVisit {
  return { id: 'visit-juniper', title: 'Juniper Lane backyard', revision: 1, projectId: '', updatedAt: T0, bytes: 1234, packageId: 'pkg-1.zip', ...over };
}

/** A fictional design as the phone would embed it: the shared .gwnative format, with two objects. */
function fictionalDesign(name = 'Juniper Lane (field sketch)'): Project {
  const p = newProject();
  p.name = name;
  p.info = { ...p.info, client: 'Rowan & Ellis Fairweather', address: '42 Juniper Lane, Springfield' };
  p.objects = [
    { id: 'obj-patio', type: 'hardscape', kind: 'patio', points: [[0, 0], [4, 0], [4, 3], [0, 3]] } as never,
    { id: 'obj-birch', type: 'plant', plantId: 'betula-nigra', x: 6, y: 2 } as never,
  ];
  return p;
}
function fictionalZip(files: Record<string, string> = { 'Juniper Lane.gwnative': projectFileText(fictionalDesign()) }) {
  return zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)])));
}

/**
 * A fictional design in the shape Landscape Logics Field writes into a visit package (seen on a real package, 2026-12-06):
 * no `format`, the name in info.name, the units in site.units, a GIS grid, one property line.
 */
function fictionalFieldDesign() {
  return {
    cameras: [],
    objects: [{ closed: true, name: 'County parcel 000.00-0-00.000', id: 'pl000001', type: 'propertyLine', points: [{ x: -20, y: -15 }, { x: 22, y: -15 }, { x: 22, y: 18 }, { x: -20, y: 18 }] }],
    terrain: { gis: { nx: 3, ny: 3, data: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' } },
    crm: { fieldChecklist: [] },
    version: 1,
    info: { name: '12 Quarry Rd', notes: 'Fictional notes: slope to the back fence; keep the maple.' },
    site: { units: 'imperial', lon: -77.5, x: -48.2, width: 96.4, depth: 96.4, lat: 43.2, y: -48.2 },
    id: '00000000-0000-4000-8000-000000000001',
  };
}

/** In-memory stand-in for this account's saved projects, with the same contract as persistence.ts. */
function memoryDeps(zip: Uint8Array, seed: Project[] = []) {
  const projects = new Map(seed.map((p) => [p.id, structuredClone(p)]));
  const calls = { download: 0, save: 0, activity: 0 };
  const deps: ImportDeps = {
    getProject: async (id) => (projects.has(id) ? structuredClone(projects.get(id)!) : null),
    download: async () => {
      calls.download++;
      return zip;
    },
    saveNewProject: async (p) => {
      calls.save++;
      if (projects.has(p.id)) throw new Error('would overwrite ' + p.id);
      projects.set(p.id, structuredClone(p));
    },
    addActivityOnce: async (id, entry: ActivityEntry) => {
      calls.activity++;
      const p = projects.get(id);
      if (!p || p.crm?.activities?.some((a) => a.id === entry.id)) return;
      p.crm = { ...p.crm!, activities: [entry, ...(p.crm?.activities ?? [])] };
    },
    now: () => T0 + 60_000,
  };
  return { deps, projects, calls };
}

/** An existing CRM project with edits made in Landscape Logics that an import must not touch. */
function existingCrmProject(): Project {
  const p = newProject();
  p.id = 'prj_maple';
  p.name = 'Maple Court front yard';
  p.info = { ...p.info, client: 'Dana Okafor', clientPhone: '555-0142', clientEmail: 'dana@example.com', address: '7 Maple Court' };
  p.objects = [{ id: 'obj-edited-wall', type: 'wall', points: [[0, 0], [9, 0]] } as never];
  p.crm = { ...p.crm!, status: 'proposal-sent' as never, clientId: 'cli_dana', quoteNumber: 'GW-2026-4242', activities: [{ id: 'act_old', date: 1, kind: 'call', text: 'Discussed budget' }] };
  return p;
}

describe('visit documents', () => {
  test('reads a version 1 document', () => {
    assert.deepEqual(parseVisitDoc('visit-juniper', visitDoc({ projectId: 'prj_maple' })), visit({ projectId: 'prj_maple' }));
  });
  test('a visit the server has not stamped yet is shown as pending', () => {
    assert.equal(parseVisitDoc('v1', visitDoc({ updatedAt: null }))?.updatedAt, null);
  });
  test('skips documents this version cannot read', () => {
    const bad: Record<string, unknown>[] = [
      visitDoc({ schemaVersion: 2 }),
      visitDoc({ schemaVersion: '1' }),
      visitDoc({ title: 7 }),
      visitDoc({ revision: 0 }),
      visitDoc({ revision: 1.5 }),
      visitDoc({ projectId: undefined }),
      visitDoc({ projectId: '../other' }),
      visitDoc({ bytes: -1 }),
      visitDoc({ packageId: '' }),
      visitDoc({ packageId: '../../secrets.zip' }),
      visitDoc({ packageId: '..' }),
      visitDoc({ updatedAt: '2026-11-03' }),
    ];
    for (const d of bad) assert.equal(parseVisitDoc('v1', d), null, JSON.stringify(d));
    assert.equal(parseVisitDoc('bad/id', visitDoc()), null);
    assert.equal(parseVisitDoc('v1', undefined), null);
  });
  test('newest first by updatedAt, unsaved (pending) visits on top', () => {
    const items = [visit({ id: 'old', updatedAt: T0 - 1000 }), visit({ id: 'new', updatedAt: T0 + 1000 }), visit({ id: 'pending', updatedAt: null }), visit({ id: 'mid', updatedAt: T0 })];
    assert.deepEqual(sortVisits(items).map((v) => v.id), ['pending', 'new', 'mid', 'old']);
  });
});

describe('account isolation (client side)', () => {
  test('packages are always read from the signed-in account’s own folder', () => {
    assert.equal(packagePath('uid-alice', visit()), 'users/uid-alice/fieldVisits/visit-juniper/pkg-1.zip');
    assert.equal(packagePath('uid-bob', visit()), 'users/uid-bob/fieldVisits/visit-juniper/pkg-1.zip');
  });
  test('ids cannot climb out of the account folder', () => {
    assert.throws(() => packagePath('uid-alice', visit({ packageId: '../../uid-bob/fieldVisits/x/y.zip' })));
    assert.throws(() => packagePath('uid-alice', visit({ id: '..' })));
    assert.throws(() => packagePath('../uid-bob', visit()));
  });
});

describe('download errors', () => {
  test('a blocked download while online points at the CORS setting, not the connection', () => {
    const msg = downloadErrorMessage('storage/retry-limit-exceeded', true, 'raw');
    assert.match(msg, /blocked before it reached Landscape Logics/);
    assert.match(msg, /CORS/);
    assert.doesNotMatch(msg, /connection/i);
  });
  test('the same failure while offline says so', () => {
    assert.match(downloadErrorMessage('storage/retry-limit-exceeded', false, 'raw'), /You’re offline/);
  });
  test('known Storage errors get plain messages; others pass through', () => {
    assert.match(downloadErrorMessage('storage/object-not-found', true, 'raw'), /isn’t in the cloud yet/);
    assert.match(downloadErrorMessage('storage/unauthorized', true, 'raw'), /can’t download/);
    assert.match(downloadErrorMessage('storage/canceled', true, 'raw'), /canceled/);
    assert.equal(downloadErrorMessage('storage/quota-exceeded', true, 'raw text'), 'raw text');
  });
});

describe('CRM link', () => {
  const projects = [{ id: 'prj_maple', name: 'Maple Court front yard', client: 'Dana Okafor', status: 'proposal-sent' }];
  test('linked, unlinked and missing', () => {
    assert.deepEqual(resolveLink(visit({ projectId: 'prj_maple' }), projects), { kind: 'linked', project: projects[0] });
    assert.deepEqual(resolveLink(visit(), projects), { kind: 'unlinked' });
    assert.deepEqual(resolveLink(visit({ projectId: 'prj_gone' }), projects), { kind: 'missing', projectId: 'prj_gone' });
  });
});

describe('import ids', () => {
  test('one id per visit revision, stable across calls', () => {
    assert.equal(importedProjectId('visit-juniper', 1), importedProjectId('visit-juniper', 1));
    assert.notEqual(importedProjectId('visit-juniper', 1), importedProjectId('visit-juniper', 2));
    assert.notEqual(importedProjectId('a.b', 1), importedProjectId('ab', 1), 'ids that sanitize alike still differ');
  });
  test('names carry the revision after the first', () => {
    assert.equal(importedProjectName({ title: 'Juniper', revision: 1 }), 'Juniper');
    assert.equal(importedProjectName({ title: 'Juniper', revision: 3 }), 'Juniper (rev 3)');
    assert.equal(importedProjectName({ title: '  ', revision: 1 }), 'Field visit');
  });
});

describe('package ZIP', () => {
  const design = projectFileText(fictionalDesign());
  test('finds the design at the top of the ZIP, next to photos and notes', () => {
    const zip = fictionalZip({ 'notes.txt': 'Gate is on the left.', 'photos/IMG_0001.jpg': 'jpeg', 'Juniper Lane.gwnative': design });
    assert.equal(extractDesignText(zip), design);
  });
  test('finds a design in a folder, and prefers the top-level one', () => {
    assert.equal(extractDesignText(fictionalZip({ 'visit/Design.GWNATIVE': design })), design);
    assert.equal(extractDesignText(fictionalZip({ 'old/other.gwnative': '{}', 'main.gwnative': design })), design);
  });
  test('ignores macOS metadata entries', () => {
    assert.equal(extractDesignText(fictionalZip({ '__MACOSX/._a.gwnative': 'junk', '._b.gwnative': 'junk', 'a.gwnative': design })), design);
  });
  test('clear errors for packages it can’t use', () => {
    assert.throws(() => extractDesignText(fictionalZip({ 'notes.txt': 'x' })), /doesn’t contain a \.gwnative/);
    assert.throws(() => extractDesignText(fictionalZip({ 'a.gwnative': design, 'b.gwnative': design })), /contains 2 designs/);
    assert.throws(() => extractDesignText(strToU8('not a zip at all')), /isn’t a readable ZIP/);
    assert.throws(() => extractDesignText(fictionalZip({ 'a.gwnative': design }), 100), /too large/);
  });
});

describe('Landscape Logics Field design files', () => {
  test('recognised by shape; shared-format and other JSON are not', () => {
    assert.equal(isFieldDesign(fictionalFieldDesign()), true);
    assert.equal(isFieldDesign(JSON.parse(projectFileText(fictionalDesign()))), false);
    assert.equal(isFieldDesign({ version: 1, objects: [] }), false);
    assert.equal(isFieldDesign({ ...fictionalFieldDesign(), format: 'other' }), false);
  });

  test('the existing parser opens them, with name, units, site and objects in place', () => {
    const p = parseProjectText(JSON.stringify(fictionalFieldDesign()));
    assert.equal(p.format, 'groundwork');
    assert.equal(p.name, '12 Quarry Rd');
    assert.equal(p.units, 'imperial');
    assert.equal(p.info.notes, 'Fictional notes: slope to the back fence; keep the maple.');
    assert.equal((p.info as Record<string, unknown>).name, undefined);
    assert.deepEqual({ ...p.site }, { x: -48.2, y: -48.2, width: 96.4, depth: 96.4, lat: 43.2, lon: -77.5, north: 0, address: '', zone: null });
    assert.deepEqual(p.terrain.gis, { nx: 3, ny: 3, data: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' });
    assert.ok(p.terrain.resolution > 0 && Array.isArray(p.terrain.paint), 'other terrain fields come from the defaults');
    const line = p.objects[0] as Record<string, unknown>;
    assert.equal(line.type, 'propertyLine');
    assert.equal(line.setback, 0);
    assert.equal(line.showBearings, true);
    assert.equal((line.points as unknown[]).length, 4);
    assert.deepEqual((p.crm as Record<string, unknown>).fieldChecklist, [], 'fields only Field knows pass through');
    assert.notEqual(p.id, '00000000-0000-4000-8000-000000000001', 'fresh id');
  });

  test('metric units, and no units at all', () => {
    const metric = fictionalFieldDesign();
    metric.site.units = 'metric';
    assert.equal(parseProjectText(JSON.stringify(metric)).units, 'metric');
    const none = fictionalFieldDesign() as Record<string, any>;
    delete none.site.units;
    assert.equal(parseProjectText(JSON.stringify(none)).units, newProject().units, 'falls back to the default');
  });

  test('a visit package with a Field design imports', async () => {
    const zip = fictionalZip({ '00000000-0000-4000-8000-000000000001.gwnative': JSON.stringify(fictionalFieldDesign()) });
    const { deps, projects } = memoryDeps(zip);
    const res = await importFieldVisit(visit({ id: 'visit-quarry', title: '12 Quarry Rd', revision: 2 }), deps);
    assert.equal(res.status, 'imported');
    assert.equal(res.project.name, '12 Quarry Rd (rev 2)');
    assert.equal(res.project.objects[0].type, 'propertyLine');
    assert.equal(projects.size, 1);
  });
});

describe('importing a fictional visit', () => {
  test('unlinked visit becomes a new project parsed with the .gwnative parser', async () => {
    const { deps, projects, calls } = memoryDeps(fictionalZip());
    const res = await importFieldVisit(visit(), deps);
    assert.equal(res.status, 'imported');
    const p = projects.get(importedProjectId('visit-juniper', 1))!;
    assert.ok(p, 'saved under the revision’s id');
    assert.equal(p.name, 'Juniper Lane backyard');
    assert.equal(p.format, 'groundwork');
    assert.deepEqual(p.objects.map((o) => o.id), ['obj-patio', 'obj-birch']);
    assert.equal(p.info.client, 'Rowan & Ellis Fairweather');
    assert.deepEqual(p.fieldVisit, { visitId: 'visit-juniper', revision: 1, packageId: 'pkg-1.zip', linkedProjectId: '', importedAt: T0 + 60_000 });
    assert.ok(p.layers.length > 0 && p.env, 'migrated to the current project shape');
    assert.equal(p.crm?.activities?.length, 1);
    assert.equal(calls.activity, 0, 'no linked project to log on');
  });

  test('importing the same revision again opens the first import without downloading', async () => {
    const { deps, projects, calls } = memoryDeps(fictionalZip());
    const first = await importFieldVisit(visit(), deps);
    const second = await importFieldVisit(visit(), deps);
    assert.equal(second.status, 'already-imported');
    assert.equal(second.project.id, first.project.id);
    assert.equal(projects.size, 1);
    assert.deepEqual(calls, { download: 1, save: 1, activity: 0 });
  });

  test('edits to an imported design survive a repeat import of that revision', async () => {
    const { deps, projects } = memoryDeps(fictionalZip());
    const { project } = await importFieldVisit(visit(), deps);
    const edited = projects.get(project.id)!;
    edited.name = 'Juniper Lane – option A';
    edited.objects = [...edited.objects, { id: 'obj-new-bed', type: 'bed' } as never];
    const again = await importFieldVisit(visit(), deps);
    assert.equal(again.project.name, 'Juniper Lane – option A');
    assert.equal(again.project.objects.length, 3);
  });

  test('a newer revision is a new project; the earlier import and its edits are kept', async () => {
    const { deps, projects } = memoryDeps(fictionalZip());
    const r1 = await importFieldVisit(visit(), deps);
    projects.get(r1.project.id)!.name = 'Edited rev 1';
    const r2 = await importFieldVisit(visit({ revision: 2, packageId: 'pkg-2.zip' }), deps);
    assert.equal(r2.status, 'imported');
    assert.notEqual(r2.project.id, r1.project.id);
    assert.equal(r2.project.name, 'Juniper Lane backyard (rev 2)');
    assert.equal(projects.get(r1.project.id)!.name, 'Edited rev 1');
    assert.equal(projects.size, 2);
  });

  test('an import finished elsewhere during the download wins (no overwrite)', async () => {
    const { deps, projects, calls } = memoryDeps(fictionalZip());
    const id = importedProjectId('visit-juniper', 1);
    const theirs = { ...fictionalDesign('Imported in another tab'), id };
    const download = deps.download;
    deps.download = async (v) => {
      projects.set(id, theirs);
      return download(v);
    };
    const res = await importFieldVisit(visit(), deps);
    assert.equal(res.status, 'already-imported');
    assert.equal(res.project.name, 'Imported in another tab');
    assert.equal(calls.save, 0);
  });

  test('linked visit: new design for the same client; the CRM project only gains one activity', async () => {
    const maple = existingCrmProject();
    const { deps, projects } = memoryDeps(fictionalZip({ 'design.gwnative': projectFileText({ ...fictionalDesign('Maple sketch'), info: { ...fictionalDesign().info, client: '', address: '' } }) }), [maple]);
    const v = visit({ id: 'visit-maple', title: 'Maple Court walkthrough', projectId: 'prj_maple' });
    const res = await importFieldVisit(v, deps);
    assert.equal(res.status, 'imported');
    const p = res.project;
    assert.notEqual(p.id, 'prj_maple');
    assert.equal(p.crm?.clientId, 'cli_dana');
    assert.equal(p.crm?.status, 'proposal-sent');
    assert.notEqual(p.crm?.quoteNumber, 'GW-2026-4242', 'own quote number');
    assert.equal(p.info.client, 'Dana Okafor', 'blank client details filled from the linked project');
    assert.equal(p.info.address, '7 Maple Court');
    assert.equal(p.fieldVisit?.linkedProjectId, 'prj_maple');

    const after = projects.get('prj_maple')!;
    const { crm: crmAfter, ...restAfter } = after;
    const { crm: crmBefore, ...restBefore } = maple;
    assert.deepEqual(restAfter, restBefore, 'design, name and details of the CRM project unchanged');
    assert.deepEqual({ ...crmAfter, activities: undefined }, { ...crmBefore, activities: undefined });
    assert.equal(crmAfter!.activities!.length, 2);
    assert.match(crmAfter!.activities![0].text, /Maple Court walkthrough.*revision 1.*imported as/);
    assert.equal(crmAfter!.activities![1].id, 'act_old');

    // Logging is keyed by visit revision too, so retrying can't add a second entry.
    await deps.addActivityOnce('prj_maple', { ...crmAfter!.activities![0], date: 99 });
    await importFieldVisit(v, deps);
    assert.equal(projects.get('prj_maple')!.crm!.activities!.length, 2);
  });

  test('linked project missing on this device: imports unlinked details, no activity', async () => {
    const { deps, calls } = memoryDeps(fictionalZip());
    const res = await importFieldVisit(visit({ projectId: 'prj_deleted' }), deps);
    assert.equal(res.status, 'imported');
    assert.equal(res.project.fieldVisit?.linkedProjectId, 'prj_deleted');
    assert.equal(calls.activity, 0);
  });

  test('a bad package saves nothing', async () => {
    for (const zip of [fictionalZip({ 'readme.txt': 'no design' }), fictionalZip({ 'a.gwnative': '{"format":"other"}' }), fictionalZip({ 'a.gwnative': 'not json' })]) {
      const { deps, projects } = memoryDeps(zip);
      await assert.rejects(importFieldVisit(visit(), deps));
      assert.equal(projects.size, 0);
    }
  });

  test('a failed download saves nothing', async () => {
    const { deps, projects } = memoryDeps(fictionalZip());
    deps.download = async () => {
      throw new Error('The visit’s package isn’t in the cloud yet.');
    };
    await assert.rejects(importFieldVisit(visit(), deps), /isn’t in the cloud yet/);
    assert.equal(projects.size, 0);
  });
});

describe('inbox UI states', () => {
  const projects = [
    { id: 'prj_maple', name: 'Maple Court front yard', client: 'Dana Okafor', status: 'proposal-sent' as never, modified: 1, objects: 1 },
    { id: importedProjectId('visit-done', 1), name: 'Done', modified: 1, objects: 1 },
  ];
  const render = (state: FieldVisitsState, extra: Record<string, unknown> = {}) =>
    renderToStaticMarkup(createElement(FieldVisitsView, { state, projects, query: '', busy: {}, errors: {}, onImport: () => {}, onOpenProject: () => {}, ...extra }));
  const ready = (items: FieldVisit[], over = {}): FieldVisitsState => ({ status: 'ready', items, skipped: 0, offline: false, ...over });

  test('loading', () => assert.match(render({ status: 'loading' }), /Loading field visits/));
  test('signed out', () => assert.match(render({ status: 'signed-out' }), /Sign in to see field visits/));
  test('denied', () => assert.match(render({ status: 'denied' }), /role="alert".*isn’t allowed to read field visits/s));
  test('error', () => assert.match(render({ status: 'error', message: 'Backend unavailable' }), /Couldn’t load field visits.*Backend unavailable/s));
  test('empty', () => assert.match(render(ready([])), /No field visits yet/));
  test('offline with nothing cached', () => {
    const html = render(ready([], { offline: true }));
    assert.match(html, /field visits will load when you reconnect/);
    assert.doesNotMatch(html, /No field visits yet/);
  });
  test('skipped newer-schema documents are mentioned', () => assert.match(render(ready([visit()], { skipped: 2 })), /2 visits were saved by a newer version/));

  test('list: order, CRM link, imported state, per-visit errors', () => {
    const items = sortVisits([
      visit({ id: 'visit-a', title: 'Older unlinked', updatedAt: T0 - 5000 }),
      visit({ id: 'visit-maple', title: 'Maple walkthrough', projectId: 'prj_maple', updatedAt: T0 }),
      visit({ id: 'visit-gone', title: 'Orphan', projectId: 'prj_gone', updatedAt: T0 - 9000 }),
      visit({ id: 'visit-done', title: 'Already in', updatedAt: T0 - 7000 }),
    ]);
    const html = render(ready(items), { errors: { [importedProjectId('visit-a', 1)]: 'Your account can’t download this visit’s package.' } });
    const order = [...html.matchAll(/data-visit="([^"]+)"/g)].map((m) => m[1]);
    assert.deepEqual(order, ['visit-maple', 'visit-a', 'visit-done', 'visit-gone']);
    assert.match(html, /Linked to.*Maple Court front yard.*Dana Okafor.*Proposal/s);
    assert.match(html, /Not linked to a CRM project/);
    assert.match(html, /isn’t in your projects/);
    assert.match(html, /data-visit="visit-done".*?Imported.*?Open design/s);
    assert.match(html, /role="alert"[^>]*>.*can’t download this visit’s package/s);
    assert.equal(newVisitCount(ready(items), projects), 3);
  });

  test('importing shows progress and disables the button', () => {
    const html = render(ready([visit()]), { busy: { [importedProjectId('visit-juniper', 1)]: true } });
    assert.match(html, /disabled="".*Importing…/s);
  });

  test('search filters by title and linked project', () => {
    const items = [visit({ id: 'v1', title: 'Juniper' }), visit({ id: 'v2', title: 'Walkthrough', projectId: 'prj_maple' })];
    assert.deepEqual([...render(ready(items), { query: 'okafor' }).matchAll(/data-visit="([^"]+)"/g)].map((m) => m[1]), ['v2']);
    assert.match(render(ready(items), { query: 'zzz' }), /No visits match/);
  });
});
