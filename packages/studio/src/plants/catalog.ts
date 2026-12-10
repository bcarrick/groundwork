// Plant species database. Species tables live in ./data/*; this module aggregates them and
// exposes lookups, nursery container sizes, and category labels.
import type { ContainerSize, PlantCategory, PlantDef } from './types';
import { SHADE_TREES, ORNAMENTAL_TREES, EVERGREEN_TREES, FRUIT_TREES } from './data/trees';
import { CONIFERS, PALMS } from './data/conifers';
import { SHRUBS, FLOWERING_SHRUBS, HEDGES, ROSES, TOPIARY } from './data/shrubs';
import { PERENNIALS, ANNUALS, GRASSES, GROUNDCOVERS, FERNS } from './data/perennials';
import { SUCCULENTS, CACTI, TROPICALS, VINES, BAMBOO } from './data/arid-tropical';

export const PLANTS: PlantDef[] = [
  ...SHADE_TREES,
  ...ORNAMENTAL_TREES,
  ...EVERGREEN_TREES,
  ...CONIFERS,
  ...PALMS,
  ...FRUIT_TREES,
  ...SHRUBS,
  ...FLOWERING_SHRUBS,
  ...HEDGES,
  ...ROSES,
  ...TOPIARY,
  ...PERENNIALS,
  ...ANNUALS,
  ...GRASSES,
  ...GROUNDCOVERS,
  ...FERNS,
  ...SUCCULENTS,
  ...CACTI,
  ...TROPICALS,
  ...VINES,
  ...BAMBOO,
];

/**
 * Nursery sizes. `scale` is the typical installed size as a fraction of mature size, tuned for the
 * plants usually sold in that size (small containers for perennials and shrubs, boxes for trees).
 */
export const CONTAINER_SIZES: ContainerSize[] = [
  { id: 'plug', label: 'Plug', scale: 0.05 },
  { id: 'flat', label: 'Flat', scale: 0.06 },
  { id: '4in', label: '4" Pot', scale: 0.08 },
  { id: '1gal', label: '1 Gallon', scale: 0.12 },
  { id: '2gal', label: '2 Gallon', scale: 0.15 },
  { id: '3gal', label: '3 Gallon', scale: 0.18 },
  { id: '5gal', label: '5 Gallon', scale: 0.2 },
  { id: '7gal', label: '7 Gallon', scale: 0.23 },
  { id: '15gal', label: '15 Gallon', scale: 0.25 },
  { id: '24box', label: '24" Box', scale: 0.35 },
  { id: '36box', label: '36" Box', scale: 0.5 },
  { id: '48box', label: '48" Box', scale: 0.62 },
  { id: 'bb', label: 'Balled & Burlapped', scale: 0.3 },
];

const PLANT_INDEX = new Map<string, PlantDef>(PLANTS.map((p) => [p.id, p]));

export function getPlantDef(id: string): PlantDef | undefined {
  return PLANT_INDEX.get(id);
}

const CONTAINER_INDEX = new Map<string, ContainerSize>(CONTAINER_SIZES.map((c) => [c.id, c]));

/** Lookup helper for container ids stored in PlantDef.containers. */
export function getContainerSize(id: string): ContainerSize | undefined {
  return CONTAINER_INDEX.get(id);
}

export const PLANT_CATEGORY_LABELS: Record<PlantCategory, string> = {
  'shade-tree': 'Shade Trees',
  'ornamental-tree': 'Ornamental Trees',
  'evergreen-tree': 'Evergreen Trees',
  conifer: 'Conifers',
  palm: 'Palms',
  shrub: 'Shrubs',
  'flowering-shrub': 'Flowering Shrubs',
  hedge: 'Hedges & Screens',
  perennial: 'Perennials',
  annual: 'Annuals',
  grass: 'Ornamental Grasses',
  groundcover: 'Groundcovers',
  succulent: 'Succulents',
  cactus: 'Cacti',
  fern: 'Ferns',
  vine: 'Vines',
  bamboo: 'Bamboo',
  topiary: 'Topiary',
  tropical: 'Tropicals',
  rose: 'Roses',
  'fruit-tree': 'Fruit & Nut Trees',
};
