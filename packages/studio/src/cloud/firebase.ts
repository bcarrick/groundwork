// Firebase setup: Google sign-in (Auth), per-user cloud storage (Firestore) and files (Storage).
//
// The web config below is public by design: Firebase protects data with security rules (firestore.rules),
// not by hiding this key. Who may sign in is the owner below plus the people on the access list in Firestore
// (access/{email}), which admins edit from the app's Manage access screen; firestore.rules enforces it.
import { initializeApp } from 'firebase/app';
import { initializeAppCheck, ReCaptchaEnterpriseProvider } from 'firebase/app-check';
import { getAuth } from 'firebase/auth';
import { connectFirestoreEmulator, initializeFirestore, persistentLocalCache, persistentMultipleTabManager } from 'firebase/firestore';
import { getStorage } from 'firebase/storage';

const firebaseConfig = {
  apiKey: 'AIzaSyBtI-vFrwXOfotVapSvv8840-Ny9Ed_0q8',
  authDomain: 'armstrong-property-care-55f43.firebaseapp.com',
  projectId: 'armstrong-property-care-55f43',
  storageBucket: 'armstrong-property-care-55f43.firebasestorage.app',
  messagingSenderId: '286435275079',
  appId: '1:286435275079:web:17cce52450fca46c1d9c62',
};

/**
 * Google sign-in in Groundwork Windows (src/cloud/desktopSignIn.ts) uses an OAuth client of type "Desktop app" in
 * this Firebase project's Google Cloud console (APIs & Services > Credentials). Google treats a desktop client's
 * secret as public, since it ships inside every installed copy, so both values go here. Empty = not set up yet.
 */
export const DESKTOP_OAUTH_CLIENT_ID = '286435275079-otdmtdvnaoud4u6v61nuo2k54kde5iq2.apps.googleusercontent.com';
export const DESKTOP_OAUTH_CLIENT_SECRET = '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';

/** Always allowed and always an admin (also hard-coded in firestore.rules, so the list can't lock it out). */
export const OWNER_EMAIL = 'armstrongpropertycareco@gmail.com';

export const app = initializeApp(firebaseConfig);

/**
 * Second Firebase project used ONLY for Firebase AI Logic (Gemini Developer API), so Gemini stays on the free tier
 * while the main project (Storage, Firestore, Auth) is on Blaze with billing. Never link billing to this project.
 * Public by design, like the config above. Used by src/ai/gemini.ts via getAI(aiApp, ...).
 */
const aiFirebaseConfig = {
  apiKey: 'AIzaSyDND2Lo-lBSqW9v-pL8FvYbz3Vmx6gRs5E',
  authDomain: 'armstrong-property-care-ai.firebaseapp.com',
  projectId: 'armstrong-property-care-ai',
  storageBucket: 'armstrong-property-care-ai.firebasestorage.app',
  messagingSenderId: '636420286281',
  appId: '1:636420286281:web:b9cd525f604e235b965c98',
};
export const aiApp = initializeApp(aiFirebaseConfig, 'ai');
/** reCAPTCHA Enterprise site key for the AI project's web app (App Check > Apps). Empty = App Check not set up there yet. */
export const AI_APP_CHECK_SITE_KEY = '';
if (AI_APP_CHECK_SITE_KEY) {
  initializeAppCheck(aiApp, { provider: new ReCaptchaEnterpriseProvider(AI_APP_CHECK_SITE_KEY), isTokenAutoRefreshEnabled: true });
}

/**
 * App Check protects the Gemini API (Firebase AI Logic enforces it). Create a reCAPTCHA Enterprise key in the
 * Firebase console (Security → App Check → Apps → this web app) and paste its site key here. On localhost the
 * debug provider is used instead: the browser console prints a debug token to register under Manage debug tokens.
 */
export const APP_CHECK_SITE_KEY = '6LfZXEAuAAAAAMtaj-zRjWvtip38ePwkT3u0A-Ev';
const isLocal = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
if (isLocal) (self as any).FIREBASE_APPCHECK_DEBUG_TOKEN = true;
// Local testing only: `VITE_FIRESTORE_EMULATOR=127.0.0.1:8080 npm run dev` talks to the Firestore emulator instead
// (no App Check there).
const emulator = import.meta.env.DEV ? (import.meta.env.VITE_FIRESTORE_EMULATOR as string | undefined) : undefined;
if ((APP_CHECK_SITE_KEY || isLocal) && !emulator) {
  initializeAppCheck(app, { provider: new ReCaptchaEnterpriseProvider(APP_CHECK_SITE_KEY || 'debug'), isTokenAutoRefreshEnabled: true });
}
export const auth = getAuth(app);
// Firestore keeps its own offline copy, so edits made without a connection upload when it comes back.
export const db = initializeFirestore(app, {
  // Project records have optional fields (client, address...) that are undefined when blank; leave them out.
  ignoreUndefinedProperties: true,
  localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
});
if (emulator) {
  const [host, port] = emulator.split(':');
  connectFirestoreEmulator(db, host, Number(port));
}
// Files too big for Firestore (Groundwork Field visit packages). Rules: storage.rules.
export const storage = getStorage(app);
