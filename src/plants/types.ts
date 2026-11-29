// Contract for the procedural plant library.
// Implementations live in ./catalog.ts, ./models.ts, and ./symbols.ts.

export type PlantCategory =
  | 'shade-tree'
  | 'ornamental-tree'
  | 'evergreen-tree'
  | 'conifer'
  | 'palm'
  | 'shrub'
  | 'flowering-shrub'
  | 'hedge'
  | 'perennial'
  | 'annual'
  | 'grass'
  | 'groundcover'
  | 'succulent'
  | 'cactus'
  | 'fern'
  | 'vine'
  | 'bamboo'
  | 'topiary'
  | 'tropical'
  | 'rose'
  | 'fruit-tree';

/** Procedural generator key. Each form is a parametric 3D generator in models.ts. */
export type PlantForm =
  | 'round-tree'
  | 'oval-tree'
  | 'columnar-tree'
  | 'weeping-tree'
  | 'vase-tree'
  | 'spreading-tree'
  | 'multi-stem-tree'
  | 'pyramidal-conifer'
  | 'columnar-conifer'
  | 'pine'
  | 'fan-palm'
  | 'feather-palm'
  | 'mound-shrub'
  | 'upright-shrub'
  | 'boxwood'
  | 'hedge-block'
  | 'grass-clump'
  | 'spiky'
  | 'rosette'
  | 'barrel-cactus'
  | 'columnar-cactus'
  | 'paddle-cactus'
  | 'groundcover-mat'
  | 'flower-mound'
  | 'tall-flower'
  | 'fern'
  | 'bamboo'
  | 'topiary-ball'
  | 'topiary-cone'
  | 'topiary-spiral'
  | 'vine'
  | 'yucca'
  | 'banana';

/** 2D plan symbol style key, drawn by symbols.ts. */
export type PlantSymbol =
  | 'canopy-scallop'
  | 'canopy-branch'
  | 'canopy-circle'
  | 'conifer-star'
  | 'palm-fronds'
  | 'shrub-cloud'
  | 'shrub-dots'
  | 'shrub-star'
  | 'flower-burst'
  | 'grass-tuft'
  | 'succulent-rosette'
  | 'cactus-ribs'
  | 'groundcover-hatch'
  | 'simple-circle'
  | 'cross-circle';

export type Season = 'spring' | 'summer' | 'fall' | 'winter';

export interface PlantDef {
  /** Stable kebab-case id, e.g. 'red-maple'. Saved in project files, never rename. */
  id: string;
  common: string;
  botanical: string;
  category: PlantCategory;
  /** Mature height and spread (canopy diameter) in meters. */
  height: number;
  spread: number;
  /** USDA hardiness zone range, e.g. [4, 9]. */
  zones: [number, number];
  sun: 'full' | 'full-part' | 'part' | 'part-shade' | 'shade';
  water: 'low' | 'medium' | 'high';
  evergreen: boolean;
  /** Main foliage color hex. */
  foliage: string;
  /** Optional secondary foliage color (variegation, new growth, or underside). */
  foliage2?: string;
  /** Flower color hex, if it flowers visibly. */
  flower?: string;
  /** Bloom months 1-12. */
  bloom?: number[];
  /** Fall color hex (deciduous plants). */
  fall?: string;
  form: PlantForm;
  symbol: PlantSymbol;
  /** Container / nursery sizes this plant is commonly sold in (ids from CONTAINER_SIZES). */
  containers: string[];
  /** Optional trunk/bark color hex. */
  bark?: string;
  tags?: string[];
}

export interface ContainerSize {
  id: string; // e.g. '5gal'
  label: string; // e.g. '5 Gallon'
  /** Typical installed size as a fraction of mature size (used for 'as planted' preview). */
  scale: number;
}

export interface BuildPlantOptions {
  /** Variation seed. Same seed => same plant. */
  seed: number;
  season?: Season;
  /** 'low' is used for thumbnails/large counts; 'high' for close-up renders. Default 'high'. */
  quality?: 'low' | 'high';
}

export interface PlantSymbolOptions {
  /** Override symbol style (otherwise def.symbol). */
  style?: PlantSymbol;
  /** 'color' = colored plan rendering, 'bw' = black line-work for construction plans. */
  mode: 'color' | 'bw';
  seed: number;
  rotation?: number;
  selected?: boolean;
}
