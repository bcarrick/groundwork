// Local persistence (IndexedDB): projects, autosave revisions, and project media.
import { createStore, get, set, del, keys } from 'idb-keyval';
import type { Project } from '../model/types';
import { store } from './store';
import { newProject } from '../model/defaults';
import { uid } from '../lib/random';
import { isTauri, openProjectTextNative, saveBlobNative } from './desktop';
import { fromSharedFile, projectFileText } from './interop';

const projectsDB = createStore('groundwork-projects', 'projects');
const metaDB = createStore('groundwork-meta', 'meta');
const mediaDB = createStore('groundwork-media', 'media');
const autosaveDB = createStore('groundwork-autosave', 'autosave');

export interface ProjectMeta {
  id: string;
  name: string;
  modified: number;
  thumb?: string;
  client?: string;
  objects: number;
}

export interface MediaItem {
  id: string;
  projectId: string;
  kind: 'photo' | 'video';
  name: string;
  created: number;
  blob: Blob;
  width?: number;
  height?: number;
}

export async function listProjects(): Promise<ProjectMeta[]> {
  const list = ((await get('index', metaDB)) as ProjectMeta[] | undefined) ?? [];
  return list.sort((a, b) => b.modified - a.modified);
}

async function writeIndex(meta: ProjectMeta) {
  const list = ((await get('index', metaDB)) as ProjectMeta[] | undefined) ?? [];
  const i = list.findIndex((m) => m.id === meta.id);
  if (i >= 0) list[i] = { ...list[i], ...meta };
  else list.push(meta);
  await set('index', list, metaDB);
}

let thumbProvider: (() => Promise<string | undefined>) | null = null;
export function setThumbnailProvider(fn: () => Promise<string | undefined>) {
  thumbProvider = fn;
}

export async function saveProject(p: Project = store.get().project, opts: { thumb?: boolean } = {}): Promise<void> {
  const copy: Project = { ...p, modified: Date.now() };
  await set(copy.id, copy, projectsDB);
  let thumb: string | undefined;
  if (opts.thumb !== false && thumbProvider) {
    try {
      thumb = await thumbProvider();
    } catch {
      thumb = undefined;
    }
  }
  await writeIndex({ id: copy.id, name: copy.name, modified: copy.modified, client: copy.info.client, objects: copy.objects.length, ...(thumb ? { thumb } : {}) });
  store.set({ dirty: false, lastSaved: Date.now() });
}

export async function loadProject(id: string): Promise<Project | null> {
  const p = (await get(id, projectsDB)) as Project | undefined;
  return p ? migrate(p) : null;
}

export async function deleteProject(id: string) {
  await del(id, projectsDB);
  await del(id, autosaveDB);
  const list = ((await get('index', metaDB)) as ProjectMeta[] | undefined) ?? [];
  await set(
    'index',
    list.filter((m) => m.id !== id),
    metaDB,
  );
  for (const k of await keys(mediaDB)) {
    const m = (await get(k, mediaDB)) as MediaItem | undefined;
    if (m && m.projectId === id) await del(k, mediaDB);
  }
}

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
  return out;
}

// ------------------------------------------------------------------ autosave
let autosaveTimer: number | null = null;
export function startAutosave() {
  if (autosaveTimer) clearInterval(autosaveTimer);
  const minutes = Math.max(1, Math.min(60, store.get().config.autosaveMinutes || 5));
  autosaveTimer = window.setInterval(async () => {
    const s = store.get();
    if (s.screen !== 'editor' || !s.dirty) return;
    const revs = ((await get(s.project.id, autosaveDB)) as { t: number; p: Project }[] | undefined) ?? [];
    revs.unshift({ t: Date.now(), p: s.project });
    await set(s.project.id, revs.slice(0, 3), autosaveDB);
  }, minutes * 60 * 1000);
}

export async function latestAutosave(id: string): Promise<{ t: number; p: Project } | null> {
  const revs = ((await get(id, autosaveDB)) as { t: number; p: Project }[] | undefined) ?? [];
  return revs[0] ?? null;
}

// ------------------------------------------------------------------ media
export async function addMedia(kind: 'photo' | 'video', blob: Blob, name: string, size?: { w: number; h: number }): Promise<MediaItem> {
  const m: MediaItem = { id: uid('md'), projectId: store.get().project.id, kind, name, created: Date.now(), blob, width: size?.w, height: size?.h };
  await set(m.id, m, mediaDB);
  return m;
}

export async function listMedia(projectId = store.get().project.id): Promise<MediaItem[]> {
  const out: MediaItem[] = [];
  for (const k of await keys(mediaDB)) {
    const m = (await get(k, mediaDB)) as MediaItem | undefined;
    if (m && m.projectId === projectId) out.push(m);
  }
  return out.sort((a, b) => b.created - a.created);
}

export async function deleteMedia(id: string) {
  await del(id, mediaDB);
}

// ------------------------------------------------------------------ files
export function downloadBlob(blob: Blob, filename: string) {
  if (isTauri()) {
    void saveBlobNative(blob, filename)
      .then((savedPath) => {
        if (savedPath) store.toast(`Saved ${filename}`, 'success');
      })
      .catch((e: unknown) => {
        store.toast('Could not save file: ' + (e instanceof Error ? e.message : String(e)), 'error');
      });
    return;
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export function safeName(s: string) {
  return (s || 'project').replace(/[^a-z0-9\- _]+/gi, '').trim().replace(/\s+/g, '-') || 'project';
}

/** Saves the design as "<name>.gwnative", the file Groundwork Native (Mac) opens; the Save dialog also
 *  offers .groundwork.json. Either way the JSON is the shared format (see interop.ts). */
export function exportProjectFile(p: Project = store.get().project) {
  const blob = new Blob([projectFileText(p)], { type: 'application/json' });
  downloadBlob(blob, `${safeName(p.name)}.gwnative`);
}

export function pickFile(accept: string): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.onchange = () => resolve(input.files?.[0] ?? null);
    input.oncancel = () => resolve(null);
    input.click();
  });
}

export function parseProjectText(text: string): Project {
  const raw = JSON.parse(text);
  if (raw?.format !== 'groundwork') throw new Error('Not a Groundwork project file');
  const m = migrate(fromSharedFile(raw));
  m.id = uid('prj');
  return m;
}

export async function importProjectFile(): Promise<Project | null> {
  try {
    let text: string;
    if (isTauri()) {
      const picked = await openProjectTextNative();
      if (!picked) return null;
      text = picked.text;
    } else {
      const f = await pickFile('.json,.groundwork.json,.gwnative,application/json');
      if (!f) return null;
      text = await f.text();
    }
    return parseProjectText(text);
  } catch (e) {
    store.toast('Could not open that file: ' + (e as Error).message, 'error');
    return null;
  }
}

export function readFileAsDataURL(f: Blob): Promise<string> {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result as string);
    r.onerror = rej;
    r.readAsDataURL(f);
  });
}
