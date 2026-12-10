// Compact constructors for catalog entries. Keeps the species tables readable.
import type { PlantCategory, PlantDef, PlantForm, PlantSymbol } from '../types';

/** Default plan symbol for each generator form. Entries can override with `symbol`. */
export const FORM_SYMBOL: Record<PlantForm, PlantSymbol> = {
  'round-tree': 'canopy-scallop',
  'oval-tree': 'canopy-scallop',
  'columnar-tree': 'canopy-circle',
  'weeping-tree': 'canopy-branch',
  'vase-tree': 'canopy-scallop',
  'spreading-tree': 'canopy-scallop',
  'multi-stem-tree': 'canopy-branch',
  'pyramidal-conifer': 'conifer-star',
  'columnar-conifer': 'conifer-star',
  pine: 'conifer-star',
  'fan-palm': 'palm-fronds',
  'feather-palm': 'palm-fronds',
  'mound-shrub': 'shrub-cloud',
  'upright-shrub': 'shrub-cloud',
  boxwood: 'shrub-dots',
  'hedge-block': 'shrub-dots',
  'grass-clump': 'grass-tuft',
  spiky: 'succulent-rosette',
  rosette: 'succulent-rosette',
  'barrel-cactus': 'cactus-ribs',
  'columnar-cactus': 'cactus-ribs',
  'paddle-cactus': 'cactus-ribs',
  'groundcover-mat': 'groundcover-hatch',
  'flower-mound': 'flower-burst',
  'tall-flower': 'flower-burst',
  fern: 'shrub-star',
  bamboo: 'shrub-star',
  'topiary-ball': 'canopy-circle',
  'topiary-cone': 'canopy-circle',
  'topiary-spiral': 'canopy-circle',
  vine: 'canopy-branch',
  yucca: 'succulent-rosette',
  banana: 'palm-fronds',
};

/** Default nursery container sizes by category. Entries can override with `containers`. */
export const CATEGORY_CONTAINERS: Record<PlantCategory, string[]> = {
  'shade-tree': ['15gal', '24box', '36box', 'bb'],
  'ornamental-tree': ['5gal', '15gal', '24box', '36box', 'bb'],
  'evergreen-tree': ['15gal', '24box', '36box', 'bb'],
  conifer: ['5gal', '15gal', '24box', 'bb'],
  palm: ['15gal', '24box', '36box', '48box'],
  shrub: ['1gal', '3gal', '5gal', '7gal'],
  'flowering-shrub': ['1gal', '3gal', '5gal', '7gal'],
  hedge: ['3gal', '5gal', '7gal', '15gal'],
  perennial: ['4in', '1gal', '2gal', '3gal'],
  annual: ['flat', '4in', '1gal'],
  grass: ['1gal', '2gal', '3gal', '5gal'],
  groundcover: ['plug', 'flat', '4in', '1gal'],
  succulent: ['4in', '1gal', '5gal', '15gal'],
  cactus: ['1gal', '5gal', '15gal', '24box'],
  fern: ['4in', '1gal', '3gal'],
  vine: ['1gal', '5gal', '15gal'],
  bamboo: ['5gal', '15gal', '24box'],
  topiary: ['5gal', '7gal', '15gal'],
  tropical: ['3gal', '7gal', '15gal'],
  rose: ['2gal', '3gal', '5gal'],
  'fruit-tree': ['5gal', '15gal', '24box', 'bb'],
};

export type PlantExtra = Partial<
  Pick<PlantDef, 'foliage2' | 'flower' | 'bloom' | 'fall' | 'bark' | 'tags' | 'symbol' | 'containers'>
>;

/**
 * Positional constructor:
 * P(id, common, botanical, category, form, height m, spread m, zones, sun, water, evergreen, foliage, extra)
 */
export function P(
  id: string,
  common: string,
  botanical: string,
  category: PlantCategory,
  form: PlantForm,
  height: number,
  spread: number,
  zones: [number, number],
  sun: PlantDef['sun'],
  water: PlantDef['water'],
  evergreen: boolean,
  foliage: string,
  extra: PlantExtra = {},
): PlantDef {
  const def: PlantDef = {
    id,
    common,
    botanical,
    category,
    height,
    spread,
    zones,
    sun,
    water,
    evergreen,
    foliage,
    form,
    symbol: extra.symbol ?? FORM_SYMBOL[form],
    containers: extra.containers ?? CATEGORY_CONTAINERS[category],
  };
  if (extra.foliage2) def.foliage2 = extra.foliage2;
  if (extra.flower) def.flower = extra.flower;
  if (extra.bloom) def.bloom = extra.bloom;
  if (extra.fall) def.fall = extra.fall;
  if (extra.bark) def.bark = extra.bark;
  if (extra.tags) def.tags = extra.tags;
  return def;
}

/** Inclusive month range with wrap-around, e.g. m(11, 2) => [11, 12, 1, 2]. */
export function m(from: number, to: number): number[] {
  const out: number[] = [];
  let k = from;
  for (let i = 0; i < 12; i++) {
    out.push(k);
    if (k === to) break;
    k = (k % 12) + 1;
  }
  return out;
}
