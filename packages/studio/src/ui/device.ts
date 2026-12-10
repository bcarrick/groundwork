// Phone/tablet detection. Phones and touch-first tablets (up to iPad Pro size) get the mobile layout: a
// single-column Home and the view-only MobileEditor. Laptops, including touchscreen ones whose main pointer
// is a mouse or trackpad, keep the desktop editor.
import { useSyncExternalStore } from 'react';

const QUERY = '(max-width: 760px), (pointer: coarse) and (hover: none) and (max-width: 1400px)';
const mql = typeof window !== 'undefined' ? window.matchMedia(QUERY) : null;

// ?layout=desktop / ?layout=mobile overrides the automatic choice for this browser session (e.g. a tablet with
// a keyboard and mouse that wants the full editor). ?layout=auto clears it.
const OVERRIDE_KEY = 'groundwork.layout';
const listeners = new Set<() => void>();
(() => {
  if (typeof window === 'undefined') return;
  const q = new URLSearchParams(window.location.search).get('layout');
  if (q === 'mobile' || q === 'desktop') sessionStorage.setItem(OVERRIDE_KEY, q);
  if (q === 'auto') sessionStorage.removeItem(OVERRIDE_KEY);
})();
function override(): string | null {
  try {
    return sessionStorage.getItem(OVERRIDE_KEY);
  } catch {
    return null;
  }
}

/** Switch layouts for this session (the mobile viewer's "Open the full editor"). */
export function setLayoutOverride(v: 'mobile' | 'desktop' | null) {
  try {
    if (v) sessionStorage.setItem(OVERRIDE_KEY, v);
    else sessionStorage.removeItem(OVERRIDE_KEY);
  } catch {
    /* ignore */
  }
  listeners.forEach((l) => l());
}

/** True on a touch-first device (the automatic choice, ignoring any override). */
export function isTouchDevice(): boolean {
  return !!mql?.matches;
}

export function isMobileLayout(): boolean {
  const o = override();
  if (o === 'mobile') return true;
  if (o === 'desktop') return false;
  return !!mql?.matches;
}

export function useMobileLayout(): boolean {
  return useSyncExternalStore(
    (cb) => {
      mql?.addEventListener('change', cb);
      listeners.add(cb);
      return () => {
        mql?.removeEventListener('change', cb);
        listeners.delete(cb);
      };
    },
    isMobileLayout,
    () => false,
  );
}
