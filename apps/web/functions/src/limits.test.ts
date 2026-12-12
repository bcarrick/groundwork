import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyLimits } from './rateLimit.js';
import { validateDesignRequest } from './validate.js';

const minute = { name: 'per minute', windowSeconds: 60, max: 2 };

test('counts within a window and blocks past the limit', () => {
  let stored = {};
  for (let i = 0; i < 2; i++) {
    const r = applyLimits(stored, [minute], 1_000);
    assert.ok('windows' in r);
    stored = r.windows;
  }
  const blocked = applyLimits(stored, [minute], 31_000);
  assert.ok('blocked' in blocked);
  assert.equal(blocked.retryAfterSeconds, 30);
});

test('a new window starts after the old one ends', () => {
  const r = applyLimits({ 'per minute': { start: 0, count: 2 } }, [minute], 60_000);
  assert.ok('windows' in r);
  assert.deepEqual(r.windows['per minute'], { start: 60_000, count: 1 });
});

const ok = {
  model: 'gemini-3.1-flash-lite',
  systemInstruction: 'rules',
  responseSchema: { type: 'object' },
  contents: [{ role: 'user', parts: [{ text: 'hi' }, { inlineData: { mimeType: 'image/png', data: 'AAAA' } }] }],
};

test('accepts a plain design request', () => {
  const r = validateDesignRequest(ok);
  assert.equal(r.model, 'gemini-3.1-flash-lite');
  assert.equal(r.contents[0].parts.length, 2);
});

test('refuses unknown models, other part types and a model turn last', () => {
  assert.throws(() => validateDesignRequest({ ...ok, model: 'gemini-ultra' }));
  assert.throws(() => validateDesignRequest({ ...ok, contents: [{ role: 'user', parts: [{ fileData: { fileUri: 'gs://x' } }] }] }));
  assert.throws(() => validateDesignRequest({ ...ok, contents: [...ok.contents, { role: 'model', parts: [{ text: '{}' }] }] }));
  assert.throws(() => validateDesignRequest({ ...ok, contents: [{ role: 'user', parts: [{ inlineData: { mimeType: 'application/pdf', data: 'AAAA' } }] }] }));
});
