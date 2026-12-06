// Opening a project file's text (.gwnative / .groundwork.json): the shared-format parser plus the migration
// that fills in fields added in later versions. Kept free of storage and UI imports so it can run anywhere
// (the editor, Field visit imports, and the unit tests in tests/unit).
import type { Project } from '../model/types';
import { newProject } from '../model/defaults';
import { defaultProjectCrm } from '../crm/types';
import { uid } from '../lib/random';
import { fromSharedFile } from './interop';

/** Fill in fields added in later versions so old files keep opening. */
export function migrate(p: Project): Project {
  const d = newProject();
  const out: Project = { ...d, ...p, info: { ...d.info, ...(p.info ?? {}) }, env: { ...d.env, ...(p.env ?? {}) }, terrain: { ...d.terrain, ...(p.terrain ?? {}) }, storyboard: { ...d.storyboard, ...(p.storyboard ?? {}) } };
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

/** Parse a .gwnative / .groundwork.json file's text into a project with a fresh id. */
export function parseProjectText(text: string): Project {
  const raw = JSON.parse(text);
  if (raw?.format !== 'groundwork') throw new Error('Not a Groundwork project file');
  const m = migrate(fromSharedFile(raw));
  m.id = uid('prj');
  return m;
}
