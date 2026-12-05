// Factories for new objects and projects. All dimensions in meters.
import { uid } from '../lib/random';
import { FT, IN } from '../lib/units';
import { defaultProjectCrm } from '../crm/types';
import type {
  CustomObj,
  DeckObj,
  Environment,
  HardscapeObj,
  HouseObj,
  ItemObj,
  KitchenObj,
  LabelObj,
  MarkupLayer,
  MarkupObj,
  MatRef,
  Page,
  PathPoint,
  PergolaObj,
  PlanterObj,
  PlantObj,
  Project,
  PropertyLineObj,
  StairsObj,
  StringLightsObj,
  TerrainLineObj,
  TerrainPointObj,
  WallObj,
  WallKind,
  HardscapeKind,
  WaterFeatureKind,
  Opening,
  OpeningKind,
  GuideObj,
  SectionObj,
  MeasureObj,
  Image3DObj,
  Vec3,
} from './types';

export const m = (id: string, extra: Partial<MatRef> = {}): MatRef => ({ id, ...extra });

export function newHouse(points: PathPoint[]): HouseObj {
  return {
    id: uid('h'),
    type: 'house',
    points,
    wallHeight: 10 * FT,
    floorHeight: 18 * IN,
    wallThickness: 10 * IN,
    roofOnly: false,
    postSize: 8 * IN,
    roof: { style: 'hip', pitch: 6 / 12, overhang: 18 * IN, gableEdges: [], hipEdges: [], shedEdge: 0, fascia: 8 * IN, parapet: 2 * FT },
    wall: m('siding-lap-white'),
    roofMat: m('roof-shingle-charcoal'),
    trim: m('paint-white'),
    foundation: m('cmu-plain'),
    openings: [],
    interiorLights: true,
  };
}

export function newOpening(kind: OpeningKind, edge: number, offset: number): Opening {
  const presets: Record<OpeningKind, [number, number, number]> = {
    window: [3 * FT, 4.5 * FT, 3 * FT],
    picture: [6 * FT, 5 * FT, 2 * FT],
    door: [3 * FT, 6.8 * FT, 0],
    french: [6 * FT, 6.8 * FT, 0],
    slider: [8 * FT, 6.8 * FT, 0],
    garage: [16 * FT, 7 * FT, 0],
    opening: [4 * FT, 7 * FT, 0],
  };
  const [w, h, s] = presets[kind];
  return { id: uid('o'), edge, offset, width: w, height: h, sill: s, kind, color: kind === 'door' ? '#7a2e22' : '#ffffff', grid: kind === 'window' ? [2, 3] : kind === 'french' ? [2, 5] : undefined, shutters: false };
}

export function newWall(points: PathPoint[], kind: WallKind = 'wall', closed = false): WallObj {
  const isFence = kind === 'fence' || kind === 'railing';
  return {
    id: uid('w'),
    type: 'wall',
    kind,
    points,
    closed,
    height: kind === 'fence' ? 6 * FT : kind === 'railing' ? 36 * IN : kind === 'retaining' ? 3 * FT : kind === 'hedge' ? 5 * FT : 3 * FT,
    thickness: isFence ? 4 * IN : kind === 'hedge' ? 3 * FT : 12 * IN,
    align: 'center',
    follow: 'step',
    stepLength: 8 * FT,
    elevationMode: 'relative',
    baseElevation: 0,
    material: kind === 'retaining' ? m('block-wall-tan') : m('stacked-stone-gray'),
    cap: { enabled: !isFence && kind !== 'hedge', overhang: 1 * IN, height: 3 * IN, material: m('bluestone-pattern'), profile: 'flat' },
    pillars: { enabled: false, width: 18 * IN, extra: 6 * IN, spacing: 10 * FT, round: false, cap: 'flat', material: m('stacked-stone-gray') },
    fence: {
      style: kind === 'railing' ? 'baluster' : 'privacy',
      postSpacing: kind === 'railing' ? 6 * FT : 8 * FT,
      postSize: kind === 'railing' ? 4 * IN : 4 * IN,
      color: kind === 'railing' ? '#f4f1ea' : '#b98a5e',
      material: m(kind === 'railing' ? 'wood-white' : 'wood-cedar'),
    },
    gates: [],
    retain: { side: 'left', backfill: false, distance: 3 * FT },
  };
}

export function newHardscape(points: PathPoint[], kind: HardscapeKind = 'patio'): HardscapeObj {
  const surfaces: Record<HardscapeKind, string> = {
    patio: 'paver-herringbone-tan',
    walkway: 'paver-running-gray',
    driveway: 'concrete-broom',
    step: 'bluestone-pattern',
    lawn: 'grass-lawn',
    bed: 'mulch-brown',
    gravel: 'gravel-pea',
    kitchen: 'stacked-stone-tan',
    pool: 'tile-glass-mosaic',
    spa: 'tile-glass-mosaic',
    pond: 'gravel-pea',
    stream: 'gravel-pea',
    other: 'concrete-smooth',
  };
  const isWater = kind === 'pool' || kind === 'spa' || kind === 'pond' || kind === 'stream';
  const follow = kind === 'driveway' || kind === 'walkway' || kind === 'lawn' || kind === 'bed' || kind === 'gravel' || kind === 'stream';
  return {
    id: uid('hs'),
    type: 'hardscape',
    kind,
    points,
    holes: [],
    height: kind === 'step' ? 6 * IN : kind === 'kitchen' ? 0.85 : kind === 'spa' ? 18 * IN : kind === 'lawn' || kind === 'bed' || kind === 'gravel' ? 0.015 : 0.03,
    thickness: kind === 'driveway' ? 6 * IN : 4 * IN,
    elevationMode: 'relative',
    followTerrain: follow,
    surface: m(surfaces[kind]),
    coping: {
      enabled: kind === 'patio' || kind === 'pool' || kind === 'spa',
      width: 12 * IN,
      lip: kind === 'pool' || kind === 'spa' ? 1.5 * IN : 0.5 * IN,
      raise: kind === 'pool' || kind === 'spa' ? 1.5 * IN : 0.5 * IN,
      material: m(kind === 'pond' || kind === 'stream' ? 'flagstone-gray' : 'bluestone-pattern'),
      profile: 'bullnose',
    },
    scoring: { lines: [], grid: kind === 'driveway' ? 10 * FT : 0, gridAngle: 0 },
    ...(isWater
      ? {
          water: {
            kind: kind as WaterFeatureKind,
            depth: kind === 'pool' ? 5 * FT : kind === 'spa' ? 3 * FT : kind === 'pond' ? 2.5 * FT : 0.35,
            deepDepth: kind === 'pool' ? 6.5 * FT : undefined,
            waterLevel: kind === 'pond' || kind === 'stream' ? 0.08 : 0.14,
            waterColor: kind === 'pond' || kind === 'stream' ? '#2c6b68' : '#2a9fd6',
            liner: m(surfaces[kind]),
            stairs: kind === 'pool' || kind === 'spa',
            stairsEdge: 0,
            spillover: kind === 'spa',
            spilloverEdge: 0,
            jets: kind === 'spa',
            lighting: kind === 'pool' || kind === 'spa',
            lightColor: '#7be3ff',
          },
        }
      : {}),
    grade: 4 * FT,
    railing: { enabled: false, style: 'baluster', height: 36 * IN, color: '#f4f1ea' },
  };
}

export function newDeck(points: PathPoint[]): DeckObj {
  return {
    id: uid('d'),
    type: 'deck',
    points,
    holes: [],
    height: 2 * FT,
    elevationMode: 'relative',
    boards: { material: m('composite-gray'), width: 5.5 * IN, gap: 0.25 * IN, angle: 0, thickness: 1 * IN, pictureFrame: true },
    framing: { joistSpacing: 16 * IN, joistDepth: 9.25 * IN, beamDepth: 11.25 * IN, postSpacing: 6 * FT, postSize: 5.5 * IN, material: m('deck-pt-pine') },
    skirt: { enabled: true, style: 'boards', material: m('composite-gray') },
    fascia: { enabled: true, material: m('composite-gray') },
    railing: { enabled: true, style: 'baluster', height: 36 * IN, color: '#f4f1ea', material: m('wood-white'), skipEdges: [] },
    stairs: [],
  };
}

export function newPlanter(points: PathPoint[]): PlanterObj {
  return {
    id: uid('p'),
    type: 'planter',
    points,
    holes: [],
    height: 18 * IN,
    wallThickness: 8 * IN,
    followTerrain: true,
    elevationMode: 'relative',
    wall: m('stacked-stone-tan'),
    fill: m('mulch-brown'),
    fillDepth: 2 * IN,
    cap: { enabled: true, overhang: 1 * IN, material: m('bluestone-pattern') },
    curb: { enabled: false, width: 6 * IN, height: 4 * IN, sunken: 2 * IN, inside: false, profile: 'round', material: m('concrete-smooth') },
  };
}

export function newCustom(points: PathPoint[]): CustomObj {
  return {
    id: uid('c'),
    type: 'custom',
    points,
    holes: [],
    height: 1 * FT,
    elevation: 0,
    elevationMode: 'relative',
    pointHeights: [],
    tilt: { x: 0, y: 0 },
    edge: { profile: 'square', size: 1 * IN },
    material: m('stacked-stone-gray'),
  };
}

export function newPergola(points: PathPoint[]): PergolaObj {
  return {
    id: uid('pg'),
    type: 'pergola',
    points,
    height: 8.5 * FT,
    elevationMode: 'relative',
    baseElevation: 0,
    angle: 0,
    posts: { size: 6 * IN, spacing: 12 * FT, round: false, attachedEdge: -1 },
    beams: { width: 1.5 * IN, depth: 9.25 * IN, overhang: 12 * IN, double: true },
    rafters: { width: 1.5 * IN, depth: 7.25 * IN, spacing: 16 * IN, overhang: 12 * IN, tail: 'angled' },
    slats: { enabled: true, width: 1.5 * IN, depth: 1.5 * IN, spacing: 6 * IN },
    cover: { kind: 'none', tilt: 0, material: m('roof-metal-bronze'), louverAngle: 45 },
    material: m('wood-cedar'),
  };
}

export function newStairs(x: number, y: number, rotation: number): StairsObj {
  return {
    id: uid('st'),
    type: 'stairs',
    x,
    y,
    rotation,
    width: 4 * FT,
    steps: 3,
    riser: 6.5 * IN,
    tread: 13 * IN,
    elevationMode: 'relative',
    topElevation: 3 * 6.5 * IN,
    sweep: 0,
    radius: 3 * FT,
    material: m('bluestone-pattern'),
    sides: { kind: 'none', thickness: 8 * IN, material: m('stacked-stone-gray') },
    railing: { enabled: false, style: 'wrought-iron', color: '#222222', sides: 'both' },
  };
}

export function newKitchen(points: PathPoint[]): KitchenObj {
  return {
    id: uid('k'),
    type: 'kitchen',
    points,
    depth: 30 * IN,
    height: 36 * IN,
    counterThickness: 1.5 * IN,
    overhang: 1.5 * IN,
    side: 'right',
    bar: { enabled: false, height: 42 * IN, depth: 12 * IN },
    elevationMode: 'relative',
    baseElevation: 0,
    base: m('stacked-stone-tan'),
    counter: m('granite-black'),
  };
}

export function newPlant(species: string, x: number, y: number, seed = Math.floor(Math.random() * 1e6)): PlantObj {
  return { id: uid('pl'), type: 'plant', species, x, y, rotation: Math.random() * Math.PI * 2, scale: 1, container: '5gal', seed, elevation: 0 };
}

export function newItem(item: string, x: number, y: number, rotation = 0): ItemObj {
  return { id: uid('i'), type: 'item', item, x, y, rotation, elevation: 0, autoElevate: true, scale: 1, colors: {} };
}

export function newTerrainLine(points: PathPoint[], elevation: number, closed = false): TerrainLineObj {
  return { id: uid('tl'), type: 'terrainLine', points, closed, elevation, radius: 6 };
}

export function newTerrainPoint(x: number, y: number, elevation: number): TerrainPointObj {
  return { id: uid('tp'), type: 'terrainPoint', x, y, elevation, radius: 6 };
}

export function newPropertyLine(points: PathPoint[], closed = true): PropertyLineObj {
  return { id: uid('pl'), type: 'propertyLine', points, closed, setback: 0, showBearings: true };
}

export function newLabel(x: number, y: number, text: string): LabelObj {
  return { id: uid('lb'), type: 'label', x, y, text, size: 0.35, color: '#1f2a1f', rotation: 0, show3d: false };
}

export function newMarkup(kind: MarkupObj['kind'], layer: string, points: PathPoint[], extra: Partial<MarkupObj> = {}): MarkupObj {
  return { id: uid('mk'), type: 'markup', kind, layer, points, fontSize: 0.3, width: 1.5, dash: 'solid', ...extra };
}

export function newStringLights(points: PathPoint[]): StringLightsObj {
  return { id: uid('sl'), type: 'stringLights', points, heights: points.map(() => 8 * FT), sag: 1 * FT, spacing: 2 * FT, color: '#ffd59a', bulb: 'globe' };
}

export function newGuide(a: { x: number; y: number }, b: { x: number; y: number }): GuideObj {
  return { id: uid('g'), type: 'guide', a, b };
}

export function newSection(a: { x: number; y: number }, b: { x: number; y: number }, label = 'A'): SectionObj {
  return { id: uid('sec'), type: 'section', a, b, label, depth: 3 };
}

export function newMeasure(a: Vec3, b: Vec3): MeasureObj {
  return { id: uid('ms'), type: 'measure', a, b, show3d: true };
}

export function newImage3D(x: number, y: number, image: string, aspect: number): Image3DObj {
  const w = 3;
  return { id: uid('im'), type: 'image3d', x, y, rotation: 0, elevation: 0, width: w, height: w / aspect, image, billboard: false };
}

export function newIrrigationPipe(points: PathPoint[], pipeSize = '1"', zone = 'Zone 1'): MarkupObj {
  return {
    id: uid('irr'),
    type: 'markup',
    kind: 'irrigationPipe',
    layer: 'irr',
    points,
    color: '#2b8a3e',
    width: 2.5,
    dash: 'dash',
    lineLabel: 'IR',
    pipeSize,
    zone,
  };
}

export function newSprinkler(x: number, y: number, radius = 12 * FT, bearing = 0, sweep = 180): MarkupObj {
  return {
    id: uid('spk'),
    type: 'markup',
    kind: 'sprinkler',
    layer: 'irr',
    points: [{ x, y }],
    color: '#1971c2',
    radius,
    bearing,
    sweep,
    flowGpm: 1.5,
    zone: 'Zone 1',
  };
}

export function newIrrigationValve(x: number, y: number, zone = 'Zone 1'): MarkupObj {
  return {
    id: uid('vlv'),
    type: 'markup',
    kind: 'irrigationValve',
    layer: 'irr',
    points: [{ x, y }],
    color: '#2b8a3e',
    text: zone,
    zone,
  };
}

export function defaultLayers(): MarkupLayer[] {
  return [
    { id: 'dim', name: 'Dimensions', color: '#1d3557', visible: true, locked: false, dash: 'solid' },
    { id: 'text', name: 'Text & Callouts', color: '#222222', visible: true, locked: false, dash: 'solid' },
    { id: 'elec', name: 'Electrical', color: '#d62828', visible: true, locked: false, dash: 'dash', lineLabel: 'E' },
    { id: 'water', name: 'Plumbing', color: '#1971c2', visible: true, locked: false, dash: 'dash', lineLabel: 'W' },
    { id: 'gas', name: 'Gas', color: '#e09f00', visible: true, locked: false, dash: 'dashdot', lineLabel: 'G' },
    { id: 'irr', name: 'Irrigation', color: '#2b8a3e', visible: true, locked: false, dash: 'dot', lineLabel: 'IR' },
    { id: 'notes', name: 'Notes', color: '#5f3dc4', visible: true, locked: false, dash: 'solid' },
  ];
}

export function defaultEnv(): Environment {
  return {
    time: 15,
    date: '2026-06-21',
    realSun: false,
    sky: 'clear',
    surroundings: 'suburban',
    season: 'summer',
    lightsAuto: true,
    lightsOn: false,
    fireOn: true,
    fog: 0.25,
    exposure: 1,
    plantGrowthYears: 0,
    groundVariation: 0.35,
    snowCover: 0,
  };
}

export function defaultPages(): Page[] {
  return [
    {
      id: uid('pg'),
      name: 'Site Plan',
      size: 'tabloid',
      orientation: 'landscape',
      blocks: [
        { id: uid('b'), kind: 'plan', x: 0.5, y: 0.5, w: 12.6, h: 10, props: { scale: 0, style: 'color', showDims: true, showLabels: true } },
        { id: uid('b'), kind: 'title', x: 13.4, y: 0.5, w: 3.1, h: 4.2, props: {} },
        { id: uid('b'), kind: 'north', x: 13.4, y: 4.9, w: 1.4, h: 1.4, props: {} },
        { id: uid('b'), kind: 'scale', x: 14.9, y: 5.2, w: 1.6, h: 0.8, props: {} },
        { id: uid('b'), kind: 'plant-legend', x: 13.4, y: 6.5, w: 3.1, h: 4.0, props: {} },
      ],
    },
    {
      id: uid('pg'),
      name: 'Materials & Quantities',
      size: 'tabloid',
      orientation: 'landscape',
      blocks: [
        { id: uid('b'), kind: 'render', x: 0.5, y: 0.5, w: 8, h: 5.2, props: {} },
        { id: uid('b'), kind: 'data', x: 8.8, y: 0.5, w: 7.7, h: 10, props: {} },
        { id: uid('b'), kind: 'object-legend', x: 0.5, y: 6, w: 8, h: 4.5, props: {} },
      ],
    },
  ];
}

export const DEFAULT_PRICES: Record<string, number> = {};

export function newProject(name = 'Untitled Project', widthFt = 80, depthFt = 120): Project {
  const w = widthFt * FT,
    d = depthFt * FT;
  const now = Date.now();
  const id = uid('prj');
  return {
    format: 'groundwork',
    version: 1,
    id,
    name,
    created: now,
    modified: now,
    units: 'imperial',
    info: { client: '', clientPhone: '', clientEmail: '', address: '', designer: '', company: '', notes: '' },
    site: { x: -w / 2, y: -d / 2, width: w, depth: d, north: 0, lat: null, lon: null, address: '', zone: null },
    terrain: {
      base: 0,
      slope: { enabled: false, angle: 90, points: [{ d: -d / 2, h: 0 }, { d: d / 2, h: 0 }] },
      resolution: 0.4,
      sculpt: null,
      paint: [],
      material: m('grass-lawn'),
      detail: 0.6,
      gis: null,
    },
    background: null,
    objects: [],
    layers: defaultLayers(),
    cameras: [],
    storyboard: { keys: [], resolution: '1080p', fps: 30 },
    pages: defaultPages(),
    env: defaultEnv(),
    customMaterials: [],
    prices: {},
    plantZoneFilter: false,
    crm: defaultProjectCrm(id),
  };
}

/** Returns the stage an object belongs to. */
export function stageOf(type: string, kind?: string): import('./types').StageId {
  switch (type) {
    case 'house':
      return 'house';
    case 'wall':
      return 'walls';
    case 'terrainLine':
    case 'terrainPoint':
      return 'terrain';
    case 'hardscape':
    case 'deck':
    case 'stairs':
    case 'kitchen':
      return 'hardscape';
    case 'planter':
      return 'planters';
    case 'custom':
    case 'pergola':
      return 'custom';
    case 'plant':
      return 'plants';
    case 'item':
    case 'stringLights':
    case 'image3d':
      return 'items';
    case 'propertyLine':
    case 'label':
    case 'guide':
      return 'project';
    case 'markup':
    case 'section':
    case 'measure':
      return 'construction';
    default:
      return 'project';
  }
}

export const TYPE_LABELS: Record<string, string> = {
  house: 'House',
  wall: 'Wall',
  hardscape: 'Hardscape',
  deck: 'Wood Deck',
  planter: 'Planter',
  custom: 'Custom Shape',
  pergola: 'Pergola',
  stairs: 'Steps',
  kitchen: 'Kitchen Island',
  plant: 'Plant',
  item: 'Object',
  terrainLine: 'Terrain Line',
  terrainPoint: 'Elevation Point',
  propertyLine: 'Property Line',
  label: 'Label',
  markup: 'Markup',
  measure: '3D Measurement',
  image3d: '3D Image',
  stringLights: 'String Lights',
  guide: 'Guide',
  section: 'Cross Section',
};
