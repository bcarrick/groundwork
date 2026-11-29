import { createRoot } from 'react-dom/client';
import './ui/styles.css';
import { App } from './ui/App';
import { installShortcuts, saveNow, newProjectFlow, importFlow, exportFlow } from './app/commands';
import { installMacMenu } from './platform/mac';
import { isTyping } from './plan/PlanCanvas';
import { startAutosave, saveProject } from './app/persistence';

import { startBridgeIfEnabled } from './agent/bridge';

installShortcuts();
startBridgeIfEnabled();
startAutosave();
createRoot(document.getElementById('root')!).render(<App />);

// Native menu bar commands (Mac app only).
installMacMenu({
  newProject: () => newProjectFlow(),
  projects: () => store.set({ screen: 'home' }),
  importProject: () => importFlow(),
  save: () => store.get().screen === 'editor' && saveNow(),
  exportProject: () => exportFlow(),
  undo: () => (isTyping() ? document.execCommand('undo') : store.undo()),
  redo: () => (isTyping() ? document.execCommand('redo') : store.redo()),
  // Saves unsaved changes when the app quits.
  beforeQuit: async () => {
    const s = store.get();
    if (s.screen === 'editor' && s.dirty) await saveProject();
  },
});

// Debug handle for the browser console.
import { store } from './app/store';
import * as VP from './three/Viewport3D';
if (import.meta.env.DEV) (window as any).__gw = { store, get viewport() { return VP.viewport; } };
