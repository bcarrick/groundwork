// Files shared with Landscape Logics for Mac must carry the CRM block in the Mac's shape: its ProjectCRM
// requires `stage`, `activities` and `revisions`, so a file with only the web's `status` won't open there.
// Opening a Mac file must map its fields back so the pipeline stage, client and follow-up aren't lost.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toSharedFile, fromSharedFile } from '../../src/app/interop';
import { newProject } from '../../src/model/defaults';

test('a new project writes the Mac CRM fields Landscape Logics for Mac requires', () => {
  const crm = toSharedFile(newProject('Fresh')).crm;
  assert.equal(crm.stage, 'designing');
  assert.ok(Array.isArray(crm.activities));
  assert.ok(Array.isArray(crm.revisions));
});

test('web CRM fields are converted to the Mac names, kinds and timestamps', () => {
  const p: any = newProject('CRM');
  p.crm = {
    ...p.crm,
    status: 'proposal-sent',
    clientId: 'client-1',
    followUpDate: '2026-12-20',
    followUpNote: 'Call back',
    activities: [{ id: 'a1', date: 1700000000000, kind: 'status', text: 'Sent proposal' }, { id: 'a2', date: 1700000001000, kind: 'revision', text: 'Moved patio' }],
    revisions: [{ id: 'r1', text: 'Wider steps', done: false, createdAt: 1700000002000 }],
  };
  const crm = toSharedFile(p).crm;
  assert.equal(crm.stage, 'proposalSent');
  assert.equal(crm.clientID, 'client-1');
  assert.equal(crm.nextFollowUpDate, '2026-12-20');
  assert.equal(crm.nextFollowUpNote, 'Call back');
  assert.deepEqual(crm.activities.map((a: any) => [a.kind, a.timestamp]), [['stage', 1700000000000], ['note', 1700000001000]]);
  assert.deepEqual([crm.revisions[0].title, crm.revisions[0].created], ['Wider steps', 1700000002000]);
});

test('archived maps to the Mac completed stage', () => {
  const p: any = newProject('Archived');
  p.crm = { ...p.crm, status: 'archived' };
  assert.equal(toSharedFile(p).crm.stage, 'completed');
});

test('a Mac CRM block opens with its stage, client and follow-up', () => {
  const file: any = JSON.parse(JSON.stringify(toSharedFile(newProject('Mac'))));
  file.crm = {
    stage: 'inConstruction',
    clientID: 'client-9',
    nextFollowUpDate: '2027-01-05',
    activities: [{ id: 'a1', timestamp: 1700000000000, kind: 'stage', text: 'Started' }],
    revisions: [{ id: 'r1', title: 'Add lights', done: true, created: 1700000003000 }],
  };
  const crm: any = fromSharedFile(file).crm;
  assert.equal(crm.status, 'in-construction');
  assert.equal(crm.clientId, 'client-9');
  assert.equal(crm.followUpDate, '2027-01-05');
  assert.deepEqual([crm.activities[0].kind, crm.activities[0].date], ['status', 1700000000000]);
  assert.deepEqual([crm.revisions[0].text, crm.revisions[0].createdAt], ['Add lights', 1700000003000]);
});

test('web CRM survives a round trip through the shared file', () => {
  const p: any = newProject('Round trip');
  p.crm = { ...p.crm, status: 'approved', clientId: 'c2', activities: [{ id: 'a1', date: 5, kind: 'revision', text: 'x' }] };
  const crm: any = fromSharedFile(JSON.parse(JSON.stringify(toSharedFile(p)))).crm;
  assert.equal(crm.status, 'approved');
  assert.equal(crm.clientId, 'c2');
  assert.equal(crm.activities[0].kind, 'revision');
});
