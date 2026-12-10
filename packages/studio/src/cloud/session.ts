// Starting and ending a signed-in session: switch to the account's own storage, merge with the cloud, and on
// sign-out finish any pending saves and uploads first.
import type { User } from 'firebase/auth';
import { useUserStorage, adoptLegacyData, localStore, flushSave } from '../app/persistence';
import { startSync, stopSync, flushUploads } from './sync';
import { signOut } from './auth';
import { store } from '../app/store';

export async function startUserSession(user: User, onProgress: (msg: string) => void): Promise<void> {
  useUserStorage(user.uid);
  const moved = await adoptLegacyData(user.uid);
  if (moved) onProgress(`Moving ${moved} project${moved === 1 ? '' : 's'} into your account…`);
  await startSync(user.uid, localStore, onProgress);
}

export async function endUserSession(): Promise<void> {
  try {
    await flushSave();
    await flushUploads();
  } finally {
    stopSync();
    store.set({ screen: 'home', selection: [], dialog: null });
    await signOut();
  }
}
