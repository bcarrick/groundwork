import { createStore, entries, get, set, update } from 'idb-keyval';
import type { FieldNote, FieldPhoto, JobPack, Visit } from './model';

const visits = createStore('groundwork-field', 'visits');
const packs = createStore('groundwork-field-packs', 'packs');

// Store byte arrays rather than file-backed Blobs. Some WebKit environments abort transactions
// containing media Blobs. Objects returned to the capture UI still use a Blob for playback/export.
type Media = Blob | { bytes: ArrayBuffer; mime: string };
type StoredVisit = Omit<Visit, 'photos' | 'notes'> & {
  photos: (Omit<FieldPhoto, 'blob'> & { blob: Media })[];
  notes: (Omit<FieldNote, 'audio'> & { audio?: Media })[];
};
type StoredPack = Omit<JobPack, 'tiles'> & { tiles: (Omit<JobPack['tiles'][number], 'blob'> & ({ blob: Media } | Exclude<Media, Blob>))[] };
const original = new WeakMap<Blob, Exclude<Media, Blob>>();

function toBlob(media: Media) {
  if (media instanceof Blob) return media;
  const blob = new Blob([media.bytes], { type: media.mime });
  original.set(blob, media);
  return blob;
}

async function fromBlob(blob: Blob) {
  const existing = original.get(blob);
  if (existing) return existing;
  const media = { bytes: await blob.arrayBuffer(), mime: blob.type };
  original.set(blob, media);
  return media;
}

function toVisit(visit: StoredVisit): Visit {
  return {
    ...visit,
    photos: visit.photos.map((photo) => ({ ...photo, blob: toBlob(photo.blob) })),
    notes: visit.notes.map((note) => ({ ...note, audio: note.audio ? toBlob(note.audio) : undefined })),
  };
}

async function fromVisit(visit: Visit): Promise<StoredVisit> {
  const [photos, notes] = await Promise.all([
    Promise.all(visit.photos.map(async (photo) => ({ ...photo, blob: await fromBlob(photo.blob) }))),
    Promise.all(visit.notes.map(async (note) => ({ ...note, audio: note.audio ? await fromBlob(note.audio) : undefined }))),
  ]);
  return { ...visit, photos, notes };
}

export const loadVisits = async () => (await entries<string, StoredVisit>(visits)).map(([, visit]) => toVisit(visit))
  .sort((a, b) => b.updated - a.updated);
export const saveVisit = async (visit: Visit) => set(visit.id, await fromVisit(visit), visits);
export async function getPack(id: string): Promise<JobPack | undefined> {
  const pack = await get<StoredPack>(id, packs);
  if (!pack) return undefined;
  return {
    ...pack,
    tiles: pack.tiles.map((tile) => ({ id: tile.id, bounds: tile.bounds, blob: toBlob('blob' in tile ? tile.blob : tile) })),
  };
}
export async function savePack(id: string, pack: JobPack) {
  const tiles = await Promise.all(pack.tiles.map(async (tile) => ({ ...tile, blob: await fromBlob(tile.blob) })));
  await set(id, { ...pack, tiles }, packs);
}

// Prepare binary assets outside the IndexedDB transaction. Compare the revision again in the
// write transaction to preserve edits from a second tab and acknowledgements from the sync queue.
export async function changeVisit(id: string, change: (visit: Visit) => Visit) {
  for (let retry = 0; retry < 5; retry++) {
    const previous = await get<StoredVisit>(id, visits);
    if (!previous) throw new Error('This visit is missing from this device.');
    const proposed = { ...change(toVisit(previous)), revision: previous.revision + 1, updated: Date.now() };
    const stored = await fromVisit(proposed);
    let success = false;
    let syncedRevision: number | undefined;
    await update<StoredVisit>(id, (current) => {
      if (!current) throw new Error('This visit is missing from this device.');
      if (current.revision !== previous.revision) return current;
      success = true;
      syncedRevision = current.syncedRevision;
      return { ...stored, syncedRevision };
    }, visits);
    if (success) return { ...proposed, syncedRevision };
  }
  throw new Error('The visit changed in another window. Try saving again.');
}

export function acknowledge(id: string, revision: number) {
  return update<StoredVisit>(id, (visit) => {
    if (!visit) throw new Error('This visit is missing from this device.');
    return { ...visit, syncedRevision: Math.max(visit.syncedRevision ?? 0, Math.min(visit.revision, revision)) };
  }, visits);
}
