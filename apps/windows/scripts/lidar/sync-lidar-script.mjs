#!/usr/bin/env node
// Copies lidar_analyze.py (USGS 3DEP lidar for Property Capture) from Landscape Logics for Mac, where it is edited, into
// src-tauri/resources, which the app embeds. Both apps run the same file; each passes its own User-Agent.
//
//   node scripts/lidar/sync-lidar-script.mjs [path/to/mac-app]          copy it
//   node scripts/lidar/sync-lidar-script.mjs [path/to/mac-app] --check  exit 1 if the copy differs
//
// Landscape Logics for Mac is apps/mac in this monorepo.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const args = process.argv.slice(2);
const check = args.includes('--check');
const nativeRepo = resolve(args.find((a) => !a.startsWith('--')) ?? join(root, '..', 'mac'));
const source = join(nativeRepo, 'Sources', 'GroundworkCore', 'Resources', 'lidar_analyze.py');
const target = join(root, 'src-tauri', 'resources', 'lidar_analyze.py');

if (!existsSync(source)) {
  console.error(`Can't find ${source}. Pass the Landscape Logics for Mac folder.`);
  process.exit(1);
}
const text = readFileSync(source, 'utf8');
if (check) {
  if ((existsSync(target) ? readFileSync(target, 'utf8') : '') !== text) {
    console.error('src-tauri/resources/lidar_analyze.py differs from Landscape Logics for Mac. Run: npm run lidar:sync');
    process.exit(1);
  }
  console.log('lidar_analyze.py matches Landscape Logics for Mac.');
} else {
  writeFileSync(target, text);
  console.log(`Copied lidar_analyze.py from ${source}`);
}
