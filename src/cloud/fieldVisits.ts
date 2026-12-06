// Field visits inbox data: live list of users/{uid}/fieldVisits for the signed-in account, and the download of
// a visit's package from Storage. Document shape and pure rules: fieldVisitModel.ts. Import: app/fieldVisitImport.ts.
import { collection, onSnapshot, orderBy, query } from 'firebase/firestore';
import { getBlob, ref } from 'firebase/storage';
import { useEffect, useState } from 'react';
import { db, storage } from './firebase';
import { useAuth } from './auth';
import { useOnline } from './fieldSummaries';
import { packagePath, parseVisitDoc, sortVisits, type FieldVisit } from './fieldVisitModel';

export type FieldVisitsState =
  | { status: 'loading' }
  | { status: 'signed-out' }
  | { status: 'denied' }
  | { status: 'error'; message: string }
  /** `skipped`: documents this version can't read (newer schema or malformed). `offline`: cached copy only. */
  | { status: 'ready'; items: FieldVisit[]; skipped: number; offline: boolean };

/** Largest package we'll download (the phone keeps packages well under this). */
export const MAX_PACKAGE_BYTES = 200 * 1024 * 1024;

export const fieldVisitsCol = (uid: string) => collection(db, 'users', uid, 'fieldVisits');

/** Live inbox for the signed-in account, newest first by updatedAt. */
export function useFieldVisits(): { uid: string | null; state: FieldVisitsState } {
  const { status: authStatus, user } = useAuth();
  const uid = authStatus === 'signed-in' ? (user?.uid ?? null) : null;
  const online = useOnline();
  const [state, setState] = useState<FieldVisitsState>({ status: 'loading' });

  useEffect(() => {
    if (!uid) {
      setState(authStatus === 'loading' ? { status: 'loading' } : { status: 'signed-out' });
      return;
    }
    setState({ status: 'loading' });
    return onSnapshot(
      query(fieldVisitsCol(uid), orderBy('updatedAt', 'desc')),
      { includeMetadataChanges: true },
      (snap) => {
        let skipped = 0;
        const items: FieldVisit[] = [];
        for (const d of snap.docs) {
          const v = parseVisitDoc(d.id, d.data({ serverTimestamps: 'estimate' }));
          if (v) items.push(v);
          else skipped++;
        }
        // A cache-only snapshot while online is just the first paint before the server answers.
        if (snap.metadata.fromCache && navigator.onLine && snap.empty) return;
        setState({ status: 'ready', items: sortVisits(items), skipped, offline: snap.metadata.fromCache });
      },
      (err) => {
        if (err.code === 'permission-denied') setState({ status: 'denied' });
        else setState({ status: 'error', message: err.message });
      },
    );
  }, [uid, authStatus]);

  let out = state;
  if (!online && state.status === 'loading' && uid) out = { status: 'ready', items: [], skipped: 0, offline: true };
  else if (state.status === 'ready' && !online && !state.offline) out = { ...state, offline: true };
  return { uid, state: out };
}

function storageMessage(e: unknown): string {
  const code = (e as { code?: string }).code ?? '';
  if (code === 'storage/object-not-found') return 'The visit’s package isn’t in the cloud yet. Wait for the phone to finish uploading, then try again.';
  if (code === 'storage/unauthorized' || code === 'storage/unauthenticated') return 'Your account can’t download this visit’s package.';
  if (code === 'storage/retry-limit-exceeded' || code === 'storage/canceled') return 'The download didn’t finish. Check your connection and try again.';
  if (code === 'storage/cannot-slice-blob' || code === 'storage/server-file-wrong-size') return 'The package changed while downloading. Try again.';
  return e instanceof Error ? e.message : String(e);
}

/** Download a visit's package ZIP from the signed-in account's own Storage folder. */
export async function downloadVisitPackage(uid: string, visit: FieldVisit): Promise<Uint8Array> {
  if (visit.bytes > MAX_PACKAGE_BYTES) throw new Error(`This visit’s package is too large to import (${Math.round(visit.bytes / 1048576)} MB).`);
  let blob: Blob;
  try {
    blob = await getBlob(ref(storage, packagePath(uid, visit)), MAX_PACKAGE_BYTES);
  } catch (e) {
    throw new Error(storageMessage(e));
  }
  // A size mismatch means the phone replaced the package (a newer revision) or the upload is incomplete.
  if (visit.bytes > 0 && blob.size !== visit.bytes) {
    throw new Error('The visit’s package doesn’t match this revision (it may still be uploading, or a newer revision is on its way). Try again in a moment.');
  }
  return new Uint8Array(await blob.arrayBuffer());
}
