// Design Library, as in Landscape Logics for Mac (DesignLibrarySheet there): import a library pack, see the installed
// libraries, and place a preset or a CAD symbol at the site's center.
import { useState } from 'react';
import { BookOpen, Upload } from 'lucide-react';
import { Modal } from './Dialogs';
import { Button } from './kit';
import { store, useStore, addObjects, select } from '../app/store';
import { designPresets, importLibraryPack, placePreset, planSymbols, symbolMarkup, type DesignLibraryPack } from '../model/library';
import { pickFile } from '../app/persistence';

export function DesignLibraryDialog({ onClose }: { onClose: () => void }) {
  const project = useStore((s) => s.project);
  const [error, setError] = useState('');
  const center = { x: project.site.x + project.site.width / 2, y: project.site.y + project.site.depth / 2 };
  const libs = Object.values(project.designLibraries ?? {}).sort((a, b) => a.title.localeCompare(b.title));

  const importPack = async () => {
    const f = await pickFile('.json,application/json');
    if (!f) return;
    try {
      const pack = JSON.parse(await f.text()) as DesignLibraryPack;
      const next = importLibraryPack(store.get().project, pack);
      store.update((d) => {
        d.designLibraries = next.designLibraries as any;
        if (next.importedModels) d.importedModels = next.importedModels as any;
        if (next.importedMaterials) d.importedMaterials = next.importedMaterials as any;
      });
      setError('');
      store.toast(`Added the “${pack.title}” library`, 'success');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <Modal title="Design Library" onClose={onClose} foot={<Button variant="primary" onClick={onClose}>Done</Button>}>
      <Button icon={<Upload size={14} />} onClick={() => void importPack()}>
        Import Library Pack…
      </Button>
      {error && (
        <div className="access-error" role="alert">
          {error}
        </div>
      )}
      <div className="access-list">
        <div className="palette-group-label">Installed libraries</div>
        {libs.length === 0 && <div className="access-empty">None yet. Library packs add presets, CAD symbols, models, materials and plant photos.</div>}
        {libs.map((l) => (
          <div className="access-row" key={l.title}>
            <span className="access-email">
              <BookOpen size={12} /> {l.title}
            </span>
            <span className="muted">{l.attribution}</span>
          </div>
        ))}
        <div className="palette-group-label">Presets</div>
        {designPresets(project).map((p, i) => (
          <button
            key={p.id + i}
            className="tool-row"
            onClick={() => {
              const objs = placePreset(p, center);
              addObjects(objs);
              select(objs[0] ? [objs[0].id] : []);
              onClose();
            }}
          >
            <span>{p.name}</span>
          </button>
        ))}
        <div className="palette-group-label">CAD symbols</div>
        {planSymbols(project).map((s) => (
          <button
            key={s.id}
            className="tool-row"
            onClick={() => {
              const m = symbolMarkup(s, center);
              addObjects([m]);
              select([m.id]);
              onClose();
            }}
          >
            <span>{s.name}</span>
          </button>
        ))}
      </div>
    </Modal>
  );
}
