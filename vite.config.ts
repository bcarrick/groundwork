import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';

// `npm run build:single` produces one self-contained index.html (used for client presentation exports).
export default defineConfig(({ mode }) => ({
  plugins: mode === 'single' ? [react(), viteSingleFile()] : [react()],
  server: { port: 5178, strictPort: true },
  // Pre-bundle the Firebase entry points together so they share one @firebase/app (App Check registers on it).
  optimizeDeps: { include: ['firebase/app', 'firebase/auth', 'firebase/firestore', 'firebase/app-check', 'firebase/ai', 'firebase/storage'] },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 4000,
    outDir: mode === 'single' ? 'dist-single' : 'dist',
  },
}));
