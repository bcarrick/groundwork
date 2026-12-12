// Design libraries, as Landscape Logics for Mac has them (DesignLibrary.swift there): built-in presets (ready-made groups
// of objects) and CAD symbols, plus library packs you import, a JSON file with models, materials, plant photos,
// symbols and presets. A pack's models and materials join the project's imported assets; the rest is kept in
// project.designLibraries under the pack's title, in the same shape the Mac stores, so both apps read it.
import type { AnyObject, EmbeddedAsset, MarkupObj, Project, Vec2 } from './types';
import { newHardscape, newItem, newMarkup, newPlant } from './defaults';
import { rectPath } from '../geom/path';
import { selectionBounds, translateObject } from './transform';
import { getPlantDef } from '../plants/catalog';
import { uid } from '../lib/random';

export interface PlanSymbol {
  id: string;
  name: string;
  /** Paths in plan units relative to the insertion point, for a symbol 1 unit wide (drawn `size` wide). */
  paths: Vec2[][];
}

export interface DesignPreset {
  id: string;
  name: string;
  objects: AnyObject[];
}

/** A library as stored in a project (models and materials go into the project's imported assets). */
export interface DesignLibraryRecord {
  title: string;
  attribution: string;
  plantPhotos?: Record<string, string>;
  symbols?: PlanSymbol[];
  presets?: DesignPreset[];
}

/** A library pack file. */
export interface DesignLibraryPack extends DesignLibraryRecord {
  models?: { id: string; name?: string; usdz: string; size: number[]; [k: string]: unknown }[];
  materials?: { id: string; name?: string; albedo: string; tileSize: number; [k: string]: unknown }[];
}

const ring = Array.from({ length: 25 }, (_, i) => ({ x: Math.cos((i * Math.PI) / 12) * 0.42, y: Math.sin((i * Math.PI) / 12) * 0.42 }));

/** The symbols every project has (Landscape Logics for Mac's PlanSymbol.original). */
export const ORIGINAL_SYMBOLS: PlanSymbol[] = [
  { id: 'groundwork-tree', name: 'Tree canopy', paths: [ring, [{ x: -0.12, y: 0 }, { x: 0.12, y: 0 }], [{ x: 0, y: -0.12 }, { x: 0, y: 0.12 }]] },
  { id: 'groundwork-valve', name: 'Valve', paths: [[{ x: -0.42, y: -0.27 }, { x: 0.42, y: 0.27 }, { x: 0.42, y: -0.27 }, { x: -0.42, y: 0.27 }, { x: -0.42, y: -0.27 }]] },
  {
    id: 'groundwork-bench',
    name: 'Bench',
    paths: [
      [{ x: -0.48, y: -0.18 }, { x: 0.48, y: -0.18 }, { x: 0.48, y: 0.18 }, { x: -0.48, y: 0.18 }, { x: -0.48, y: -0.18 }],
      [{ x: -0.48, y: 0.06 }, { x: 0.48, y: 0.06 }],
      [{ x: -0.48, y: -0.06 }, { x: 0.48, y: -0.06 }],
    ],
  },
];

const rect = (cx: number, cy: number, w: number, d: number) => rectPath(cx - w / 2, cy - d / 2, cx + w / 2, cy + d / 2);

/** The presets every project has (Landscape Logics for Mac's DesignPreset.original), in meters around their center. */
export function originalPresets(): DesignPreset[] {
  return [
    {
      id: 'pool-courtyard',
      name: 'Pool courtyard',
      objects: [newHardscape(rect(0, 0, 10, 7), 'patio'), newHardscape(rect(0, 0, 7, 3.6), 'pool'), newItem('chaise-lounge', -1.3, 2.7), newItem('chaise-lounge', 1.3, 2.7)],
    },
    {
      id: 'planted-courtyard',
      name: 'Planted courtyard',
      objects: [
        newHardscape(rect(0, 0, 5.8, 4.4), 'patio'),
        newHardscape(rect(0, 3, 5.8, 1.6), 'bed'),
        newPlant('annabelle-hydrangea', -1.8, 3),
        newPlant('annabelle-hydrangea', 0, 3),
        newPlant('annabelle-hydrangea', 1.8, 3),
      ],
    },
  ];
}

const libraries = (p: Project) => Object.values(p.designLibraries ?? {}).sort((a, b) => a.title.localeCompare(b.title));

/** Built-in symbols plus those from the project's libraries (a library symbol replaces one with its id). */
export function planSymbols(p: Project): PlanSymbol[] {
  const byId = new Map(ORIGINAL_SYMBOLS.map((s) => [s.id, s]));
  for (const lib of libraries(p)) for (const s of lib.symbols ?? []) byId.set(s.id, s);
  return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
}

/** Built-in presets plus those from the project's libraries. */
export function designPresets(p: Project): DesignPreset[] {
  return [...originalPresets(), ...libraries(p).flatMap((l) => l.presets ?? [])];
}

/** A preset's objects moved so their center lands at `point`, with fresh ids. */
export function placePreset(preset: DesignPreset, point: Vec2): AnyObject[] {
  const b = selectionBounds(preset.objects);
  const cx = b ? (b.minX + b.maxX) / 2 : 0,
    cy = b ? (b.minY + b.maxY) / 2 : 0;
  return preset.objects.map((o) => {
    const c = JSON.parse(JSON.stringify(o)) as AnyObject;
    translateObject(c, point.x - cx, point.y - cy);
    c.id = uid(o.type.slice(0, 2));
    return c;
  });
}

/** A CAD symbol placed at `point`, as Landscape Logics for Mac places one: symbol markup that names it by symbolID. */
export function symbolMarkup(symbol: PlanSymbol, point: Vec2): MarkupObj {
  return newMarkup('symbol', 'notes', [{ x: point.x, y: point.y }], { symbolID: symbol.id, name: symbol.name, symbol: symbol.name });
}

/** A library photo of a plant, from the project's libraries. */
export function plantPhoto(p: Project, plantId: string): string | undefined {
  for (const lib of libraries(p)) if (lib.plantPhotos?.[plantId]) return lib.plantPhotos[plantId];
  return undefined;
}

/** Adds a library pack to a project, as Landscape Logics for Mac's importInto does, with the same checks. Returns the new project. */
export function importLibraryPack(p: Project, pack: DesignLibraryPack): Project {
  if (!pack?.title?.trim() || !pack.attribution?.trim()) throw new Error('Library packs need a title and a source or license attribution.');
  const ok =
    (pack.models ?? []).every((m) => m.id && m.usdz && Array.isArray(m.size) && m.size.length === 3 && m.size.every((v) => Number.isFinite(v) && v >= 0)) &&
    (pack.materials ?? []).every((m) => m.id && m.albedo && m.tileSize > 0) &&
    Object.entries(pack.plantPhotos ?? {}).every(([id, photo]) => !!getPlantDef(id) && !!photo) &&
    (pack.symbols ?? []).every((s) => s.id && s.paths?.length && s.paths.every((path) => path.length > 1)) &&
    (pack.presets ?? []).every((s) => s.id && s.objects?.length);
  if (!ok) throw new Error('The library has incomplete assets or unknown plant IDs.');

  // Models and materials join the project's imported assets, in this app's shape (as interop.ts converts the Mac's).
  const merge = (list: EmbeddedAsset[] | undefined, incoming: EmbeddedAsset[], what: string) => {
    const out = [...(list ?? [])];
    for (const a of incoming) {
      const existing = out.find((x) => x.id === a.id);
      if (existing && JSON.stringify(existing) !== JSON.stringify(a)) throw new Error(`A different ${what} already uses ID ${a.id}.`);
      if (!existing) out.push(a);
    }
    return out;
  };
  const models = (pack.models ?? []).map(({ usdz, ...rest }) => ({ format: 'usdz', mimeType: 'model/vnd.usdz+zip', name: rest.id, ...rest, data: usdz }) as EmbeddedAsset);
  const materials = (pack.materials ?? []).map(({ albedo, ...rest }) => ({ format: 'png', mimeType: 'image/png', size: rest.tileSize, name: rest.id, ...rest, data: albedo }) as EmbeddedAsset);
  const record: DesignLibraryRecord = { title: pack.title, attribution: pack.attribution };
  if (pack.plantPhotos) record.plantPhotos = pack.plantPhotos;
  if (pack.symbols) record.symbols = pack.symbols;
  if (pack.presets) record.presets = pack.presets;
  const out: Project = { ...p, designLibraries: { ...(p.designLibraries ?? {}), [pack.title]: record } };
  if (models.length) out.importedModels = merge(p.importedModels, models, 'model');
  if (materials.length) out.importedMaterials = merge(p.importedMaterials, materials, 'material');
  return out;
}
