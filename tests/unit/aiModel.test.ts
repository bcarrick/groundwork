// Keeps the Gemini model name in one place: ai-model.txt is the source of truth for the app default and the
// README (the native Groundwork Field repo carries the same file). Fails on any stray or retired model string.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const root = new URL('../../', import.meta.url);
const read = (p: string) => readFileSync(new URL(p, root), 'utf8');
const MODEL = read('ai-model.txt').trim();
const src = read('src/ai/gemini.ts');

test('web default model matches ai-model.txt', () => {
  assert.match(MODEL, /^gemini-[\w.-]+$/);
  assert.equal(/export const DEFAULT_MODEL = '([^']+)'/.exec(src)?.[1], MODEL);
});

test('fallback list starts with the default and only holds known free-tier models', () => {
  assert.match(src, /FALLBACK_MODELS = \[DEFAULT_MODEL,/);
  const list = [...(/FALLBACK_MODELS = \[([^\]]*)\]/.exec(src)?.[1] ?? '').matchAll(/'(gemini-[^']+)'/g)].map((m) => m[1]);
  for (const m of list) assert.ok(['gemini-3.5-flash-lite', 'gemini-3.8-flash'].includes(m), `unexpected fallback ${m}`);
});

test('no retired model names in src or the README', () => {
  assert.doesNotMatch(src, /hydrogen/);
  assert.doesNotMatch(read('README.md'), /hydrogen/);
});

test('AI calls use the separate AI Firebase app, not the main one', () => {
  assert.match(src, /import \{ aiApp \} from '..\/cloud\/firebase'/);
  assert.match(src, /getAI\(aiApp,/);
  assert.doesNotMatch(src, /getAI\(app,/);
});
