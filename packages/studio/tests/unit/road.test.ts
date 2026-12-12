// Roads (src/model/road.ts), checked against Landscape Logics for Mac's RoadSpec / Factory.road for the same centerline:
// paved area 687.439 m², outline with sidewalk 974.838 m², 30 stripes totalling 11.84 m² (crosswalk on).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newRoad, roadOutline, roadMarkings, withRoad } from '../../src/model/road';

const area = (r: { x: number; y: number }[]) => Math.abs(r.reduce((s, q, i) => s + (q.x * r[(i + 1) % r.length].y - r[(i + 1) % r.length].x * q.y), 0) / 2);
const L = [{ x: 0, y: 0 }, { x: 60, y: 0 }, { x: 60, y: 40 }];

test('a road matches Landscape Logics for Mac: paved area, sidewalk and markings', () => {
  const h = newRoad(L)!;
  assert.equal(h.kind, 'driveway');
  assert.equal(h.surface.id, 'asphalt');
  assert.equal(h.name, 'Road');
  assert.ok(Math.abs(area(h.points) - 687.439) < 0.01);
  const road = { ...h.road!, crosswalk: true };
  assert.ok(Math.abs(roadOutline(road, road.sidewalk).reduce((s, e) => s + area(e.outer), 0) - 974.838) < 0.01);
  const marks = roadMarkings(road);
  assert.equal(marks.length, 30);
  assert.ok(Math.abs(marks.reduce((s, m) => s + area(m), 0) - 11.84) < 1e-6);
});

test('changing the settings reshapes the paved area', () => {
  const h = newRoad(L)!;
  const wider = withRoad(h, { ...h.road!, laneCount: 4 });
  assert.equal(wider.road!.laneCount, 4);
  assert.ok(area(wider.points) > area(h.points) * 1.7);
  assert.equal(roadMarkings({ ...h.road!, marking: 'none' }).length, 0);
});

test('a single click is not a road', () => {
  assert.equal(newRoad([{ x: 1, y: 1 }]), null);
});
