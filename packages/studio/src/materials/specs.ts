// Internal material table: public MaterialDef + generator key + generator parameters.
// Only type imports from ./gen here, so importing the catalog never pulls in generator code.
//
// Texture-space conventions: boards, lap siding and roof courses run along U (horizontal in the
// image); roof "downhill" is +V (down the image); standing seams, barrel tiles, battens and bark
// furrows run along V.
import type { MaterialCategory, MaterialDef } from './types';
import type { UnitsParams, LayoutSpec, SpeckSpec } from './gen/units';
import type { LumberParams, WoodSpec } from './gen/wood';
import type { SurfaceParams, MetalParams, GlassParams } from './gen/surface';
import type { PebbleParams, StrokeParams, StrokeLayer } from './gen/scatter';
import type { GroundParams, SlabParams } from './gen/ground';
import type { ProfileParams, FabricParams, BarkParams } from './gen/misc';
import type { PaletteInput } from './gen/core';
import { MEASURED_COLORS } from './measured';

export type GenSpec =
  | { gen: 'units'; p: UnitsParams }
  | { gen: 'lumber'; p: LumberParams }
  | { gen: 'surface'; p: SurfaceParams }
  | { gen: 'metal'; p: MetalParams }
  | { gen: 'glass'; p: GlassParams }
  | { gen: 'pebbles'; p: PebbleParams }
  | { gen: 'strokes'; p: StrokeParams }
  | { gen: 'ground'; p: GroundParams }
  | { gen: 'slab'; p: SlabParams }
  | { gen: 'profile'; p: ProfileParams }
  | { gen: 'fabric'; p: FabricParams }
  | { gen: 'bark'; p: BarkParams };

export interface MaterialSpec {
  def: MaterialDef;
  spec: GenSpec;
  /** produce a normal map */
  normal: boolean;
  /** strength multiplier baked into the normal map */
  bump: number;
}

interface Extra {
  color?: string;
  metalness?: number;
  normalScale?: number;
  transparent?: boolean;
  opacity?: number;
  tags?: string[];
  normal?: boolean;
  bump?: number;
}

const LIST: MaterialSpec[] = [];

/** Fallback average color from the parameters (the measured table normally wins). */
function guessColor(s: GenSpec): string {
  const first = (c: readonly PaletteInput[]): string => {
    const e = c[0];
    return typeof e === 'string' ? e : e ? e[0] : '#808080';
  };
  switch (s.gen) {
    case 'units':
    case 'lumber':
    case 'pebbles':
    case 'profile':
      return first(s.p.colors);
    case 'surface':
    case 'metal':
    case 'glass':
    case 'ground':
    case 'slab':
      return s.p.base;
    case 'strokes':
      return first(s.p.layers[0]?.colors ?? [s.p.bg]);
    case 'fabric':
      return first(s.p.warp);
    case 'bark':
      return s.p.plate;
  }
}

function add(id: string, name: string, category: MaterialCategory, size: number, roughness: number, spec: GenSpec, x: Extra = {}): void {
  const color = x.color ?? MEASURED_COLORS[id] ?? guessColor(spec);
  const def: MaterialDef = { id, name, category, size, color, roughness };
  if (x.metalness !== undefined) def.metalness = x.metalness;
  if (x.normalScale !== undefined) def.normalScale = x.normalScale;
  if (x.transparent) def.transparent = true;
  if (x.opacity !== undefined) def.opacity = x.opacity;
  if (x.tags) def.tags = x.tags;
  LIST.push({ def, spec, normal: x.normal ?? true, bump: x.bump ?? 1 });
}

const U = (p: UnitsParams): GenSpec => ({ gen: 'units', p });

// ================================================================== palettes
type Pal = readonly PaletteInput[];
const P = {
  tan: [['#c8a57a', 3], ['#b48f63', 2], ['#d9c09a', 2], ['#9c7a55', 1]] as Pal,
  sand: ['#d4c3a3', '#c8b38f', '#ddd0b5', '#bba57f'] as Pal,
  gray: ['#8f8d89', '#9b9995', '#82807c', '#a5a29d'] as Pal,
  charcoal: ['#4c4c4e', '#58585a', '#424244', '#666462'] as Pal,
  red: ['#9a4a35', '#8a3f2e', '#a8573e', '#7a382a'] as Pal,
  brownRed: ['#8a5038', '#7a4530', '#9a5c42', '#6e3e2c'] as Pal,
  white: ['#e2ded6', '#d8d4cb', '#ebe8e1', '#cfcac0'] as Pal,
  multi: [['#9a4a35', 2], ['#5a5654', 2], ['#b49a74', 2], ['#7a5a40', 1]] as Pal,
  autumn: [['#a0663f', 2], ['#7d5038', 2], ['#c49a6c', 2], ['#5f544c', 1]] as Pal,
  brickRed: ['#9b4a36', '#8c3f2f', '#a65a40', '#7d3a2c', '#b0644a'] as Pal,
  brickTan: ['#c9a678', '#bb9466', '#d4b48a', '#a98258', '#c29c70'] as Pal,
  brickAntique: [['#9b5a42', 3], ['#7d4232', 2], ['#b88a6a', 2], ['#5e3a2e', 1], ['#c4a080', 1]] as Pal,
  brickCharcoal: ['#4a4442', '#3e3836', '#5a524e', '#6a5a50'] as Pal,
};

const AGG: SpeckSpec[] = [
  { color: '#efe6d6', density: 2500, size: [0.0008, 0.002], alpha: 0.6 },
  { color: '#4a4038', density: 1800, size: [0.0008, 0.0018], alpha: 0.6 },
];

// ================================================================== pavers
interface PaverOpts {
  joint?: number;
  jointColor?: string;
  blend?: number;
  bevel?: number;
  tumbled?: boolean;
  vary?: number;
}
function paver(id: string, name: string, size: number, layout: LayoutSpec, colors: Pal, o: PaverOpts = {}): void {
  const tumbled = o.tumbled ?? false;
  add(
    id,
    name,
    'pavers',
    size,
    0.88,
    U({
      layout,
      joint: o.joint ?? (tumbled ? 0.007 : 0.004),
      jointColor: o.jointColor ?? '#a89c84',
      colors,
      vary: o.vary ?? 0.06,
      blend: (o.blend ?? 0.45) * 0.7,
      mottle: 0.035,
      bevel: o.bevel ?? (tumbled ? 0.01 : 0.004),
      bevelShape: tumbled ? 'round' : 'chamfer',
      round: tumbled ? 0.01 : 0.002,
      chip: tumbled ? 0.003 : 0,
      crown: tumbled ? 1.2 : 0,
      face: { grain: tumbled ? 0.35 : 0.25, bumps: tumbled ? 0.5 : 0.15 },
      ao: tumbled ? 0.35 : 0.28,
      edgeWear: tumbled ? 0.25 : 0,
      specks: AGG,
    }),
    { tags: ['paver', 'concrete paver'] },
  );
}
const HB90: LayoutSpec = { type: 'herringbone', w: 0.1, angle: 90 };
const HB45: LayoutSpec = { type: 'herringbone', w: 0.1, angle: 45 };
const RUN: LayoutSpec = { type: 'running', w: 0.2, h: 0.1 };
const BW: LayoutSpec = { type: 'basketweave', w: 0.1 };
const ASH3: LayoutSpec = { type: 'random', grid: 0.15, sizes: [[1, 1, 1], [2, 1, 1.5], [1, 2, 1.5], [2, 2, 2.5]] };
const ASH4: LayoutSpec = { type: 'random', grid: 0.15, sizes: [[1, 1, 0.8], [2, 1, 1.2], [1, 2, 1.2], [2, 2, 2], [3, 2, 1.6], [2, 3, 1.6]] };
const COBBLE: LayoutSpec = { type: 'courses', rowH: 0.125, len: [0.12, 0.25], stagger: 0.04 };

paver('paver-herringbone-tan', 'Herringbone Paver, Tan Blend', 0.8, HB90, P.tan);
paver('paver-herringbone-gray', 'Herringbone Paver, Gray', 0.8, HB90, P.gray, { blend: 0.25 });
paver('paver-herringbone-red', 'Herringbone Paver, Red Brown', 0.8, HB90, P.brownRed);
paver('paver-herringbone45-tan', 'Herringbone 45°, Tan Blend', 0.8485, HB45, P.tan);
paver('paver-herringbone45-charcoal', 'Herringbone 45°, Charcoal', 0.8485, HB45, P.charcoal, { blend: 0.3 });
paver('paver-herringbone45-multi', 'Herringbone 45°, Multi Blend', 0.8485, HB45, P.multi, { blend: 0.3 });
paver('paver-running-gray', 'Running Bond Paver, Gray', 0.8, RUN, P.gray, { blend: 0.25 });
paver('paver-running-tan', 'Running Bond Paver, Tan Blend', 0.8, RUN, P.tan);
paver('paver-running-red', 'Running Bond Paver, Red', 0.8, RUN, P.red);
paver('paver-running-charcoal', 'Running Bond Paver, Charcoal', 0.8, RUN, P.charcoal, { blend: 0.3 });
paver('paver-running-white', 'Running Bond Paver, White', 0.8, RUN, P.white, { blend: 0.2, jointColor: '#b8b0a0' });
paver('paver-basketweave-red', 'Basketweave Paver, Red', 0.8, BW, P.red, { blend: 0.3 });
paver('paver-basketweave-tan', 'Basketweave Paver, Tan Blend', 0.8, BW, P.tan);
paver('paver-stack-gray', 'Stack Bond Paver, Gray', 0.8, { type: 'stack', w: 0.2, h: 0.1 }, P.gray, { blend: 0.2 });
paver('paver-stack-white', 'Stack Bond Square, White', 0.9, { type: 'stack', w: 0.3, h: 0.3 }, P.white, { blend: 0.2, jointColor: '#b8b0a0' });
paver('paver-ashlar-sand', 'Ashlar Paver 3-Piece, Sand', 1.2, ASH3, P.sand, { blend: 0.4 });
paver('paver-ashlar-gray', 'Ashlar Paver 3-Piece, Gray', 1.2, ASH3, P.gray, { blend: 0.3 });
paver('paver-ashlar4-tan', 'Ashlar Paver 4-Piece, Tan Blend', 1.2, ASH4, P.tan);
paver('paver-ashlar4-charcoal', 'Ashlar Paver 4-Piece, Charcoal Blend', 1.2, ASH4, [...P.charcoal, '#7a746c'], { blend: 0.35 });
paver('paver-cobble-charcoal', 'Tumbled Cobble Paver, Charcoal', 1.0, COBBLE, P.charcoal, { tumbled: true, jointColor: '#8a8478' });
paver('paver-cobble-tan', 'Tumbled Cobble Paver, Tan Brown', 1.0, COBBLE, P.autumn, { tumbled: true });
paver('paver-cobble-multi', 'Tumbled Cobble Paver, Autumn Blend', 1.0, { type: 'random', grid: 0.1, sizes: [[1, 1, 1], [2, 1, 1.5], [1, 2, 0.5], [2, 2, 0.8]] }, P.multi, { tumbled: true });
paver('paver-hex-gray', 'Hexagon Paver, Gray', 1.05, { type: 'hex', w: 0.15 }, P.gray, { blend: 0.2 });
paver('paver-hex-tan', 'Hexagon Paver, Tan Blend', 1.05, { type: 'hex', w: 0.15 }, P.tan);
paver('paver-slab-gray', 'Large Slab Paver 24x24, Gray', 1.2, { type: 'stack', w: 0.6, h: 0.6 }, ['#9a9893', '#a3a19c', '#908e89'], { blend: 0.15, joint: 0.005 });
paver('paver-slab-white', 'Large Slab Paver 24x24, White', 1.2, { type: 'stack', w: 0.6, h: 0.6 }, ['#dcd8cf', '#e3dfd7', '#d2cdc3'], { blend: 0.15, joint: 0.005, jointColor: '#b8b0a0' });
paver('paver-slab-tan', 'Large Slab Paver 24x24, Sand (Offset)', 1.2, { type: 'running', w: 0.6, h: 0.6 }, P.sand, { blend: 0.25, joint: 0.005 });
paver('paver-slab-charcoal', 'Large Slab Paver 24x24, Charcoal', 1.2, { type: 'stack', w: 0.6, h: 0.6 }, ['#55555a', '#5e5d60', '#4c4c50'], { blend: 0.15, joint: 0.005 });
paver('paver-plank-gray', 'Plank Paver, Gray', 1.2, { type: 'courses', rowH: 0.15, len: [0.6, 0.6], stagger: 0.15 }, P.gray, { blend: 0.25 });
add('paver-plank-brown', 'Plank Paver, Wood Grain Brown', 'pavers', 1.2, 0.85, U({ layout: { type: 'courses', rowH: 0.15, len: [0.9, 0.9], stagger: 0.2 }, joint: 0.005, jointColor: '#8e826e', colors: ['#8a6a50', '#7a5c44', '#9a7a5c', '#6e5440'], vary: 0.07, bevel: 0.005, bevelShape: 'chamfer', ao: 0.3, face: { grain: 0.15, wood: { late: '#5a4030', ring: 0.006, contrast: 0.45, fiber: 0.06, figure: 0.5, relief: 0.35 } } }), { tags: ['paver', 'plank'] });
paver('paver-fan-gray', 'European Fan Cobble, Gray', 2.0, { type: 'fan', radius: 1.0, stone: 0.09 }, ['#7b7a76', '#8d8b86', '#6c6b68', '#9a9690'], { tumbled: true, jointColor: '#8c877c', joint: 0.008 });
paver('paver-fan-tan', 'European Fan Cobble, Tan Blend', 2.0, { type: 'fan', radius: 1.0, stone: 0.09 }, P.autumn, { tumbled: true, joint: 0.008 });
paver('paver-fan-charcoal', 'Circle Fan Cobble, Charcoal', 2.0, { type: 'fan', radius: 1.0, stone: 0.09 }, P.charcoal, { tumbled: true, joint: 0.008 });
add('paver-permeable-gray', 'Permeable Paver, Gray (Gravel Joints)', 'pavers', 0.8, 0.88, U({ layout: { type: 'running', w: 0.2, h: 0.1 }, joint: 0.014, jointColor: '#8a857c', jointKind: 'gravel', jointColors: ['#a8a39a', '#5e5a54'], jointDepth: 6, colors: P.gray, blend: 0.25, bevel: 0.004, bevelShape: 'chamfer', face: { grain: 0.25 }, ao: 0.3, specks: AGG }), { tags: ['paver', 'permeable'] });
add('paver-grass-grid', 'Turf Paver Grid (Grass Joints)', 'pavers', 0.8, 0.9, U({ layout: { type: 'stack', w: 0.2, h: 0.2 }, joint: 0.07, jointColor: '#4d6b2e', jointKind: 'grass', jointColors: ['#6b8a3a', '#2e4520'], jointDepth: 10, colors: ['#9a9893', '#a3a19c', '#8e8c87'], bevel: 0.006, round: 0.01, face: { grain: 0.3 }, ao: 0.35 }), { tags: ['paver', 'grass'] });

// ================================================================== brick
function brickPaver(id: string, name: string, layout: LayoutSpec, colors: Pal, size = 0.8, extra: Partial<UnitsParams> = {}): void {
  add(id, name, 'brick', size, 0.88, U({ layout, joint: 0.004, jointColor: '#b0a68e', colors, vary: 0.08, hue: 0.03, bevel: 0.003, round: 0.003, flash: 0.45, face: { grain: 0.3, bumps: 0.25 }, ao: 0.25, specks: [{ color: '#3c2a24', density: 3000, size: [0.001, 0.0025] }], ...extra }), { tags: ['brick', 'clay paver'] });
}
const MOD_BRICK: LayoutSpec = { type: 'running', w: 0.2032, h: 0.0677 };
function brickWall(id: string, name: string, colors: Pal, extra: Partial<UnitsParams> = {}): void {
  add(id, name, 'brick', 1.2192, 0.9, U({ layout: MOD_BRICK, joint: 0.01, jointColor: '#b8b2a6', jointKind: 'mortar', jointDepth: 5, colors, vary: 0.08, hue: 0.03, bevel: 0.002, flash: 0.5, face: { grain: 0.3, bumps: 0.4 }, ao: 0.2, specks: [{ color: '#3c2a24', density: 4000, size: [0.001, 0.003] }], ...extra }), { tags: ['brick', 'wall', 'masonry'] });
}
brickPaver('brick-red-running', 'Clay Brick Paver, Red (Running Bond)', RUN, P.brickRed);
brickPaver('brick-red-herringbone', 'Clay Brick Paver, Red (Herringbone)', HB90, P.brickRed);
brickPaver('brick-red-herringbone45', 'Clay Brick Paver, Red (Herringbone 45°)', HB45, P.brickRed, 0.8485);
brickPaver('brick-red-basketweave', 'Clay Brick Paver, Red (Basketweave)', BW, P.brickRed);
brickPaver('brick-antique-running', 'Antique Used Brick Paver', RUN, P.brickAntique, 0.8, { chip: 0.002, round: 0.006, edgeWear: 0.3, vary: 0.11, wash: { color: '#c8c0b0', amount: 0.12, size: 0.05, strength: 0.5, joints: false } });
brickPaver('brick-antique-herringbone', 'Antique Used Brick Paver (Herringbone)', HB90, P.brickAntique, 0.8, { chip: 0.002, round: 0.006, edgeWear: 0.3, vary: 0.11 });
brickPaver('brick-tan-running', 'Clay Brick Paver, Tan Buff', RUN, P.brickTan);
brickPaver('brick-charcoal-running', 'Clay Brick Paver, Charcoal Ironspot', RUN, P.brickCharcoal, 0.8, { specks: [{ color: '#1e1a18', density: 9000, size: [0.001, 0.003] }, { color: '#8a6a50', density: 3000, size: [0.001, 0.002] }] });
brickWall('brick-wall-red', 'Red Brick Wall', P.brickRed);
brickWall('brick-wall-antique', 'Antique Used Brick Wall', P.brickAntique, { chip: 0.002, round: 0.005, vary: 0.11, edgeWear: 0.25, wash: { color: '#cfc8ba', amount: 0.15, size: 0.05, strength: 0.55, joints: false } });
brickWall('brick-wall-whitewash', 'Whitewashed Brick Wall', P.brickRed, { jointColor: '#d8d4cc', wash: { color: '#ebe7df', amount: 0.62, size: 0.08, strength: 0.82 } });
brickWall('brick-wall-tan', 'Tan Buff Brick Wall', P.brickTan);
brickWall('brick-wall-charcoal', 'Charcoal Brick Wall', P.brickCharcoal, { jointColor: '#9a968e' });
brickWall('brick-wall-white', 'Painted White Brick Wall', ['#ecebe6', '#e6e4de', '#f0efea'], { jointColor: '#e2e0da', flash: 0, vary: 0.02, specks: [] });

// ================================================================== concrete & asphalt
const CONC = '#a9a59d';
add('concrete-broom', 'Concrete, Broom Finish', 'concrete', 2.4, 0.92, { gen: 'surface', p: { base: CONC, colors: ['#b3afa6', '#9d998f'], finish: 'broom', stains: 0.15 } }, { tags: ['concrete', 'slab'] });
add('concrete-broom-joints', 'Concrete, Broom Finish with Control Joints', 'concrete', 2.4, 0.92, { gen: 'surface', p: { base: CONC, colors: ['#b3afa6', '#9d998f'], finish: 'broom', stains: 0.15, joints: { spacing: 1.2, width: 0.008, depth: 6 } } });
add('concrete-smooth', 'Concrete, Smooth Troweled', 'concrete', 2.4, 0.7, { gen: 'surface', p: { base: '#a8a49c', colors: ['#b2aea5', '#9a968e'], finish: 'trowel', mottle: 0.07, stains: 0.12 } });
add('concrete-exposed-aggregate', 'Concrete, Exposed Aggregate', 'concrete', 0.8, 0.9, { gen: 'pebbles', p: { colors: [['#b8a58a', 3], ['#8a7a66', 2], ['#d8cfc0', 2], ['#5e5650', 1], ['#a0705a', 1]], size: [0.005, 0.013], coverage: 1.6, shape: 'round', bg: '#9d978c', matrix: { color: '#a8a296', level: 0.55 }, height: 0.5, gloss: 0.8 } });
add('concrete-stamped-slate', 'Stamped Concrete, Slate Ashlar', 'concrete', 2.0, 0.85, U({ layout: { type: 'random', grid: 0.15, sizes: [[2, 2, 2], [3, 2, 1.5], [2, 3, 1.5], [3, 3, 1.2], [4, 2, 1], [2, 1, 0.5], [1, 2, 0.5]] }, joint: 0.01, jointColor: '#6e6458', jointKind: 'groove', jointDepth: 4, colors: ['#9a8a76', '#a39380', '#92826e'], vary: 0.03, bevel: 0.006, face: { cleft: 0.8, cleftSize: 0.1, grain: 0.15 }, ao: 0.35, wash: { color: '#6e6050', amount: 0.25, size: 0.1, strength: 0.4, joints: false } }), { tags: ['stamped', 'concrete'] });
add('concrete-stamped-ashlar', 'Stamped Concrete, Ashlar Stone', 'concrete', 2.0, 0.85, U({ layout: { type: 'random', grid: 0.2, sizes: [[1, 1, 1], [2, 1, 1.5], [1, 2, 1], [2, 2, 2], [3, 2, 1]] }, joint: 0.012, jointColor: '#7a6e60', jointKind: 'groove', jointDepth: 4, colors: ['#bba98e', '#c4b296', '#b09e84'], vary: 0.03, bevel: 0.008, face: { cleft: 0.5, cleftSize: 0.12, grain: 0.2 }, ao: 0.3, wash: { color: '#8a7a64', amount: 0.25, size: 0.1, strength: 0.35, joints: false } }));
add('concrete-stamped-wood', 'Stamped Concrete, Wood Plank', 'concrete', 2.0, 0.85, U({ layout: { type: 'courses', rowH: 0.2, len: [0.9, 1.6], stagger: 0.25 }, joint: 0.008, jointColor: '#5e5044', jointKind: 'groove', jointDepth: 3, colors: ['#9a8068', '#a3896f', '#927a62'], vary: 0.03, bevel: 0.004, ao: 0.3, face: { wood: { late: '#6e5a48', ring: 0.008, contrast: 0.4, fiber: 0.05, figure: 0.6, relief: 0.5 } } }));
add('concrete-stamped-cobble', 'Stamped Concrete, Cobblestone', 'concrete', 2.0, 0.85, U({ layout: { type: 'fan', radius: 1.0, stone: 0.11 }, joint: 0.012, jointColor: '#5e5850', jointKind: 'groove', jointDepth: 3, colors: ['#8e8a84', '#96928b', '#88847d'], vary: 0.03, bevel: 0.012, crown: 1, face: { grain: 0.2, bumps: 0.3 }, ao: 0.3 }));
add('concrete-tan', 'Colored Concrete, Desert Tan', 'concrete', 2.4, 0.88, { gen: 'surface', p: { base: '#c2ab8a', colors: ['#cab496', '#b49e7e'], finish: 'broom', mottle: 0.08 } });
add('concrete-terracotta', 'Colored Concrete, Terra Cotta', 'concrete', 2.4, 0.85, { gen: 'surface', p: { base: '#a8664a', colors: ['#b27258', '#9a5c42'], finish: 'trowel', mottle: 0.09 } });
add('concrete-charcoal', 'Colored Concrete, Charcoal', 'concrete', 2.4, 0.8, { gen: 'surface', p: { base: '#5a5856', colors: ['#64625f', '#504e4c'], finish: 'trowel', mottle: 0.08 } });
add('concrete-salt', 'Concrete, Rock Salt Finish', 'concrete', 2.0, 0.85, { gen: 'surface', p: { base: '#aaa69e', colors: ['#b4b0a8'], finish: 'salt', specks: [{ color: '#8a867e', density: 900, size: [0.003, 0.008], depth: -0.8, alpha: 0.5 }] } });
add('concrete-polished', 'Polished Concrete', 'concrete', 2.0, 0.3, { gen: 'surface', p: { base: '#a29e97', colors: ['#aaa69f', '#97938c'], finish: 'polished', mottle: 0.09, specks: [{ color: '#e8e4dc', density: 5000, size: [0.001, 0.004], alpha: 0.7 }, { color: '#5a5450', density: 4000, size: [0.001, 0.004], alpha: 0.7 }, { color: '#b49478', density: 1500, size: [0.002, 0.006], alpha: 0.6 }], roughVary: 0.25 } });
add('concrete-sandblast', 'Concrete, Sandblasted', 'concrete', 2.0, 0.92, { gen: 'surface', p: { base: '#b0aaa0', finish: 'sandblast', specks: [{ color: '#d8d0c4', density: 6000, size: [0.001, 0.003], alpha: 0.6 }, { color: '#706a62', density: 4000, size: [0.001, 0.003], alpha: 0.6 }] } });
add('asphalt', 'Asphalt', 'concrete', 2.0, 0.95, { gen: 'surface', p: { base: '#3a3a3b', colors: ['#444445', '#2e2e2f'], finish: 'asphalt', mottle: 0.1, stains: 0.2, specks: [{ color: '#8a8884', density: 12000, size: [0.002, 0.005], depth: 0.3, alpha: 0.55 }, { color: '#b0aca4', density: 6000, size: [0.001, 0.003], alpha: 0.5 }] } }, { tags: ['asphalt', 'driveway', 'road'] });
add('asphalt-sealed', 'Asphalt, Fresh Sealcoat', 'concrete', 2.0, 0.85, { gen: 'surface', p: { base: '#262627', finish: 'asphalt', mottle: 0.05, specks: [{ color: '#555452', density: 15000, size: [0.0015, 0.003], depth: 0.2, alpha: 0.4 }] } });

// ================================================================== natural stone
function flag(id: string, name: string, colors: Pal, o: { joint?: string; kind?: UnitsParams['jointKind']; jointColors?: string[]; rust?: string; size?: number } = {}): void {
  add(id, name, 'natural-stone', o.size ?? 2.0, 0.9, U({ layout: { type: 'voronoi', cells: 5, jitter: 0.9, merge: 0.2, warp: 0.06, warpSize: 0.25 }, joint: 0.025, jointColor: o.joint ?? '#a39a88', jointKind: o.kind ?? 'mortar', jointColors: o.jointColors, jointDepth: o.kind === 'grass' ? 12 : 6, colors, vary: 0.07, bevel: 0.01, tilt: 2, face: { cleft: 1.2, cleftSize: 0.15, grain: 0.2, rust: o.rust ? { color: o.rust, amount: 0.12, strength: 0.4 } : undefined }, ao: 0.3 }), { tags: ['flagstone', 'stone'] });
}
flag('flagstone-tan', 'Flagstone, Tan', ['#c9ad86', '#b89970', '#d5bf9c', '#a88a64', '#c4a07a'], { rust: '#b07848' });
flag('flagstone-gray', 'Flagstone, Gray', ['#9a9690', '#8a8782', '#a8a49c', '#7e7b76', '#9c968a'], { joint: '#8e8a80', rust: '#9a8670' });
flag('flagstone-red', 'Flagstone, Arizona Red', ['#b0705a', '#a06450', '#c08670', '#94604c', '#c49a80'], { joint: '#a08c78', rust: '#8a4a34' });
flag('flagstone-bluestone', 'Flagstone, Irregular Bluestone', ['#6e7680', '#7a8088', '#646c74', '#868680', '#7a6e68'], { joint: '#8a8a84', rust: '#8a6a54' });
flag('flagstone-grass', 'Flagstone Stepping Stones in Grass', ['#c9ad86', '#b89970', '#d5bf9c', '#a88a64'], { kind: 'grass', joint: '#4f6e2c', jointColors: ['#6c8c3a', '#33501f'] });
flag('flagstone-gravel', 'Flagstone with Gravel Joints', ['#9a9690', '#8a8782', '#a8a49c', '#7e7b76'], { kind: 'gravel', joint: '#8e877a', jointColors: ['#b4ab9a', '#5e584e'] });
add('quartzite-gold', 'Quartzite Flagstone, Gold', 'natural-stone', 2.0, 0.75, U({ layout: { type: 'voronoi', cells: 5, jitter: 0.9, merge: 0.15, warp: 0.06, warpSize: 0.25 }, joint: 0.02, jointColor: '#a09888', jointKind: 'mortar', jointDepth: 5, colors: ['#c8b08a', '#b8a078', '#d4c4a4', '#a89878', '#c4ac8c'], vary: 0.06, bevel: 0.008, tilt: 1.5, face: { cleft: 0.8, cleftSize: 0.1, grain: 0.15, bands: { color: '#9a7e58', amount: 0.25, freq: 25, sharp: 4 } }, specks: [{ color: '#f4eee0', density: 3000, size: [0.0008, 0.002], alpha: 0.7 }], ao: 0.25, rough: 0.85 }));
function rect(id: string, name: string, size: number, layout: LayoutSpec, colors: Pal, extra: Partial<UnitsParams>, rough = 0.85, tags: string[] = ['stone']): void {
  add(id, name, 'natural-stone', size, rough, U({ layout, joint: 0.006, jointColor: '#a8a090', colors, vary: 0.06, bevel: 0.003, ao: 0.25, ...extra }), { tags });
}
const BLUE_PATTERN: LayoutSpec = { type: 'random', grid: 0.1524, sizes: [[2, 2, 1.5], [3, 2, 1.5], [2, 3, 1.5], [3, 3, 1.5], [4, 3, 1], [3, 4, 1], [4, 4, 0.8], [2, 1, 0.3], [1, 2, 0.3], [1, 1, 0.1]] };
rect('bluestone-pattern', 'Bluestone, Pattern Cut (Thermal)', 1.8288, BLUE_PATTERN, ['#6c7680', '#76808a', '#636c76', '#7c848c'], { joint: 0.008, jointColor: '#8e8c86', jointKind: 'mortar', face: { grain: 0.2, bumps: 0.2 }, specks: [{ color: '#4e5660', density: 2000, size: [0.001, 0.003], alpha: 0.5 }] }, 0.85, ['bluestone', 'pattern']);
rect('bluestone-pattern-fullcolor', 'Bluestone, Pattern Cut (Full Color)', 1.8288, BLUE_PATTERN, ['#6c7680', '#7a6e72', '#8a7a64', '#76808a', '#6e7470', '#8c7a70'], { joint: 0.008, jointColor: '#8e8c86', jointKind: 'mortar', face: { grain: 0.2, cleft: 0.5, cleftSize: 0.12, rust: { color: '#9a7050', amount: 0.15, strength: 0.4 } } });
const FRENCH: LayoutSpec = { type: 'random', grid: 0.2032, sizes: [[1, 1, 1], [2, 1, 1.2], [1, 2, 1.2], [2, 2, 1.5], [3, 2, 1.2], [2, 3, 1.2]] };
const TRAV = (base: Pal, pit: string, band: string): Partial<UnitsParams> => ({ joint: 0.003, jointColor: '#c8bfae', bevel: 0.004, round: 0.004, chip: 0.0015, edgeWear: 0.15, face: { grain: 0.15, bumps: 0.25, pits: { density: 900, size: [0.002, 0.009], depth: 0.8, color: pit, stretch: 2.5 }, bands: { color: band, amount: 0.3, freq: 18, sharp: 3, warp: 1.5 } }, colors: base });
rect('travertine-ivory', 'Travertine, Ivory (French Pattern)', 1.6256, FRENCH, ['#e3d6bf', '#dccdb2', '#e8ddc8', '#d4c3a4'], TRAV(['#e3d6bf', '#dccdb2', '#e8ddc8', '#d4c3a4'], '#b8a688', '#cbb894'), 0.8, ['travertine']);
rect('travertine-walnut', 'Travertine, Walnut (French Pattern)', 1.6256, FRENCH, ['#a68566', '#9a7a5c', '#b09070', '#8e6e52'], TRAV(['#a68566', '#9a7a5c', '#b09070', '#8e6e52'], '#6e5440', '#82664c'), 0.8, ['travertine']);
rect('travertine-silver', 'Travertine, Silver (French Pattern)', 1.6256, FRENCH, ['#c4c0b6', '#b8b4aa', '#cecac0', '#aeaaa0'], TRAV(['#c4c0b6', '#b8b4aa', '#cecac0', '#aeaaa0'], '#8a867e', '#a09c92'), 0.8, ['travertine']);
rect('travertine-gold', 'Travertine, Gold Running Bond', 1.2192, { type: 'running', w: 0.4064, h: 0.2032 }, ['#d4b88e', '#c8aa7e', '#dcc29c', '#bc9c70'], TRAV(['#d4b88e', '#c8aa7e', '#dcc29c', '#bc9c70'], '#9a7e58', '#b8986c'), 0.8, ['travertine']);
rect('slate-gray', 'Slate, Gray', 1.2, { type: 'random', grid: 0.15, sizes: [[2, 2, 2], [2, 1, 1], [1, 2, 1], [3, 2, 1], [2, 3, 1], [1, 1, 0.5]] }, ['#5c6064', '#54585c', '#666a6c', '#4e5256'], { joint: 0.006, jointColor: '#7a7874', jointKind: 'mortar', tilt: 0.8, face: { cleft: 0.9, cleftSize: 0.07, grain: 0.1 } }, 0.8, ['slate']);
rect('slate-multi', 'Slate, Multicolor', 1.2, { type: 'random', grid: 0.15, sizes: [[2, 2, 2], [2, 1, 1], [1, 2, 1], [3, 2, 1], [2, 3, 1], [1, 1, 0.5]] }, ['#5c6064', '#6a5a58', '#5e6858', '#7a6450', '#545c64'], { joint: 0.006, jointColor: '#7a7874', jointKind: 'mortar', tilt: 0.8, face: { cleft: 0.9, cleftSize: 0.07, grain: 0.1, rust: { color: '#9a6a40', amount: 0.15, strength: 0.5 } } }, 0.8, ['slate']);
rect('limestone-cream', 'Limestone Pavers, Cream', 1.2, { type: 'running', w: 0.6, h: 0.3 }, ['#ddd2bc', '#d4c8b0', '#e4dac6', '#cdbfa4'], { joint: 0.004, face: { grain: 0.12, striation: 0.08 }, specks: [{ color: '#b0a088', density: 800, size: [0.001, 0.004], alpha: 0.5 }] }, 0.8, ['limestone']);
rect('limestone-gray', 'Limestone Pavers, Blue-Gray', 1.2, { type: 'running', w: 0.6, h: 0.3 }, ['#a8aaa6', '#9ea19e', '#b0b2ae', '#96999a'], { joint: 0.004, face: { grain: 0.12, striation: 0.08 }, specks: [{ color: '#7a7c7a', density: 800, size: [0.001, 0.004], alpha: 0.5 }] }, 0.8, ['limestone']);
rect('sandstone-buff', 'Sandstone, Buff Random', 1.2, { type: 'random', grid: 0.15, sizes: [[2, 2, 2], [2, 1, 1], [1, 2, 1], [3, 2, 1], [2, 3, 1], [1, 1, 0.4]] }, ['#cdb48e', '#c2a67e', '#d6c09e', '#b89a74'], { joint: 0.008, jointColor: '#a89a84', jointKind: 'mortar', tilt: 0.8, face: { grain: 0.3, cleft: 0.6, cleftSize: 0.1, bands: { color: '#a8865c', amount: 0.3, freq: 12, sharp: 2, warp: 2 } } }, 0.9, ['sandstone']);
rect('granite-setts-gray', 'Granite Setts, Gray', 1.0, { type: 'courses', rowH: 0.1, len: [0.09, 0.14], stagger: 0.03 }, ['#8a8884', '#7c7a77', '#96938e', '#6e6c6a'], { joint: 0.01, jointColor: '#7e786e', jointKind: 'sand', bevel: 0.008, round: 0.006, chip: 0.003, crown: 1.5, tilt: 1, face: { grain: 0.3, bumps: 0.6, crystals: { colors: ['#d8d4cc', '#3a3836'], coverage: [0.12, 0.12], size: 0.003 } }, ao: 0.35 }, 0.9, ['granite', 'cobblestone']);
rect('granite-setts-fan', 'Granite Setts, European Fan', 2.0, { type: 'fan', radius: 1.0, stone: 0.09 }, ['#8a8884', '#7c7a77', '#96938e', '#6e6c6a'], { joint: 0.01, jointColor: '#7e786e', bevel: 0.008, round: 0.006, crown: 1.5, face: { grain: 0.3, bumps: 0.5, crystals: { colors: ['#d8d4cc', '#3a3836'], coverage: [0.12, 0.12], size: 0.003 } }, ao: 0.35 }, 0.9, ['granite', 'cobblestone']);

// ================================================================== tile
function tile(id: string, name: string, size: number, layout: LayoutSpec, colors: Pal, extra: Partial<UnitsParams>, rough = 0.5): void {
  add(id, name, 'tile', size, rough, U({ layout, joint: 0.004, jointColor: '#a8a298', jointKind: 'mortar', jointDepth: 2, colors, vary: 0.04, bevel: 0.002, ao: 0.2, rough: 0.4, roughVary: 0.15, ...extra }), { tags: ['tile'] });
}
tile('tile-saltillo', 'Saltillo Terracotta Tile', 1.2, { type: 'stack', w: 0.3, h: 0.3 }, ['#b8683e', '#c27648', '#a85c36', '#c88458', '#ae6a44'], { joint: 0.01, jointColor: '#b0a490', jointDepth: 3, vary: 0.08, chip: 0.002, round: 0.008, bevel: 0.006, mottle: 0.12, blend: 0.4, face: { grain: 0.2, bumps: 0.5 }, specks: [{ color: '#5a3020', density: 300, size: [0.004, 0.015], alpha: 0.35 }, { color: '#e8d8c0', density: 200, size: [0.001, 0.003], alpha: 0.7 }], rough: 0.75, ao: 0.25 }, 0.8);
tile('tile-porcelain-wood', 'Porcelain Wood-Look Plank Tile', 1.2, { type: 'courses', rowH: 0.2, len: [1.2, 1.2], stagger: 0.3 }, ['#9a7a5a', '#8a6c4e', '#a88a68', '#7e624a'], { joint: 0.003, jointColor: '#8a8070', face: { wood: { late: '#5e4630', ring: 0.006, contrast: 0.5, fiber: 0.07, figure: 0.6, relief: 0.08 } }, rough: 0.7 }, 0.6);
tile('tile-spanish', 'Spanish Talavera Tile', 0.6, { type: 'stack', w: 0.15, h: 0.15 }, ['#efe8d8', '#ece4d2', '#f2ecde'], { joint: 0.004, jointColor: '#c4bcac', face: { motif: { kind: 'talavera', colors: ['#2a4a8a', '#d8a030', '#3a7a5a'] }, glaze: 1 } }, 0.35);
tile('tile-encaustic', 'Encaustic Cement Tile, Black & White', 0.8, { type: 'stack', w: 0.2, h: 0.2 }, ['#e8e4dc', '#e2ded6'], { joint: 0.002, jointColor: '#c8c4bc', face: { motif: { kind: 'encaustic', colors: ['#2a2a2c', '#e8e4dc'] }, grain: 0.05 }, rough: 0.8 }, 0.7);
tile('tile-moroccan', 'Moroccan Star Tile, Blue', 0.6, { type: 'stack', w: 0.15, h: 0.15 }, ['#e8e2d4'], { joint: 0.003, jointColor: '#c4bcac', face: { motif: { kind: 'star', colors: ['#1e5a8a', '#e8e2d4', '#c8902e'] }, glaze: 1 } }, 0.35);
tile('tile-porcelain-gray', 'Large Porcelain Tile, Gray 24x24', 1.2, { type: 'stack', w: 0.6, h: 0.6 }, ['#8e8d8a', '#949390', '#888784'], { joint: 0.003, jointColor: '#7e7c78', mottle: 0.08, face: { grain: 0.04 }, specks: [{ color: '#a8a6a2', density: 2000, size: [0.001, 0.003], alpha: 0.4 }], rough: 0.6 }, 0.55);
tile('tile-porcelain-beige', 'Porcelain Tile, Beige 12x24 Offset', 1.2, { type: 'running', w: 0.6, h: 0.3, offset: 1 / 3, period: 3 }, ['#d2c6b0', '#cabea6', '#d8ccb8'], { joint: 0.003, jointColor: '#b4a890', mottle: 0.07, face: { grain: 0.04 }, rough: 0.6 }, 0.55);
tile('tile-glass-mosaic', 'Glass Mosaic Tile, Ocean Blue', 0.3, { type: 'stack', w: 0.025, h: 0.025 }, ['#2a7a9a', '#3a8aa8', '#1e6a8a', '#4a9ab4', '#2a8a8a', '#5aaac0'], { joint: 0.0025, jointColor: '#c8c8c2', vary: 0.08, face: { glaze: 2 }, rough: 0.12, roughVary: 0.1, ao: 0.15 }, 0.6);
tile('tile-subway-white', 'Subway Tile, White Gloss', 0.6096, { type: 'running', w: 0.1524, h: 0.0762 }, ['#f0eee8', '#ece9e2', '#f2f0eb'], { joint: 0.002, jointColor: '#b8b6b0', bevel: 0.003, face: { glaze: 1 }, rough: 0.15 }, 0.6);
tile('tile-hex-marble', 'Hex Mosaic, White Marble', 0.35, { type: 'hex', w: 0.05 }, ['#e8e6e2', '#dddbd6', '#ecebe8', '#d2d0cc'], { joint: 0.002, jointColor: '#9a9894', face: { grain: 0.03, bands: { color: '#9a9ca0', amount: 0.25, freq: 60, sharp: 8 } }, rough: 0.35 }, 0.5);

// ================================================================== wood decking
function deck(id: string, name: string, colors: Pal, wood: WoodSpec, o: { gap?: string; rough?: number; cat?: MaterialCategory; vary?: number; face?: UnitsParams['face'] } = {}): void {
  add(id, name, o.cat ?? 'wood-decking', 1.168, o.rough ?? 0.8, U({ layout: { type: 'courses', rowH: 0.146, continuous: true }, joint: 0.006, jointColor: o.gap ?? '#1e1712', jointKind: 'gap', jointDepth: 20, colors, vary: o.vary ?? 0.07, bevel: 0.003, ao: 0.25, face: o.face ?? { wood } }), { tags: ['deck', 'boards'] });
}
deck('deck-cedar', 'Cedar Decking', ['#b97a4e', '#a86a40', '#c48a5c', '#9c5f3a'], { late: '#7a4526', ring: 0.004, contrast: 0.5, fiber: 0.1, figure: 0.7, knots: 0.6, relief: 0.15 });
deck('deck-redwood', 'Redwood Decking', ['#9a4e34', '#8a432c', '#a85c40', '#7e3e28'], { late: '#5e2a1a', ring: 0.004, contrast: 0.5, fiber: 0.1, figure: 0.6, knots: 0.3, relief: 0.15 });
deck('deck-pt-pine', 'Pressure-Treated Pine Decking', ['#b49a6a', '#a88e60', '#bea474', '#9e8a5e'], { late: '#8a7048', ring: 0.006, contrast: 0.55, fiber: 0.08, figure: 0.8, knots: 1.5, relief: 0.2 });
deck('deck-pt-brown', 'Pressure-Treated Decking, Brown Stain', ['#7a5638', '#6e4c30', '#86603e', '#644630'], { late: '#4e3420', ring: 0.006, contrast: 0.5, fiber: 0.08, figure: 0.8, knots: 1.2, relief: 0.2 });
deck('deck-ipe', 'Ipe Hardwood Decking', ['#6e4630', '#5e3a28', '#7a5036', '#664030', '#80563a'], { late: '#3e2618', ring: 0.0025, contrast: 0.4, fiber: 0.12, figure: 0.3, relief: 0.08, pores: 0.4 }, { rough: 0.7, vary: 0.1 });
deck('deck-mahogany', 'Mahogany Decking', ['#8a4a32', '#7e422c', '#96563c', '#743c28'], { late: '#5a2a1a', ring: 0.003, contrast: 0.4, fiber: 0.12, figure: 0.4, relief: 0.08, pores: 0.3 }, { rough: 0.7 });
deck('deck-teak', 'Teak Decking', ['#a87c4e', '#9a7044', '#b48858', '#90683e'], { late: '#6e4c2c', ring: 0.004, contrast: 0.4, fiber: 0.1, figure: 0.4, relief: 0.1 }, { gap: '#2a2420' });
deck('deck-cumaru', 'Cumaru Hardwood Decking', ['#8a5e3c', '#7c5234', '#986a46', '#70482e'], { late: '#523620', ring: 0.0028, contrast: 0.4, fiber: 0.12, figure: 0.35, relief: 0.08, pores: 0.35 }, { rough: 0.7 });
deck('deck-weathered-gray', 'Weathered Gray Wood Decking', ['#8e8a82', '#827e76', '#9a968e', '#76726a'], { late: '#5e5a54', ring: 0.005, contrast: 0.55, fiber: 0.16, figure: 0.7, knots: 0.8, relief: 0.45, checks: 0.7 }, { gap: '#18161a', rough: 0.95, vary: 0.09 });

// ================================================================== composite decking
function composite(id: string, name: string, colors: Pal, late: string, streaky = false): void {
  deck(id, name, colors, { late, ring: 0.007, contrast: streaky ? 0.55 : 0.25, fiber: streaky ? 0.12 : 0.05, figure: 0.6, relief: 0.35 }, { cat: 'composite-decking', rough: 0.75, vary: streaky ? 0.05 : 0.025, gap: '#141414' });
}
composite('composite-gray', 'Composite Decking, Gray', ['#8a8884', '#86847f', '#8e8c88'], '#6e6c68');
composite('composite-brown', 'Composite Decking, Brown', ['#6e5444', '#6a503f', '#725846'], '#523c30');
composite('composite-teak', 'Composite Decking, Teak', ['#a87c56', '#a2784f', '#ae825c'], '#7a5432', true);
composite('composite-charcoal', 'Composite Decking, Charcoal', ['#4a4846', '#464442', '#4e4c4a'], '#323030');
composite('composite-silver', 'Composite Decking, Silver White', ['#c2c0ba', '#bcbab4', '#c8c6c0'], '#a09e98');
composite('composite-walnut', 'Composite Decking, Walnut Streaked', ['#5e4232', '#58402e', '#664836'], '#3a2618', true);
composite('composite-espresso', 'Composite Decking, Espresso', ['#3e2e26', '#3a2a22', '#42322a'], '#2a1e18');

// ================================================================== wood (lumber)
function lumber(id: string, name: string, colors: Pal, wood: WoodSpec, paint?: string, rough = 0.8): void {
  add(id, name, 'wood', 1.0, rough, { gen: 'lumber', p: { colors, wood, paint, rough: 1 } }, { tags: ['wood', 'lumber'] });
}
lumber('wood-cedar', 'Cedar Lumber', ['#b5784c'], { late: '#7a4628', ring: 0.004, contrast: 0.5, fiber: 0.1, knots: 1 });
lumber('wood-redwood', 'Redwood Lumber', ['#9a5038'], { late: '#5e2c1c', ring: 0.004, contrast: 0.5, fiber: 0.1, knots: 0.5 });
lumber('wood-pine', 'Natural Pine Lumber', ['#d0b080'], { late: '#a8844e', ring: 0.006, contrast: 0.6, fiber: 0.08, knots: 2 });
lumber('wood-pt', 'Pressure-Treated Lumber', ['#a89a6c'], { late: '#80724a', ring: 0.006, contrast: 0.55, fiber: 0.08, knots: 1.5 });
lumber('wood-dark', 'Dark Stained Wood', ['#4a3226'], { late: '#2a1a12', ring: 0.004, contrast: 0.45, fiber: 0.1, knots: 0.5 }, undefined, 0.7);
lumber('wood-gray', 'Gray Stained Wood', ['#8a8780'], { late: '#5e5c56', ring: 0.004, contrast: 0.5, fiber: 0.12, knots: 0.6 }, undefined, 0.85);
lumber('wood-teak', 'Teak Wood', ['#a87c4e'], { late: '#6e4c2c', ring: 0.004, contrast: 0.4, fiber: 0.1 }, undefined, 0.6);
lumber('wood-white', 'White Painted Wood', ['#c8b090'], { late: '#9a7e5a', ring: 0.004, contrast: 0.5, fiber: 0.08, knots: 0.5, relief: 0.15 }, '#ecebe6', 0.6);
lumber('wood-black', 'Black Painted Wood', ['#c8b090'], { late: '#9a7e5a', ring: 0.004, contrast: 0.5, fiber: 0.08, knots: 0.5, relief: 0.15 }, '#262626', 0.55);
lumber('wood-green', 'Green Painted Wood', ['#c8b090'], { late: '#9a7e5a', ring: 0.004, contrast: 0.5, fiber: 0.08, relief: 0.15 }, '#3e5a44', 0.6);

// ================================================================== wall stone
function wall(id: string, name: string, size: number, layout: LayoutSpec, colors: Pal, extra: Partial<UnitsParams>, rough = 0.92): void {
  add(id, name, 'wall-stone', size, rough, U({ layout, joint: 0.012, jointColor: '#a8a296', jointKind: 'mortar', jointDepth: 8, colors, vary: 0.08, hue: 0.03, bevel: 0.006, round: 0.005, ao: 0.3, ...extra }), { tags: ['stone', 'wall', 'veneer'] });
}
const LEDGE: LayoutSpec = { type: 'courses', rowRange: [0.04, 0.1], len: [0.15, 0.6], split: 0.25, stagger: 0.05 };
const ledge = (colors: Pal, gap = '#1a1816'): Partial<UnitsParams> => ({ joint: 0.008, jointColor: gap, jointKind: 'gap', jointDepth: 25, tilt: 10, chip: 0.003, bevel: 0.004, face: { split: 2, splitSize: 0.03, grain: 0.2 }, colors, ao: 0.35 });
wall('stacked-stone-gray', 'Stacked Ledgestone, Gray', 1.2, LEDGE, ['#8a8884', '#6e6c6a', '#9c9890', '#5a5856', '#a0968a'], ledge(['#8a8884', '#6e6c6a', '#9c9890', '#5a5856', '#a0968a']));
wall('stacked-stone-tan', 'Stacked Ledgestone, Tan', 1.2, LEDGE, ['#b8a07c', '#a08868', '#c8b490', '#8a7458', '#b09878'], ledge(['#b8a07c', '#a08868', '#c8b490', '#8a7458', '#b09878']));
wall('stacked-stone-charcoal', 'Stacked Ledgestone, Charcoal', 1.2, LEDGE, ['#4e4c4a', '#5c5a56', '#42403e', '#6a6660'], ledge(['#4e4c4a', '#5c5a56', '#42403e', '#6a6660']));
wall('fieldstone-wall', 'Fieldstone Wall', 1.5, { type: 'voronoi', cells: 6, cellsY: 8, jitter: 0.9, merge: 0.15, warp: 0.04, warpSize: 0.15 }, ['#8a8478', '#9a8c74', '#7a7670', '#a89a80', '#6e6a64', '#b0a088'], { joint: 0.022, crown: 6, crownWidth: 0.06, bevel: 0.02, tilt: 3, face: { grain: 0.3, bumps: 1, bumpSize: 0.05, lichen: { color: '#a8aa88', amount: 0.06 } } });
wall('river-rock-wall', 'River Rock Wall', 1.2, { type: 'voronoi', cells: 9, cellsY: 12, jitter: 0.85, warp: 0.02, warpSize: 0.08 }, ['#8a8680', '#a09a90', '#76726c', '#b0a898', '#6a6560', '#9a8e7e'], { joint: 0.02, jointDepth: 12, crown: 10, crownWidth: 0.045, bevel: 0.02, round: 0.02, face: { grain: 0.08, bumps: 0.3 }, rough: 0.8, ao: 0.4 });
wall('ashlar-wall', 'Cut Stone Ashlar Wall', 1.2, { type: 'courses', rowSet: [0.1, 0.15, 0.2], len: [0.2, 0.5], stagger: 0.07 }, ['#b4a890', '#a89c84', '#c0b49c', '#9c907a'], { joint: 0.01, face: { grain: 0.25, split: 1.2, splitSize: 0.05 }, chip: 0.002 });
wall('cut-stone-wall', 'Sawn Limestone Ashlar Wall', 1.2, { type: 'courses', rowSet: [0.15, 0.3], len: [0.3, 0.6], stagger: 0.1 }, ['#d4c8b0', '#cbbea4', '#dcd2bc'], { joint: 0.006, jointColor: '#c4baa6', bevel: 0.003, face: { grain: 0.12, striation: 0.1 } }, 0.85);
wall('cobble-wall', 'Cobblestone Wall', 1.2, { type: 'courses', rowRange: [0.09, 0.14], len: [0.12, 0.24], stagger: 0.04 }, ['#7e7a74', '#8e8880', '#6e6a66', '#9a9086'], { joint: 0.018, crown: 6, crownWidth: 0.04, bevel: 0.015, round: 0.03, chip: 0.006, tilt: 2, face: { grain: 0.3, bumps: 0.8 } });
wall('flagstone-veneer', 'Flagstone Veneer Wall', 1.5, { type: 'voronoi', cells: 6, jitter: 0.9, merge: 0.15, warp: 0.05, warpSize: 0.2 }, ['#b8a080', '#a8906e', '#c4b090', '#9a8466', '#8e8a80'], { joint: 0.018, tilt: 4, face: { cleft: 1.4, cleftSize: 0.1, grain: 0.2 } });
wall('limestone-block-wall', 'Limestone Block Wall', 1.8, { type: 'running', w: 0.6, h: 0.3 }, ['#d8ccb2', '#cdc0a4', '#e0d6c0', '#c4b698'], { joint: 0.008, jointColor: '#c8bea8', bevel: 0.004, face: { grain: 0.2, split: 0.8, splitSize: 0.06 }, specks: [{ color: '#b4a488', density: 600, size: [0.002, 0.005], alpha: 0.5 }] });
wall('rubble-wall', 'Rubble Stone Wall', 1.5, { type: 'voronoi', cells: 7, cellsY: 9, jitter: 0.95, merge: 0.3, warp: 0.05, warpSize: 0.1 }, ['#7e7a72', '#8e8474', '#6a6660', '#9a8c78', '#5e5a56'], { joint: 0.03, jointDepth: 14, tilt: 6, crown: 3, bevel: 0.012, face: { split: 2, splitSize: 0.04, grain: 0.3 }, ao: 0.4 });
wall('drystack-wall', 'Dry-Stack Stone Wall', 1.5, { type: 'courses', rowRange: [0.06, 0.16], len: [0.2, 0.55], split: 0.15, stagger: 0.06 }, ['#8a8478', '#9a9080', '#7a766e', '#a89c88', '#6e6a62'], { joint: 0.012, jointColor: '#1c1a18', jointKind: 'gap', jointDepth: 30, tilt: 8, chip: 0.006, bevel: 0.006, round: 0.01, face: { split: 1.8, splitSize: 0.05, grain: 0.3, lichen: { color: '#9aa080', amount: 0.05 } }, ao: 0.4 });
wall('castle-stone-wall', 'Castle Stone Wall, Gray', 1.8, { type: 'random', grid: 0.15, sizes: [[2, 1, 1], [3, 1, 1], [2, 2, 1], [3, 2, 1], [4, 2, 0.6], [1, 1, 0.2]] }, ['#8e8a84', '#7e7a74', '#9a968e', '#6e6a66'], { joint: 0.012, chip: 0.004, tilt: 3, face: { split: 1.6, splitSize: 0.05, grain: 0.3 } });

// ================================================================== block
const SRW: LayoutSpec = { type: 'running', w: 0.4064, h: 0.1524 };
function block(id: string, name: string, colors: Pal, split = true, layout: LayoutSpec = SRW, extra: Partial<UnitsParams> = {}): void {
  add(id, name, 'block', 1.2192, 0.92, U({ layout, joint: split ? 0.006 : 0.01, jointColor: split ? '#2a2826' : '#a8a49a', jointKind: split ? 'gap' : 'mortar', jointDepth: split ? 18 : 6, colors, vary: 0.05, blend: 0.4, bevel: 0.004, chip: split ? 0.003 : 0, face: split ? { split: 2.2, splitSize: 0.03, grain: 0.3 } : { grain: 0.3, pits: { density: 6000, size: [0.001, 0.004], depth: 0.6 } }, ao: 0.3, specks: AGG, ...extra }), { tags: ['block', 'retaining wall'] });
}
block('block-wall-tan', 'Retaining Wall Block, Tan Blend', P.tan);
block('block-wall-gray', 'Retaining Wall Block, Gray', ['#9a9893', '#8e8c87', '#a6a39d', '#84827d']);
block('block-wall-charcoal', 'Retaining Wall Block, Charcoal Blend', [...P.charcoal, '#7a746c']);
block('block-wall-brown', 'Retaining Wall Block, Brown Blend', ['#7a5e48', '#6a5040', '#8a6e56', '#5e4838']);
block('block-wall-blend', 'Retaining Wall Block, Autumn Blend', P.autumn);
block('block-wall-tumbled', 'Tumbled Retaining Wall Block, Gray Blend', ['#8e8a84', '#7e7a74', '#9e9890'], true, SRW, { round: 0.01, chip: 0.005, edgeWear: 0.25, bevel: 0.01 });
const CMU: LayoutSpec = { type: 'running', w: 0.4064, h: 0.2032 };
block('cmu-plain', 'CMU Block, Plain Gray', ['#9e9c97', '#a4a29d', '#98968f'], false, CMU, { blend: 0.15 });
block('cmu-split-face', 'CMU Block, Split Face', ['#a29e96', '#9a968e', '#aaa69e'], true, CMU, { jointColor: '#a8a49a', jointKind: 'mortar', jointDepth: 6, joint: 0.01 });
block('cmu-painted-white', 'CMU Block, Painted White', ['#e6e4de', '#e2e0da'], false, CMU, { jointColor: '#dad8d2', blend: 0, specks: [], vary: 0.01 });

// ================================================================== stucco
function stucco(id: string, name: string, base: string, finish: SurfaceParams['finish'] = 'sand', colors?: string[]): void {
  add(id, name, 'stucco', 1.5, finish === 'smooth' ? 0.75 : 0.95, { gen: 'surface', p: { base, colors, finish, mottle: 0.05, mottleSize: 0.5 } }, { tags: ['stucco', 'plaster'] });
}
stucco('stucco-white', 'Stucco, White Sand Finish', '#e4e1da');
stucco('stucco-cream', 'Stucco, Cream Sand Finish', '#e2d6bc');
stucco('stucco-tan', 'Stucco, Tan Sand Finish', '#c8b28e');
stucco('stucco-gray', 'Stucco, Gray Sand Finish', '#a8a69f');
stucco('stucco-terracotta', 'Stucco, Terra Cotta', '#b87456');
stucco('stucco-sage', 'Stucco, Sage Green', '#a4ab92');
stucco('stucco-smooth-white', 'Stucco, Smooth White', '#e6e3dc', 'smooth');
stucco('stucco-lace-cream', 'Stucco, Spanish Lace Cream', '#e0d4b8', 'lace');
stucco('stucco-knockdown-tan', 'Stucco, Knockdown Tan', '#c4ae8c', 'knockdown');

// ================================================================== siding
function lap(id: string, name: string, colors: Pal, o: { exposure?: number; cove?: number; wood?: WoodSpec; butt?: boolean; rough?: number } = {}): void {
  const e = o.exposure ?? 0.1524;
  add(id, name, 'siding', 1.2192, o.rough ?? 0.7, U({ layout: o.butt ? { type: 'courses', rowH: e, len: [0.9, 1.6], stagger: 0.3 } : { type: 'courses', rowH: e, continuous: true }, joint: 0.003, jointColor: '#2a2826', jointKind: 'gap', jointDepth: 4, colors, vary: o.wood ? 0.06 : 0.012, bevel: 0.002, ao: 0.15, lap: { thick: 10, shadow: 0.35, cove: o.cove }, face: o.wood ? { wood: o.wood } : { striation: 0.08, grain: 0.04 } }), { tags: ['siding', 'lap'] });
}
lap('siding-lap-white', 'Lap Siding, White', ['#eceae4']);
lap('siding-lap-gray', 'Lap Siding, Gray', ['#8e9294']);
lap('siding-lap-blue', 'Lap Siding, Slate Blue', ['#5e7488']);
lap('siding-lap-sage', 'Lap Siding, Sage Green', ['#8e9c84']);
lap('siding-lap-tan', 'Lap Siding, Tan', ['#c8b496']);
lap('siding-lap-yellow', 'Lap Siding, Butter Yellow', ['#e2d29a']);
lap('siding-lap-cedar', 'Cedar Lap Siding, Natural', ['#b47a4e', '#a86e44', '#c08858'], { butt: true, wood: { late: '#7a4628', ring: 0.004, contrast: 0.45, fiber: 0.1, figure: 0.4, knots: 0.4 }, rough: 0.85 });
lap('siding-dutch-lap-white', 'Vinyl Dutch Lap Siding, White', ['#ebeae6'], { exposure: 0.1016 * 2, cove: 4, rough: 0.55 });
lap('siding-dutch-lap-clay', 'Vinyl Dutch Lap Siding, Clay', ['#bfb39c'], { exposure: 0.1016 * 2, cove: 4, rough: 0.55 });
function batten(id: string, name: string, color: string): void {
  add(id, name, 'siding', 1.2192, 0.7, { gen: 'profile', p: { kind: 'batten', colors: [color], vary: 0.01, period: 0.3048, depth: 19, finish: 'wood' } }, { tags: ['siding', 'board and batten'] });
}
batten('siding-board-batten-white', 'Board and Batten Siding, White', '#eceae4');
batten('siding-board-batten-gray', 'Board and Batten Siding, Gray', '#8a8e8e');
batten('siding-board-batten-black', 'Board and Batten Siding, Black', '#2a2a2b');
function shake(id: string, name: string, cat: MaterialCategory, colors: Pal, exposure: number, size: number, extra: Partial<UnitsParams> = {}): void {
  add(id, name, cat, size, 0.9, U({ layout: { type: 'courses', rowH: exposure, len: [0.08, 0.25] }, joint: 0.005, jointColor: '#1e1a16', jointKind: 'gap', jointDepth: 6, colors, vary: 0.1, hue: 0.03, bevel: 0.002, chip: 0.002, ao: 0.2, lap: { thick: 12, shadow: 0.4 }, face: { grooves: 0.6, grain: 0.1 }, ...extra }), { tags: ['shake', 'shingle', 'cedar'] });
}
shake('siding-shake-cedar', 'Cedar Shake Siding', 'siding', ['#a8744c', '#9a6a44', '#b48258', '#8e6040', '#bc8c62'], 0.1778, 1.2446);
shake('siding-shake-gray', 'Cedar Shake Siding, Weathered Gray', 'siding', ['#9a968e', '#8a867e', '#a8a49c', '#7e7a72'], 0.1778, 1.2446);
shake('siding-shake-white', 'Shingle Siding, Painted White', 'siding', ['#e8e6e0', '#e4e2dc'], 0.1778, 1.2446, { vary: 0.015, face: { grooves: 0.25 } });

// ================================================================== roofing (courses along U, downhill = +V)
function shingle(id: string, name: string, colors: Pal, extra: Partial<UnitsParams> = {}): void {
  add(id, name, 'roofing', 1.5, 0.95, U({ layout: { type: 'courses', rowH: 0.15, len: [0.12, 0.42], stagger: 0.04 }, joint: 0.004, jointColor: '#161616', jointKind: 'gap', jointDepth: 3, colors, vary: 0.08, bevel: 0.0015, ao: 0.15, lap: { thick: 4, shadow: 0.45 }, face: { grain: 0.25, grainColor: 0.18, grainSize: 0.0015 }, specks: [{ color: '#d8d4cc', density: 6000, size: [0.0008, 0.0016], alpha: 0.35 }, { color: '#0e0e0e', density: 6000, size: [0.0008, 0.0016], alpha: 0.4 }], ...extra }), { tags: ['roof', 'shingle', 'asphalt'] });
}
shingle('roof-shingle-charcoal', 'Architectural Shingles, Charcoal', ['#3e3e40', '#4a4a4c', '#343436', '#565658']);
shingle('roof-shingle-brown', 'Architectural Shingles, Weathered Wood', ['#6a5a4a', '#5a4c40', '#7a6a58', '#4e4238', '#857462']);
shingle('roof-shingle-slate', 'Architectural Shingles, Slate Gray', ['#5e6468', '#6a7074', '#52585c', '#767a7c']);
shingle('roof-shingle-black', 'Architectural Shingles, Onyx Black', ['#262628', '#2e2e30', '#222224', '#38383a']);
shingle('roof-shingle-green', 'Architectural Shingles, Hunter Green', ['#3e5044', '#465a4c', '#36463c', '#52645a']);
add('roof-slate', 'Slate Roof', 'roofing', 1.5, 0.85, U({ layout: { type: 'courses', rowH: 0.1875, len: [0.22, 0.32], stagger: 0.08 }, joint: 0.005, jointColor: '#1a1a1c', jointKind: 'gap', jointDepth: 5, colors: ['#4e545a', '#5a5e64', '#46494e', '#5e5660', '#4e5654'], vary: 0.07, chip: 0.003, bevel: 0.002, ao: 0.15, lap: { thick: 7, shadow: 0.4 }, face: { cleft: 0.5, cleftSize: 0.06, grain: 0.1 } }), { tags: ['roof', 'slate'] });
shake('roof-shake-cedar', 'Cedar Shake Roof', 'roofing', ['#8e6a4c', '#7e5e44', '#9a7656', '#6e5440', '#a08060'], 0.25, 1.5, { face: { grooves: 0.9, grain: 0.15 }, lap: { thick: 16, shadow: 0.45 } });
add('roof-tile-concrete', 'Concrete Flat Tile Roof, Gray', 'roofing', 1.32, 0.9, U({ layout: { type: 'running', w: 0.33, h: 0.33 }, joint: 0.004, jointColor: '#222222', jointKind: 'gap', jointDepth: 4, colors: ['#7a7a78', '#828280', '#727270'], vary: 0.04, bevel: 0.003, ao: 0.15, lap: { thick: 14, shadow: 0.45 }, face: { grain: 0.2 }, specks: AGG }), { tags: ['roof', 'tile'] });
add('roof-tile-concrete-brown', 'Concrete Flat Tile Roof, Brown Blend', 'roofing', 1.32, 0.9, U({ layout: { type: 'running', w: 0.33, h: 0.33 }, joint: 0.004, jointColor: '#222222', jointKind: 'gap', jointDepth: 4, colors: ['#6e5444', '#7e6250', '#5e483a', '#8a6e58'], vary: 0.05, blend: 0.3, bevel: 0.003, ao: 0.15, lap: { thick: 14, shadow: 0.45 }, face: { grain: 0.2 }, specks: AGG }), { tags: ['roof', 'tile'] });
add('roof-tile-terracotta', 'Clay Barrel Tile Roof, Terra Cotta', 'roofing', 1.2192, 0.85, { gen: 'profile', p: { kind: 'barrel', colors: ['#b0603c', '#a85838', '#bc6c44', '#9c5032', '#c27a50'], vary: 0.08, period: 0.3048, course: 0.3048, depth: 35, finish: 'clay' } }, { tags: ['roof', 'tile', 'clay', 'spanish'] });
function seam(id: string, name: string, color: string, finish: ProfileParams['finish'] = 'metal', rough = 0.45, metal = 0.6): void {
  add(id, name, 'roofing', 1.2192, rough, { gen: 'profile', p: { kind: 'seam', colors: [color], vary: 0.015, period: 0.4064, depth: 25, finish } }, { metalness: metal, tags: ['roof', 'metal', 'standing seam'] });
}
seam('roof-metal-bronze', 'Standing Seam Metal Roof, Dark Bronze', '#3e342c');
seam('roof-metal-galvanized', 'Standing Seam Metal Roof, Galvanized', '#a4a8aa', 'galvanized', 0.4, 0.9);
seam('roof-metal-red', 'Standing Seam Metal Roof, Barn Red', '#8a2e26');
seam('roof-metal-green', 'Standing Seam Metal Roof, Forest Green', '#2e4a38');
seam('roof-metal-charcoal', 'Standing Seam Metal Roof, Charcoal', '#3a3c3e');
add('roof-metal-corrugated', 'Corrugated Metal Roof, Galvanized', 'roofing', 0.9144, 0.4, { gen: 'profile', p: { kind: 'corrugated', colors: ['#a8acae'], period: 0.0762, depth: 12, finish: 'galvanized' } }, { metalness: 0.9, tags: ['roof', 'metal'] });

// ================================================================== grass
const BLADE = (colors: Pal, density: number, len: readonly [number, number], extra: Partial<StrokeLayer> = {}): StrokeLayer => ({ density: density * 0.65, len, width: [0.0026, 0.0042], colors, vary: 0.1, hue: 0.05, taper: 0.8, z: [0, 6], rise: 6, shade: 0.45, bend: 0.15, ...extra });
const GREENS: Pal = [['#4f7a2e', 3], ['#5e8a36', 3], ['#3e6a26', 2], ['#6e9a40', 2], ['#7a9a48', 1]];
function grass(id: string, name: string, size: number, p: StrokeParams, rough = 0.95): void {
  add(id, name, 'grass', size, rough, { gen: 'strokes', p }, { tags: ['grass', 'lawn'] });
}
grass('grass-lawn', 'Lawn, Lush Green', 1.5, { bg: '#2e4220', bgColors: ['#3a4a22', '#22321a'], layers: [BLADE(GREENS, 22000, [0.012, 0.028], { patch: 0.25, patchColor: '#8a9a48' })] });
grass('grass-lawn-striped', 'Lawn, Mowed Stripes', 2.0, { bg: '#2e4220', layers: [BLADE(GREENS, 22000, [0.012, 0.026], { patch: 0.2, patchColor: '#8a9a48' })], stripes: { count: 2, amount: 0.12 } });
grass('grass-fescue', 'Lawn, Blue-Green Fescue', 1.5, { bg: '#2a3e26', layers: [BLADE([['#4e7448', 3], ['#5a7e52', 2], ['#3e6040', 2], ['#6a8a5c', 1]], 22000, [0.014, 0.03])] });
grass('grass-dry', 'Lawn, Dry / Dormant', 1.5, { bg: '#5a4a32', bgColors: ['#6a5a3c'], layers: [BLADE([['#a89a62', 3], ['#b8a870', 2], ['#8e8250', 2], ['#7a7a44', 1], ['#c4b480', 1]], 20000, [0.012, 0.028], { patch: 0.4, patchColor: '#6e7a3c' })] });
grass('turf-putting', 'Putting Green Turf', 1.0, { bg: '#2e4a24', layers: [BLADE([['#4e8a34', 3], ['#5a963c', 2], ['#46802e', 2]], 60000, [0.004, 0.008], { width: [0.001, 0.0015], vary: 0.05, rise: 2, z: [0, 1] })], stripes: { count: 1, amount: 0.06 } }, 0.8);
grass('turf-artificial', 'Artificial Turf', 1.0, { bg: '#4a4a2a', bgColors: ['#5a5430'], layers: [BLADE([['#4a8a30', 3], ['#5a9a3a', 2], ['#3e7a2a', 2]], 30000, [0.015, 0.03], { vary: 0.04, hue: 0.02, bend: 0.3 }), BLADE([['#8a8240', 1], ['#7a7a3a', 1]], 8000, [0.006, 0.012], { z: [-2, 0], rise: 1, bend: 0.6 })] }, 0.7);
grass('grass-meadow', 'Meadow, Long Grass', 2.0, { bg: '#3a4224', layers: [BLADE([['#6a8a3a', 3], ['#7a9a48', 2], ['#8a9a50', 2], ['#a8a060', 2], ['#5a7a32', 2]], 9000, [0.04, 0.09], { width: [0.0025, 0.004], bend: 0.3, rise: 15, z: [0, 10] }), BLADE([['#c8b880', 2], ['#d8d0a8', 1]], 600, [0.006, 0.012], { width: [0.003, 0.005], z: [12, 20], rise: 2, taper: 0.3 })] });
grass('grass-clover', 'Lawn with Clover', 1.5, { bg: '#2e4220', layers: [BLADE(GREENS, 18000, [0.012, 0.026]), { density: 2500, len: [0.01, 0.01], width: [0.007, 0.011], colors: [['#4e7e34', 2], ['#5a8a3a', 1]], vary: 0.08, z: [3, 8], rise: 1, clover: true }, { density: 60, len: [0.01, 0.01], width: [0.006, 0.008], colors: ['#ece8dc'], z: [9, 10], clover: true }] });

// ================================================================== mulch
function mulch(id: string, name: string, size: number, p: StrokeParams, rough = 0.95): void {
  add(id, name, 'mulch', size, rough, { gen: 'strokes', p }, { tags: ['mulch', 'bed'] });
}
const SHRED = (colors: Pal, extra: Partial<StrokeLayer> = {}): StrokeLayer => ({ density: 2700, len: [0.025, 0.075], width: [0.005, 0.012], colors, vary: 0.12, hue: 0.04, taper: 0.25, z: [0, 12], rise: 2, shade: 0.25, bend: 0.12, jag: 0.6, ...extra });
mulch('mulch-brown', 'Shredded Hardwood Mulch, Brown', 1.0, { bg: '#2a1c12', layers: [SHRED([['#6a4a30', 3], ['#5a3e28', 3], ['#7e5a3c', 2], ['#4a3222', 2], ['#8e6a48', 1]])] });
mulch('mulch-black', 'Dyed Mulch, Black', 1.0, { bg: '#100e0c', layers: [SHRED([['#2e2a26', 3], ['#26221e', 3], ['#3a342e', 2], ['#4a3e32', 1]])] });
mulch('mulch-red', 'Dyed Mulch, Red', 1.0, { bg: '#2a1410', layers: [SHRED([['#8a3e2a', 3], ['#7a3424', 3], ['#9a4a34', 2], ['#6a2e20', 2]])] });
mulch('mulch-cedar', 'Shredded Cedar Mulch, Natural', 1.0, { bg: '#3a2618', layers: [SHRED([['#a8744c', 3], ['#9a6a44', 2], ['#b88a60', 2], ['#7e5636', 2]], { len: [0.03, 0.09], width: [0.003, 0.008] })] });
mulch('pine-straw', 'Pine Straw', 1.0, { bg: '#3a2616', layers: [{ density: 6000, len: [0.14, 0.22], width: [0.0014, 0.002], colors: [['#a0643a', 3], ['#8a5430', 2], ['#b87a48', 2], ['#6e4428', 1], ['#c49060', 1]], vary: 0.1, taper: 0.2, z: [0, 12], rise: 1, shade: 0.1, bend: 0.05, spread: Math.PI }] });
mulch('wood-chips', 'Wood Chips, Natural', 1.0, { bg: '#4a3420', layers: [{ density: 1900, len: [0.025, 0.055], width: [0.012, 0.026], colors: [['#b89470', 3], ['#a8845e', 2], ['#c8a684', 2], ['#8e6e4c', 2], ['#d0b494', 1]], vary: 0.1, taper: 0.1, z: [0, 14], rise: 1, shade: 0.12, jag: 0.4 }] });

// ================================================================== gravel & rock
function gravel(id: string, name: string, size: number, p: PebbleParams, rough = 0.9, cat: MaterialCategory = 'gravel'): void {
  add(id, name, cat, size, rough, { gen: 'pebbles', p }, { tags: ['gravel', 'rock', 'stone'] });
}
gravel('gravel-pea', 'Pea Gravel', 0.6, { colors: [['#b8a88c', 3], ['#a08a6c', 2], ['#cfc2aa', 2], ['#8a7a66', 2], ['#6e665e', 1], ['#d8d0c4', 1]], size: [0.006, 0.011], shape: 'round', bg: '#4a4036', coverage: 1.7 });
gravel('gravel-crushed-gray', 'Crushed Stone, Gray (3/4")', 0.6, { colors: [['#8e8c88', 3], ['#7e7c78', 2], ['#a09e98', 2], ['#6a6866', 1]], size: [0.01, 0.022], shape: 'angular', bg: '#3e3c3a', coverage: 1.6, speckle: 0.15 });
gravel('gravel-crushed-tan', 'Crushed Limestone, Tan', 0.6, { colors: [['#c8b896', 3], ['#b8a684', 2], ['#d8cbb0', 2], ['#a89478', 1]], size: [0.008, 0.02], shape: 'angular', bg: '#7a6c58', coverage: 1.6 });
gravel('river-rock', 'River Rock (2-4")', 1.0, { colors: [['#9a9288', 3], ['#7e766e', 2], ['#b4aa9c', 2], ['#6a625a', 2], ['#a08a72', 1], ['#c8c0b4', 1]], size: [0.04, 0.09], shape: 'round', bg: '#2e2a26', coverage: 1.5, height: 0.5, mottle: 0.1, aspect: [1, 1.6] }, 0.75);
gravel('river-rock-small', 'River Rock, Small (1")', 0.6, { colors: [['#9a9288', 3], ['#7e766e', 2], ['#b4aa9c', 2], ['#6a625a', 2], ['#a08a72', 1]], size: [0.015, 0.03], shape: 'round', bg: '#2e2a26', coverage: 1.6, aspect: [1, 1.5] }, 0.8);
gravel('marble-chips-white', 'Marble Chips, White', 0.6, { colors: [['#ecebe8', 3], ['#e0dfdb', 2], ['#f4f3f0', 2], ['#d2d0cc', 1]], size: [0.01, 0.022], shape: 'angular', bg: '#8e8c88', coverage: 1.7, vary: 0.04 }, 0.7);
gravel('lava-rock', 'Lava Rock, Red', 0.8, { colors: [['#8a3a2a', 3], ['#7a3226', 2], ['#9a4632', 2], ['#5e2a22', 2], ['#4a2420', 1]], size: [0.02, 0.05], shape: 'angular', bg: '#221410', coverage: 1.6, porous: 0.5, height: 0.45 }, 0.98);
gravel('beach-pebbles-black', 'Mexican Beach Pebbles, Black', 0.8, { colors: [['#2e2e30', 3], ['#3a3a3c', 2], ['#262628', 2], ['#4a4846', 1]], size: [0.025, 0.055], shape: 'flat', bg: '#141414', coverage: 1.5, height: 0.35, aspect: [1.2, 1.9], gloss: 0.45, vary: 0.06 }, 0.6);
gravel('granite-crushed-pink', 'Crushed Granite, Pink', 0.6, { colors: [['#c49a8a', 3], ['#b08a7c', 2], ['#d8b8a8', 2], ['#8a7a74', 1], ['#e8dcd4', 1]], size: [0.008, 0.018], shape: 'angular', bg: '#6e5a52', coverage: 1.6, speckle: 0.3 });
gravel('gravel-slate-chips', 'Slate Chips, Gray', 0.6, { colors: [['#5a5e62', 3], ['#4e5256', 2], ['#666a6c', 2], ['#5e5658', 1]], size: [0.015, 0.035], shape: 'angular', bg: '#262628', coverage: 1.6, height: 0.25, aspect: [1.3, 2.2] }, 0.8);
add('dg-tan', 'Decomposed Granite, Tan', 'gravel', 1.0, 0.95, { gen: 'ground', p: { base: '#b89a72', colors: ['#c4a880', '#a88a64'], mottle: 0.08, grain: 0.3, grainColor: 0.14, specks: [{ color: '#e0d0b4', density: 30000, size: [0.001, 0.0025], alpha: 0.7 }, { color: '#6e5a44', density: 25000, size: [0.001, 0.0025], alpha: 0.6 }, { color: '#c08a5a', density: 8000, size: [0.0015, 0.003], alpha: 0.6 }], stones: { coverage: 0.08, size: [0.004, 0.009], colors: ['#c8b090', '#8a7458', '#a89478'] } } }, { tags: ['dg', 'decomposed granite', 'path'] });
add('dg-gold', 'Decomposed Granite, Gold', 'gravel', 1.0, 0.95, { gen: 'ground', p: { base: '#c4a066', colors: ['#cfae78', '#b09058'], mottle: 0.08, grain: 0.3, grainColor: 0.14, specks: [{ color: '#e8d8b0', density: 30000, size: [0.001, 0.0025], alpha: 0.7 }, { color: '#7a6040', density: 25000, size: [0.001, 0.0025], alpha: 0.6 }], stones: { coverage: 0.08, size: [0.004, 0.009], colors: ['#d0b080', '#8a7050'] } } });

// ================================================================== soil & sand
function ground(id: string, name: string, cat: MaterialCategory, size: number, rough: number, p: GroundParams): void {
  add(id, name, cat, size, rough, { gen: 'ground', p }, { tags: [cat] });
}
ground('soil-dark', 'Garden Soil, Dark', 'soil', 1.0, 0.98, { base: '#3e2e22', colors: ['#4a3828', '#30241a'], mottle: 0.12, grain: 0.4, grainColor: 0.18, clods: { size: 0.025, height: 2 }, specks: [{ color: '#6a5a48', density: 4000, size: [0.001, 0.003], alpha: 0.6 }], bits: { density: 120, len: [0.01, 0.03], width: [0.001, 0.002], colors: ['#6a5034', '#8a6a44'], z: [1, 3], taper: 0.2, shade: 0.1 }, stones: { coverage: 0.02, size: [0.004, 0.01], colors: ['#8a7e70', '#6e655c'] } });
ground('dirt', 'Dirt, Dry', 'soil', 1.0, 0.98, { base: '#8a6e50', colors: ['#9a7e5e', '#7a5e44'], mottle: 0.1, grain: 0.3, grainColor: 0.14, clods: { size: 0.04, height: 0.8 }, specks: [{ color: '#b49a7a', density: 6000, size: [0.001, 0.0025], alpha: 0.6 }, { color: '#5a4430', density: 4000, size: [0.001, 0.0025], alpha: 0.5 }], stones: { coverage: 0.05, size: [0.004, 0.015], colors: ['#a09080', '#7a6e62', '#b8aa98'] } });
ground('clay', 'Clay Soil, Red', 'soil', 1.0, 0.95, { base: '#a0583a', colors: ['#ac6644', '#8e4c32'], mottle: 0.1, grain: 0.2, grainColor: 0.1, cracks: { size: 0.12, width: 0.004, depth: 3, color: '#4a2416' } });
ground('soil-cracked', 'Dry Cracked Mud', 'soil', 1.5, 0.95, { base: '#9a8466', colors: ['#a8927a', '#8a7458'], mottle: 0.08, grain: 0.15, grainColor: 0.08, cracks: { size: 0.18, width: 0.006, depth: 4, color: '#3e3022' } });
ground('sand', 'Beach Sand', 'sand', 1.0, 0.95, { base: '#d8c49c', colors: ['#e0ceaa', '#ccb68e'], mottle: 0.06, grain: 0.2, grainColor: 0.1, ripples: { spacing: 0.08, height: 2.5 }, specks: [{ color: '#f2eadc', density: 20000, size: [0.0007, 0.0015], alpha: 0.6 }, { color: '#7a6a58', density: 12000, size: [0.0007, 0.0015], alpha: 0.5 }, { color: '#2e2a26', density: 3000, size: [0.0007, 0.0012], alpha: 0.5 }] });
ground('sand-play', 'Play Sand, Fine', 'sand', 1.0, 0.95, { base: '#e2d4b4', colors: ['#e8dcc0', '#d6c6a4'], mottle: 0.05, grain: 0.15, grainColor: 0.08, specks: [{ color: '#f6f0e4', density: 15000, size: [0.0007, 0.0014], alpha: 0.6 }, { color: '#9a8a72', density: 8000, size: [0.0007, 0.0014], alpha: 0.5 }] });
ground('sand-coarse', 'Coarse River Sand', 'sand', 1.0, 0.95, { base: '#b4a080', colors: ['#c0ac8c', '#a08c6c'], mottle: 0.07, grain: 0.35, grainColor: 0.18, specks: [{ color: '#e8dcc8', density: 25000, size: [0.001, 0.002], alpha: 0.7 }, { color: '#5a4e40', density: 20000, size: [0.001, 0.002], alpha: 0.6 }, { color: '#a07050', density: 6000, size: [0.001, 0.002], alpha: 0.6 }] });

// ================================================================== countertops
function slab(id: string, name: string, cat: MaterialCategory, size: number, rough: number, p: SlabParams, x: Extra = {}): void {
  add(id, name, cat, size, rough, { gen: 'slab', p }, { tags: ['countertop', 'stone'], ...x });
}
slab('granite-black', 'Granite, Absolute Black', 'countertop', 1.5, 0.25, { base: '#1c1c1e', cloud: 0.06, crystals: { colors: ['#3a3a3c', '#6a6a6a', '#8a7a5a'], coverage: [0.2, 0.05, 0.015], size: 0.003 } });
slab('granite-white', 'Granite, White Speckled', 'countertop', 1.5, 0.25, { base: '#d8d6d0', cloud: 0.05, crystals: { colors: ['#9a9894', '#2a2a2c', '#5a5654', '#c8c0b0'], coverage: [0.2, 0.08, 0.06, 0.1], size: 0.004 } });
slab('granite-brown', 'Granite, Brown Baltic', 'countertop', 1.5, 0.25, { base: '#5a4234', cloud: 0.06, crystals: { colors: ['#2a1e18', '#a07a5a', '#c8a684', '#1a1414'], coverage: [0.2, 0.15, 0.05, 0.08], size: 0.006 } });
slab('marble-white', 'Marble, Carrara White', 'countertop', 2.0, 0.2, { base: '#eceae6', colors: ['#e2e0dc', '#f2f0ed'], cloud: 0.03, veins: [{ color: '#8e9298', amount: 0.55, width: 0.08, spacing: 0.35, turb: 2.4 }, { color: '#a8acb0', amount: 0.35, width: 0.04, spacing: 0.12, turb: 1.8, dir: 2.1 }] });
slab('marble-calacatta', 'Marble, Calacatta Gold', 'countertop', 2.0, 0.2, { base: '#f0ede6', cloud: 0.03, veins: [{ color: '#7a6e5e', amount: 0.7, width: 0.06, spacing: 0.5, turb: 2.8 }, { color: '#b8a888', amount: 0.4, width: 0.04, spacing: 0.15, turb: 2, dir: 2.2 }] });
slab('quartz-white', 'Quartz, White', 'countertop', 1.5, 0.15, { base: '#eeede9', cloud: 0.015, specks: [{ color: '#c8c6c2', density: 2500, size: [0.0008, 0.002], alpha: 0.6 }, { color: '#fcfcfa', density: 2000, size: [0.0008, 0.002], alpha: 0.7 }] });
slab('quartz-gray', 'Quartz, Concrete Gray', 'countertop', 1.5, 0.2, { base: '#a2a19d', cloud: 0.04, specks: [{ color: '#7a7976', density: 3000, size: [0.0008, 0.002], alpha: 0.6 }, { color: '#cccbc6', density: 2500, size: [0.0008, 0.002], alpha: 0.6 }] });
slab('soapstone', 'Soapstone', 'countertop', 1.5, 0.45, { base: '#4a4e4c', colors: ['#525654', '#424644'], cloud: 0.06, veins: [{ color: '#8a908c', amount: 0.45, width: 0.05, spacing: 0.25, turb: 2.2 }] });
add('concrete-counter', 'Concrete Countertop', 'countertop', 1.5, 0.45, { gen: 'surface', p: { base: '#9e9b95', colors: ['#a8a59f', '#928f89'], finish: 'polished', mottle: 0.1, mottleSize: 0.25, specks: [{ color: '#6e6b66', density: 1200, size: [0.0008, 0.0025], depth: -0.3, alpha: 0.7 }], roughVary: 0.25 } }, { tags: ['countertop', 'concrete'] });
add('butcher-block', 'Butcher Block, Maple', 'countertop', 1.2, 0.55, U({ layout: { type: 'courses', rowH: 0.04, len: [0.3, 0.9], stagger: 0.08 }, joint: 0.0008, jointColor: '#8a6a48', jointKind: 'groove', jointDepth: 0.2, colors: ['#d4ae7e', '#c8a070', '#dcb88a', '#b88e60', '#c49a6a'], vary: 0.08, bevel: 0.001, ao: 0.05, face: { wood: { late: '#a8784a', ring: 0.0025, contrast: 0.35, fiber: 0.06, figure: 0.1, relief: 0.03 } }, rough: 0.9 }), { tags: ['countertop', 'wood'] });
tile('tile-counter-white', 'Tile Countertop, White 4x4', 0.6096, { type: 'stack', w: 0.1016, h: 0.1016 }, ['#efede8', '#ebe9e4'], { joint: 0.003, jointColor: '#a8a49c', face: { glaze: 1 }, rough: 0.15 }, 0.6);
add('stainless', 'Stainless Steel, Brushed', 'countertop', 1.0, 0.35, { gen: 'metal', p: { base: '#b4b6b8', finish: 'brushed' } }, { metalness: 1, tags: ['stainless', 'metal', 'appliance'] });

// ================================================================== metal
function metal(id: string, name: string, rough: number, metalness: number, p: MetalParams): void {
  add(id, name, 'metal', 1.0, rough, { gen: 'metal', p }, { metalness, tags: ['metal'] });
}
metal('metal-black', 'Powder-Coated Metal, Black', 0.55, 0.3, { base: '#222224', finish: 'powder' });
metal('metal-white', 'Powder-Coated Metal, White', 0.55, 0.2, { base: '#e8e8e6', finish: 'powder' });
metal('metal-bronze', 'Powder-Coated Metal, Bronze', 0.5, 0.5, { base: '#4a3a2e', finish: 'powder' });
metal('metal-stainless', 'Stainless Steel, Brushed', 0.35, 1, { base: '#b4b6b8', finish: 'brushed' });
metal('metal-aluminum', 'Aluminum, Brushed', 0.4, 1, { base: '#c4c6c8', finish: 'brushed' });
metal('metal-galvanized', 'Galvanized Steel', 0.45, 0.9, { base: '#a4a8aa', finish: 'galvanized', patina: { color: '#c8ccca', amount: 0.15 } });
metal('metal-copper', 'Copper', 0.35, 1, { base: '#b8734a', finish: 'brushed', patina: { color: '#8a5038', amount: 0.25 } });
metal('metal-copper-patina', 'Copper, Verdigris Patina', 0.7, 0.4, { base: '#a0603e', finish: 'patina', colors: ['#6aa894', '#4e8c78'], patina: { color: '#7ab8a4', amount: 0.35 } });
metal('corten', 'Corten Weathering Steel', 0.9, 0.2, { base: '#8a4a2a', finish: 'rust', colors: ['#a85a30', '#5e3220', '#7a3e24'] });
metal('metal-iron', 'Wrought Iron, Dark', 0.6, 0.6, { base: '#2e2c2a', finish: 'hammered' });

// ================================================================== paint
function paint(id: string, name: string, base: string, rough = 0.6): void {
  add(id, name, 'paint', 1.0, rough, { gen: 'surface', p: { base, finish: 'paint', mottle: 0.012, mottleSize: 0.4 } }, { tags: ['paint', 'trim'] });
}
paint('paint-white', 'Paint, White', '#efeee9');
paint('paint-cream', 'Paint, Cream', '#ece2c8');
paint('paint-black', 'Paint, Black', '#1e1e1f', 0.5);
paint('paint-charcoal', 'Paint, Charcoal', '#3e4042');
paint('paint-navy', 'Paint, Navy', '#25324a');
paint('paint-sage', 'Paint, Sage Green', '#9aa58c');
paint('paint-barn-red', 'Paint, Barn Red', '#7c2a22');
paint('paint-gray', 'Paint, Gray', '#8e9090');
paint('paint-forest-green', 'Paint, Forest Green', '#2e4634');
paint('paint-taupe', 'Paint, Taupe', '#9a8c7c');
paint('paint-yellow', 'Paint, Soft Yellow', '#e6d48e');
paint('paint-blue', 'Paint, Slate Blue', '#5a7088');

// ================================================================== fabric
function fabric(id: string, name: string, p: FabricParams): void {
  add(id, name, 'fabric', 0.5, 0.95, { gen: 'fabric', p }, { tags: ['fabric', 'cushion'] });
}
fabric('fabric-canvas', 'Outdoor Canvas, Natural', { warp: ['#d8ccb0', '#d0c4a8', '#ddd2b8'], weft: '#cfc3a6', threads: 128, slub: 0.08 });
fabric('fabric-navy', 'Outdoor Fabric, Navy', { warp: ['#22304c', '#263452'], threads: 128 });
fabric('fabric-charcoal', 'Outdoor Fabric, Charcoal', { warp: ['#3e3e40', '#444446'], weft: '#38383a', threads: 128 });
fabric('fabric-red', 'Outdoor Fabric, Red', { warp: ['#9a2a26', '#a2302a'], threads: 128 });
fabric('fabric-sage', 'Outdoor Fabric, Sage', { warp: ['#96a088', '#9ca68e'], threads: 128 });
fabric('fabric-white', 'Outdoor Fabric, White', { warp: ['#ecebe6', '#e8e6e0'], threads: 128 });
fabric('fabric-teal', 'Outdoor Fabric, Teal', { warp: ['#2a6a6e', '#2e7074'], threads: 128 });
fabric('fabric-stripe-navy', 'Outdoor Fabric, Navy & White Stripe', { warp: ['#22304c'], weft: '#e8e6e0', stripes: { colors: ['#22304c', '#ecebe6'], widths: [0.0417, 0.0417] }, threads: 128 });
fabric('fabric-stripe-gray', 'Outdoor Fabric, Gray Cabana Stripe', { warp: ['#7a7c7e'], weft: '#d8d6d0', stripes: { colors: ['#7a7c7e', '#e4e2dc', '#7a7c7e', '#e4e2dc'], widths: [0.05, 0.0125, 0.0125, 0.05] }, threads: 128 });
fabric('fabric-tweed', 'Outdoor Fabric, Gray Tweed', { warp: ['#5a5a5c', '#8a8a8a', '#b4b2ae', '#3e3e40'], weft: '#6e6e70', threads: 128, weave: 'twill', slub: 0.1 });

// ================================================================== glass
add('glass-clear', 'Glass, Clear', 'glass', 1.0, 0.05, { gen: 'glass', p: { base: '#dfe9e8' } }, { transparent: true, opacity: 0.25, normal: false, tags: ['glass'] });
add('glass-frosted', 'Glass, Frosted', 'glass', 1.0, 0.6, { gen: 'glass', p: { base: '#e8eeee', frosted: true } }, { transparent: true, opacity: 0.6, tags: ['glass'] });
add('glass-bronze', 'Glass, Bronze Tint', 'glass', 1.0, 0.05, { gen: 'glass', p: { base: '#9a8a74' } }, { transparent: true, opacity: 0.45, normal: false, tags: ['glass'] });

// ================================================================== misc
gravel('rubber-mulch-brown', 'Rubber Mulch, Brown', 0.6, { colors: [['#5a3a26', 3], ['#4e3220', 2], ['#6a4630', 2]], size: [0.01, 0.025], shape: 'angular', bg: '#1a120c', coverage: 1.6, height: 0.4, aspect: [1.2, 2], vary: 0.06 }, 0.95, 'misc');
gravel('rubber-mulch-multi', 'Rubber Mulch, Playground Mix', 0.6, { colors: [['#a83a2a', 2], ['#2a5aa0', 2], ['#3a8a3a', 2], ['#d8b030', 1]], size: [0.01, 0.025], shape: 'angular', bg: '#1a1a1a', coverage: 1.6, height: 0.4, aspect: [1.2, 2], vary: 0.06 }, 0.95, 'misc');
add('rubber-tile', 'Rubber Safety Tile, Black', 'misc', 1.0, 0.95, U({ layout: { type: 'stack', w: 0.5, h: 0.5 }, joint: 0.003, jointColor: '#0e0e0e', jointKind: 'gap', jointDepth: 6, colors: ['#2e2e2e', '#323232'], vary: 0.02, bevel: 0.006, face: { grain: 0.4, grainColor: 0.15 }, specks: [{ color: '#5a5a5a', density: 20000, size: [0.001, 0.003], alpha: 0.5 }] }), { tags: ['playground'] });
slab('rock-granite', 'Rock, Gray Granite (Boulder)', 'misc', 1.5, 0.85, { base: '#8a8682', colors: ['#96928c', '#7a7672'], cloud: 0.08, crystals: { colors: ['#d4d0c8', '#3a3836', '#a08a7a'], coverage: [0.18, 0.12, 0.06], size: 0.005 }, relief: 6, reliefSize: 0.15, cracks: 0.5, lichen: { color: '#a8ae90', amount: 0.06 } }, { tags: ['rock', 'boulder'] });
slab('rock-sandstone', 'Rock, Sandstone (Boulder)', 'misc', 1.5, 0.92, { base: '#b8966c', colors: ['#c4a478', '#a07e58'], cloud: 0.1, veins: [{ color: '#9a7650', amount: 0.3, width: 0.25, spacing: 0.08, turb: 1, dir: 0 }], relief: 5, reliefSize: 0.12, cracks: 0.3 }, { tags: ['rock', 'boulder'] });
add('bark-generic', 'Tree Bark', 'misc', 1.0, 0.95, { gen: 'bark', p: { plate: '#6e6054', furrow: '#2a221c', colors: ['#7a6a5c', '#665848', '#5e544a'], plateW: 0.035, plateL: 0.12, depth: 6, lichen: { color: '#8a9478', amount: 0.15 } } }, { tags: ['bark', 'tree'] });
add('bark-birch', 'Birch Bark', 'misc', 1.0, 0.8, { gen: 'bark', p: { plate: '#e4e0d6', furrow: '#2e2a26', plateW: 0.03, plateL: 0.1, depth: 1, birch: true } }, { tags: ['bark', 'tree'] });

export const SPECS: readonly MaterialSpec[] = LIST;

const SPEC_BY_ID = new Map<string, MaterialSpec>(LIST.map((s) => [s.def.id, s]));

export function getMaterialSpec(id: string): MaterialSpec | undefined {
  return SPEC_BY_ID.get(id);
}
