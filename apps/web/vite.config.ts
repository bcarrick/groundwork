import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { buildStamp } from '../../scripts/build-stamp.mjs';
import { viteSingleFile } from 'vite-plugin-singlefile';

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));

// `npm run build:single` produces one self-contained index.html (used for client presentation exports).
export default defineConfig(({ mode }) => ({
  plugins: mode === 'single' ? [react(), viteSingleFile()] : [react()],
  // The shared Studio code imports this app's edition and platform layer by these names.
  // Which build this is: written into each Property Capture (packages/studio/src/app/buildInfo.ts).
  define: buildStamp('Landscape Logics Web', here('./package.json')),
  resolve: {
    alias: {
      '@landscapelogics/edition': here('./edition.tsx'),
      '@landscapelogics/platform': here('./platform.ts'),
      '@landscapelogics/studio': here('../../packages/studio/src'),
    },
  },
  server: { port: 5178, strictPort: true },
  // Pre-bundle the Firebase entry points together so they share one @firebase/app (App Check registers on it).
  optimizeDeps: { include: ['firebase/app', 'firebase/auth', 'firebase/firestore', 'firebase/app-check', 'firebase/functions', 'firebase/storage'] },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 4000,
    outDir: mode === 'single' ? 'dist-single' : 'dist',
  },
}));
