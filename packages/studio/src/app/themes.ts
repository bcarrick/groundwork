/** The original Studio palette uses the existing saved value "dark". */
export const studioThemes = [
  { id: 'dark', name: 'Landscape Logics', description: 'Forest & charcoal' },
  { id: 'light', name: 'Daylight', description: 'White & cobalt' },
  { id: 'blueprint', name: 'Blueprint', description: 'Navy & cyan' },
  { id: 'terracotta', name: 'Terracotta', description: 'Parchment & clay' },
  { id: 'dusk', name: 'Dusk', description: 'Plum & orchid' },
  { id: 'signal', name: 'Signal', description: 'High contrast' },
] as const;

export type StudioTheme = typeof studioThemes[number]['id'];

export function readStudioTheme(value: unknown): StudioTheme {
  return studioThemes.find((theme) => theme.id === value)?.id ?? 'dark';
}
