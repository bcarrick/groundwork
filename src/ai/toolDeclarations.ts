// Gemini function declarations for the in-app design assistant. They mirror the tools the MCP connector
// (mcp/server.mjs) exposes, and every call runs through the same runAgentTool() the connector uses, so the
// in-app assistant and an external Claude/ChatGPT/Gemini edit the design in exactly the same way.
//
// Left out on purpose: new_project and load_lot_from_address (they would replace the captured "before"),
// save_project (the proposal runner saves), export_ar (downloads a file) and undo (the user has ⌘Z).
// Lengths are plain numbers in the project's units here; Gemini schemas don't take number-or-string unions well.
import type { FunctionDeclaration, SchemaRequest } from 'firebase/ai';

const num = (description: string): SchemaRequest => ({ type: 'number', description });
const str = (description: string, values?: string[]): SchemaRequest => (values ? { type: 'string', description, enum: values } : { type: 'string', description });
const bool = (description: string): SchemaRequest => ({ type: 'boolean', description });
const point: SchemaRequest = { type: 'array', items: { type: 'number' }, description: '[x, y] in project units, or [x, y, bulge] for an arc segment' };
const points = (description: string): SchemaRequest => ({ type: 'array', items: point, description });

const shape: SchemaRequest = {
  type: 'object',
  description: 'Exactly one of rect, circle or points.',
  properties: {
    rect: {
      type: 'object',
      description: 'Rectangle centered on x,y (width along x/east, depth along y/north).',
      properties: { x: num('center x'), y: num('center y'), width: num('east-west size'), depth: num('north-south size') },
      required: ['x', 'y', 'width', 'depth'],
    },
    circle: { type: 'object', properties: { x: num('center x'), y: num('center y'), radius: num('radius') }, required: ['x', 'y', 'radius'] },
    points: points('Polygon or polyline points.'),
  },
};

const common: Record<string, SchemaRequest> = {
  name: str('display name'),
  kind: str('hardscape: patio|walkway|driveway|step|lawn|bed|gravel|kitchen|other. wall: wall|retaining|fence|railing|hedge'),
  height: num('height (house: wall height; steps: total top height)'),
  thickness: num('wall width, planter wall width, or slab thickness'),
  elevation: num('base elevation offset (custom shapes, pergolas, kitchens, objects) or house floor height above grade'),
  material: str('main material id from search_catalog "materials" (hardscape surface, deck boards, wall face, house siding)'),
  secondary_material: str('secondary material id: hardscape coping, planter fill, house roof, wall cap, kitchen countertop, custom shape sides, pergola cover'),
  follow_terrain: bool('hardscape/planter follows the slope (true) or sits level (false)'),
  coping: bool('hardscape border/coping on or off'),
  railing: bool('deck, hardscape or steps railing'),
  roof_style: str('house roof', ['hip', 'gable', 'shed', 'flat', 'none']),
  roof_pitch: str('e.g. "6/12"'),
  fence_style: str('fence style', ['privacy', 'board-on-board', 'picket', 'horizontal', 'split-rail', 'wrought-iron', 'chain-link', 'vinyl', 'lattice-top', 'glass', 'cable', 'baluster', 'ranch']),
  preset: str('wall/fence preset id, e.g. cedar-privacy-6, white-picket-4, black-iron-5, stone-seat-wall, block-retaining, boxwood-hedge'),
  closed: bool('close a wall/fence/terrain line into a loop'),
  text: str('label text or valve zone name'),
  steps: num('number of steps (steps type)'),
  rotation_deg: num('rotation in degrees, counter-clockwise; 0 faces south'),
};

function fn(name: string, description: string, properties?: Record<string, SchemaRequest>, required: string[] = []): FunctionDeclaration {
  return properties ? { name, description, parameters: { type: 'object', properties, required } as any } : { name, description };
}

export const DESIGN_TOOL_DECLARATIONS: FunctionDeclaration[] = [
  fn('get_design', 'Summary of the open design: units, site size and extents, environment, saved views, and every object with id, type, center, size, area and key properties.'),
  fn(
    'search_catalog',
    'Search the plant (403 species), object (220 items) or material (270) catalogs. Returns ids to pass to other tools. Always look ids up here before using them.',
    {
      catalog: str('which catalog', ['plants', 'items', 'materials']),
      query: str('words to match, e.g. "japanese maple", "fire pit", "flagstone"'),
      category: str('plants: shade-tree, ornamental-tree, conifer, palm, shrub, flowering-shrub, hedge, perennial, grass, groundcover, succulent. items: lounge, dining, kitchen, fire, lighting, shade, pots, decor, structures, play, utility, rocks. materials: pavers, brick, concrete, natural-stone, tile, wood-decking, composite-decking, wall-stone, block, stucco, siding, roofing, grass, mulch, gravel, countertop'),
      zone: num('USDA hardiness zone filter for plants'),
      limit: num('max results (default 20)'),
    },
    ['catalog'],
  ),
  fn(
    'add_object',
    'Add a design element. types: house, hardscape (patio/walkway/driveway/step/lawn/bed/gravel via kind), deck, wall (garden/seat/retaining/hedge via kind), fence, planter, custom (extruded shape: benches, bars, columns, fire pit surrounds), pergola, kitchen (outdoor kitchen island; shape is the back line as points), steps (position + direction_deg), string_lights (points), terrain_line, property_line, label (position + text), pool, spa, pond, stream (a path), irrigation_pipe, sprinkler, irrigation_valve.',
    {
      type: str('object type', ['house', 'hardscape', 'pool', 'spa', 'pond', 'stream', 'deck', 'wall', 'fence', 'planter', 'custom', 'pergola', 'kitchen', 'steps', 'string_lights', 'terrain_line', 'property_line', 'label', 'irrigation_pipe', 'sprinkler', 'irrigation_valve']),
      shape,
      position: { ...point, description: 'steps: top edge center; label, sprinkler, irrigation_valve: location' },
      direction_deg: num('steps: direction they go down (0 east, 90 north, 180 west, 270 south)'),
      width: num('steps width'),
      elevation_value: num('terrain_line elevation'),
      ...common,
    },
    ['type'],
  ),
  fn(
    'add_opening',
    'Add a door, window or garage door to a house wall, picked by compass side or edge index.',
    {
      house_id: str('house object id'),
      wall: str('wall side', ['north', 'south', 'east', 'west']),
      edge: num('edge index (edge i runs from corner i to corner i+1)'),
      kind: str('opening kind', ['window', 'picture', 'door', 'french', 'slider', 'garage', 'opening']),
      offset: num('distance from the wall start corner to the opening center'),
      width: num('opening width'),
      height: num('opening height'),
      sill: num('bottom of the opening above the floor'),
    },
    ['house_id'],
  ),
  fn(
    'place_plants',
    'Place plants by species id (from search_catalog). Give explicit positions or a straight row with a count. scale 1 = mature size; 0.4-0.6 shows newly planted size.',
    {
      species: str('plant species id'),
      positions: points('plant positions'),
      row: { type: 'object', properties: { from: point, to: point, count: num('number of plants') }, required: ['from', 'to', 'count'] },
      scale: num('1 = mature size'),
      container: str('1gal, 3gal, 5gal, 15gal, 24box, 36box, bb, flat'),
    },
    ['species'],
  ),
  fn(
    'place_items',
    'Place objects (furniture, grills, fire pits, lights, pots, play equipment...). Positions are [x, y, rotation_deg]; rotation 0 faces south. Objects sit on patios, decks and counters automatically.',
    { item: str('item id from search_catalog "items"'), positions: points('[x, y, rotation_deg] for each copy'), scale: num('size multiplier') },
    ['item', 'positions'],
  ),
  fn(
    'update_object',
    'Change an existing object: any add_object option, a new shape, a new position (plants/objects/labels), move by [dx, dy], or rotate_deg about its center.',
    { id: str('object id'), shape, position: point, move: { ...point, description: '[dx, dy]' }, rotate_deg: num('rotate about center, degrees'), ...common },
    ['id'],
  ),
  fn('delete_objects', 'Delete objects by id. Do not delete existing site features (house, existing trees, driveway) unless the plan calls for removing them.', { ids: { type: 'array', items: { type: 'string' }, description: 'object ids' } }, ['ids']),
  fn(
    'set_terrain',
    'Shape the ground: elevation points [x, y, elevation, blend_radius] for mounds and dips, or a new lawn material.',
    { elevation_points: points('[x, y, elevation, blend_radius?]'), ground_material: str('lawn/ground material id') },
  ),
  fn('set_environment', 'Time of day (0-24), season, sky, surroundings, landscape lights, fire features.', {
    time: num('hour 0-24, e.g. 13 day, 19.6 dusk, 22 night'),
    season: str('season', ['spring', 'summer', 'fall', 'winter']),
    sky: str('sky', ['clear', 'partly-cloudy', 'overcast']),
    lights: str('landscape lights', ['auto', 'on', 'off']),
    fire: bool('fire features lit'),
  }),
  fn('render_plan', 'Render the 2D site plan (north up, grid and dimensions, aerial underneath) to check positions and layout. Returns an image.', { dimensions: bool('show dimensions'), style: str('style', ['color', 'bw']) }),
  fn('render_3d', 'Render a 3D image of the design to check your work. view: overview (default), north/south/east/west/southeast..., or a saved view name.', { view: str('camera view'), time: num('time of day for this render only') }),
  fn('get_quantities', 'Quantities for the design (areas, volumes, walls, deck boards, plant schedule, lighting) plus a rough installed-cost estimate in USD.'),
];

export const DESIGN_TOOL_NAMES = DESIGN_TOOL_DECLARATIONS.map((d) => d.name);
