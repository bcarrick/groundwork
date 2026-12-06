// Firebase setup: Google sign-in (Auth), per-user cloud storage (Firestore) and files (Storage).
//
// The web config below is public by design: Firebase protects data with security rules (firestore.rules),
// not by hiding this key. Who may sign in is the owner below plus the people on the access list in Firestore
// (access/{email}), which admins edit from the app's Manage access screen; firestore.rules enforces it.
import { initializeApp } from 'firebase/app';
import { initializeAppCheck, ReCaptchaEnterpriseProvider } from 'firebase/app-check';
import { getAuth } from 'firebase/auth';
import { initializeFirestore, persistentLocalCache, persistentMultipleTabManager } from 'firebase/firestore';
import { getStorage } from 'firebase/storage';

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

/**
 * App Check protects the Gemini API (Firebase AI Logic enforces it). Create a reCAPTCHA Enterprise key in the
 * Firebase console (Security → App Check → Apps → this web app) and paste its site key here. On localhost the
 * debug provider is used instead: the browser console prints a debug token to register under Manage debug tokens.
 */
export const APP_CHECK_SITE_KEY = '6LfZXEAuAAAAAMtaj-zRjWvtip38ePwkT3u0A-Ev';
const isLocal = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
if (isLocal) (self as any).FIREBASE_APPCHECK_DEBUG_TOKEN = true;
if (APP_CHECK_SITE_KEY || isLocal) {
  initializeAppCheck(app, { provider: new ReCaptchaEnterpriseProvider(APP_CHECK_SITE_KEY || 'debug'), isTokenAutoRefreshEnabled: true });
}
export const auth = getAuth(app);
// Firestore keeps its own offline copy, so edits made without a connection upload when it comes back.
export const db = initializeFirestore(app, {
  // Project records have optional fields (client, address...) that are undefined when blank; leave them out.
  ignoreUndefinedProperties: true,
  localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
});
// Files too big for Firestore (Groundwork Field visit packages). Rules: storage.rules.
export const storage = getStorage(app);
