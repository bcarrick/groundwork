import type { CatalogCounts, Project } from './types';

export function parseProject(jsonText: string): Project {
  const parsed = JSON.parse(jsonText) as Partial<Project>;
  if (parsed.format !== 'groundwork') {
    throw new Error("This file isn't a Groundwork project.");
  }
  if (parsed.version !== 1) {
    throw new Error(`Unsupported Groundwork project version: ${String(parsed.version)}`);
  }
  return parsed as Project;
}

export function serializeProject(project: Project): string {
  return JSON.stringify(project, null, 2);
}

export async function loadCatalogCounts(): Promise<CatalogCounts> {
  const [plants, items, materials, wallPresets] = await Promise.all([
    fetch('/catalogs/plants.json').then((r) => r.json()),
    fetch('/catalogs/items.json').then((r) => r.json()),
    fetch('/catalogs/materials.json').then((r) => r.json()),
    fetch('/catalogs/wall-presets.json').then((r) => r.json()),
  ]);

  const count = (value: unknown): number => {
    if (Array.isArray(value)) return value.length;
    if (value && typeof value === 'object') return Object.keys(value).length;
    return 0;
  };

  return {
    plants: count(plants),
    items: count(items),
    materials: count(materials),
    wallPresets: count(wallPresets),
  };
}
