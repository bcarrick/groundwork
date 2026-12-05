import { useEffect } from 'react';
import { store, useStore } from '../app/store';
import { forceCloseApp, isCloseBypassed } from '../app/commands';
import { flushSave } from '../app/persistence';
import { onCloseRequestedNative, setWindowTitleNative } from '../app/desktop';
import { Home } from './Home';
import { Editor } from './Editor';
import { Dialogs } from './Dialogs';

export function App() {
  const screen = useStore((s) => s.screen);
  const projectName = useStore((s) => s.project.name);
  const dirty = useStore((s) => s.dirty);
  const toasts = useStore((s) => s.toasts);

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

  return (
    <>
      {screen === 'home' ? <Home /> : <Editor />}
      <Dialogs />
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
