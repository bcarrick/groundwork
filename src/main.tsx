import { createRoot } from 'react-dom/client';
import './ui/styles.css';
import { App } from './ui/App';
import { installShortcuts } from './app/commands';
import { parseProjectText, startAutosave } from './app/persistence';
import { isTauri, readProjectFileNative, takeStartupProjectPathNative } from './app/desktop';

import { startBridgeIfEnabled } from './agent/bridge';

installShortcuts();
startBridgeIfEnabled();
startAutosave();
createRoot(document.getElementById('root')!).render(<App />);

//Debug handle for the browser console.
import { store } from './app/store';
import * as VP from './three/Viewport3D';
if (import.meta.env.DEV) (window as any).__gw = { store, get viewport() { return VP.viewport; } };

// If launched by double-clicking a .gwnative / .groundwork.json file in Windows Explorer, open it directly.
if (isTauri()) {
  void (async () => {
    const startupPath = await takeStartupProjectPathNative();
    if (!startupPath) return;
    try {
      const text = await readProjectFileNative(startupPath);
      const proj = parseProjectText(text);
      store.loadProject(proj);
      const fname = startupPath.split(/[\\/]/).pop() || startupPath;
      store.toast(`Opened ${fname}`, 'success');
    } catch (e) {
      store.toast('Could not open startup file: ' + (e instanceof Error ? e.message : String(e)), 'error');
    }
  })();
}
