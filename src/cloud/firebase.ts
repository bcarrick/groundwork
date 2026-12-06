// Firebase setup: Google sign-in (Auth) and per-user cloud storage (Firestore).
//
// The web config below is public by design: Firebase protects data with security rules (firestore.rules),
// not by hiding this key. Who may sign in is the owner below plus the people on the access list in Firestore
// (access/{email}), which admins edit from the app's Manage access screen; firestore.rules enforces it.
import { initializeApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import { initializeFirestore, persistentLocalCache, persistentMultipleTabManager } from 'firebase/firestore';

const firebaseConfig = {
  apiKey: 'AIzaSyBtI-vFrwXOfotVapSvv8840-Ny9Ed_0q8',
  authDomain: 'armstrong-property-care-55f43.firebaseapp.com',
  projectId: 'armstrong-property-care-55f43',
  storageBucket: 'armstrong-property-care-55f43.firebasestorage.app',
  messagingSenderId: '286435275079',
  appId: '1:286435275079:web:17cce52450fca46c1d9c62',
};

/** Always allowed and always an admin (also hard-coded in firestore.rules, so the list can't lock it out). */
export const OWNER_EMAIL = 'armstrongpropertycareco@gmail.com';

export const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
// Firestore keeps its own offline copy, so edits made without a connection upload when it comes back.
export const db = initializeFirestore(app, {
  // Project records have optional fields (client, address...) that are undefined when blank; leave them out.
  ignoreUndefinedProperties: true,
  localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
});
