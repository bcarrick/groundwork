// Sign-in state for the whole app: who is signed in, and whether they're allowed in.
import { useSyncExternalStore } from 'react';
import { GoogleAuthProvider, onAuthStateChanged, signInWithPopup, signInWithRedirect, signOut as fbSignOut, type User } from 'firebase/auth';
import { auth, isAllowed } from './firebase';

export type AuthStatus = 'loading' | 'signed-out' | 'denied' | 'signed-in';
export interface AuthState {
  status: AuthStatus;
  user: User | null;
  error: string | null;
}

let state: AuthState = { status: 'loading', user: null, error: null };
const listeners = new Set<() => void>();
function setState(p: Partial<AuthState>) {
  state = { ...state, ...p };
  listeners.forEach((l) => l());
}

onAuthStateChanged(auth, (user) => {
  setState({ user, status: !user ? 'signed-out' : isAllowed(user) ? 'signed-in' : 'denied', error: null });
});

export function useAuth(): AuthState {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
  );
}

export function currentUser(): User | null {
  return state.status === 'signed-in' ? state.user : null;
}

/** Google sign-in in a popup; falls back to a full-page redirect where popups are blocked. */
export async function signInWithGoogle(): Promise<void> {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  setState({ error: null });
  try {
    await signInWithPopup(auth, provider);
  } catch (e) {
    const code = (e as { code?: string }).code ?? '';
    if (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment') {
      await signInWithRedirect(auth, provider);
      return;
    }
    if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') return;
    setState({ error: friendlyError(code, e) });
  }
}

export async function signOut(): Promise<void> {
  await fbSignOut(auth);
}

function friendlyError(code: string, e: unknown): string {
  switch (code) {
    case 'auth/network-request-failed':
      return "Couldn't reach Google. Check your connection and try again.";
    case 'auth/unauthorized-domain':
      return 'This web address isn’t authorized for sign-in yet. Add it under Authentication → Settings → Authorized domains in the Firebase console.';
    case 'auth/operation-not-allowed':
      return 'Google sign-in isn’t turned on for this project yet. Enable it under Authentication → Sign-in method in the Firebase console.';
    default:
      return 'Sign-in failed: ' + (e instanceof Error ? e.message : String(e));
  }
}
