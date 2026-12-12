// Which code a web build is, for Vite's `define`: the shared Studio code reads it as __GW_BUILD__ (see
// packages/studio/src/app/buildInfo.ts) and Property Capture writes it into each capture's context.md and
// metadata.json, so a capture always says which build made it. The Mac app stamps its own in build-app.sh.
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const git = (args) => {
  try {
    return execSync(`git ${args}`, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return '';
  }
};

/** @param {string} app  The app's display name, like "Landscape Logics Web". @param {string} pkgJson  Its package.json path. */
export function buildStamp(app, pkgJson) {
  let version;
  try {
    version = JSON.parse(readFileSync(pkgJson, 'utf8')).version;
  } catch { /* no version */ }
  let commit = git('rev-parse --short HEAD') || undefined;
  if (commit && git('status --porcelain --untracked-files=no')) commit += '+changes';
  const build = git('rev-list --count HEAD') || undefined;
  return { __GW_BUILD__: JSON.stringify({ app, version, build, commit, builtAt: new Date().toISOString().slice(0, 19) + 'Z' }) };
}
