// Opening a project file's text (.gwnative / .groundwork.json): the shared-format parser plus the migration
// that fills in fields added in later versions. Also reads the slimmer design Groundwork Field (iOS/Android)
// saves in a visit package. Kept free of storage and UI imports so it can run anywhere (the editor, Field visit
// imports, and the unit tests in tests/unit).
import type { Project } from '../model/types';
import { newProject } from '../model/defaults';
import { defaultProjectCrm } from '../crm/types';
import { uid } from '../lib/random';
import { fromSharedFile } from './interop';

/** Fill in fields added in later versions so old files keep opening. */
export function migrate(p: Project): Project {
  const d = newProject();
  const out: Project = { ...d, ...p, info: { ...d.info, ...(p.info ?? {}) }, env: { ...d.env, ...(p.env ?? {}) }, site: { ...d.site, ...(p.site ?? {}) }, terrain: { ...d.terrain, ...(p.terrain ?? {}) }, storyboard: { ...d.storyboard, ...(p.storyboard ?? {}) } };
  out.layers = p.layers?.length ? p.layers : d.layers;
  out.pages = p.pages?.length ? p.pages : d.pages;
  out.cameras = p.cameras ?? [];
  out.customMaterials = p.customMaterials ?? [];
  out.prices = p.prices ?? {};
  out.objects = (p.objects ?? []).filter((o) => o && o.id && o.type);
  out.planAppearance = p.planAppearance ?? { style: 'standard' };
  out.customEstimateItems = p.customEstimateItems ?? [];
  if (p.photoDesign) out.photoDesign = p.photoDesign;
  if (p.importedModels) out.importedModels = p.importedModels;
  if (p.importedMaterials) out.importedMaterials = p.importedMaterials;
  if (p.initialCameraID) out.initialCameraID = p.initialCameraID;
  out.crm = { ...defaultProjectCrm(out.id), ...(p.crm ?? {}) };
  return out;
}

type Json = Record<string, any>;
const isObj = (v: unknown): v is Json => !!v && typeof v === 'object' && !Array.isArray(v);

/**
 * A design saved by Groundwork Field (iOS/Android). It's the same project model with three differences:
 * no `format` field, the project name in `info.name`, and the units in `site.units`.
 *   { id, version: 1, info: { name, notes }, site: { x, y, width, depth, lat, lon, units }, terrain, objects, cameras, crm }
 */
export function isFieldDesign(raw: unknown): raw is Json {
  return isObj(raw) && raw.format === undefined && raw.version === 1 && Array.isArray(raw.objects) && isObj(raw.info) && isObj(raw.site);
}

/** Rewrite a Groundwork Field design into the shared file shape, so the normal parser and migration take it. */
export function fromFieldDesign(raw: Json): Json {
  const { name, ...info } = raw.info;
  const { units, ...site } = raw.site;
  const out: Json = { ...raw, format: 'groundwork', name: typeof raw.name === 'string' ? raw.name : typeof name === 'string' ? name : '', info, site };
  // Only set what's there, so migrate() fills the rest from the defaults (an undefined key would override them).
  const u = raw.units ?? units;
  if (u === 'imperial' || u === 'metric') out.units = u;
  out.objects = raw.objects.map((o: unknown) =>
    // Field leaves out the property line's display options; give it the same defaults a new line gets.
    isObj(o) && o.type === 'propertyLine' ? { setback: 0, showBearings: true, ...o } : o,
  );
  return out;
}

/** Parse a .gwnative / .groundwork.json file's text (or a Groundwork Field design) into a project with a fresh id. */
export function parseProjectText(text: string): Project {
  const parsed = JSON.parse(text);
  const raw = isFieldDesign(parsed) ? fromFieldDesign(parsed) : parsed;
  if (raw?.format !== 'groundwork') throw new Error('Not a Groundwork project file');
  const m = migrate(fromSharedFile(raw));
  m.id = uid('prj');
  return m;
}
