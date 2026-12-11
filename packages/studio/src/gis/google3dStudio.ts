// Google 3D views for Studio (web, Windows, Field's Studio): the shared renderer with Vite's copies of
// the Draco decoder. propertyCapture.ts loads this with import().
import dracoWrapperUrl from 'three/examples/jsm/libs/draco/gltf/draco_wasm_wrapper.js?url';
import dracoWasmUrl from 'three/examples/jsm/libs/draco/gltf/draco_decoder.wasm?url';
import { captureGoogle3DViews as capture } from './google3dTiles';

export function captureGoogle3DViews(p: Omit<Parameters<typeof capture>[0], 'dracoPaths'>) {
  return capture({ ...p, dracoPaths: { js: dracoWrapperUrl, wasm: dracoWasmUrl } });
}
