// Sample backyard project showcasing most features.
import type { AnyObject, Project } from '../model/types';
import {
  newProject,
  newHouse,
  newOpening,
  newHardscape,
  newDeck,
  newPergola,
  newKitchen,
  newItem,
  newPlant,
  newWall,
  newPlanter,
  newPropertyLine,
  newStringLights,
  newMarkup,
  newSection,
  newStairs,
  newCustom,
  m,
} from '../model/defaults';
import { circlePath, rectPath } from '../geom/path';
import { FT, IN } from '../lib/units';
import { uid } from '../lib/random';

/** The sample's placeholder client; never added to the real client directory. */
export const SAMPLE_CLIENT = 'Sample Client';

export function buildDemoProject(): Project {
  const p = newProject('Sample Backyard', 80, 120);
  p.info = { client: SAMPLE_CLIENT, clientPhone: '', clientEmail: '', address: '123 Garden Lane', designer: 'Landscape Logics', company: 'Landscape Logics', notes: 'Sample project' };
  p.terrain.slope = { enabled: true, angle: 90, points: [{ d: -18.3, h: -0.7 }, { d: 18.3, h: 0.35 }] };
  p.site.zone = 7;
  p.env.time = 16.5;
  const o: AnyObject[] = [];
  let seed = 11;
  const S = () => (seed = (seed * 9301 + 49297) % 233280);

  o.push(newPropertyLine(rectPath(p.site.x, p.site.y, p.site.x + p.site.width, p.site.y + p.site.depth), true));

  // house (L-shape, CCW)
  const house = newHouse([
    { x: -9, y: 5 },
    { x: 1, y: 5 },
    { x: 1, y: 1 },
    { x: 6, y: 1 },
    { x: 6, y: 13 },
    { x: -9, y: 13 },
  ]);
  house.wall = m('siding-lap-gray');
  house.roof.pitch = 7 / 12;
  house.roof.gableEdges = [2];
  house.openings = [
    { ...newOpening('slider', 0, 5.5) },
    { ...newOpening('window', 0, 1.8) },
    { ...newOpening('window', 0, 8.6) },
    { ...newOpening('french', 2, 2.5) },
    { ...newOpening('window', 3, 3) },
    { ...newOpening('door', 4, 8), color: '#2f4858' },
    { ...newOpening('window', 4, 4.5), shutters: true },
    { ...newOpening('window', 4, 11.5), shutters: true },
    { ...newOpening('window', 5, 4) },
  ];
  o.push(house);

  // driveway & front walk (follow terrain)
  const drive = newHardscape(rectPath(6.6, 6, 11.2, p.site.y + p.site.depth), 'driveway');
  drive.scoring.grid = 10 * FT;
  o.push(drive);
  const walk = newHardscape(
    [
      { x: -2.9, y: 13 },
      { x: -1.7, y: 13 },
      { x: -1.7, y: 15.3 },
      { x: 6.6, y: 15.3 },
      { x: 6.6, y: 16.5 },
      { x: -2.9, y: 16.5 },
    ],
    'walkway',
  );
  o.push(walk);

  // back patio with coping
  const patio = newHardscape(rectPath(-9, 0.4, -0.4, 5), 'patio');
  patio.coping.material = m('bluestone-pattern');
  o.push(patio);

  // fire pit circle with seat wall
  const firePad = newHardscape(circlePath(-4.5, -6.5, 2.8), 'patio');
  firePad.surface = m('flagstone-tan');
  firePad.coping.enabled = false;
  o.push(firePad);
  const seat = newWall(
    [
      { x: -7.3, y: -7.7, b: 0.62 },
      { x: -1.7, y: -7.7 },
    ],
    'wall',
  );
  seat.height = 18 * IN;
  seat.thickness = 14 * IN;
  o.push(seat);

  // stepping path from patio to fire pit
  const path = newHardscape(
    [
      { x: -5.4, y: 0.4 },
      { x: -4.2, y: 0.4, b: -0.15 },
      { x: -4, y: -3.8 },
      { x: -5.2, y: -3.8, b: 0.15 },
    ],
    'walkway',
  );
  path.surface = m('flagstone-gray');
  o.push(path);

  // deck off the family room
  const deck = newDeck(rectPath(1.4, -3.2, 6.6, 1));
  deck.height = 0.75;
  deck.stairs = [{ id: uid('ds'), edge: 0, offset: 2.6, width: 4 * FT, railing: true }];
  deck.railing.skipEdges = [2];
  o.push(deck);

  // pergola over the dining area
  const pg = newPergola(rectPath(-8.6, 1, -4.4, 4.6));
  pg.angle = 0;
  pg.material = m('wood-cedar');
  o.push(pg);

  // kitchen island
  const k = newKitchen([
    { x: -3.9, y: 1.1 },
    { x: -0.9, y: 1.1 },
  ]);
  k.side = 'left';
  k.bar.enabled = true;
  o.push(k);
  o.push(newItem('grill-built-in', -2.0, 1.48, Math.PI));
  o.push(newItem('kitchen-sink', -3.3, 1.48, Math.PI));
  for (const x of [-3.4, -2.6, -1.8]) o.push(newItem('bar-stool', x, 0.65 + 0.0, 0));

  // dining set under the pergola
  o.push(newItem('dining-table-6', -6.5, 2.8, 0));
  for (const [x, y, r] of [
    [-7.2, 3.6, Math.PI],
    [-6.5, 3.6, Math.PI],
    [-5.8, 3.6, Math.PI],
    [-7.2, 2.0, 0],
    [-6.5, 2.0, 0],
    [-5.8, 2.0, 0],
  ])
    o.push(newItem('dining-chair', x, y, r));

  // deck furniture
  o.push(newItem('outdoor-sofa', 4, -2.4, 0));
  o.push(newItem('coffee-table', 4, -1.3, 0));
  o.push(newItem('lounge-chair', 2.4, -0.6, -Math.PI / 2 + 0.3));

  // fire pit and chairs
  o.push(newItem('fire-pit-round', -4.5, -6.5, 0));
  for (let i = 0; i < 4; i++) {
    const a = Math.PI * 0.25 + (i * Math.PI) / 2;
    o.push(newItem('adirondack-chair', -4.5 + Math.cos(a) * 1.9, -6.5 + Math.sin(a) * 1.9, Math.atan2(-Math.sin(a), -Math.cos(a)) - Math.PI / 2 + Math.PI));
  }

  // string lights over the fire pit
  o.push(
    newStringLights([
      { x: -8, y: -3.6 },
      { x: -1, y: -3.6 },
      { x: -1, y: -9.5 },
      { x: -8, y: -9.5 },
    ]),
  );

  // fence and gate
  const fence = newWall(
    [
      { x: -12, y: 4 },
      { x: -12, y: -18.1 },
      { x: 12, y: -18.1 },
      { x: 12, y: 4 },
    ],
    'fence',
  );
  fence.gates = [{ id: uid('gt'), position: 22.1 + 24 + 6, width: 4 * FT, style: 'single' }];
  o.push(fence);

  // raised planter along the back fence
  const pl = newPlanter(rectPath(-11, -17.3, -3, -15.9));
  o.push(pl);
  for (let x = -10.4; x < -3.4; x += 0.9) o.push(newPlant(['english-lavender', 'purple-coneflower', 'karl-foerster-grass', 'black-eyed-susan'][Math.abs(Math.round(x)) % 4], x, -16.6, S()));

  // mulch bed along the deck
  const bed = newHardscape(
    [
      { x: 6.9, y: -4.5 },
      { x: 10.8, y: -4.5 },
      { x: 10.8, y: 3.5, b: 0.25 },
      { x: 6.9, y: 3.5 },
    ],
    'bed',
  );
  o.push(bed);

  // trees & shrubs
  const plant = (sp: string, x: number, y: number, scale = 1) => {
    const pl2 = newPlant(sp, x, y, S());
    pl2.scale = scale;
    pl2.container = sp.includes('maple') || sp.includes('oak') || sp.includes('birch') || sp.includes('spruce') ? '24box' : '5gal';
    o.push(pl2);
  };
  plant('red-maple', -8.5, -12.5, 0.8);
  plant('river-birch', 8.5, -13.5, 0.75);
  plant('japanese-maple', -10.6, 2.2, 0.9);
  plant('crape-myrtle', 9.3, -1.5, 0.8);
  plant('colorado-blue-spruce', -10.4, 16.2, 0.6);
  plant('eastern-redbud', 2.8, 16.8, 0.7);
  for (let y = -16.5; y <= -6; y += 1.6) plant('emerald-green-arborvitae', 11, y, 0.8);
  for (let x = -8.3; x <= 5; x += 1.1) if (x < -3.4 || x > -1.2) plant('boxwood-green-velvet', x, 13.7, 1);
  plant('bigleaf-hydrangea', 7.6, -3.6);
  plant('bigleaf-hydrangea', 7.6, 2.6);
  plant('limelight-hydrangea', 9.5, 0.8);
  plant('hosta-blue', 7.5, -0.5);
  plant('knock-out-rose', -1.1, 6.6);
  plant('knock-out-rose', -8.3, 6.6);
  plant('karl-foerster-grass', -0.6, -1.0);
  plant('azalea-encore', 8.1, 14.6);

  // lighting
  for (const [x, y] of [
    [-3.4, 14.5],
    [1, 14.5],
    [4.5, 14.5],
    [-5.9, -1.5],
    [-3.5, -2.8],
  ])
    o.push(newItem('path-light', x, y, 0));
  o.push(newItem('spot-light', -8.5 + 1, -12.5, Math.PI));
  o.push(newItem('spot-light', 8.5 - 1, -13.5, 0));
  o.push(newItem('post-lantern', 11.6, 16.8, 0));

  // custom shape: a stone bench by the planter
  const bench = newCustom(rectPath(-1.8, -15.6, 0.6, -15.1));
  bench.height = 18 * IN;
  bench.material = m('bluestone-pattern');
  bench.sideMaterial = m('stacked-stone-gray');
  o.push(bench);

  // steps from patio level down to lawn on the east side
  const st = newStairs(-0.25, 2.6, 0);
  st.steps = 2;
  st.topElevation = 2 * st.riser;
  st.width = 1.4;
  void st;

  // construction markup
  o.push(newMarkup('line', 'gas', [{ x: -0.9, y: 5 }, { x: -0.9, y: 0.2 }, { x: -3.5, y: -4.6 }], { color: '#e09f00', dash: 'dashdot', lineLabel: 'G' }));
  o.push(newMarkup('line', 'elec', [{ x: 6, y: 9 }, { x: 11.6, y: 16.8 }], { color: '#d62828', dash: 'dash', lineLabel: 'E' }));
  o.push(newMarkup('dimension', 'dim', [{ x: -9, y: 0.4 }, { x: -0.4, y: 0.4 }, { x: -0.4, y: -0.6 }], { color: '#1d3557' }));
  o.push(newMarkup('callout', 'text', [{ x: -4.5, y: -6.5 }, { x: 1.5, y: -9 }], { text: 'Gas fire pit, 42" dia.\nFlagstone patio', color: '#222' }));
  o.push(newSection({ x: -11.5, y: -6.5 }, { x: 11.5, y: -6.5 }, 'A'));

  p.objects = o;
  p.cameras = [
    { id: uid('c'), name: 'Overview', position: [24, 22, 26], target: [-1, 0, 4], fov: 50 },
    { id: uid('c'), name: 'Patio', position: [-0.5, 2.6, 7.5], target: [-5.5, 1, -2.5], fov: 55 },
    { id: uid('c'), name: 'Fire pit', position: [3.5, 2.6, 1.5], target: [-4.5, 0.4, 6.5], fov: 50 },
    { id: uid('c'), name: 'Front', position: [3, 6, -32], target: [-1, 2, -9], fov: 50 },
  ];
  p.storyboard.keys = p.cameras.map((c, i) => ({ id: uid('k'), position: c.position, target: c.target, fov: c.fov, duration: 4, hold: 1, transition: 'smooth' as const, text: i === 0 ? 'Sample Backyard' : undefined }));
  return p;
}
