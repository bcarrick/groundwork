import { useEffect } from 'react';
import { store, useStore } from '../app/store';
import { Home } from './Home';
import { Editor } from './Editor';
import { Dialogs } from './Dialogs';

export function App() {
  const screen = useStore((s) => s.screen);
  const toasts = useStore((s) => s.toasts);
  useEffect(() => {
    const onUnload = (e: BeforeUnloadEvent) => {
      if (store.get().dirty) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', onUnload);
    return () => window.removeEventListener('beforeunload', onUnload);
  }, []);
  return (
    <>
      {screen === 'home' ? <Home /> : <Editor />}
      <Dialogs />
      <div className="toasts">
        {toasts.map((t) => (
          <div key={t.id} className={'toast ' + t.kind}>
            {t.text}
          </div>
        ))}
      </div>
    </>
  );
}
