import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { buildStamp } from '../../scripts/build-stamp.mjs';
import { viteSingleFile } from 'vite-plugin-singlefile';

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig(({ mode }) => ({
  plugins: mode === 'single' ? [react(), viteSingleFile()] : [react()],
  // The shared Studio code imports this app's edition and platform layer by these names.
  // Which build this is: written into each Property Capture (packages/studio/src/app/buildInfo.ts).
  define: buildStamp('Landscape Logics for Windows (Tauri)', here('./package.json')),
  resolve: {
    alias: {
      '@landscapelogics/edition': here('./edition.tsx'),
      '@landscapelogics/platform': here('./platform.ts'),
      '@landscapelogics/studio': here('../../packages/studio/src'),
    },
  },
  // .env.local at the repository root holds the desktop sign-in secret (VITE_LL_DESKTOP_OAUTH_CLIENT_SECRET).
  envDir: here('../..'),
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    watch: {
      ignored: ['**/src-tauri/**'],
    },
  },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 4000,
    outDir: mode === 'single' ? 'dist-single' : 'dist',
  },
}));
