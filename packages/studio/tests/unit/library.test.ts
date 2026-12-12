// Design libraries (src/model/library.ts), matching Landscape Logics for Mac's DesignLibrary.swift.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newProject } from '../../src/model/defaults';
import { selectionBounds } from '../../src/model/transform';
import { designPresets, importLibraryPack, placePreset, planSymbols, plantPhoto, symbolMarkup, type DesignLibraryPack } from '../../src/model/library';

// A pack as Landscape Logics for Mac encodes one (models carry usdz, materials albedo, plant photos base64).
const pack: DesignLibraryPack = {
  title: 'Garden Kit',
  attribution: 'CC BY 4.0, Example Studio',
  models: [{ id: 'urn-1', name: 'Urn', usdz: 'UEsDBA==', size: [0.6, 0.9, 0.6] }],
  materials: [{ id: 'slate-1', name: 'Slate', albedo: 'iVBORw0=', tileSize: 0.6 }],
  plantPhotos: { 'red-maple': '/9j/4A==' },
  symbols: [{ id: 'groundwork-bench', name: 'Bench (kit)', paths: [[{ x: -0.5, y: 0 }, { x: 0.5, y: 0 }]] }, { id: 'kit-hose', name: 'Hose bib', paths: [[{ x: 0, y: 0 }, { x: 0.2, y: 0.2 }]] }],
  presets: [{ id: 'kit-firepit', name: 'Fire pit circle', objects: [{ id: 'x', type: 'plant', species: 'red-maple', x: 5, y: 5, rotation: 0, scale: 1, container: '5gal', seed: 1, elevation: 0 } as any] }],
};

test('a pack joins the project as Landscape Logics for Mac imports it', () => {
  const p = importLibraryPack(newProject(), pack);
  assert.deepEqual(Object.keys(p.designLibraries ?? {}), ['Garden Kit']);
  assert.equal(p.designLibraries!['Garden Kit'].attribution, 'CC BY 4.0, Example Studio');
  assert.ok(!('models' in p.designLibraries!['Garden Kit']), 'models go to the imported assets, not the library record');
  const model = p.importedModels!.find((m) => m.id === 'urn-1')!;
  assert.equal(model.format, 'usdz');
  assert.equal(model.data, 'UEsDBA==');
  assert.equal(p.importedMaterials!.find((m) => m.id === 'slate-1')!.size, 0.6);
  assert.equal(plantPhoto(p, 'red-maple'), '/9j/4A==');
  // The same pack again is fine; a different model under the same id isn't.
  assert.doesNotThrow(() => importLibraryPack(p, pack));
  assert.throws(() => importLibraryPack(p, { ...pack, title: 'Other', models: [{ id: 'urn-1', usdz: 'ZZZZ', size: [1, 1, 1] }] }), /different model already uses ID urn-1/);
});

test('packs are checked as Landscape Logics for Mac checks them', () => {
  assert.throws(() => importLibraryPack(newProject(), { ...pack, attribution: ' ' }), /title and a source or license attribution/);
  assert.throws(() => importLibraryPack(newProject(), { ...pack, plantPhotos: { 'not-a-plant': 'x' } }), /incomplete assets or unknown plant IDs/);
  assert.throws(() => importLibraryPack(newProject(), { ...pack, symbols: [{ id: 's', name: 'S', paths: [[{ x: 0, y: 0 }]] }] }), /incomplete assets/);
});

test('symbols: built in, replaced and added by libraries, placed as symbol markup', () => {
  const base = planSymbols(newProject());
  assert.deepEqual(base.map((s) => s.id).sort(), ['groundwork-bench', 'groundwork-tree', 'groundwork-valve']);
  const withKit = planSymbols(importLibraryPack(newProject(), pack));
  assert.equal(withKit.find((s) => s.id === 'groundwork-bench')!.name, 'Bench (kit)');
  assert.ok(withKit.some((s) => s.id === 'kit-hose'));
  const m = symbolMarkup(withKit[0], { x: 3, y: 4 });
  assert.equal(m.kind, 'symbol');
  assert.equal(m.symbolID, withKit[0].id);
  assert.deepEqual(m.points[0], { x: 3, y: 4 });
});

test('presets land centered where they are placed, with fresh ids', () => {
  const presets = designPresets(newProject());
  assert.deepEqual(presets.map((p) => p.id), ['pool-courtyard', 'planted-courtyard']);
  const placed = placePreset(presets[0], { x: 10, y: -5 });
  assert.equal(placed.length, 4);
  // Centered as a group, as Landscape Logics for Mac centers presets (the bounds of all their objects).
  const b = selectionBounds(placed)!;
  assert.ok(Math.abs((b.minX + b.maxX) / 2 - 10) < 1e-9 && Math.abs((b.minY + b.maxY) / 2 + 5) < 1e-9);
  assert.notEqual(placed[0].id, presets[0].objects[0].id);
});
