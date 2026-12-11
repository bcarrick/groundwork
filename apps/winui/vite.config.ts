import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { buildStamp } from '../../scripts/build-stamp.mjs';

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));

// The page that the WinUI 3 app (Groundwork.WinUI) shows in its WebView2. `npm run build` writes dist/, which the
// C# project copies next to Groundwork.exe as Web\ and serves as http://tauri.localhost (see MainWindow.cs).
export default defineConfig({
  plugins: [react()],
  base: './',
  // Which build this is: written into each Property Capture (packages/studio/src/app/buildInfo.ts).
  define: buildStamp('Groundwork Windows', here('./package.json')),
  resolve: {
    alias: {
      '@groundwork/edition': here('./edition.tsx'),
      '@groundwork/platform': here('./platform.ts'),
      '@groundwork/studio': here('../../packages/studio/src'),
    },
  },
  clearScreen: false,
  server: { port: 1430, strictPort: true },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 4000,
    outDir: 'dist',
  },
});
