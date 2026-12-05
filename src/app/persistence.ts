// Local persistence (IndexedDB): projects, autosave revisions, and project media.
import { createStore, get, set, del, keys } from 'idb-keyval';
import type { Project } from '../model/types';
import type { OptionTier, ProjectCrm, ProjectStatus } from '../crm/types';
import { defaultProjectCrm, stageMeta } from '../crm/types';
import { syncClientFromProject } from '../crm/clients';
import { store } from './store';
import { newProject } from '../model/defaults';
import { SiteModel } from '../model/site';
import { computeEstimate } from '../data/smartData';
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
  clientId?: string;
  clientPhone?: string;
  clientEmail?: string;
  address?: string;
  objects: number;
  status?: ProjectStatus;
  estimateTotal?: number;
  followUpDate?: string;
  followUpNote?: string;
  optionTier?: OptionTier;
  optionLabel?: string;
  quoteNumber?: string;
  pendingRevisions?: number;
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

type StoredMediaItem = MediaItem | (Omit<MediaItem, 'blob'> & { bytes: ArrayBuffer; mime: string });

async function saveMediaItem({ blob, ...item }: MediaItem) {
  await set(item.id, { ...item, bytes: await blob.arrayBuffer(), mime: blob.type }, mediaDB);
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

function computeProjectEstimateTotal(p: Project): number {
  try {
    const site = new SiteModel(p);
    const est = computeEstimate(p, site);
    return Math.round(est.reduce((sum, l) => sum + l.total, 0) * 100) / 100;
  } catch {
    return 0;
  }
}

function metaFromProject(copy: Project, thumb?: string): ProjectMeta {
  const crm = copy.crm ?? defaultProjectCrm(copy.id);
  const pendingRevisions = (crm.revisions ?? []).filter((r) => !r.done).length;
  return {
    id: copy.id,
    name: copy.name,
    modified: copy.modified,
    client: copy.info.client || undefined,
    clientId: crm.clientId,
    clientPhone: copy.info.clientPhone || undefined,
    clientEmail: copy.info.clientEmail || undefined,
    address: copy.info.address || undefined,
    objects: copy.objects.length,
    status: crm.status ?? 'designing',
    estimateTotal: computeProjectEstimateTotal(copy),
    followUpDate: crm.followUpDate || undefined,
    followUpNote: crm.followUpNote || undefined,
    optionTier: crm.optionTier || '',
    optionLabel: crm.optionLabel || undefined,
    quoteNumber: crm.quoteNumber || undefined,
    pendingRevisions,
    ...(thumb ? { thumb } : {}),
  };
}

export async function saveProject(p: Project = store.get().project, opts: { thumb?: boolean } = {}): Promise<void> {
  const crm: ProjectCrm = { ...defaultProjectCrm(p.id), ...(p.crm ?? {}) };
  let copy: Project = { ...p, crm, modified: Date.now() };
  try {
    const syncedClient = await syncClientFromProject(copy);
    if (syncedClient && syncedClient.id !== copy.crm?.clientId) {
      copy = { ...copy, crm: { ...crm, clientId: syncedClient.id } };
    }
  } catch {
    /* ignore client directory sync errors */
  }
  await set(copy.id, copy, projectsDB);
  let thumb: string | undefined;
  if (opts.thumb !== false && thumbProvider) {
    try {
      thumb = await thumbProvider();
    } catch {
      thumb = undefined;
    }
  }
  await writeIndex(metaFromProject(copy, thumb));
  // If saving the active editor project and clientId was newly assigned, persist it on the store silently
  const cur = store.get().project;
  if (cur.id === copy.id && copy.crm?.clientId && cur.crm?.clientId !== copy.crm.clientId) {
    store.update((d) => {
      if (!d.crm) d.crm = defaultProjectCrm(d.id);
      d.crm.clientId = copy.crm!.clientId;
    }, { history: false });
  }
  store.set({ dirty: false, lastSaved: Date.now() });
}

/** Update CRM metadata (status, follow-up date/note, client link, option tier) directly from Home/Pipeline without opening the editor. */
export async function updateProjectCrmFromHome(
  id: string,
  patch: Partial<Pick<ProjectCrm, 'status' | 'followUpDate' | 'followUpNote' | 'optionTier' | 'optionLabel' | 'clientId'>>,
  logText?: string,
): Promise<ProjectMeta | null> {
  const existing = await loadProject(id);
  if (!existing) return null;
  const crm: ProjectCrm = { ...defaultProjectCrm(existing.id), ...(existing.crm ?? {}), ...patch };
  if (logText) {
    crm.activities = [
      { id: uid('act'), date: Date.now(), kind: patch.status ? 'status' : 'note', text: logText },
      ...(crm.activities ?? []),
    ];
  } else if (patch.status && patch.status !== existing.crm?.status) {
    crm.activities = [
      { id: uid('act'), date: Date.now(), kind: 'status', text: `Moved stage to ${stageMeta(patch.status).label}` },
      ...(crm.activities ?? []),
    ];
  }
  const updated: Project = { ...existing, crm, modified: Date.now() };
  await set(updated.id, updated, projectsDB);
  const meta = metaFromProject(updated);
  await writeIndex(meta);
  return meta;
}

/** Duplicate an existing saved project as a new Good/Better/Best design option linked to the same client. */
export async function duplicateProjectAsOption(
  sourceId: string,
  opts: { name: string; optionTier?: OptionTier; optionLabel?: string },
): Promise<Project | null> {
  const src = await loadProject(sourceId);
  if (!src) return null;
  const now = Date.now();
  const copy: Project = JSON.parse(JSON.stringify(src));
  copy.id = uid('prj');
  copy.name = opts.name.trim() || `${src.name} (Copy)`;
  copy.created = now;
  copy.modified = now;
  const baseCrm = defaultProjectCrm(copy.id);
  copy.crm = {
    ...baseCrm,
    ...(src.crm ?? {}),
    quoteNumber: baseCrm.quoteNumber,
    optionTier: opts.optionTier ?? '',
    optionLabel: opts.optionLabel ?? '',
    activities: [
      { id: uid('act'), date: now, kind: 'note', text: `Created design option from "${src.name}"` },
    ],
  };
  await set(copy.id, copy, projectsDB);
  const existingList = ((await get('index', metaDB)) as ProjectMeta[] | undefined) ?? [];
  const srcThumb = existingList.find((m) => m.id === sourceId)?.thumb;
  await writeIndex(metaFromProject(copy, srcThumb));
  return copy;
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
    const m = await get<StoredMediaItem>(k, mediaDB);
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
  out.crm = { ...defaultProjectCrm(out.id), ...(p.crm ?? {}) };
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
  await saveMediaItem(m);
  return m;
}

/** Stable IDs make a repeated import of the same field visit safe. */
export async function attachFieldMedia(projectId: string, photo: { id: string; blob: Blob; created: number }, name: string) {
  const media: MediaItem = { id: `field-photo-${projectId}-${photo.id}`, projectId, kind: 'photo', name, blob: photo.blob, created: photo.created };
  await saveMediaItem(media);
}

export async function listMedia(projectId = store.get().project.id): Promise<MediaItem[]> {
  const out: MediaItem[] = [];
  for (const k of await keys(mediaDB)) {
    const m = await get<StoredMediaItem>(k, mediaDB);
    if (m?.projectId !== projectId) continue;
    if ('blob' in m) out.push(m);
    else {
      const { bytes, mime, ...item } = m;
      out.push({ ...item, blob: new Blob([bytes], { type: mime }) });
    }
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
