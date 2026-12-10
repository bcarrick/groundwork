// Contract for the procedural 3D object library (furniture, kitchens, fire features, lights, decor...).
// Implementations live in ./catalog.ts (definitions) and ./builders*.ts (geometry).

export type ItemCategory =
  | 'lounge'
  | 'dining'
  | 'kitchen'
  | 'fire'
  | 'lighting'
  | 'shade'
  | 'pots'
  | 'decor'
  | 'structures'
  | 'play'
  | 'utility'
  | 'rocks'
  | 'vehicles'
  | 'people'
  | 'animals';

export interface ItemColorSlot {
  /** key used in ItemObj.colors, e.g. 'frame', 'cushion' */
  key: string;
  label: string;
  /** default hex color */
  default: string;
}

export interface ItemLight {
  /**
   * point: omni bulb (lanterns, sconces). spot: aimed beam (uplights, flood, path lights pointing down).
   * glow: emissive only, no real light (tiny accent lights).
   */
  kind: 'point' | 'spot' | 'glow';
  /** Light position in item-local meters (origin = bottom center, +Y up, front faces +Z). */
  pos: [number, number, number];
  /** Aim direction for spot lights (item-local, need not be normalized). Default straight down. */
  dir?: [number, number, number];
  /** Default color hex (warm white is ~#ffd8a8). */
  color: string;
  /** Intensity in candela-like units for three.js physically-correct lights (typical 2..40). */
  intensity: number;
  /** Max range in meters. */
  distance: number;
  /** Spot cone half-angle in radians. */
  angle?: number;
  penumbra?: number;
}

export interface ItemFire {
  /** Fire effect anchor in item-local meters (base of flames). */
  pos: [number, number, number];
  /** Footprint radius of the flame bed (m). */
  radius: number;
  /** Flame height (m). */
  height: number;
}

export interface ItemDef {
  /** Stable kebab-case id, e.g. 'adirondack-chair'. Saved in project files, never rename. */
  id: string;
  name: string;
  category: ItemCategory;
  subcategory?: string;
  /** Bounding size in meters: [width (x), depth (z), height (y)]. Used for 2D footprint + placement. */
  size: [number, number, number];
  colorSlots?: ItemColorSlot[];
  light?: ItemLight;
  fire?: ItemFire;
  /** True for small things that may sit on tables/counters (placement snaps onto other items). */
  small?: boolean;
  tags?: string[];
}
