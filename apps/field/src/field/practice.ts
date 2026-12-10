import { packBounds } from './gis';
import { closedRing, newVisit, type JobPack, type Parcel, type Position } from './model';

// The training plan is fictional. No imagery or parcel service is contacted.
export function practiceVisit() {
  const center: Position = [-77.64, 43.13];
  const p = (x: number, y: number): Position => [center[0] + x / 81_300, center[1] + y / 111_320];
  const ring = closedRing([p(-28, -26), p(25, -26), p(31, 30), p(-25, 37)]);
  const parcel: Parcel = { id: 'training', rings: [ring], record: {
    address: 'Practice property', outline: ring.map(([lon, lat]) => [lat, lon]), source: 'Fictional training parcel', serviceURL: '',
  } };
  const visit = { ...newVisit('Practice property', center, parcel), practice: true };
  visit.zones.push(
    { id: crypto.randomUUID(), name: 'Back lawn', kind: 'lawn', method: 'map',
      points: [p(-19, 6), p(18, 5), p(18, 26), p(-17, 30)] },
    { id: crypto.randomUUID(), name: 'Entry bed', kind: 'bed', method: 'map',
      points: [p(-19, -9), p(-8, -10), p(-10, -18), p(-19, -19)] },
    { id: crypto.randomUUID(), name: 'Existing tree', kind: 'tree', method: 'map', points: [p(22, 24)] },
  );
  const bounds = packBounds(visit), size = 41;
  const footprint = closedRing([p(-12, -7), p(11, -7), p(11, 3), p(-12, 3)]);
  const pack: JobPack = {
    bounds, imagery: 'Training plan', tiles: [], terrain: { bounds, size,
      values: Array.from({ length: size * size }, (_, i) => 125 + Math.floor(i / size) * 0.062 + (i % size) * 0.08) },
    buildings: [{ lat: center[1], lon: center[0], outline: footprint.map(([lon, lat]) => [lat, lon]), source: 'Fictional training building' }],
  };
  return { visit, pack };
}
