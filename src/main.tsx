import { createRoot } from 'react-dom/client';
import './ui/styles.css';
import { App } from './ui/App';
import { installShortcuts } from './app/commands';
import { startAutosave } from './app/persistence';

import { startBridgeIfEnabled } from './agent/bridge';

installShortcuts();
startBridgeIfEnabled();
startAutosave();
createRoot(document.getElementById('root')!).render(<App />);

// Debug handle for the browser console.
import { store } from './app/store';
import * as VP from './three/Viewport3D';
if (import.meta.env.DEV) (window as any).__gw = { store, get viewport() { return VP.viewport; } };
