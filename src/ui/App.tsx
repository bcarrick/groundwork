import { useEffect, useState } from 'react';
import { store, useStore } from '../app/store';
import { forceCloseApp, isCloseBypassed } from '../app/commands';
import { flushSave } from '../app/persistence';
import { onCloseRequestedNative, setWindowTitleNative } from '../app/desktop';
import { Home } from './Home';
import { Editor } from './Editor';
import { MobileEditor } from './MobileEditor';
import { useMobileLayout } from './device';
import './mobile.css';
import { Dialogs } from './Dialogs';
import { PropertyCaptureHost } from '../gis/PropertyCaptureDialog';
import { SignIn, SignInBusy } from './SignIn';
import { useAuth } from '../cloud/auth';
import { startUserSession } from '../cloud/session';

export function App() {
  const screen = useStore((s) => s.screen);
  const projectName = useStore((s) => s.project.name);
  const dirty = useStore((s) => s.dirty);
  const toasts = useStore((s) => s.toasts);
  const auth = useAuth();
  const mobile = useMobileLayout();
  useEffect(() => {
    store.set({ viewOnly: mobile });
    document.documentElement.classList.toggle('mobile', mobile);
  }, [mobile]);
  const userId = auth.status === 'signed-in' ? auth.user?.uid ?? null : null;
  const [readyFor, setReadyFor] = useState<string | null>(null);
  const [progress, setProgress] = useState('Opening your projects…');

  // After sign-in, switch to the account's storage and merge with the cloud before showing the projects.
  // A slow or offline connection doesn't block: after 12 s the app opens and sync carries on.
  useEffect(() => {
    if (!userId || !auth.user) {
      setReadyFor(null);
      return;
    }
    let cancelled = false;
    setProgress('Opening your projects…');
    const timeout = new Promise((r) => setTimeout(r, 12_000));
    void Promise.race([startUserSession(auth.user, (m) => !cancelled && setProgress(m)), timeout])
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) setReadyFor(userId);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId]);

  useEffect(() => {
    const title = screen === 'editor' ? `${dirty ? '● ' : ''}${projectName || 'Untitled'} — Groundwork` : 'Groundwork';
    document.title = title;
    void setWindowTitleNative(title);
  }, [screen, projectName, dirty]);

  useEffect(() => {
    const onUnload = (e: BeforeUnloadEvent) => {
      void flushSave().catch(() => undefined);
      const s = store.get();
      if (!isCloseBypassed() && s.screen === 'editor' && s.dirty) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', onUnload);

    let unlisten: (() => void) | null = null;
    let active = true;
    void onCloseRequestedNative(
      () => {
        const s = store.get();
        return !isCloseBypassed() && s.screen === 'editor' && s.dirty;
      },
      () => {
        // Show the Save / Don't Save / Cancel modal in the foreground
        store.set({
          presentation: false,
          dialog: {
            kind: 'unsaved-changes',
            data: {
              action: 'close-app',
              proceed: () => forceCloseApp(),
            },
          },
        });
      },
    ).then((fn) => {
      if (active) unlisten = fn;
      else fn();
    });

    return () => {
      active = false;
      window.removeEventListener('beforeunload', onUnload);
      unlisten?.();
    };
  }, []);

  const gate =
    auth.status === 'loading' ? (
      <SignInBusy message="Loading…" />
    ) : auth.status !== 'signed-in' ? (
      <SignIn auth={auth} />
    ) : readyFor !== userId ? (
      <SignInBusy message={progress} />
    ) : null;

  return (
    <>
      {gate ?? (
        <>
          {screen === 'home' ? <Home /> : mobile ? <MobileEditor /> : <Editor />}
          <Dialogs />
          <PropertyCaptureHost />
        </>
      )}
      <div className="toasts">
        {toasts.map((t) => (
          <div key={t.id} className={'toast ' + t.kind} role="status">
            <span>{t.text}</span>
            {t.action && (
              <button
                className="toast-action"
                onClick={() => {
                  t.action!.run();
                  store.dismissToast(t.id);
                }}
              >
                {t.action.label}
              </button>
            )}
          </div>
        ))}
      </div>
    </>
  );
}
