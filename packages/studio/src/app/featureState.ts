// Settings → Features, wired to the store: a hook for the UI, a check for shortcuts, and the setter that also
// closes whatever a feature had open when it is switched off. The choices persist with the rest of the config.
import { store, useStore, type AppState } from './store';
import { featureOn as featureOnWith, defaultFeatures as defaultsWith, type FeatureFlags, type FeatureId } from './features';
import { edition } from '@landscapelogics/edition';

/** Landscape Logics Field's Studio is built around site visits, so they start on there. */
const EDITION_DEFAULTS: FeatureFlags = edition.fieldApp ? { fieldVisits: true } : {};

export function featureOn(flags: FeatureFlags | undefined, id: FeatureId): boolean {
  return featureOnWith(flags, id, EDITION_DEFAULTS);
}

export function defaultFeatures(): FeatureFlags {
  return defaultsWith(EDITION_DEFAULTS);
}

export function useFeature(id: FeatureId): boolean {
  return useStore((s) => featureOn(s.config.features, id));
}

export function isFeatureOn(id: FeatureId): boolean {
  return featureOn(store.get().config.features, id);
}

/** What to close in the open editor when a feature goes off, so nothing it owns stays on screen. */
function closeFeature(id: FeatureId, s: AppState): Partial<AppState> {
  const backToInspector = { stage: 'project' as const, tool: 'select' as const, create: null, placing: null };
  switch (id) {
    case 'presentation':
      return {
        ...(s.stage === 'presentation' ? backToInspector : {}),
        presentation: false,
        ...(s.dialog?.kind === 'media' ? { dialog: null } : {}),
      };
    case 'construction':
      return s.stage === 'construction' ? backToInspector : {};
    case 'estimates':
      return {
        ...(s.stage === 'data' ? backToInspector : {}),
        ...(s.dialog?.kind === 'proposal' ? { dialog: null } : {}),
      };
    case 'analysis':
      return { showSetbacks: false, showDrainage: false, showSunMap: false, slopeMap: false };
    case 'camera':
      return { walk: null, fastEdit: false };
    case 'assistants':
      return s.dialog && ['chatgpt', 'ai-design'].includes(s.dialog.kind) ? { dialog: null } : {};
    case 'precision':
      return { overlapStack: null, hidden2dTypes: [] };
    case 'propertyCapture':
      return s.dialog?.kind === 'property-capture' ? { dialog: null } : {};
    default:
      return {};
  }
}

/** Replace the feature flags, closing anything that belongs to a feature that just went off. */
export function setFeatures(next: FeatureFlags) {
  store.set((s) => {
    let patch: Partial<AppState> = {};
    for (const id of Object.keys(next) as FeatureId[]) {
      if (featureOn(s.config.features, id) && !featureOn(next, id)) patch = { ...patch, ...closeFeature(id, s) };
    }
    return { ...patch, config: { ...s.config, features: { ...s.config.features, ...next } } };
  });
}

/**
 * The Defaults button: forget every saved choice, so the person follows the defaults, including any that change
 * in a later version. Closes whatever belonged to a feature that goes off.
 */
export function resetFeatures() {
  store.set((s) => {
    let patch: Partial<AppState> = {};
    for (const id of Object.keys(defaultFeatures()) as FeatureId[]) {
      if (featureOn(s.config.features, id) && !featureOn({}, id)) patch = { ...patch, ...closeFeature(id, s) };
    }
    return { ...patch, config: { ...s.config, features: {} } };
  });
}

export function setFeature(id: FeatureId, on: boolean) {
  setFeatures({ [id]: on });
}
