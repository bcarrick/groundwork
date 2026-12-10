#!/usr/bin/env node
// Copies lidar_analyze.py (USGS 3DEP lidar for Property Capture) from Groundwork Native, where it is edited, into
// src-tauri/resources, which the app embeds. Both apps run the same file; each passes its own User-Agent.
//
//   node scripts/lidar/sync-lidar-script.mjs [path/to/groundwork-native]          copy it
//   node scripts/lidar/sync-lidar-script.mjs [path/to/groundwork-native] --check  exit 1 if the copy differs
//
// The Native repo defaults to ../groundwork-native next to the groundwork monorepo.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const args = process.argv.slice(2);
const check = args.includes('--check');
const nativeRepo = resolve(args.find((a) => !a.startsWith('--')) ?? join(root, '..', '..', '..', 'groundwork-native'));
const source = join(nativeRepo, 'Sources', 'GroundworkCore', 'Resources', 'lidar_analyze.py');
const target = join(root, 'src-tauri', 'resources', 'lidar_analyze.py');

if (!existsSync(source)) {
  console.error(`Can't find ${source}. Pass the groundwork-native repo path.`);
  process.exit(1);
}
const text = readFileSync(source, 'utf8');
if (check) {
  if ((existsSync(target) ? readFileSync(target, 'utf8') : '') !== text) {
    console.error('src-tauri/resources/lidar_analyze.py differs from Groundwork Native. Run: npm run lidar:sync');
    process.exit(1);
  }
  console.log('lidar_analyze.py matches Groundwork Native.');
} else {
  writeFileSync(target, text);
  console.log(`Copied lidar_analyze.py from ${source}`);
}
