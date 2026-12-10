// Catalog of procedural outdoor-living objects. Geometry lives in ./builders.ts.
// Sizes are [width x, depth z, height y] in meters and match the built geometry's bounding box.
import type { ItemCategory, ItemColorSlot, ItemDef, ItemFire, ItemLight } from './types';

export const ITEM_CATEGORY_LABELS: Record<ItemCategory, string> = {
  lounge: 'Lounge',
  dining: 'Dining',
  kitchen: 'Outdoor Kitchen',
  fire: 'Fire Features',
  lighting: 'Lighting',
  shade: 'Shade',
  pots: 'Pots & Planters',
  decor: 'Decor',
  structures: 'Structures',
  play: 'Play & Recreation',
  utility: 'Utility',
  rocks: 'Rocks & Logs',
  vehicles: 'Vehicles',
  people: 'People',
  animals: 'Animals',
};

type Size = [number, number, number];

interface Extra {
  sub?: string;
  light?: ItemLight;
  fire?: ItemFire;
  small?: boolean;
  tags?: string[];
}

const s = (key: string, label: string, def: string): ItemColorSlot => ({ key, label, default: def });

function mk(category: ItemCategory) {
  return (id: string, name: string, size: Size, colorSlots: ItemColorSlot[], x: Extra = {}): ItemDef => {
    const d: ItemDef = { id, name, category, size, colorSlots };
    if (x.sub) d.subcategory = x.sub;
    if (x.light) d.light = x.light;
    if (x.fire) d.fire = x.fire;
    if (x.small) d.small = true;
    if (x.tags) d.tags = x.tags;
    return d;
  };
}

const lounge = mk('lounge');
const dining = mk('dining');
const kitchen = mk('kitchen');
const fire = mk('fire');
const lighting = mk('lighting');
const shade = mk('shade');
const pots = mk('pots');
const decor = mk('decor');
const structures = mk('structures');
const play = mk('play');
const utility = mk('utility');
const rocks = mk('rocks');
const vehicles = mk('vehicles');
const people = mk('people');
const animals = mk('animals');

// Shared slot sets
const FRAME_CUSHION = (frame = '#3d3a36', cushion = '#d9d1c1') => [s('frame', 'Frame', frame), s('cushion', 'Cushion', cushion)];

const LOUNGE_ITEMS: ItemDef[] = [
  lounge('adirondack-chair', 'Adirondack Chair', [0.8, 0.95, 0.95], [s('wood', 'Wood', '#b5835a')], { sub: 'Chairs', tags: ['chair', 'wood'] }),
  lounge('lounge-chair', 'Club Lounge Chair', [0.85, 0.85, 0.8], FRAME_CUSHION(), { sub: 'Chairs', tags: ['chair', 'deep seating'] }),
  lounge('chaise-lounge', 'Chaise Lounge', [0.7, 1.98, 0.85], FRAME_CUSHION('#4a4642', '#e2dccf'), { sub: 'Chairs', tags: ['pool', 'recliner'] }),
  lounge('outdoor-sofa', 'Outdoor Sofa (3-Seat)', [2.1, 0.9, 0.8], FRAME_CUSHION(), { sub: 'Sofas', tags: ['couch', 'deep seating'] }),
  lounge('loveseat', 'Loveseat', [1.5, 0.9, 0.8], FRAME_CUSHION(), { sub: 'Sofas', tags: ['couch'] }),
  lounge('sectional-sofa', 'L-Shaped Sectional', [2.8, 2.2, 0.8], FRAME_CUSHION(), { sub: 'Sofas', tags: ['couch', 'sectional'] }),
  lounge('ottoman', 'Ottoman', [0.7, 0.7, 0.42], FRAME_CUSHION(), { sub: 'Sofas', tags: ['footrest'] }),
  lounge('coffee-table', 'Coffee Table', [1.2, 0.65, 0.42], [s('top', 'Top', '#8b6a4a'), s('frame', 'Frame', '#2e2e2e')], { sub: 'Tables' }),
  lounge('coffee-table-round', 'Round Coffee Table', [0.9, 0.9, 0.42], [s('top', 'Top', '#8b6a4a'), s('frame', 'Frame', '#2e2e2e')], { sub: 'Tables' }),
  lounge('side-table', 'Side Table', [0.5, 0.5, 0.55], [s('top', 'Top', '#8b6a4a'), s('frame', 'Frame', '#2e2e2e')], { sub: 'Tables', tags: ['end table'] }),
  lounge('garden-stool', 'Ceramic Garden Stool', [0.35, 0.35, 0.45], [s('glaze', 'Glaze', '#2f6f8f')], { sub: 'Tables', tags: ['drum', 'accent'] }),
  lounge('rocking-chair', 'Rocking Chair', [0.64, 0.92, 1.1], [s('wood', 'Wood', '#efece5')], { sub: 'Chairs', tags: ['porch', 'rocker'] }),
  lounge('porch-swing', 'Porch Swing with A-Frame', [2.4, 1.6, 2.12], [s('wood', 'Swing', '#b08560'), s('frame', 'Frame', '#8a6a4a')], { sub: 'Swings' }),
  lounge('hammock', 'Hammock with Stand', [3.97, 1.14, 1.15], [s('frame', 'Stand', '#2f3a2f'), s('fabric', 'Fabric', '#d9c9a3')], { sub: 'Swings' }),
  lounge('daybed', 'Canopy Daybed', [2.05, 1.55, 2.1], [s('frame', 'Frame', '#5a4636'), s('cushion', 'Cushion', '#e8e2d6'), s('canopy', 'Canopy', '#efe9dd')], { sub: 'Sofas' }),
  lounge('egg-chair', 'Hanging Egg Chair', [0.86, 1.01, 1.97], [s('frame', 'Wicker', '#5b4636'), s('cushion', 'Cushion', '#e3ddd0')], { sub: 'Swings', tags: ['wicker', 'pod'] }),
  lounge('garden-bench', 'Garden Bench', [1.5, 0.66, 0.85], [s('wood', 'Slats', '#8b6a4a'), s('frame', 'Frame', '#262626')], { sub: 'Benches', tags: ['park bench'] }),
  lounge('bench-backless', 'Backless Bench', [1.5, 0.4, 0.45], [s('wood', 'Wood', '#9c7550')], { sub: 'Benches' }),
  lounge('bench-stone', 'Stone Bench', [1.5, 0.45, 0.45], [s('stone', 'Stone', '#a8a39a')], { sub: 'Benches' }),
  lounge('glider', 'Glider Bench', [1.3, 0.85, 0.95], [s('frame', 'Frame', '#2f5d50'), s('cushion', 'Cushion', '#e6dfd0')], { sub: 'Swings', tags: ['loveseat'] }),
  lounge('sling-chair', 'Sling Chair', [0.59, 0.71, 0.94], [s('frame', 'Frame', '#3a3a3a'), s('sling', 'Sling', '#4b6b8a')], { sub: 'Chairs' }),
  lounge('bean-bag', 'Outdoor Bean Bag', [0.9, 1.0, 0.75], [s('fabric', 'Fabric', '#c7643c')], { sub: 'Chairs' }),
];

const TOP_FRAME = (top = '#8b6a4a', frame = '#2e2e2e') => [s('top', 'Top', top), s('frame', 'Frame', frame)];
const SEAT_SET = () => [s('top', 'Table Top', '#8b6a4a'), s('frame', 'Frame', '#2e2e2e'), s('seat', 'Seat', '#cfc6b4')];

const DINING_ITEMS: ItemDef[] = [
  dining('dining-table-round', 'Round Dining Table (4)', [1.2, 1.2, 0.75], TOP_FRAME(), { sub: 'Tables' }),
  dining('dining-table-6', 'Dining Table (6)', [1.8, 0.95, 0.75], TOP_FRAME(), { sub: 'Tables' }),
  dining('dining-table-8', 'Long Dining Table (8)', [2.4, 1.0, 0.75], TOP_FRAME(), { sub: 'Tables' }),
  dining('farmhouse-table', 'Farmhouse Trestle Table', [2.2, 0.95, 0.76], [s('wood', 'Wood', '#9b7a55')], { sub: 'Tables' }),
  dining('dining-chair', 'Dining Chair', [0.55, 0.6, 0.9], [s('frame', 'Frame', '#2e2e2e'), s('seat', 'Seat', '#cfc6b4')], { sub: 'Chairs' }),
  dining('dining-armchair', 'Dining Armchair', [0.62, 0.62, 0.9], [s('frame', 'Frame', '#2e2e2e'), s('seat', 'Seat', '#cfc6b4')], { sub: 'Chairs' }),
  dining('bar-table', 'Bar Table', [0.8, 0.8, 1.05], TOP_FRAME(), { sub: 'Bar' }),
  dining('bar-stool', 'Bar Stool', [0.45, 0.5, 1.05], [s('frame', 'Frame', '#2e2e2e'), s('seat', 'Seat', '#cfc6b4')], { sub: 'Bar' }),
  dining('picnic-table', 'Picnic Table', [1.8, 1.5, 0.75], [s('wood', 'Wood', '#a47c52')], { sub: 'Tables' }),
  dining('bistro-set', 'Bistro Set', [1.45, 0.62, 0.88], [s('frame', 'Chairs', '#2d4a3e'), s('top', 'Table', '#2d4a3e')], { sub: 'Sets' }),
  dining('dining-set-4', 'Round Dining Set (4 Chairs)', [2.1, 2.1, 0.9], SEAT_SET(), { sub: 'Sets' }),
  dining('dining-set-6', 'Dining Set (6 Chairs)', [2.8, 1.9, 0.9], SEAT_SET(), { sub: 'Sets' }),
  dining('dining-bench', 'Dining Bench', [1.6, 0.38, 0.45], [s('wood', 'Wood', '#9c7550')], { sub: 'Chairs' }),
];

const SS = '#c4c8cb';
const BODY = () => [s('body', 'Finish', SS)];
const COUNTER = () => [s('base', 'Veneer', '#a89c8c'), s('top', 'Countertop', '#6b6660')];

const KITCHEN_ITEMS: ItemDef[] = [
  kitchen('grill-built-in', 'Built-In Grill', [0.8, 0.6, 0.55], BODY(), { sub: 'Counter-Top', small: true, tags: ['bbq', 'counter'] }),
  kitchen('side-burner', 'Side Burner', [0.35, 0.55, 0.35], BODY(), { sub: 'Counter-Top', small: true }),
  kitchen('kitchen-sink', 'Bar Sink with Faucet', [0.6, 0.5, 0.35], BODY(), { sub: 'Counter-Top', small: true }),
  kitchen('pizza-oven', 'Pizza Oven (Dome)', [0.95, 0.95, 1.0], [s('shell', 'Dome', '#c49a72'), s('base', 'Hearth', '#8f8a82')], { sub: 'Counter-Top', small: true }),
  kitchen('griddle-built-in', 'Built-In Griddle', [0.75, 0.6, 0.2], BODY(), { sub: 'Counter-Top', small: true }),
  kitchen('grill-freestanding', 'Gas Grill (Freestanding)', [1.45, 0.62, 1.21], [s('lid', 'Lid', SS), s('cart', 'Cart', '#2b2d30')], { sub: 'Grills', tags: ['bbq'] }),
  kitchen('kamado-grill', 'Kamado Grill', [1.3, 0.66, 1.18], [s('body', 'Ceramic', '#2f5b33'), s('shelves', 'Shelves', '#a57a4f')], { sub: 'Grills', tags: ['egg', 'bbq'] }),
  kitchen('smoker', 'Offset Smoker', [1.37, 0.52, 1.54], [s('body', 'Body', '#262626')], { sub: 'Grills', tags: ['bbq'] }),
  kitchen('griddle', 'Griddle Station', [1.5, 0.6, 0.95], [s('body', 'Body', '#2b2d30')], { sub: 'Grills' }),
  kitchen('outdoor-fridge', 'Outdoor Refrigerator', [0.6, 0.6, 0.85], BODY(), { sub: 'Appliances', tags: ['under-counter'] }),
  kitchen('beverage-center', 'Beverage Center (Glass Door)', [0.6, 0.6, 0.85], BODY(), { sub: 'Appliances', tags: ['wine', 'under-counter'] }),
  kitchen('ice-maker', 'Ice Maker', [0.4, 0.6, 0.85], BODY(), { sub: 'Appliances', tags: ['under-counter'] }),
  kitchen('kegerator', 'Kegerator', [0.6, 0.6, 1.35], BODY(), { sub: 'Appliances', tags: ['beer', 'under-counter'] }),
  kitchen('access-door-single', 'Access Door (Single)', [0.45, 0.6, 0.85], BODY(), { sub: 'Storage' }),
  kitchen('access-door-double', 'Access Doors (Double)', [0.8, 0.6, 0.85], BODY(), { sub: 'Storage' }),
  kitchen('drawer-stack', 'Drawer Stack (3)', [0.45, 0.6, 0.85], BODY(), { sub: 'Storage' }),
  kitchen('trash-pullout', 'Trash Pull-Out', [0.45, 0.6, 0.85], BODY(), { sub: 'Storage' }),
  kitchen('warming-drawer', 'Warming Drawer', [0.75, 0.6, 0.85], BODY(), { sub: 'Appliances' }),
  kitchen('kitchen-cart', 'Prep Cart', [1.0, 0.55, 0.92], BODY(), { sub: 'Carts' }),
  kitchen('bar-cart', 'Bar Cart', [0.85, 0.45, 0.85], [s('frame', 'Frame', '#b8964a'), s('trays', 'Trays', '#7a5a3c')], { sub: 'Carts' }),
  kitchen('counter-straight', 'Kitchen Counter (1.5 m)', [1.5, 0.75, 0.9], COUNTER(), { sub: 'Counters' }),
  kitchen('counter-l', 'L-Shaped Kitchen Counter', [2.4, 1.8, 0.9], COUNTER(), { sub: 'Counters' }),
  kitchen('bar-counter', 'Two-Level Bar Counter', [2.0, 0.95, 1.07], COUNTER(), { sub: 'Counters' }),
];

const STONE_CAP = () => [s('stone', 'Stone', '#9a8f84'), s('cap', 'Cap', '#b8b0a4')];
const fireAt = (pos: [number, number, number], radius: number, height: number): ItemFire => ({ pos, radius, height });

const FIRE_ITEMS: ItemDef[] = [
  fire('fire-pit-round', 'Round Fire Pit (Block)', [1.2, 1.2, 0.45], STONE_CAP(), { sub: 'Fire Pits', fire: fireAt([0, 0.22, 0], 0.32, 0.6), tags: ['wood burning'] }),
  fire('fire-pit-square', 'Square Fire Pit', [1.1, 1.1, 0.45], STONE_CAP(), { sub: 'Fire Pits', fire: fireAt([0, 0.22, 0], 0.28, 0.55) }),
  fire('fire-bowl', 'Fire Bowl', [0.9, 0.9, 0.5], [s('body', 'Concrete', '#b9b4ab')], { sub: 'Fire Pits', fire: fireAt([0, 0.455, 0], 0.26, 0.45), tags: ['gas'] }),
  fire('fire-table', 'Fire Table (Gas, Glass)', [1.4, 0.85, 0.77], [s('body', 'Base', '#8a8178'), s('top', 'Top', '#5f5953')], { sub: 'Fire Tables', fire: fireAt([0, 0.61, 0], 0.22, 0.35), tags: ['gas'] }),
  fire('fire-table-round', 'Round Fire Table', [1.1, 1.1, 0.62], [s('body', 'Base', '#8a8178'), s('top', 'Top', '#5f5953')], { sub: 'Fire Tables', fire: fireAt([0, 0.61, 0], 0.2, 0.35), tags: ['gas'] }),
  fire('fireplace-outdoor', 'Outdoor Fireplace', [1.8, 0.9, 3.6], [s('stone', 'Stone', '#a39484'), s('cap', 'Hearth & Cap', '#c9c0b2')], { sub: 'Fireplaces', fire: fireAt([0, 0.6, 0.1], 0.3, 0.55), tags: ['chimney', 'masonry'] }),
  fire('fireplace-corner', 'Corner Fireplace', [1.6, 1.1, 3.3], [s('stone', 'Stone', '#a39484'), s('cap', 'Hearth & Cap', '#c9c0b2')], { sub: 'Fireplaces', fire: fireAt([0, 0.56, 0.24], 0.25, 0.5), tags: ['chimney', 'masonry'] }),
  fire('chiminea', 'Chiminea', [0.6, 0.6, 1.3], [s('body', 'Clay', '#a0522d'), s('stand', 'Stand', '#2a2a2a')], { sub: 'Fire Pits', fire: fireAt([0, 0.32, 0.17], 0.11, 0.25) }),
  fire('tiki-torch', 'Tiki Torch', [0.13, 0.13, 1.6], [s('bamboo', 'Bamboo', '#b89a5e')], { sub: 'Torches', fire: fireAt([0, 1.6, 0], 0.035, 0.18) }),
  fire('patio-heater', 'Propane Patio Heater', [0.85, 0.85, 2.25], [s('body', 'Finish', '#9da2a6')], { sub: 'Heaters', light: { kind: 'point', pos: [0, 1.82, 0], color: '#ff9a50', intensity: 8, distance: 6 } }),
  fire('fire-pit-ring', 'Steel Fire Ring', [0.95, 0.95, 0.32], [s('metal', 'Steel', '#6e4127')], { sub: 'Fire Pits', fire: fireAt([0, 0.08, 0], 0.3, 0.55) }),
  fire('fire-pit-steel-bowl', 'Steel Fire Pit Bowl', [0.9, 0.9, 0.614], [s('metal', 'Steel', '#2b2b2b')], { sub: 'Fire Pits', fire: fireAt([0, 0.48, 0], 0.25, 0.45) }),
  fire('log-fire', 'Campfire Ring', [1.0, 1.0, 0.4], [s('stone', 'Stones', '#8d877e')], { sub: 'Fire Pits', fire: fireAt([0, 0.05, 0], 0.25, 0.6), tags: ['logs'] }),
  fire('linear-burner', 'Linear Gas Burner', [1.2, 0.25, 0.12], BODY(), { sub: 'Burners', fire: fireAt([0, 0.1, 0], 0.25, 0.3) }),
  fire('fire-column', 'Fire Column', [0.45, 0.45, 1.1], [s('body', 'Concrete', '#9a948c')], { sub: 'Fire Tables', fire: fireAt([0, 1.1, 0], 0.12, 0.35) }),
];

const WARM = '#ffd8a8';
const FIN = (d = '#3b3027') => [s('finish', 'Finish', d)];
const spot = (pos: [number, number, number], dir: [number, number, number], intensity: number, distance: number, angle: number, penumbra = 0.5): ItemLight => ({ kind: 'spot', pos, dir, color: WARM, intensity, distance, angle, penumbra });
const point = (pos: [number, number, number], intensity: number, distance: number): ItemLight => ({ kind: 'point', pos, color: WARM, intensity, distance });
const DOWN: [number, number, number] = [0, -1, 0];

const LIGHTING_ITEMS: ItemDef[] = [
  lighting('path-light', 'Path Light (Mushroom)', [0.22, 0.22, 0.55], FIN(), { sub: 'Path Lights', light: spot([0, 0.47, 0], DOWN, 4, 3, 1.1, 0.6) }),
  lighting('path-light-lantern', 'Path Light (Lantern)', [0.143, 0.143, 0.61], FIN('#1f1f1f'), { sub: 'Path Lights', light: spot([0, 0.465, 0], DOWN, 4, 3, 1.2, 0.6) }),
  lighting('path-light-modern', 'Path Light (Modern Bar)', [0.08, 0.08, 0.6], FIN('#2a2a2a'), { sub: 'Path Lights', light: spot([0, 0.525, 0.034], [0, -1, 0.6], 3, 3, 1.0, 0.6) }),
  lighting('path-light-tier', 'Path Light (Tiered)', [0.2, 0.2, 0.55], FIN(), { sub: 'Path Lights', light: spot([0, 0.43, 0], DOWN, 4, 3, 1.15, 0.6) }),
  lighting('spot-light', 'Uplight (Bullet Spot)', [0.075, 0.146, 0.24], FIN(), { sub: 'Uplights', light: spot([0, 0.184, 0.028], [0, 0.91, 0.41], 25, 8, 0.35) }),
  lighting('accent-light', 'Mini Accent Light', [0.041, 0.09, 0.13], FIN(), { sub: 'Uplights', light: spot([0, 0.0985, 0.02], [0, 0.88, 0.48], 6, 4, 0.5) }),
  lighting('well-light', 'In-Ground Well Light', [0.16, 0.16, 0.027], FIN('#4a4a4a'), { sub: 'Uplights', light: spot([0, 0.02, 0], [0, 1, 0], 20, 8, 0.4) }),
  lighting('flood-light', 'Flood Light (Stake)', [0.2, 0.13, 0.248], FIN('#1f1f1f'), { sub: 'Flood Lights', light: spot([0, 0.203, 0.028], [0, 0.64, 0.77], 30, 10, 0.8, 0.4) }),
  lighting('flood-light-wall', 'Security Flood Light', [0.285, 0.187, 0.138], FIN('#e8e8e4'), { sub: 'Flood Lights', light: spot([0, 0.05, 0.05], [0, -0.6, 1], 30, 10, 0.9, 0.4), tags: ['wall-mount'] }),
  lighting('wall-sconce', 'Wall Lantern', [0.2, 0.24, 0.355], FIN('#1f1f1f'), { sub: 'Wall Lights', light: point([0, 0.14, 0.015], 6, 6), tags: ['wall-mount'] }),
  lighting('wall-light-updown', 'Up/Down Wall Light', [0.09, 0.15, 0.26], FIN('#2a2a2a'), { sub: 'Wall Lights', light: point([0, 0.13, 0.03], 5, 5), tags: ['wall-mount'] }),
  lighting('wall-cap-light', 'Hardscape Wall-Cap Light', [0.18, 0.08, 0.038], FIN('#3b3027'), { sub: 'Wall Lights', light: spot([0, 0.004, 0.022], [0, -1, 0.15], 3, 2.5, 1.1, 0.6), tags: ['under-cap'] }),
  lighting('post-lantern', 'Post Lantern (2.2 m Post)', [0.31, 0.31, 2.7], FIN('#1f1f1f'), { sub: 'Post Lights', light: point([0, 2.38, 0], 10, 8), tags: ['lamp post'] }),
  lighting('lamp-post-double', 'Double Lamp Post', [0.91, 0.26, 2.43], FIN('#1f1f1f'), { sub: 'Post Lights', light: point([0, 2.02, 0], 12, 9), tags: ['lamp post'] }),
  lighting('bollard-light', 'Bollard Light', [0.16, 0.16, 0.8], FIN('#2a2a2a'), { sub: 'Post Lights', light: point([0, 0.7, 0], 4, 4) }),
  lighting('step-light', 'Step / Deck Light', [0.12, 0.04, 0.07], FIN('#3b3027'), { sub: 'Deck Lights', light: spot([0, 0.023, 0.022], [0, -0.8, 1], 2, 2.5, 0.9, 0.6), small: true, tags: ['wall-mount', 'riser'] }),
  lighting('pendant-lantern', 'Hanging Pendant Lantern', [0.24, 0.28, 0.9], FIN('#1f1f1f'), { sub: 'Hanging', light: point([0, 0.19, 0], 6, 5), tags: ['hanging', 'pergola'] }),
  lighting('shepherd-hook-lantern', 'Shepherd Hook Lantern', [0.427, 0.17, 1.49], FIN('#1f1f1f'), { sub: 'Hanging', light: point([0.135, 1.095, 0], 3, 4) }),
  lighting('string-light-pole', 'String Light Pole', [1.3, 0.2, 3.0], FIN('#1f1f1f'), { sub: 'String Lights', light: point([0, 2.68, 0], 3, 5), tags: ['festoon', 'bistro lights'] }),
  lighting('post-cap-light', 'Deck Post Cap Light', [0.16, 0.16, 0.13], FIN('#3b3027'), { sub: 'Deck Lights', light: point([0, 0.055, 0], 2, 3), small: true }),
  lighting('solar-stake-light', 'Solar Stake Light', [0.092, 0.092, 0.395], FIN('#2a2a2a'), { sub: 'Path Lights', light: { kind: 'glow', pos: [0, 0.342, 0], color: '#fff1d6', intensity: 1, distance: 1.5 } }),
];

const CAN = (canopy = '#d9cfbd', pole = '#3b3027') => [s('canopy', 'Canopy', canopy), s('pole', 'Pole', pole)];
const SHADE_ITEMS: ItemDef[] = [
  shade('umbrella-market', 'Market Umbrella', [2.75, 2.75, 2.5], CAN(), { sub: 'Umbrellas' }),
  shade('umbrella-square', 'Square Market Umbrella', [2.7, 2.7, 2.5], CAN('#7d8f74'), { sub: 'Umbrellas' }),
  shade('umbrella-cantilever', 'Cantilever Umbrella', [3.65, 3.0, 2.75], CAN('#c9bfae', '#2b2b2b'), { sub: 'Umbrellas', tags: ['offset'] }),
  shade('sail-shade', 'Shade Sail (Triangle)', [4.5, 4.25, 3.02], [s('fabric', 'Fabric', '#e3dccb'), s('posts', 'Posts', '#3a3a3a')], { sub: 'Sails' }),
  shade('sail-shade-square', 'Shade Sail (Square)', [4.52, 4.52, 3.0], [s('fabric', 'Fabric', '#e3dccb'), s('posts', 'Posts', '#3a3a3a')], { sub: 'Sails' }),
  shade('arbor-arch', 'Garden Arch Arbor', [1.5, 0.6, 2.3], [s('frame', 'Frame', '#f1efe9')], { sub: 'Arbors' }),
  shade('arbor-flat', 'Flat-Top Arbor', [1.6, 0.9, 2.3], [s('frame', 'Wood', '#9a7a58')], { sub: 'Arbors' }),
  shade('cabana', 'Cabana', [2.5, 2.5, 2.6], [s('frame', 'Frame', '#f2f0ea'), s('fabric', 'Fabric', '#e9e1d0')], { sub: 'Pavilions' }),
  shade('gazebo-octagon', 'Octagonal Gazebo', [3.7, 3.7, 3.6], [s('frame', 'Frame', '#8a6a4a'), s('roof', 'Roof', '#4a4a4a')], { sub: 'Pavilions' }),
  shade('gazebo-square', 'Square Hardtop Gazebo', [3.6, 3.6, 3.0], [s('frame', 'Frame', '#3a342e'), s('roof', 'Roof', '#2f3133'), s('curtain', 'Curtains', '#d9d2c3')], { sub: 'Pavilions' }),
  shade('awning-retractable', 'Retractable Awning', [3.6, 2.5, 0.72], [s('fabric', 'Fabric', '#2f5f8a'), s('stripe', 'Stripe', '#f1ede4'), s('frame', 'Frame', '#e8e8e4')], { sub: 'Awnings', tags: ['wall-mount'] }),
];

const TERRA = () => [s('pot', 'Pot', '#b5653d')];
const POT_ITEMS: ItemDef[] = [
  pots('pot-round-small', 'Round Pot (Small)', [0.35, 0.35, 0.3], TERRA(), { sub: 'Round', small: true, tags: ['terracotta'] }),
  pots('pot-round-medium', 'Round Pot (Medium)', [0.55, 0.55, 0.48], TERRA(), { sub: 'Round', tags: ['terracotta'] }),
  pots('pot-round-large', 'Round Pot (Large)', [0.8, 0.8, 0.65], TERRA(), { sub: 'Round', tags: ['terracotta'] }),
  pots('pot-glazed', 'Glazed Ceramic Pot', [0.6, 0.6, 0.55], [s('glaze', 'Glaze', '#2c5f8a')], { sub: 'Round' }),
  pots('planter-bowl', 'Low Bowl Planter', [0.9, 0.9, 0.35], [s('pot', 'Concrete', '#a9a49b')], { sub: 'Round' }),
  pots('planter-cylinder-tall', 'Tall Cylinder Planter', [0.45, 0.45, 0.9], [s('pot', 'Finish', '#3c3f42')], { sub: 'Modern' }),
  pots('planter-tall-square', 'Tall Square Planter', [0.45, 0.45, 0.9], [s('pot', 'Finish', '#3c3f42')], { sub: 'Modern' }),
  pots('planter-cube', 'Cube Planter', [0.6, 0.6, 0.6], [s('pot', 'Finish', '#4a4d50')], { sub: 'Modern' }),
  pots('barrel-planter', 'Half Barrel Planter', [0.65, 0.65, 0.45], [s('wood', 'Wood', '#8a6240')], { sub: 'Rustic' }),
  pots('window-box', 'Window Box', [0.9, 0.25, 0.22], [s('pot', 'Finish', '#e8e4dc')], { sub: 'Boxes', tags: ['wall-mount'] }),
  pots('trough-planter', 'Trough Planter', [1.2, 0.45, 0.45], [s('pot', 'Concrete', '#a9a49b')], { sub: 'Boxes' }),
  pots('planter-elevated', 'Elevated Planter Box', [1.2, 0.6, 0.8], [s('wood', 'Wood', '#a47c52')], { sub: 'Boxes' }),
  pots('urn-pedestal', 'Urn on Pedestal', [0.6, 0.6, 1.3], [s('stone', 'Cast Stone', '#c8c0b0')], { sub: 'Classic' }),
  pots('hanging-basket', 'Hanging Basket', [0.4, 0.4, 0.75], [s('liner', 'Liner', '#7a5a3a')], { sub: 'Hanging', tags: ['hanging'] }),
  pots('pot-trio', 'Pot Grouping (3)', [0.87, 0.62, 0.45], TERRA(), { sub: 'Round' }),
];

const DECOR_ITEMS: ItemDef[] = [
  decor('birdbath', 'Birdbath', [0.6, 0.6, 0.7], [s('stone', 'Stone', '#bdb5a6')], { sub: 'Garden' }),
  decor('statue-abstract', 'Abstract Sculpture', [0.4, 0.424, 1.492], [s('stone', 'Sculpture', '#d8d2c6'), s('plinth', 'Plinth', '#6f6a64')], { sub: 'Sculpture' }),
  decor('sculpture-ring', 'Ring Sculpture', [1.1, 0.35, 1.17], [s('metal', 'Metal', '#c9ccce'), s('base', 'Base', '#5f5a55')], { sub: 'Sculpture' }),
  decor('sundial', 'Sundial', [0.4, 0.4, 0.95], [s('stone', 'Pedestal', '#bdb5a6'), s('dial', 'Dial', '#8c6a3c')], { sub: 'Garden' }),
  decor('obelisk', 'Garden Obelisk', [0.45, 0.45, 1.8], [s('frame', 'Frame', '#2b2b2b')], { sub: 'Garden', tags: ['trellis'] }),
  decor('armillary', 'Armillary Sphere', [0.584, 0.56, 1.292], [s('stone', 'Pedestal', '#bdb5a6'), s('metal', 'Rings', '#5f7f6e')], { sub: 'Garden' }),
  decor('gazing-ball', 'Gazing Ball on Stand', [0.3, 0.3, 0.85], [s('ball', 'Ball', '#5a7fb5'), s('stand', 'Stand', '#bdb5a6')], { sub: 'Garden' }),
  decor('wind-chime', 'Wind Chime on Hook', [0.42, 0.12, 1.6], [s('chime', 'Chimes', '#c9ccce'), s('wood', 'Wood', '#8a6240')], { sub: 'Garden' }),
  decor('garden-gnome', 'Garden Gnome', [0.166, 0.178, 0.406], [s('hat', 'Hat', '#c0392b'), s('coat', 'Coat', '#2f5f8a')], { sub: 'Garden', small: true }),
  decor('flag-pole', 'Flagpole', [1.59, 0.1, 6.0], [s('flag', 'Flag', '#2f5f8a'), s('pole', 'Pole', '#d8dadc')], { sub: 'Garden' }),
  decor('decor-panel', 'Decorative Metal Screen', [0.9, 0.3, 1.77], [s('metal', 'Metal', '#8b4a2b')], { sub: 'Screens', tags: ['laser cut', 'cor-ten'] }),
  decor('lattice-screen', 'Lattice Screen', [1.2, 0.4, 1.8], [s('wood', 'Wood', '#9a7a58')], { sub: 'Screens' }),
  decor('outdoor-rug', 'Outdoor Rug', [2.4, 1.8, 0.012], [s('field', 'Field', '#c9bfa8'), s('border', 'Border', '#3f5f6f')], { sub: 'Textiles' }),
  decor('throw-pillows', 'Throw Pillow Set', [0.97, 0.21, 0.433], [s('pillow', 'Pillows', '#d9cfbd'), s('accent', 'Accent', '#c7643c')], { sub: 'Textiles', small: true }),
  decor('floor-lantern', 'Floor Lantern (Candle)', [0.3, 0.3, 0.62], [s('finish', 'Finish', '#2b2b2b')], { sub: 'Lanterns', light: { kind: 'point', pos: [0, 0.12, 0], color: '#ffb46b', intensity: 1.5, distance: 2.5 } }),
  decor('house-number-sign', 'House Number Plaque', [0.45, 0.04, 0.2], [s('plaque', 'Plaque', '#2b2b2b'), s('digits', 'Numbers', '#c9a54a')], { sub: 'Signs', small: true, tags: ['wall-mount'] }),
  decor('mailbox', 'Mailbox (Post)', [0.195, 0.525, 1.287], [s('box', 'Mailbox', '#2b2b2b'), s('post', 'Post', '#f1efe9')], { sub: 'Signs' }),
  decor('bird-feeder', 'Bird Feeder (Pole)', [0.35, 0.35, 1.8], [s('feeder', 'Feeder', '#a47c52'), s('roof', 'Roof', '#5b4636')], { sub: 'Garden' }),
  decor('birdhouse', 'Birdhouse on Post', [0.212, 0.235, 1.757], [s('house', 'House', '#e8e4dc'), s('roof', 'Roof', '#7a3b2e')], { sub: 'Garden' }),
  decor('wheelbarrow', 'Wheelbarrow', [0.6, 1.42, 0.607], [s('tray', 'Tray', '#2e6b3a'), s('handles', 'Handles', '#a47c52')], { sub: 'Garden' }),
  decor('stone-sphere', 'Garden Sphere', [0.5, 0.5, 0.5], [s('stone', 'Stone', '#a8a39a')], { sub: 'Sculpture' }),
];

const HOUSE = (walls: string, roof: string, trim = '#f2efe8') => [s('walls', 'Walls', walls), s('roof', 'Roof', roof), s('trim', 'Trim', trim)];
const WOOD = (d = '#a47c52') => [s('wood', 'Wood', d)];
const STRUCTURE_ITEMS: ItemDef[] = [
  structures('shed-garden', 'Garden Shed', [2.7, 2.65, 2.65], [...HOUSE('#8b2e24', '#4b4b4b'), s('door', 'Doors', '#7a2820')], { sub: 'Buildings' }),
  structures('greenhouse', 'Greenhouse', [1.9, 2.5, 2.48], [s('frame', 'Frame', '#3c4a3a')], { sub: 'Buildings' }),
  structures('playhouse', 'Playhouse', [1.62, 1.42, 1.85], HOUSE('#e8d9a8', '#5a6e8a'), { sub: 'Buildings', tags: ['kids'] }),
  structures('chicken-coop', 'Chicken Coop with Run', [2.52, 1.16, 1.765], [s('wood', 'Walls', '#b5835a'), s('roof', 'Roof', '#4b4b4b'), s('trim', 'Trim', '#f2efe8')], { sub: 'Animals' }),
  structures('dog-house', 'Dog House', [0.85, 1.05, 0.9], [s('walls', 'Walls', '#b5835a'), s('roof', 'Roof', '#7a3b2e')], { sub: 'Animals' }),
  structures('raised-bed', 'Raised Garden Bed (4x8 ft)', [2.44, 1.22, 0.3], WOOD(), { sub: 'Garden' }),
  structures('compost-bin', 'Compost Bin', [0.9, 0.9, 0.9], WOOD(), { sub: 'Garden' }),
  structures('arbor-bench', 'Arbor with Bench', [1.7, 0.9, 2.3], WOOD('#9a7a58'), { sub: 'Garden' }),
  structures('trellis', 'Trellis Panel', [1.2, 0.1, 1.9], WOOD('#9a7a58'), { sub: 'Screens' }),
  structures('privacy-screen', 'Privacy Screen Panel', [1.8, 0.12, 1.8], WOOD('#8a6a4a'), { sub: 'Screens' }),
  structures('outdoor-shower', 'Outdoor Shower', [1.0, 1.0, 2.3], [s('wood', 'Deck', '#a47c52'), s('metal', 'Fixture', '#c4c8cb')], { sub: 'Garden' }),
  structures('potting-bench', 'Potting Bench', [1.2, 0.6, 1.4], WOOD(), { sub: 'Garden' }),
  structures('firewood-rack', 'Firewood Rack', [1.2, 0.38, 1.2], [s('frame', 'Frame', '#2b2b2b'), s('wood', 'Logs', '#8a6240')], { sub: 'Garden' }),
  structures('garden-bridge', 'Garden Footbridge', [2.454, 1.0, 1.03], WOOD('#8a6a4a'), { sub: 'Garden' }),
];

const PLAY_ITEMS: ItemDef[] = [
  play('swing-set', 'Swing Set with Slide', [3.98, 3.94, 2.96], [s('wood', 'Wood', '#a47c52'), s('canopy', 'Canopy', '#3f7a4a'), s('slide', 'Slide', '#e3b23c')], { sub: 'Playsets' }),
  play('trampoline', 'Trampoline (Round, Net)', [4.3, 4.3, 2.7], [s('pad', 'Pad', '#2a6fc0'), s('frame', 'Frame', '#3a3a3a')], { sub: 'Playsets' }),
  play('basketball-hoop', 'Basketball Hoop', [1.2, 1.39, 3.6], [s('pole', 'Pole', '#222222'), s('board', 'Backboard', '#f4f4f4'), s('rim', 'Rim', '#d9531e')], { sub: 'Sports' }),
  play('sandbox', 'Sandbox', [1.8, 1.8, 0.3], [s('wood', 'Wood', '#a47c52'), s('sand', 'Sand', '#e3d2a4')], { sub: 'Playsets' }),
  play('soccer-goal', 'Soccer Goal', [3.0, 1.5, 1.8], [s('frame', 'Frame', '#f4f4f4'), s('net', 'Net', '#f0f0f0')], { sub: 'Sports' }),
  play('cornhole', 'Cornhole Board', [0.61, 1.22, 0.31], [s('board', 'Board', '#e3cfa6'), s('accent', 'Stripe', '#2a5fa8'), s('bags', 'Bags', '#c0392b')], { sub: 'Games' }),
  play('ping-pong-table', 'Ping Pong Table', [2.74, 1.69, 0.92], [s('top', 'Top', '#1d4f91'), s('frame', 'Frame', '#2a2a2a')], { sub: 'Games' }),
  play('putting-flag', 'Putting Green Flag', [0.706, 0.5, 2.1], [s('pin', 'Pin', '#e3c23c'), s('flag', 'Flag', '#c0392b')], { sub: 'Sports' }),
  play('tetherball', 'Tetherball', [0.6, 0.6, 3.0], [s('pole', 'Pole', '#d8dadc'), s('ball', 'Ball', '#e3c23c')], { sub: 'Sports' }),
  play('climbing-dome', 'Climbing Dome', [3.11, 2.95, 1.605], [s('bars', 'Bars', '#d94b2b')], { sub: 'Playsets' }),
  play('toddler-slide', 'Toddler Slide', [0.6, 1.6, 1.0], [s('slide', 'Slide', '#e3b23c'), s('frame', 'Frame', '#3f7a4a')], { sub: 'Playsets' }),
  play('seesaw', 'Seesaw', [2.29, 0.38, 0.73], [s('board', 'Board', '#c0392b'), s('frame', 'Frame', '#2a6fc0')], { sub: 'Playsets' }),
  play('volleyball-net', 'Volleyball Net', [9.0, 0.35, 2.45], [s('poles', 'Poles', '#3a3a3a')], { sub: 'Sports' }),
];

const UTILITY_ITEMS: ItemDef[] = [
  utility('ac-unit', 'AC Condenser', [0.8, 0.8, 0.9], [s('body', 'Body', '#d8d6cf')], { sub: 'HVAC' }),
  utility('mini-split', 'Mini-Split Condenser', [0.85, 0.35, 0.65], [s('body', 'Body', '#efefec')], { sub: 'HVAC' }),
  utility('trash-bins', 'Trash & Recycling Bins', [1.25, 0.75, 1.08], [s('trash', 'Trash', '#3a3f3a'), s('recycle', 'Recycling', '#2f5f9a')], { sub: 'Bins' }),
  utility('trash-can-round', 'Metal Trash Can', [0.55, 0.55, 0.75], [s('body', 'Metal', '#a9adb0')], { sub: 'Bins' }),
  utility('rain-barrel', 'Rain Barrel', [0.6, 0.648, 1.0], [s('body', 'Barrel', '#5b4a3c')], { sub: 'Water' }),
  utility('hose-reel', 'Hose Reel Cart', [0.55, 0.45, 0.85], [s('frame', 'Frame', '#2b2b2b'), s('hose', 'Hose', '#3f7a3a')], { sub: 'Water' }),
  utility('generator', 'Standby Generator', [1.25, 0.65, 0.8], [s('body', 'Body', '#c9c4b8')], { sub: 'Power' }),
  utility('utility-box', 'Utility Pedestal Box', [0.35, 0.3, 0.9], [s('body', 'Body', '#4f6b4a')], { sub: 'Power' }),
  utility('electric-meter', 'Electric Meter', [0.3, 0.18, 0.45], [s('body', 'Body', '#9da2a6')], { sub: 'Power', tags: ['wall-mount'] }),
  utility('propane-tank', 'Propane Tank (100 lb)', [0.4, 0.4, 1.2], [s('body', 'Tank', '#ecebe6')], { sub: 'Power' }),
  utility('propane-tank-large', 'Propane Tank (250 gal)', [2.3, 0.8, 0.95], [s('body', 'Tank', '#ecebe6')], { sub: 'Power' }),
  utility('irrigation-controller', 'Irrigation Controller', [0.25, 0.12, 0.3], [s('body', 'Body', '#d9d9d4')], { sub: 'Water', small: true, tags: ['wall-mount'] }),
  utility('outdoor-tv', 'Outdoor TV on Stand', [1.45, 0.6, 1.6], [s('frame', 'TV', '#222222'), s('stand', 'Stand', '#2b2b2b')], { sub: 'Electronics' }),
  utility('rock-speaker', 'Rock Speaker', [0.42, 0.36, 0.32], [s('stone', 'Stone', '#8a8078')], { sub: 'Electronics' }),
  utility('ev-charger', 'EV Charger (Pedestal)', [0.32, 0.283, 1.27], [s('body', 'Post', '#3a3a3a'), s('panel', 'Charger', '#efefec')], { sub: 'Power', light: { kind: 'glow', pos: [0, 1.12, 0.15], color: '#36c8ff', intensity: 0.5, distance: 1 } }),
  utility('bike-rack', 'Bike Rack', [1.55, 0.6, 0.9], [s('metal', 'Metal', '#2b2b2b')], { sub: 'Bikes' }),
  utility('bicycle', 'Bicycle', [0.6, 1.75, 1.05], [s('frame', 'Frame', '#c0392b')], { sub: 'Bikes' }),
  utility('deck-box', 'Deck Storage Box', [1.3, 0.6, 0.65], [s('body', 'Body', '#5b4a3c')], { sub: 'Storage' }),
];

const ST = (d = '#8d8478') => [s('stone', 'Stone', d)];
const LOGS = () => [s('bark', 'Bark', '#5b4330'), s('wood', 'Cut Wood', '#c9a77c')];
const ROCK_ITEMS: ItemDef[] = [
  rocks('boulder-small', 'Boulder (Small)', [0.5, 0.42, 0.32], ST(), { sub: 'Boulders' }),
  rocks('boulder-medium', 'Boulder (Medium)', [0.95, 0.8, 0.6], ST(), { sub: 'Boulders' }),
  rocks('boulder-large', 'Boulder (Large)', [1.6, 1.3, 1.05], ST(), { sub: 'Boulders' }),
  rocks('boulder-flat', 'Flat Boulder', [1.2, 0.85, 0.35], ST(), { sub: 'Boulders', tags: ['seat', 'slab'] }),
  rocks('boulder-column', 'Standing Stone', [0.45, 0.42, 1.2], ST('#6f6a66'), { sub: 'Boulders', tags: ['basalt'] }),
  rocks('boulder-cluster', 'Boulder Cluster', [1.82, 1.335, 0.9], ST(), { sub: 'Boulders' }),
  rocks('rock-outcrop', 'Rock Outcrop', [2.4, 1.5, 0.8], ST('#9a9288'), { sub: 'Boulders' }),
  rocks('stepping-stone', 'Stepping Stone', [0.55, 0.45, 0.05], ST('#a39b8f'), { sub: 'Stepping Stones' }),
  rocks('stepping-stones-path', 'Stepping Stone Path (4)', [0.66, 2.3, 0.05], ST('#a39b8f'), { sub: 'Stepping Stones' }),
  rocks('river-rock-pile', 'River Rock Pile', [0.863, 0.692, 0.252], ST('#8f8a84'), { sub: 'Accents' }),
  rocks('cairn', 'Stacked Stone Cairn', [0.335, 0.3, 0.7], ST('#8f8a84'), { sub: 'Accents' }),
  rocks('stump', 'Tree Stump', [0.56, 0.56, 0.456], LOGS(), { sub: 'Logs' }),
  rocks('log', 'Fallen Log', [2.0, 0.4, 0.4], LOGS(), { sub: 'Logs' }),
];

const PAINT = (d: string) => [s('body', 'Paint', d)];
const VEHICLE_ITEMS: ItemDef[] = [
  vehicles('car-sedan', 'Sedan', [1.85, 4.7, 1.45], PAINT('#5d6d7e'), { sub: 'Cars' }),
  vehicles('car-compact', 'Compact Hatchback', [1.75, 4.1, 1.49], PAINT('#a93226'), { sub: 'Cars' }),
  vehicles('car-suv', 'SUV', [1.95, 4.9, 1.76], PAINT('#2c3e50'), { sub: 'Cars' }),
  vehicles('minivan', 'Minivan', [1.98, 5.15, 1.76], PAINT('#b3b6b7'), { sub: 'Cars' }),
  vehicles('pickup-truck', 'Pickup Truck', [2.0, 5.78, 1.86], PAINT('#7b241c'), { sub: 'Trucks' }),
  vehicles('golf-cart', 'Golf Cart', [1.2, 2.4, 1.8], [s('body', 'Body', '#f2f0ea'), s('roof', 'Roof', '#f2f0ea'), s('seat', 'Seat', '#3a3a3a')], { sub: 'Yard' }),
  vehicles('riding-mower', 'Riding Mower', [1.15, 1.75, 1.05], [s('body', 'Body', '#367c2b')], { sub: 'Yard' }),
  vehicles('push-mower', 'Push Lawn Mower', [0.55, 1.5, 1.0], [s('body', 'Body', '#c0392b')], { sub: 'Yard' }),
];

const PERSON = (top = '#5b7c99', bottom = '#3d3f45') => [s('skin', 'Skin', '#c8a27e'), s('hair', 'Hair', '#3b2a20'), s('top', 'Top', top), s('bottom', 'Bottom', bottom)];
const PEOPLE_ITEMS: ItemDef[] = [
  people('person-standing', 'Standing Adult (Man)', [0.59, 0.31, 1.8], PERSON(), { sub: 'Adults' }),
  people('person-standing-woman', 'Standing Adult (Woman)', [0.49, 0.45, 1.67], PERSON('#a0522d', '#4a5a6a'), { sub: 'Adults' }),
  people('person-walking', 'Walking Adult', [0.52, 0.87, 1.77], PERSON('#6b8e5a'), { sub: 'Adults' }),
  people('person-sitting', 'Sitting Adult', [0.52, 0.79, 1.35], PERSON('#8a5a7a'), { sub: 'Adults', tags: ['seat height 0.45'] }),
  people('child-standing', 'Child', [0.38, 0.21, 1.19], PERSON('#d4a52a', '#3d5a80'), { sub: 'Children' }),
  people('couple', 'Couple', [1.1, 0.45, 1.8], [...PERSON(), s('top2', 'Top (Second)', '#a0522d'), s('bottom2', 'Bottom (Second)', '#4a5a6a')], { sub: 'Adults' }),
];

const ANIMAL_ITEMS: ItemDef[] = [
  animals('dog', 'Dog (Standing)', [0.26, 0.99, 0.74], [s('coat', 'Coat', '#c9a46a'), s('ears', 'Ears', '#b38b52'), s('collar', 'Collar', '#c0392b')], { sub: 'Pets' }),
  animals('dog-sitting', 'Dog (Sitting)', [0.3, 0.6, 0.72], [s('coat', 'Coat', '#4a3a2e'), s('ears', 'Ears', '#3a2d24'), s('collar', 'Collar', '#2f5f9a')], { sub: 'Pets' }),
  animals('cat', 'Cat', [0.14, 0.525, 0.324], [s('coat', 'Coat', '#8a8580')], { sub: 'Pets', small: true }),
  animals('bird', 'Songbird', [0.07, 0.2, 0.13], [s('body', 'Body', '#6b5a4a'), s('breast', 'Breast', '#d9682a')], { sub: 'Wildlife', small: true }),
  animals('deer', 'Deer', [0.41, 1.31, 1.74], [s('coat', 'Coat', '#9a6b43'), s('antlers', 'Antlers', '#d8ccb4')], { sub: 'Wildlife', tags: ['statue'] }),
  animals('chicken', 'Chicken', [0.2, 0.4, 0.44], [s('feathers', 'Feathers', '#b5651d')], { sub: 'Farm', small: true }),
  animals('rabbit', 'Rabbit', [0.14, 0.3, 0.3], [s('fur', 'Fur', '#a08a74')], { sub: 'Wildlife', small: true }),
];

export const ITEMS: ItemDef[] = [...LOUNGE_ITEMS, ...DINING_ITEMS, ...KITCHEN_ITEMS, ...FIRE_ITEMS, ...LIGHTING_ITEMS, ...SHADE_ITEMS, ...POT_ITEMS, ...DECOR_ITEMS, ...STRUCTURE_ITEMS, ...PLAY_ITEMS, ...UTILITY_ITEMS, ...ROCK_ITEMS, ...VEHICLE_ITEMS, ...PEOPLE_ITEMS, ...ANIMAL_ITEMS];

const BY_ID = new Map<string, ItemDef>(ITEMS.map((d) => [d.id, d]));

export function getItemDef(id: string): ItemDef | undefined {
  return BY_ID.get(id);
}
