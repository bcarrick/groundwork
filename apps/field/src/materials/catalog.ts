// Public material catalog. Definitions (and the internal generator parameters) live in ./specs.ts.
import type { MaterialCategory, MaterialDef } from './types';
import { SPECS } from './specs';

export const MATERIALS: MaterialDef[] = SPECS.map((s) => s.def);

const BY_ID = new Map<string, MaterialDef>(MATERIALS.map((m) => [m.id, m]));

export function getMaterialDef(id: string): MaterialDef | undefined {
  return BY_ID.get(id);
}

export const MATERIAL_CATEGORY_LABELS: Record<MaterialCategory, string> = {
  pavers: 'Pavers',
  brick: 'Brick',
  concrete: 'Concrete & Asphalt',
  'natural-stone': 'Natural Stone',
  tile: 'Tile',
  'wood-decking': 'Wood Decking',
  'composite-decking': 'Composite Decking',
  wood: 'Wood & Lumber',
  'wall-stone': 'Wall Stone',
  block: 'Block & CMU',
  stucco: 'Stucco',
  siding: 'Siding',
  roofing: 'Roofing',
  grass: 'Grass & Turf',
  mulch: 'Mulch',
  gravel: 'Gravel & Rock',
  soil: 'Soil',
  sand: 'Sand',
  countertop: 'Countertops',
  metal: 'Metal',
  paint: 'Paint',
  fabric: 'Fabric',
  glass: 'Glass',
  misc: 'Miscellaneous',
};
