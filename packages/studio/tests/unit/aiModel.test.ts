// Keeps the Gemini model name in one place: ai-model.txt is the source of truth for the app default and the
// README (the native Landscape Logics Field repo carries the same file). Fails on any stray or retired model string.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const root = new URL('../../', import.meta.url);
const read = (p: string) => readFileSync(new URL(p, root), 'utf8');
// ai-model.txt sits at the top of the monorepo, two folders above this package.
const MODEL = read('../../ai-model.txt').trim();
const src = read('src/ai/gemini.ts');
// The model names live with the other shared AI rules (Landscape Logics for Mac reads them from there too).
const models = read('src/ai/designPrompts.ts');

test('web default model matches ai-model.txt', () => {
  assert.match(MODEL, /^gemini-[\w.-]+$/);
  assert.equal(/export const DEFAULT_MODEL = '([^']+)'/.exec(models)?.[1], MODEL);
});

test('fallback list starts with the default and only holds known free-tier models', () => {
  assert.match(models, /FALLBACK_MODELS = \[DEFAULT_MODEL,/);
  const list = [...(/FALLBACK_MODELS = \[([^\]]*)\]/.exec(models)?.[1] ?? '').matchAll(/'(gemini-[^']+)'/g)].map((m) => m[1]);
  for (const m of list) assert.ok(['gemini-3.5-flash-lite', 'gemini-3.8-flash'].includes(m), `unexpected fallback ${m}`);
});

test('no retired model names in src or the README', () => {
  assert.doesNotMatch(src, /hydrogen/);
  assert.doesNotMatch(models, /hydrogen/);
  assert.doesNotMatch(read('../../README.md'), /hydrogen/);
});

test('AI calls go through the designGenerate Cloud Function, never a client-side Gemini SDK', () => {
  assert.match(src, /callable<[^>]*>\('designGenerate'/);
  assert.doesNotMatch(src, /from 'firebase\/ai'/);
  assert.doesNotMatch(read('src/cloud/firebase.ts'), /armstrong-property-care-ai|aiApp/);
});

test('the server allows exactly the models the web app asks for', () => {
  const server = read('../../apps/web/functions/src/model.ts');
  const allowed = [...(/DESIGN_MODELS = \[([^\]]*)\]/.exec(server)?.[1] ?? '').matchAll(/'(gemini-[^']+)'/g)].map((m) => m[1]).sort();
  const fallback = [...(/FALLBACK_MODELS = \[([^\]]*)\]/.exec(models)?.[1] ?? '').matchAll(/'(gemini-[^']+)'/g)].map((m) => m[1]);
  const build = /export const BUILD_MODEL = '([^']+)'/.exec(models)?.[1] ?? '';
  const wanted = [...new Set([MODEL, ...fallback, build])].sort();
  assert.deepEqual(allowed, wanted);
  assert.equal(/SUMMARY_MODEL = '([^']+)'/.exec(server)?.[1], MODEL);
});
