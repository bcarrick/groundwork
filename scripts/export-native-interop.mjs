#!/usr/bin/env node
// Bundles the code Groundwork Native (Mac) runs from this app (scripts/native-interop-entry.ts: converting projects
// between this app's shape, as stored in the cloud, and the shared .gwnative shape, and summarizing a project for
// its cloud record) into one script for JavaScriptCore, and writes it into the Native repo. Edit the TypeScript
// here, never the bundle there.
//
//   node scripts/export-native-interop.mjs [path/to/groundwork-native]          write web-interop.js
//   node scripts/export-native-interop.mjs [path/to/groundwork-native] --check  exit 1 if it is out of date
//
// The Native repo defaults to ../groundwork-native next to this repo.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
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
  input: join(root, 'scripts', 'native-interop-entry.ts'),
  platform: 'neutral',
  resolve: { mainFields: ['module', 'main'] },
  logLevel: 'warn',
});
const { output } = await bundle.generate({ format: 'iife', name: 'GroundworkInterop' });
const text =
  '// Generated from the Groundwork web app by scripts/export-native-interop.mjs there. Do not edit.\n' +
  '// GroundworkInterop: toSharedFile, fromSharedFile, metaFromProject (see scripts/native-interop-entry.ts).\n' +
  output[0].code;

if (check) {
  if ((existsSync(target) ? readFileSync(target, 'utf8') : '') !== text) {
    console.error('web-interop.js differs from this app’s code. Run: npm run interop:native');
    process.exit(1);
  }
  console.log('web-interop.js is up to date.');
} else {
  writeFileSync(target, text);
  console.log(`Wrote ${target} (${Math.round(text.length / 1024)} KB).`);
}
