// Cloud sync: keeps the signed-in user's projects and clients in Firestore, with the browser's IndexedDB as a
// fast local copy that also works offline.
//
// Firestore layout (all under users/{uid}, readable and writable only by that user — see firestore.rules):
//   projects/{projectId}                 { meta, modified, version, chunks, deleted }
//   projects/{projectId}/chunks/{v}_{i}  { d }   the project JSON split into ≤ CHUNK characters
//   clients/{clientId}                   { rec, modified, deleted }
// A project record is written only after all chunks of its new version exist, so readers never mix versions.
// Deletes leave a small tombstone so another device doesn't upload the project again.
import { collection, doc, getDoc, getDocs, setDoc, writeBatch } from 'firebase/firestore';
import { useSyncExternalStore } from 'react';
import { db } from './firebase';
import type { Project } from '../model/types';
import type { ProjectMeta } from '../app/persistence';
import type { ClientRecord } from '../crm/types';

/** Characters per chunk. Firestore allows 1 MiB per document; project JSON is almost all ASCII. */
const CHUNK = 700_000;
const CHUNKS_PER_BATCH = 8;
const UPLOAD_DELAY_MS = 2000;

/** The browser-side store the sync engine reads from and writes to (implemented in persistence.ts). */
export interface LocalStore {
  listProjects(): Promise<ProjectMeta[]>;
  getProject(id: string): Promise<Project | null>;
  /** Write a downloaded project locally without scheduling another upload. */
  putProject(p: Project, meta: ProjectMeta): Promise<void>;
  removeProject(id: string): Promise<void>;
  listClients(): Promise<ClientRecord[]>;
  putClient(c: ClientRecord): Promise<void>;
  removeClient(id: string): Promise<void>;
}

interface CloudProject {
  meta: ProjectMeta;
  modified: number;
  version: number;
  chunks: number;
  deleted: boolean;
}
interface CloudClient {
  rec: ClientRecord | null;
  modified: number;
  deleted: boolean;
}

export type SyncStatus = 'off' | 'syncing' | 'synced' | 'offline' | 'error';
let status: SyncStatus = 'off';
let lastError: string | null = null;
const statusListeners = new Set<() => void>();
function setStatus(s: SyncStatus, err: string | null = null) {
  status = s;
  lastError = err;
  statusListeners.forEach((l) => l());
}
export function syncStatus() {
  return { status, error: lastError };
}
export function onSyncStatus(l: () => void) {
  statusListeners.add(l);
  return () => statusListeners.delete(l);
}

let uid: string | null = null;
let local: LocalStore | null = null;
const timers = new Map<string, number>();
const running = new Map<string, Promise<void>>();
const again = new Set<string>();

const projectsCol = () => collection(db, 'users', uid!, 'projects');
const projectDoc = (id: string) => doc(db, 'users', uid!, 'projects', id);
const chunksCol = (id: string) => collection(db, 'users', uid!, 'projects', id, 'chunks');
const clientDoc = (id: string) => doc(db, 'users', uid!, 'clients', id);

function refreshStatus() {
  if (!uid) return setStatus('off');
  if (timers.size || running.size) return setStatus(navigator.onLine ? 'syncing' : 'offline');
  if (status !== 'error') setStatus(navigator.onLine ? 'synced' : 'offline');
}
window.addEventListener('online', refreshStatus);
window.addEventListener('offline', refreshStatus);

function errText(e: unknown) {
  const code = (e as { code?: string }).code;
  if (code === 'permission-denied') return 'Your account isn’t allowed to save to the cloud.';
  return e instanceof Error ? e.message : String(e);
}

// ------------------------------------------------------------------ projects

async function uploadProject(id: string): Promise<void> {
  if (!uid || !local) return;
  const p = await local.getProject(id);
  const meta = (await local.listProjects()).find((m) => m.id === id);
  if (!p || !meta) return;
  const json = JSON.stringify(p);
  const version = Date.now();
  const n = Math.max(1, Math.ceil(json.length / CHUNK));
  for (let start = 0; start < n; start += CHUNKS_PER_BATCH) {
    const b = writeBatch(db);
    for (let i = start; i < Math.min(n, start + CHUNKS_PER_BATCH); i++) {
      b.set(doc(chunksCol(id), `${version}_${i}`), { d: json.slice(i * CHUNK, (i + 1) * CHUNK) });
    }
    await b.commit();
  }
  const rec: CloudProject = { meta, modified: meta.modified, version, chunks: n, deleted: false };
  await setDoc(projectDoc(id), rec);
  await removeOldChunks(id, version);
}

async function removeOldChunks(id: string, keepVersion: number | null) {
  const snap = await getDocs(chunksCol(id));
  const stale = snap.docs.filter((d) => keepVersion === null || !d.id.startsWith(`${keepVersion}_`));
  for (let i = 0; i < stale.length; i += 400) {
    const b = writeBatch(db);
    stale.slice(i, i + 400).forEach((d) => b.delete(d.ref));
    await b.commit();
  }
}

async function downloadProject(id: string, rec: CloudProject): Promise<Project | null> {
  const parts: string[] = [];
  for (let i = 0; i < rec.chunks; i++) {
    const c = await getDoc(doc(chunksCol(id), `${rec.version}_${i}`));
    if (!c.exists()) return null;
    parts.push((c.data() as { d: string }).d);
  }
  return JSON.parse(parts.join('')) as Project;
}

function runUpload(id: string) {
  timers.delete(id);
  if (running.has(id)) {
    again.add(id);
    return;
  }
  const job = uploadProject(id)
    .then(() => {
      if (status === 'error') setStatus('syncing');
    })
    .catch((e) => setStatus('error', errText(e)))
    .finally(() => {
      running.delete(id);
      if (again.delete(id)) runUpload(id);
      refreshStatus();
    });
  running.set(id, job);
  refreshStatus();
}

/** Upload a project shortly after its latest local save (coalesces bursts of saves into one upload). */
export function scheduleProjectUpload(id: string) {
  if (!uid) return;
  const t = timers.get(id);
  if (t) clearTimeout(t);
  timers.set(id, window.setTimeout(() => runUpload(id), UPLOAD_DELAY_MS));
  refreshStatus();
}

/** Upload anything still waiting, right away (e.g. before signing out). */
export async function flushUploads(): Promise<void> {
  for (const [id, t] of [...timers]) {
    clearTimeout(t);
    runUpload(id);
  }
  await Promise.allSettled([...running.values()]);
}

export async function deleteCloudProject(id: string) {
  if (!uid) return;
  const t = timers.get(id);
  if (t) clearTimeout(t);
  timers.delete(id);
  try {
    const tomb: CloudProject = { meta: { id, name: '', modified: Date.now(), objects: 0 }, modified: Date.now(), version: 0, chunks: 0, deleted: true };
    await setDoc(projectDoc(id), tomb);
    await removeOldChunks(id, null);
  } catch (e) {
    setStatus('error', errText(e));
  }
}

// ------------------------------------------------------------------ clients

export async function uploadClient(c: ClientRecord) {
  if (!uid) return;
  try {
    const rec: CloudClient = { rec: c, modified: c.modified, deleted: false };
    await setDoc(clientDoc(c.id), rec);
  } catch (e) {
    setStatus('error', errText(e));
  }
}

export async function deleteCloudClient(id: string) {
  if (!uid) return;
  try {
    const rec: CloudClient = { rec: null, modified: Date.now(), deleted: true };
    await setDoc(clientDoc(id), rec);
  } catch (e) {
    setStatus('error', errText(e));
  }
}

// ------------------------------------------------------------------ start / stop

/**
 * Start syncing for a signed-in user: merge the cloud and local copies (newest wins each way), then keep
 * uploading local changes. Resolves once the merge is done, so the project list is complete.
 */
export async function startSync(userId: string, store: LocalStore, onProgress?: (msg: string) => void): Promise<void> {
  uid = userId;
  local = store;
  setStatus('syncing');
  try {
    onProgress?.('Checking your projects…');
    const [cloudSnap, localList] = await Promise.all([getDocs(projectsCol()), store.listProjects()]);
    const localById = new Map(localList.map((m) => [m.id, m]));
    const cloudIds = new Set<string>();
    for (const d of cloudSnap.docs) {
      const rec = d.data() as CloudProject;
      const id = d.id;
      cloudIds.add(id);
      const mine = localById.get(id);
      if (rec.deleted) {
        if (mine && mine.modified <= rec.modified) await store.removeProject(id);
      } else if (!mine || rec.modified > mine.modified) {
        onProgress?.(`Downloading ${rec.meta.name || 'a project'}…`);
        const p = await downloadProject(id, rec);
        if (p) await store.putProject(p, rec.meta);
      } else if (mine.modified > rec.modified) {
        scheduleProjectUpload(id);
      }
    }
    for (const m of localList) {
      const rec = cloudSnap.docs.find((d) => d.id === m.id)?.data() as CloudProject | undefined;
      if (!cloudIds.has(m.id) || (rec?.deleted && m.modified > rec.modified)) scheduleProjectUpload(m.id);
    }

    onProgress?.('Checking your clients…');
    const [clientSnap, localClients] = await Promise.all([getDocs(collection(db, 'users', uid, 'clients')), store.listClients()]);
    const localClientById = new Map(localClients.map((c) => [c.id, c]));
    const cloudClientIds = new Set<string>();
    for (const d of clientSnap.docs) {
      const rec = d.data() as CloudClient;
      cloudClientIds.add(d.id);
      const mine = localClientById.get(d.id);
      if (rec.deleted) {
        if (mine && mine.modified <= rec.modified) await store.removeClient(d.id);
      } else if (rec.rec && (!mine || rec.modified > mine.modified)) {
        await store.putClient(rec.rec);
      } else if (mine && mine.modified > rec.modified) {
        void uploadClient(mine);
      }
    }
    for (const c of localClients) if (!cloudClientIds.has(c.id)) void uploadClient(c);
    refreshStatus();
  } catch (e) {
    setStatus('error', errText(e));
  }
}

/** Stop syncing (sign-out). Pending uploads are flushed first by the caller. */
export function stopSync() {
  for (const t of timers.values()) clearTimeout(t);
  timers.clear();
  uid = null;
  local = null;
  setStatus('off');
}


/** React hook for the cloud sync status. */
export function useSyncStatus(): { status: SyncStatus; error: string | null } {
  return useSyncExternalStore(onSyncStatusBool, syncSnapshot);
}
let snapshot: { status: SyncStatus; error: string | null } = { status, error: lastError };
function syncSnapshot() {
  if (snapshot.status !== status || snapshot.error !== lastError) snapshot = { status, error: lastError };
  return snapshot;
}
function onSyncStatusBool(l: () => void) {
  statusListeners.add(l);
  return () => {
    statusListeners.delete(l);
  };
}
