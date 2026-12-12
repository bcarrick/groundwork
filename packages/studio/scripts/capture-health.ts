// Compares Property Captures over time from their capture-log.json files:
//
//   npm run capture:health -w @landscapelogics/studio -- "<folder of captures>" [more folders] [--log]
//
// Finds every capture-log.json under the folders (a capture folder, or a folder holding captures), prints
// one row per capture (health score, sources that worked/failed, the biggest miss), then, for each address
// captured more than once, what changed between its last two captures. --log appends the rows to the
// reference fixture's health.md (tests/fixtures/reference-capture/), next to the design scores.
import { appendFileSync, existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CAPTURE_LOG_JSON, HEALTH_TABLE_HEADER, compareCaptureLogs, healthRow, type CaptureLog } from '../src/gis/captureLog';

const args = process.argv.slice(2);
const log = args.includes('--log');
const roots = args.filter((a) => !a.startsWith('--')).map((a) => resolve(process.env.INIT_CWD ?? '.', a));
if (!roots.length) {
  console.error('Usage: npm run capture:health -w @landscapelogics/studio -- <folder of captures> [--log]');
  process.exit(2);
}

const found: CaptureLog[] = [];
const walk = (dir: string, depth: number) => {
  const file = join(dir, CAPTURE_LOG_JSON);
  if (existsSync(file)) {
    try {
      found.push(JSON.parse(readFileSync(file, 'utf8')) as CaptureLog);
    } catch (e) {
      console.warn(`Skipping ${file}: ${(e as Error).message}`);
    }
    return;
  }
  if (depth <= 0) return;
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    try {
      if (statSync(p).isDirectory()) walk(p, depth - 1);
    } catch {
      /* unreadable */
    }
  }
};
for (const r of roots) walk(r, 3);
if (!found.length) {
  console.error('No capture-log.json found. Captures made before capture logs existed have none: capture again.');
  process.exit(1);
}
found.sort((a, b) => a.address.localeCompare(b.address) || a.createdAt.localeCompare(b.createdAt));

const rows = found.map(healthRow);
console.log([...HEALTH_TABLE_HEADER, ...rows].join('\n'));

const byAddress = new Map<string, CaptureLog[]>();
for (const l of found) byAddress.set(l.address, [...(byAddress.get(l.address) ?? []), l]);
for (const [address, list] of byAddress) {
  if (list.length < 2) continue;
  const [a, b] = list.slice(-2);
  console.log(`\n${address}: ${a.createdAt.slice(0, 16)} → ${b.createdAt.slice(0, 16)}`);
  for (const line of compareCaptureLogs(a, b)) console.log(`- ${line}`);
}

if (log) {
  const out = fileURLToPath(new URL('../tests/fixtures/reference-capture/health.md', import.meta.url));
  if (!existsSync(out)) {
    writeFileSync(out, `# Capture health over time\n\nOne row per capture logged with \`npm run capture:health -- <folder> --log\`.\n\n${HEALTH_TABLE_HEADER.join('\n')}\n`);
  }
  const have = readFileSync(out, 'utf8');
  const fresh = rows.filter((r) => !have.includes(r));
  if (fresh.length) appendFileSync(out, `${fresh.join('\n')}\n`);
  console.log(`\nLogged ${fresh.length} new row${fresh.length === 1 ? '' : 's'} to ${out}`);
}
