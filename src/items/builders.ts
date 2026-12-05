// Entry point for building item geometry. buildItem never throws: unknown ids or builder
// failures return a labeled placeholder box of def.size.
import type * as THREE from 'three';
import type { ItemDef } from './types';
import { type Builder, type ColorFn, Kit, isHex, placeholder } from './build/prims';
import { LOUNGE } from './build/lounge';
import { DINING } from './build/dining';
import { KITCHEN } from './build/kitchen';
import { FIRE } from './build/fire';
import { LIGHTING } from './build/lighting';
import { SHADE } from './build/shade';
import { POTS } from './build/pots';
import { DECOR } from './build/decor';
import { STRUCTURES } from './build/structures';
import { PLAY } from './build/play';
import { UTILITY } from './build/utility';
import { ROCKS } from './build/rocks';
import { VEHICLES } from './build/vehicles';
import { PEOPLE } from './build/people';
import { ANIMALS } from './build/animals';

const REGISTRY: Record<string, Builder> = {
  ...LOUNGE,
  ...DINING,
  ...KITCHEN,
  ...FIRE,
  ...LIGHTING,
  ...SHADE,
  ...POTS,
  ...DECOR,
  ...STRUCTURES,
  ...PLAY,
  ...UTILITY,
  ...ROCKS,
  ...VEHICLES,
  ...PEOPLE,
  ...ANIMALS,
};

/** True when a procedural builder exists for this id. */
export function hasBuilder(id: string): boolean {
  return Object.prototype.hasOwnProperty.call(REGISTRY, id);
}

/**
 * Build the 3D object for an item definition.
 * colors maps color-slot keys to hex strings; missing or invalid keys fall back to slot defaults.
 * Result: meters, +Y up, origin at the bottom center of the footprint, front facing +Z.
 */
export function buildItem(def: ItemDef, colors: Record<string, string>): THREE.Group {
  const builder = def && hasBuilder(def.id) ? REGISTRY[def.id] : undefined;
  if (!builder) return placeholder(def);
  const slots = def.colorSlots ?? [];
  const c: ColorFn = (key) => {
    const v = colors ? colors[key] : undefined;
    if (isHex(v)) return v;
    const slot = slots.find((s) => s.key === key);
    return slot && isHex(slot.default) ? slot.default : '#8a8a8a';
  };
  try {
    const k = new Kit();
    builder(k, c, def);
    const g = k.build(def.id);
    g.userData.itemId = def.id;
    return g;
  } catch (err) {
    console.warn(`[items] builder failed for "${def.id}"`, err);
    return placeholder(def);
  }
}
