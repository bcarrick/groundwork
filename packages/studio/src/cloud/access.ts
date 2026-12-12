// The access list: who may sign in to Landscape Logics. One document per person at access/{lowercase email}.
// Only admins can read the whole list or change it (enforced by firestore.rules).
import { collection, deleteDoc, doc, getDocs, setDoc } from 'firebase/firestore';
import { db, OWNER_EMAIL } from './firebase';
import { currentUser, type Role } from './auth';

export interface AccessEntry {
  email: string;
  role: Role;
  addedBy?: string;
  addedAt?: number;
}

export const isValidEmail = (e: string) => /^[^\s@/]+@[^\s@/]+\.[^\s@/]+$/.test(e.trim());

export async function listAccess(): Promise<AccessEntry[]> {
  const snap = await getDocs(collection(db, 'access'));
  const people = snap.docs.map((d) => ({ ...(d.data() as AccessEntry), email: d.id }));
  return people.sort((a, b) => a.email.localeCompare(b.email));
}

export async function grantAccess(email: string, role: Role): Promise<AccessEntry> {
  const e = email.trim().toLowerCase();
  if (!isValidEmail(e)) throw new Error('That doesn’t look like an email address.');
  const entry: AccessEntry = { email: e, role, addedBy: currentUser()?.email?.toLowerCase() ?? '', addedAt: Date.now() };
  await setDoc(doc(db, 'access', e), entry);
  return entry;
}

export async function revokeAccess(email: string): Promise<void> {
  const e = email.trim().toLowerCase();
  if (e === OWNER_EMAIL) throw new Error('The owner always has access.');
  await deleteDoc(doc(db, 'access', e));
}
