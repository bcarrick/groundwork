// The landscape-first capture geometry (src/gis/captureExtras.ts), ported from Landscape Logics for Mac with
// its tests (CaptureRealismTests.swift): the Street View camera model, line of sight, close-up and tree
// aiming, wall rulers, yard zones, and ruled walls starting bare in the starting design.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assignPlantIDs, type LidarSummary } from '../../src/gis/lidar';
import type { PropertyReport } from '../../src/gis/captureReport';
import {
  blocked,
  boardPhotos,
  closeupShots,
  projectPoint,
  streetCamera,
  treeMarker,
  treePhotoCandidates,
  treeShots,
  wallRulers,
  yardZones,
  captureWalls,
  type StreetCamera,
} from '../../src/gis/captureExtras';
import { projectFromReport } from '../../src/gis/captureDesign';

const house: [number, number][] = [[-10, -6], [10, -6], [10, 6], [-10, 6]];
function report(extra: Partial<PropertyReport> = {}): PropertyReport {
  return {
    address: '1 Test Lane',
    resolvedAddress: '1 Test Lane',
    lat: 43.2,
    lon: -77.5,
    geocodedLat: 43.2,
    geocodedLon: -77.5,
    createdAt: '2027-01-15T08:00:00Z',
    footprint: house,
    buildingTags: {},
    nearbyBuildings: 0,
    street: { kind: 'street', name: 'Test Lane', distanceM: 20, bearingDeg: 180 },
    features: [],
    images: [],
    notes: [],
    sources: [],
    lidar: assignPlantIDs({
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
      files: [],
    } as LidarSummary),
    ...extra,
  };
}
const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) < eps;

test('the street camera projects like a pinhole', () => {
  const cam: StreetCamera = { x: 0, y: -20, z: 2.5, heading: 0, pitch: 0, fovDeg: 90, sizePx: 640 };
  const center = projectPoint(cam, 0, 0, 2.5)!;
  assert.ok(near(center.x, 320) && near(center.y, 320));
  // 90° field of view: a point 20 m ahead and 20 m to the right lands on the right edge.
  assert.ok(near(projectPoint(cam, 20, 0, 2.5)!.x, 640));
  assert.ok(projectPoint(cam, 0, 0, 10)!.y < 320);
  assert.equal(projectPoint(cam, 0, -30, 2.5), undefined);
  // Looking east, north is to the left.
  assert.ok(projectPoint({ x: 0, y: 0, z: 2.5, heading: 90, pitch: 10, fovDeg: 60, sizePx: 640 }, 10, 2, 2.5)!.x < 320);
  // A photo's recorded metadata gives back its camera.
  const fromPhoto = streetCamera({ file: 'a.jpg', source: 'Google Street View', kind: 'street', description: '', key: false, camera: [1, 2, 2.5], headingDeg: 30, lookDownDeg: -4, fovDeg: 40 });
  assert.deepEqual(fromPhoto, { x: 1, y: 2, z: 2.5, heading: 30, pitch: 4, fovDeg: 40, sizePx: 640 });
});

test('buildings block the line of sight', () => {
  const h = house.map(([x, y]) => ({ x, y }));
  assert.ok(blocked({ x: 0, y: -20 }, { x: 0, y: 20 }, h));
  assert.ok(!blocked({ x: 0, y: -20 }, { x: 8, y: -14 }, h));
});

test('close-ups aim at the front from the street, and the first panorama looks at the front yard', () => {
  const shots = closeupShots(report(), 0, { x: 0, y: -24 });
  assert.deepEqual(shots.map((s) => s.file.split('/').pop()), ['pano1_front.jpg', 'pano1_front-left.jpg', 'pano1_front-right.jpg', 'pano1_beds.jpg', 'pano1_yard.jpg']);
  assert.ok(near(shots[0].heading, 0) && shots[0].key);
  // From the front-left panorama the last shot is the left side yard (west, when the street is south).
  const left = closeupShots(report(), 1, { x: -18, y: -24 });
  assert.equal(left.at(-1)!.file, 'street-level/closeups/pano2_left-side.jpg');
});

test('tree photos go to the biggest lot trees the street can see', () => {
  const r = report();
  assert.deepEqual(treePhotoCandidates(r).map((t) => t.id), ['T2', 'T1']);
  const t2 = treePhotoCandidates(r)[0];
  const shots = treeShots(r, t2, { x: 8, y: -30 }, 'front yard')!;
  assert.equal(shots.whole.file, 'street-level/trees/T2_whole.jpg');
  assert.ok(near(shots.whole.heading, 0) && shots.crown.fov < shots.whole.fov);
  // Behind the house from the street: blocked.
  assert.equal(treeShots(r, { x: 0, y: 12, heightM: 10, crownRadiusM: 3, id: 'T9' }, { x: 0, y: -24 }, 'back yard'), undefined);
  const cam = streetCamera({ ...({} as never), file: shots.whole.file, source: 'Google Street View', kind: 'street', description: '', key: false, camera: [8, -30, 2.5], headingDeg: shots.whole.heading, lookDownDeg: -shots.whole.pitch, fovDeg: shots.whole.fov })!;
  const m = treeMarker(cam, t2)!;
  assert.ok(m.x > 320 && m.top < m.bottom);
});

test('wall rulers cover the walls a front photo faces, ticked every meter', () => {
  const walls = captureWalls(report());
  const cam: StreetCamera = { x: 0, y: -24, z: 2.5, heading: 0, pitch: 4, fovDeg: 75, sizePx: 640 };
  const rulers = wallRulers(walls, 3.2, cam);
  assert.deepEqual(rulers.map((r) => r.wall.index), [0]);
  assert.ok(rulers[0].ticks.length >= 19 && rulers[0].ticks.some((t) => t.label === '1'));
  assert.ok(rulers[0].ground.every(Boolean) && rulers[0].startLabel);
});

test('yard zones surround the house, and boards pick the facing photos', () => {
  const zones = yardZones(report());
  assert.deepEqual(zones.map((z) => z.key), ['front', 'left', 'right', 'back']);
  const off = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180);
  const [front, left, , back] = zones;
  assert.ok(front.maxY <= -6 + 2 + 1e-9 && front.minY < -15 && off(front.bearingDeg, 180) < 1e-6);
  assert.ok(left.maxX <= -10 + 2 + 1e-9 && off(left.bearingDeg, 270) < 1e-6);
  assert.ok(back.minY >= 6 - 2 - 1e-9 && off(back.bearingDeg, 0) < 1e-6);
  const r = report({
    images: [
      { file: 'street-level/closeups/pano1_yard.jpg', source: 'Google Street View', kind: 'street', description: '', key: false },
      { file: '3d-orbit/n.jpg', source: 'Google', kind: 'orbit', description: '', key: true, camera: [0, 40, 30], lookDownDeg: 40, distanceM: 50 },
      { file: '3d-orbit/s.jpg', source: 'Google', kind: 'orbit', description: '', key: true, camera: [0, -40, 30], lookDownDeg: 40, distanceM: 50 },
    ],
  });
  assert.deepEqual(boardPhotos(r, front).map((im) => im.file), ['street-level/closeups/pano1_yard.jpg', '3d-orbit/s.jpg']);
  assert.equal(boardPhotos(r, back)[0].file, '3d-orbit/n.jpg');
});

test('walls with a ruler photo start bare in the starting design', () => {
  const r = report({
    images: [{ file: 'street-level/closeups/pano1_front_ruler.jpg', source: 'Google Street View', kind: 'street', description: '', key: true, walls: [0] }],
  });
  const p = projectFromReport(r);
  const h = p.objects.find((o) => o.type === 'house') as { openings: Array<{ edge: number }> } | undefined;
  assert.ok(h);
  assert.ok(!h.openings.some((o) => o.edge === 0));
  assert.ok(h.openings.some((o) => o.edge === 2));
});
