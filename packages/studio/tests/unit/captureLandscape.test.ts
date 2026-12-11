// Landscape-first Property Capture (src/gis/propertyCapture.ts, lidar.ts), matching Groundwork Native:
// plant IDs on the lot first then nearest, context.md sections in landscape-first order, and the
// Copy Prompt asking for species before the house.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assignPlantIDs, type LidarSummary } from '../../src/gis/lidar';
import { buildCapturePrompt, landscapeFirst, renderContextMarkdown, startImages, type PropertyReport } from '../../src/gis/propertyCapture';

const lidar: LidarSummary = assignPlantIDs({
  survey: 'T',
  tiles: [],
  radiusM: 60,
  pointCount: 1,
  classes: {},
  groundZ: 100,
  terrainRangeM: 2,
  trees: [
    { x: 0, y: 25, heightM: 20, crownRadiusM: 6, onLot: false },
    { x: 8, y: -14, heightM: 12, crownRadiusM: 4, onLot: true },
    { x: -3, y: -12, heightM: 5, crownRadiusM: 2, onLot: true },
  ],
  shrubs: [
    { x: 0, y: 9, areaM2: 4, heightM: 1.5, lengthM: 2 },
    { x: 4, y: -7, areaM2: 3, heightM: 1, lengthM: 2 },
  ],
  files: [],
} as LidarSummary);

test('plant IDs put the lot first, then the nearest', () => {
  assert.deepEqual(lidar.trees.map((t) => [t.id, t.x]), [['T1', -3], ['T2', 8], ['T3', 0]]);
  assert.deepEqual(lidar.shrubs?.map((s) => [s.id, s.x]), [['S1', 4], ['S2', 0]]);
});

test('context.md reads landscape, yard, then house, with plant IDs', () => {
  const report = {
    address: '1 Test Lane',
    resolvedAddress: '1 Test Lane',
    lat: 43.2,
    lon: -77.5,
    geocodedLat: 43.2,
    geocodedLon: -77.5,
    createdAt: '2026-12-10T00:00:00Z',
    footprint: [[-10, -6], [10, -6], [10, 6], [-10, 6]],
    buildingTags: {},
    nearbyBuildings: 0,
    street: { kind: 'street', name: 'Test Lane', distanceM: 20, bearingDeg: 180 },
    features: [],
    images: [
      { file: 'street-level/streetview_01.jpg', source: 'Google Street View', kind: 'street', description: 'street', key: true },
      { file: 'aerial/esri_top_down_annotated.jpg', source: 'Esri', kind: 'aerial', description: 'annotated', key: true },
    ],
    notes: [],
    sources: ['Test source'],
    lidar,
  } as unknown as PropertyReport;
  const md = renderContextMarkdown(report);
  const at = (s: string) => md.indexOf(s);
  assert.ok(at('## Prompt to build the model') > 0);
  assert.ok(at('## Prompt to build the model') < at('## Start with these images'));
  assert.ok(at('## Start with these images') < at('## Landscape inventory'));
  assert.ok(at('## Landscape inventory') < at('## Main building'));
  assert.ok(at('## Main building') < at('## Image index'));
  assert.ok(md.includes('| T2 | front yard'));
  assert.ok(md.includes('| S1 |'));
  assert.deepEqual(startImages(report).map((im) => im.file), ['aerial/esri_top_down_annotated.jpg', 'street-level/streetview_01.jpg']);
  const prompt = buildCapturePrompt(report);
  assert.ok(prompt.indexOf('T1') < prompt.indexOf('windows'));
});

test('sections without a known place keep their order after the known ones', () => {
  const out = landscapeFirst(['# T', '', '## Other', 'x', '## Main building', 'y', '## Landscape inventory', 'z']);
  assert.deepEqual(out, ['# T', '', '## Landscape inventory', 'z', '## Main building', 'y', '## Other', 'x']);
});
