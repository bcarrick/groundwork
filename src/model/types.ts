// Project document schema matching Groundwork Native (.groundwork.json, format "groundwork", version 1).
// All lengths are meters; plan coordinates are x east, y north; 3D coordinates are (x, height, -y).

export type Units = 'imperial' | 'metric';
export type ElevationMode = 'relative' | 'absolute';
export type RoofStyle = 'hip' | 'gable' | 'flat' | 'shed' | 'none';
export type WallKind = 'wall' | 'fence' | 'railing' | 'retaining' | 'hedge';
export type HardscapeKind =
  | 'patio'
  | 'walkway'
  | 'driveway'
  | 'step'
  | 'lawn'
  | 'bed'
  | 'gravel'
  | 'kitchen'
  | 'other';

export interface Vec2 {
  x: number;
  y: number;
}

export interface PathPoint {
  x: number;
  y: number;
  /** DXF bulge of the segment starting here: tan(sweep / 4). */
  b?: number;
}

export interface MatRef {
  id: string;
  tint?: string;
  rot?: number;
  scale?: number;
}

export interface ProjectInfo {
  client: string;
  clientPhone: string;
  clientEmail: string;
  address: string;
  designer: string;
  company: string;
  notes: string;
}

export interface Site {
  x: number;
  y: number;
  width: number;
  depth: number;
  north: number;
  lat?: number;
  lon?: number;
  address: string;
  zone?: number;
}

export interface SlopePoint {
  d: number;
  h: number;
}

export interface TerrainSlope {
  enabled: boolean;
  angle: number;
  points: SlopePoint[];
}

export interface GridData {
  nx: number;
  ny: number;
  /** Base64-encoded Float32 values, row-major. */
  data: string;
}

export interface PaintStroke {
  material: string;
  radius: number;
  points: number[][];
  strength: number;
}

export interface TerrainData {
  base: number;
  slope: TerrainSlope;
  resolution: number;
  sculpt?: GridData | null;
  paint: PaintStroke[];
  material: MatRef;
  detail: number;
  gis?: GridData | null;
}

export interface BackgroundImage {
  image: string;
  x: number;
  y: number;
  scale: number;
  rotation: number;
  opacity: number;
  visible: boolean;
  show3d: boolean;
  locked: boolean;
  source?: string;
}

export interface ProjectEnvironment {
  time: number;
  date: string;
  realSun: boolean;
  sky: string;
  surroundings: string;
  season: string;
  lightsAuto: boolean;
  lightsOn: boolean;
  fireOn: boolean;
  fog: number;
  exposure: number;
}

interface BaseObj {
  id: string;
  name?: string;
  hidden?: boolean;
  locked?: boolean;
  groupId?: string;
}

export interface HouseObj extends BaseObj {
  type: 'house';
  points: PathPoint[];
  wallHeight: number;
  floorHeight: number;
  wallThickness: number;
  roofOnly: boolean;
  postSize: number;
  roof: {
    style: RoofStyle;
    pitch: number;
    overhang: number;
    gableEdges: number[];
    hipEdges: number[];
    shedEdge: number;
    fascia: number;
    parapet: number;
  };
  wall: MatRef;
  roofMat: MatRef;
  trim: MatRef;
  foundation: MatRef;
  openings: Array<{
    id: string;
    edge: number;
    offset: number;
    width: number;
    height: number;
    sill: number;
    kind: string;
    color?: string;
    grid?: number[];
    shutters?: boolean;
  }>;
  interiorLights: boolean;
}

export interface WallObj extends BaseObj {
  type: 'wall';
  kind: WallKind;
  points: PathPoint[];
  closed: boolean;
  height: number;
  thickness: number;
  align: string;
  follow: string;
  stepLength: number;
  elevationMode: ElevationMode;
  baseElevation: number;
  material: MatRef;
  cap: { enabled: boolean; overhang: number; height: number; material: MatRef; profile: string };
  pillars: {
    enabled: boolean;
    width: number;
    extra: number;
    spacing: number;
    round: boolean;
    cap: string;
    material: MatRef;
  };
  fence: { style: string; postSpacing: number; postSize: number; color: string; material: MatRef };
  gates: Array<{ id: string; position: number; width: number; style: string }>;
  retain: { side: string; backfill: boolean; distance: number };
}

export interface HardscapeObj extends BaseObj {
  type: 'hardscape';
  kind: HardscapeKind;
  points: PathPoint[];
  holes: PathPoint[][];
  height: number;
  thickness: number;
  elevationMode: ElevationMode;
  followTerrain: boolean;
  surface: MatRef;
  sides?: MatRef | null;
  coping: { enabled: boolean; width: number; lip: number; raise: number; material: MatRef; profile: string };
  scoring: { lines: Array<{ a: Vec2; b: Vec2 }>; grid: number; gridAngle: number };
  grade: number;
  railing: { enabled: boolean; style: string; height: number; color: string };
}

export interface DeckObj extends BaseObj {
  type: 'deck';
  points: PathPoint[];
  holes: PathPoint[][];
  height: number;
  elevationMode: ElevationMode;
  boards: { material: MatRef; width: number; gap: number; angle: number; thickness: number; pictureFrame: boolean };
  framing: {
    joistSpacing: number;
    joistDepth: number;
    beamDepth: number;
    postSpacing: number;
    postSize: number;
    material: MatRef;
  };
  skirt: { enabled: boolean; style: string; material: MatRef };
  fascia: { enabled: boolean; material: MatRef };
  railing: { enabled: boolean; style: string; height: number; color: string; material: MatRef; skipEdges: number[] };
  stairs: Array<{ id: string; edge: number; offset: number; width: number; railing: boolean }>;
}

export interface PlanterObj extends BaseObj {
  type: 'planter';
  points: PathPoint[];
  holes: PathPoint[][];
  height: number;
  wallThickness: number;
  followTerrain: boolean;
  elevationMode: ElevationMode;
  wall: MatRef;
  fill: MatRef;
  fillDepth: number;
  cap: { enabled: boolean; overhang: number; material: MatRef };
  curb: {
    enabled: boolean;
    width: number;
    height: number;
    sunken: number;
    inside: boolean;
    profile: string;
    material: MatRef;
  };
}

export interface CustomObj extends BaseObj {
  type: 'custom';
  points: PathPoint[];
  holes: PathPoint[][];
  height: number;
  elevation: number;
  elevationMode: ElevationMode;
  pointHeights: number[];
  tilt: Vec2;
  edge: { profile: string; size: number };
  material: MatRef;
  sideMaterial?: MatRef | null;
  fire?: boolean;
}

export interface PergolaObj extends BaseObj {
  type: 'pergola';
  points: PathPoint[];
  height: number;
  elevationMode: ElevationMode;
  baseElevation: number;
  angle: number;
  posts: { size: number; spacing: number; round: boolean; attachedEdge: number };
  beams: { width: number; depth: number; overhang: number; double: boolean };
  rafters: { width: number; depth: number; spacing: number; overhang: number; tail: string };
  slats: { enabled: boolean; width: number; depth: number; spacing: number };
  cover: { kind: string; tilt: number; material: MatRef; louverAngle: number };
  material: MatRef;
}

export interface StairsObj extends BaseObj {
  type: 'stairs';
  x: number;
  y: number;
  rotation: number;
  width: number;
  steps: number;
  riser: number;
  tread: number;
  elevationMode: ElevationMode;
  topElevation: number;
  sweep: number;
  radius: number;
  material: MatRef;
  sides: { kind: string; thickness: number; material: MatRef };
  railing: { enabled: boolean; style: string; color: string; sides: string };
}

export interface KitchenObj extends BaseObj {
  type: 'kitchen';
  points: PathPoint[];
  depth: number;
  height: number;
  counterThickness: number;
  overhang: number;
  side: string;
  bar: { enabled: boolean; height: number; depth: number };
  elevationMode: ElevationMode;
  baseElevation: number;
  base: MatRef;
  counter: MatRef;
}

export interface PlantObj extends BaseObj {
  type: 'plant';
  species: string;
  x: number;
  y: number;
  rotation: number;
  scale: number;
  container: string;
  seed: number;
  elevation: number;
  symbol?: string;
  tint?: string;
}

export interface ItemObj extends BaseObj {
  type: 'item';
  item: string;
  x: number;
  y: number;
  rotation: number;
  elevation: number;
  autoElevate: boolean;
  scale: number;
  colors: Record<string, string>;
  light?: { on: boolean; color?: string; intensity?: number; tilt?: number } | null;
}

export interface TerrainLineObj extends BaseObj {
  type: 'terrainLine';
  points: PathPoint[];
  closed: boolean;
  elevation: number;
  radius: number;
}

export interface TerrainPointObj extends BaseObj {
  type: 'terrainPoint';
  x: number;
  y: number;
  elevation: number;
  radius: number;
}

export interface PropertyLineObj extends BaseObj {
  type: 'propertyLine';
  points: PathPoint[];
  closed: boolean;
  setback: number;
  showBearings: boolean;
}

export interface LabelObj extends BaseObj {
  type: 'label';
  x: number;
  y: number;
  text: string;
  size: number;
  color: string;
  rotation: number;
  show3d: boolean;
}

export interface UnknownObj extends BaseObj {
  type: string;
  [key: string]: unknown;
}

export type DesignObject =
  | HouseObj
  | WallObj
  | HardscapeObj
  | DeckObj
  | PlanterObj
  | CustomObj
  | PergolaObj
  | StairsObj
  | KitchenObj
  | PlantObj
  | ItemObj
  | TerrainLineObj
  | TerrainPointObj
  | PropertyLineObj
  | LabelObj
  | UnknownObj;

export interface Project {
  format: 'groundwork';
  version: 1;
  id: string;
  name: string;
  created: number;
  modified: number;
  units: Units;
  info: ProjectInfo;
  site: Site;
  terrain: TerrainData;
  background?: BackgroundImage | null;
  objects: DesignObject[];
  layers: unknown;
  cameras: unknown;
  storyboard: unknown;
  pages: unknown;
  env: ProjectEnvironment;
  customMaterials: unknown;
  prices: Record<string, number>;
  plantZoneFilter: boolean;
}

export interface CatalogCounts {
  plants: number;
  items: number;
  materials: number;
  wallPresets: number;
}
