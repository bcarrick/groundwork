// What Groundwork Native (Mac) runs of this app's code, through JavaScriptCore: converting projects between the
// app's own shape (as stored in the cloud) and the shared .gwnative file shape, and summarizing a project for its
// cloud record. Bundled by scripts/export-native-interop.mjs.
import { fromSharedFile as fromSharedShape } from '../src/app/interop';
import { migrate } from '../src/app/projectFile';
export { toSharedFile } from '../src/app/interop';

/** A shared file in this app's shape, as this app opens one: converted, then migrated (missing fields get their
 * defaults, as for Groundwork Field's slimmer designs). Unlike opening a file here, the project keeps its id. */
export function fromSharedFile(raw: Parameters<typeof fromSharedShape>[0]) {
  return migrate(fromSharedShape(raw));
}
export { metaFromProject } from '../src/app/projectMeta';

import type { Project } from '../src/model/types';
import { SiteModel } from '../src/model/site';
import { computeEstimate } from '../src/data/smartData';

/** This app's estimate lines for a project, so the Mac's tests can check its own estimate gives the same prices. */
export function estimateLines(project: Project) {
  return computeEstimate(project, new SiteModel(project));
}

// The in-app AI designer's rules, schemas and prompts (src/ai/designPrompts.ts), so the Mac sends Gemini exactly
// what this app sends. The catalog digest gets this app's catalogs here, the same ones the Mac bundles.
import { PLANTS } from '../src/plants/catalog';
import { MATERIALS } from '../src/materials/catalog';
import { ITEMS } from '../src/items/catalog';
import { catalogDigest as catalogDigestFor } from '../src/ai/designPrompts';
export {
  DEFAULT_MODEL,
  FALLBACK_MODELS,
  BUILD_MODEL,
  DESIGN_RULES,
  PLAN_SCHEMA,
  BATCH_SCHEMA,
  EDIT_TOOLS,
  REVIEW_PASSES,
  isRateLimit,
  isBillingError,
  isTimeout,
  isUnavailable,
  isDailyQuota,
  retrySeconds,
  explainAiError,
  priceList,
  planPromptText,
  budgetNote,
  buildPromptText,
  budgetCheck,
  isOverBudget,
  reviewPromptText,
  editInstructions,
  optionInstructions,
} from '../src/ai/designPrompts';

export function catalogDigest(zone?: number | null) {
  return catalogDigestFor({ plants: PLANTS, materials: MATERIALS, items: ITEMS }, zone);
}
