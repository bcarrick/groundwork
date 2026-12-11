// Settings → Features: defaults, saved choices and the "Show everything" / "Defaults" buttons.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FEATURES, featureOn, allFeaturesOn, defaultFeatures } from '../../src/app/features';

test('the core selling flow is on by default and specialist tools are off', () => {
  for (const id of ['propertyCapture', 'presentation', 'estimates'] as const) assert.equal(featureOn(undefined, id), true, id);
  for (const id of ['construction', 'analysis', 'camera', 'assistants', 'precision', 'fieldVisits'] as const) {
    assert.equal(featureOn(undefined, id), false, id);
  }
});

test('a saved choice wins over the edition default, which wins over the built-in default', () => {
  assert.equal(featureOn({}, 'fieldVisits', { fieldVisits: true }), true);
  assert.equal(featureOn({ fieldVisits: false }, 'fieldVisits', { fieldVisits: true }), false);
  assert.equal(featureOn({ presentation: false }, 'presentation'), false);
});

test('Show everything and Defaults cover every feature', () => {
  const all = allFeaturesOn();
  const def = defaultFeatures({ fieldVisits: true });
  for (const f of FEATURES) {
    assert.equal(all[f.id], true, f.id);
    assert.equal(def[f.id], f.id === 'fieldVisits' ? true : f.default, f.id);
  }
});

test('feature ids are unique and every feature explains itself', () => {
  assert.equal(new Set(FEATURES.map((f) => f.id)).size, FEATURES.length);
  for (const f of FEATURES) assert.ok(f.label && f.description.length > 20, f.id);
});
