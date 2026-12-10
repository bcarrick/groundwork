#!/usr/bin/env node
// Bundles the code Groundwork Native (Mac) runs from this app (packages/studio/scripts/native-interop-entry.ts: converting projects
// between this app's shape, as stored in the cloud, and the shared .gwnative shape, and summarizing a project for
// its cloud record) into one script for JavaScriptCore, and writes it into the Native repo, with the Blender export
// package's fixed files (build_blend.py and its launchers). Edit them here, never the copies there.
//
//   node scripts/export-native-interop.mjs [path/to/groundwork-native]          write web-interop.js
//   node scripts/export-native-interop.mjs [path/to/groundwork-native] --check  exit 1 if it is out of date
//
// The Native repo defaults to ../groundwork-native next to this repo.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { rolldown } from 'rolldown';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const check = args.includes('--check');
const nativeRepo = resolve(args.find((a) => !a.startsWith('--')) ?? join(root, '..', 'groundwork-native'));
const target = join(nativeRepo, 'Sources', 'GroundworkCore', 'Resources', 'web-interop.js');
if (!existsSync(dirname(target))) {
  console.error(`Can't find ${dirname(target)}. Pass the groundwork-native repo path.`);
  process.exit(1);
}

const bundle = await rolldown({
  input: join(root, 'packages', 'studio', 'scripts', 'native-interop-entry.ts'),
  // Module comments in the output name paths from the shared package (src/...), as before the monorepo.
  cwd: join(root, 'packages', 'studio'),
  platform: 'neutral',
  resolve: { mainFields: ['module', 'main'] },
  logLevel: 'warn',
});
const { output } = await bundle.generate({ format: 'iife', name: 'GroundworkInterop' });
const text =
  '// Generated from the Groundwork web app by scripts/export-native-interop.mjs there. Do not edit.\n' +
  '// GroundworkInterop: toSharedFile, fromSharedFile, metaFromProject (see scripts/native-interop-entry.ts).\n' +
  output[0].code;

// The "Export for Blender" package's fixed files (packages/studio/src/presentation/blender), which the Mac puts in its own package
// exactly as this app does.
const blenderDir = join(root, 'packages', 'studio', 'src', 'presentation', 'blender');
const blenderTarget = join(dirname(target), 'blender');
const blenderFiles = ['build_blend.py', 'README.txt', 'Build-Blend-File.command', 'Build-Blend-File.bat'];

if (check) {
  let stale = false;
  if ((existsSync(target) ? readFileSync(target, 'utf8') : '') !== text) {
    console.error('web-interop.js differs from this app’s code. Run: npm run interop:native');
    stale = true;
  }
  for (const f of blenderFiles) {
    const there = join(blenderTarget, f);
    if (!existsSync(there) || readFileSync(there, 'utf8') !== readFileSync(join(blenderDir, f), 'utf8')) {
      console.error(`blender/${f} differs from this app’s. Run: npm run interop:native`);
      stale = true;
    }
  }
  if (stale) process.exit(1);
  console.log('web-interop.js and the Blender package files are up to date.');
} else {
  writeFileSync(target, text);
  console.log(`Wrote ${target} (${Math.round(text.length / 1024)} KB).`);
  mkdirSync(blenderTarget, { recursive: true });
  for (const f of blenderFiles) writeFileSync(join(blenderTarget, f), readFileSync(join(blenderDir, f), 'utf8'));
  console.log(`Wrote the Blender package files to ${blenderTarget}.`);
}
