// Feature groups people can switch on or off in Settings → Features, so Studio only shows what they use.
// Off hides a group's buttons, drawers, tabs and shortcuts. It never changes or removes project data.
// Kept free of the store so it can be tested on its own; the React hook and setter live in featureState.ts.

export type FeatureId =
  | 'propertyCapture'
  | 'presentation'
  | 'estimates'
  | 'construction'
  | 'analysis'
  | 'camera'
  | 'assistants'
  | 'precision'
  | 'fieldVisits';

export interface FeatureDef {
  id: FeatureId;
  label: string;
  description: string;
  /** On for new users. The core selling flow is on; specialist tools start off to keep the screen calm. */
  default: boolean;
}

export const FEATURES: FeatureDef[] = [
  {
    id: 'propertyCapture',
    label: 'Property capture',
    description: 'Start a design from an address with aerial imagery, the house outline and terrain.',
    default: true,
  },
  {
    id: 'presentation',
    label: 'Presentation',
    description: 'The Present drawer for renders and video, the full-screen client walkthrough and the media viewer.',
    default: true,
  },
  {
    id: 'estimates',
    label: 'Estimates & proposals',
    description: 'The live budget gauge, the Data drawer with quantities and costs, the proposal PDF and the client pipeline.',
    default: true,
  },
  {
    id: 'construction',
    label: 'Construction plans',
    description: 'The Plans drawer: markup layers, sheet layout and PDF or DXF export.',
    default: false,
  },
  {
    id: 'analysis',
    label: 'Site analysis',
    description: 'The Analysis tab and the setbacks, drainage, sun map and slope map overlays.',
    default: false,
  },
  {
    id: 'camera',
    label: 'Advanced camera',
    description: 'Walk and fly modes, eye-level and hero views, quick lighting presets and fast edit mode.',
    default: false,
  },
  {
    id: 'assistants',
    label: 'AI assistants',
    description: 'The Assistants menu: AI design ideas and connecting ChatGPT or Claude.',
    default: false,
  },
  {
    id: 'precision',
    label: 'Precision drawing aids',
    description: 'Snap toggles in the status bar, the 2D layers popover and cycling through overlapping objects.',
    default: false,
  },
  {
    id: 'fieldVisits',
    label: 'Field visits',
    description: 'The field visit inbox and links to the Groundwork Field app, where this edition has them.',
    default: false,
  },
];

export type FeatureFlags = Partial<Record<FeatureId, boolean>>;

/** Whether a feature is on: the person's own choice, else the edition's default, else the built-in default. */
export function featureOn(flags: FeatureFlags | undefined, id: FeatureId, defaults?: FeatureFlags): boolean {
  const v = flags?.[id];
  if (typeof v === 'boolean') return v;
  const d = defaults?.[id];
  if (typeof d === 'boolean') return d;
  return FEATURES.find((f) => f.id === id)?.default ?? true;
}

/** Every feature switched on, for "Show everything". */
export function allFeaturesOn(): FeatureFlags {
  return Object.fromEntries(FEATURES.map((f) => [f.id, true])) as FeatureFlags;
}

/** Back to the lean defaults (with any edition defaults on top). */
export function defaultFeatures(defaults?: FeatureFlags): FeatureFlags {
  return Object.fromEntries(FEATURES.map((f) => [f.id, featureOn(undefined, f.id, defaults)])) as FeatureFlags;
}
