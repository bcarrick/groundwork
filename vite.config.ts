import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';

function fieldOffline(): Plugin {
  return {
    name: 'groundwork-field-offline',
    configureServer(server) {
      server.middlewares.use((req, _res, next) => {
        if (/^\/field(?:\/|\/inbox)?(?:\?|$)/.test(req.url ?? '')) {
          req.url = '/field.html' + ((req.url ?? '').includes('?') ? '?' + req.url!.split('?')[1] : '');
        }
        next();
      });
    },
    async writeBundle(options, bundle) {
      const worker = await readFile('server/field-worker.js', 'utf8');
      const fieldEntry = Object.values(bundle).find((entry) => entry.type === 'chunk' && entry.isEntry && entry.name === 'field');
      if (fieldEntry?.type !== 'chunk') throw new Error('The Field app entry is missing.');
      // Both HTML entries share modules. Include the emitted graph so Field review and opening
      // an existing project can use dynamically imported modules while disconnected.
      const shell = ['/field/', '/field/manifest.webmanifest', '/field/icon-192.png', '/field/icon-512.png',
        ...Object.keys(bundle).filter((name) => name.startsWith('assets/') && /\.(js|css)$/.test(name)).sort().map((name) => '/' + name)];
      const output = options.dir ?? 'dist';
      const stable = await Promise.all(['field.html', 'field/manifest.webmanifest', 'field/icon-192.png', 'field/icon-512.png']
        .map((name) => readFile(join(output, name))));
      const digest = createHash('sha256').update(JSON.stringify(shell)).update(worker);
      for (const file of stable) digest.update(file);
      const version = digest.digest('hex').slice(0, 16);
      const folder = join(options.dir ?? 'dist', 'field');
      await mkdir(folder, { recursive: true });
      await writeFile(join(folder, 'sw.js'), `const VERSION = "${version}";\nconst SHELL = ${JSON.stringify(shell)};\n${worker}`);
    },
  };
}

// The single-file variant is the original client presentation export.
export default defineConfig(({ mode }) => ({
  plugins: mode === 'single' ? [react(), viteSingleFile()] : mode === 'native' ? [react()] : [react(), fieldOffline()],
  server: { port: 5178, strictPort: true },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 4000,
    ...(mode === 'single' ? {} : mode === 'native' ? { rollupOptions: { input: { field: 'field.html' } } } : { rollupOptions: { input: { studio: 'index.html', field: 'field.html' } } }),
    outDir: mode === 'single' ? 'dist-single' : mode === 'native' ? 'dist-native' : 'dist',
  },
}));
