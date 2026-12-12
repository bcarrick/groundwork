// Designs from Landscape Logics Field carry slim objects (a hardscape's kind and outline, no surface or coping). Opening
// one must give complete objects the estimate can price, as Landscape Logics for Mac does, and trees marked as already on
// the property are never priced. The Mac checks its estimate against this app's line by line
// (EstimateParityTests.swift in apps/mac).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseProjectText } from '../../src/app/projectFile';
import { SiteModel } from '../../src/model/site';
import { computeEstimate } from '../../src/data/smartData';

const FT = 0.3048;
const square = (s: number) => [{ x: 0, y: 0 }, { x: s, y: 0 }, { x: s, y: s }, { x: 0, y: s }];
const fieldDesign = {
  version: 1,
  id: 'visit-1',
  info: { name: 'Back yard', notes: '' },
  site: { x: -20, y: -20, width: 40, depth: 40, units: 'imperial' },
  terrain: {},
  objects: [
    { id: 'h1', type: 'hardscape', kind: 'bed', name: 'Bed', points: square(10 * FT), followTerrain: true },
    { id: 'h2', type: 'hardscape', kind: 'mystery', name: 'Unknown kind', points: square(10 * FT) },
    { id: 'p1', type: 'plant', species: 'acer-rubrum', name: 'Existing maple', x: 1, y: 1, estimatedExisting: true },
    { id: 'p2', type: 'plant', species: 'acer-rubrum', name: 'New maple', x: 2, y: 2 },
  ],
};

test('a Field design opens with complete objects the estimate can price', () => {
  const p = parseProjectText(JSON.stringify(fieldDesign));
  const bed = p.objects.find((o) => o.id === 'h1') as any;
  assert.equal(bed.kind, 'bed');
  assert.equal(bed.followTerrain, true, 'Field values are kept');
  assert.ok(bed.surface?.id && bed.coping, 'missing settings come from a new bed’s defaults');
  assert.equal((p.objects.find((o) => o.id === 'h2') as any).kind, 'other', 'unknown kinds become other');

  const lines = computeEstimate(p, new SiteModel(p));
  const mulch = lines.find((l) => l.key === 'hardscape:mulch');
  assert.ok(mulch && Math.abs(mulch.qty - 100) < 1e-6, 'the 10 × 10 ft bed is priced as 100 sq ft of mulch');
  const plants = lines.filter((l) => l.key.startsWith('plant:')).reduce((n, l) => n + l.qty, 0);
  assert.equal(plants, 1, 'only the new maple is priced, not the existing one');
});
