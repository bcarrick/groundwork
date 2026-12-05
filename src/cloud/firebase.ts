// Firebase setup: Google sign-in (Auth) and per-user cloud storage (Firestore).
//
// The web config below is public by design: Firebase protects data with security rules (firestore.rules),
// not by hiding this key. Access is limited to ALLOWED_EMAILS here for the sign-in screen, and enforced on
// the server by the same list in firestore.rules — keep the two in sync.
import { initializeApp } from 'firebase/app';
import { getAuth, type User } from 'firebase/auth';
import { initializeFirestore, persistentLocalCache, persistentMultipleTabManager } from 'firebase/firestore';

const firebaseConfig = {
  apiKey: 'AIzaSyBtI-vFrwXOfotVapSvv8840-Ny9Ed_0q8',
  authDomain: 'armstrong-property-care-55f43.firebaseapp.com',
  projectId: 'armstrong-property-care-55f43',
  storageBucket: 'armstrong-property-care-55f43.firebasestorage.app',
  messagingSenderId: '286435275079',
  appId: '1:286435275079:web:17cce52450fca46c1d9c62',
};

/** Who may use Groundwork. One account for now; add addresses here and in firestore.rules to invite more. */
export const ALLOWED_EMAILS = ['armstrongpropertycareco@gmail.com'];

export const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
// Firestore keeps its own offline copy, so edits made without a connection upload when it comes back.
export const db = initializeFirestore(app, {
  localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
});

export function isAllowed(user: User | null): boolean {
  return !!user && !!user.email && user.emailVerified && ALLOWED_EMAILS.includes(user.email.toLowerCase());
}
