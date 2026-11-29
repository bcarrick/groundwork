import { useEffect } from 'react';
import { store, getObj, select } from '../app/store';
import {
  copySelection,
  paste,
  duplicateSelection,
  deleteSelection,
  rotateSelection,
  mirrorSelection,
  setHidden,
  unhideAll,
  setLocked,
  groupSelection,
  ungroupSelection,
  selectMatching,
} from '../app/commands';
import { tools } from '../app/tools';
import { saveSelectionAsTemplate } from '../app/templates';
import { stageOf } from '../model/defaults';
import { closestOnPath } from '../geom/path';
import { hasPath, isClosedShape } from '../model/transform';

export interface CtxState {
  x: number;
  y: number;
  id: string | null;
  view: '2d' | '3d';
  p?: { x: number; y: number };
}

export function ContextMenu({ state, onClose }: { state: CtxState; onClose: () => void }) {
  useEffect(() => {
    const close = () => onClose();
    window.addEventListener('pointerdown', close);
    window.addEventListener('keydown', close);
    return () => {
      window.removeEventListener('pointerdown', close);
      window.removeEventListener('keydown', close);
    };
  }, [onClose]);
  const s = store.get();
  const o = state.id ? getObj(state.id) : null;
  const items: ({ label: string; key?: string; run: () => void } | 'sep')[] = [];
  if (o) {
    items.push({ label: 'Copy', key: 'Ctrl+C', run: copySelection });
    items.push({ label: 'Duplicate', key: 'Ctrl+D', run: duplicateSelection });
    items.push({ label: 'Delete', key: 'Del', run: deleteSelection });
    items.push('sep');
    items.push({ label: 'Rotate 90°', run: () => rotateSelection(90) });
    items.push({ label: 'Flip horizontal', run: () => mirrorSelection('x') });
    items.push({ label: 'Flip vertical', run: () => mirrorSelection('y') });
    if (hasPath(o) && state.p) {
      const pts = o.points;
      const closed = isClosedShape(o);
      let vi = -1;
      pts.forEach((q, i) => {
        if (Math.hypot(q.x - state.p!.x, q.y - state.p!.y) < 0.4) vi = i;
      });
      if (vi >= 0) items.push({ label: 'Delete point', run: () => tools.deleteVertex(o.id, vi) });
      else {
        const c = closestOnPath(state.p, pts, closed);
        if (c.d < 0.5) {
          items.push({ label: 'Add point here', run: () => tools.insertVertex(o.id, c.seg, c.point) });
          if (pts[c.seg].b) items.push({ label: 'Straighten segment', run: () => store.update((p) => void ((p.objects.find((x) => x.id === o.id) as any).points[c.seg].b = undefined)) });
        }
      }
    }
    items.push('sep');
    items.push({ label: 'Select matching', run: selectMatching });
    items.push({ label: 'Group', key: 'Ctrl+G', run: groupSelection });
    items.push({ label: 'Ungroup', run: ungroupSelection });
    items.push({ label: o.locked ? 'Unlock' : 'Lock', run: () => setLocked(store.get().selection, !o.locked) });
    items.push({ label: 'Hide', key: 'H', run: () => setHidden(store.get().selection, true) });
    items.push({ label: 'Save to library as template', run: () => saveSelectionAsTemplate(prompt('Template name', o.name || 'My template') || 'Template') });
    items.push({ label: 'Go to its stage', run: () => store.set({ stage: stageOf(o.type) }) });
  } else {
    items.push({ label: 'Paste', key: 'Ctrl+V', run: paste });
    items.push({ label: 'Unhide all', run: unhideAll });
    items.push({ label: 'Select all', key: 'Ctrl+A', run: () => select(s.project.objects.filter((x) => !x.hidden && !x.locked).map((x) => x.id)) });
  }
  return (
    <div className="ctx-menu" style={{ left: state.x, top: state.y }} onPointerDown={(e) => e.stopPropagation()}>
      {items.map((it, i) =>
        it === 'sep' ? (
          <div key={i} className="ctx-sep" />
        ) : (
          <div
            key={i}
            className="ctx-item"
            onClick={() => {
              it.run();
              onClose();
            }}
          >
            <span className="grow">{it.label}</span>
            {it.key && <span>{it.key}</span>}
          </div>
        ),
      )}
    </div>
  );
}
