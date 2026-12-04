// Page layout editor (center view in Construction > Page layout).
import { useEffect, useRef, useState } from 'react';
import { store, useStore } from '../app/store';
import { renderPage, pageSize } from './pages';
import { thumbs } from '../three/thumbs';
import { cx } from '../ui/kit';

export function PageEditor() {
  const project = useStore((s) => s.project);
  const activeId = useStore((s) => s.activePage) ?? project.pages[0]?.id;
  const activeBlock = useStore((s) => s.toolOpts.activeBlock as string | undefined);
  const page = project.pages.find((p) => p.id === activeId) ?? project.pages[0];
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [ppi, setPpi] = useState(50);
  const [tick, setTick] = useState(0);
  useEffect(() => thumbs.onReady(() => setTick((t) => t + 1)) as any, []);
  useEffect(() => {
    const el = stageRef.current;
    if (!el || !page) return;
    const fit = () => {
      const { w, h } = pageSize(page);
      const r = el.getBoundingClientRect();
      setPpi(Math.max(10, Math.min((r.width - 48) / w, (r.height - 48) / h)));
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [page?.size, page?.orientation]);
  useEffect(() => {
    const c = canvasRef.current;
    if (!c || !page) return;
    const { w, h } = pageSize(page);
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    c.width = Math.round(w * ppi * dpr);
    c.height = Math.round(h * ppi * dpr);
    c.style.width = w * ppi + 'px';
    c.style.height = h * ppi + 'px';
    const ctx = c.getContext('2d')!;
    renderPage(ctx, page, project, store.site(), ppi * dpr, () => setTick((t) => t + 1));
  }, [page, project, ppi, tick]);
  if (!page) return null;
  const { w, h } = pageSize(page);
  const drag = (e: React.PointerEvent, id: string, mode: 'move' | 'resize') => {
    e.stopPropagation();
    e.preventDefault();
    store.set((s) => ({ toolOpts: { ...s.toolOpts, activeBlock: id } }));
    const pi = project.pages.indexOf(page);
    const bi = page.blocks.findIndex((b) => b.id === id);
    const b0 = page.blocks[bi];
    const sx = e.clientX,
      sy = e.clientY;
    store.begin('block');
    const snap = (v: number) => Math.round(v * 10) / 10;
    const move = (ev: PointerEvent) => {
      const dx = (ev.clientX - sx) / ppi,
        dy = (ev.clientY - sy) / ppi;
      store.update(
        (p) => {
          const b = p.pages[pi].blocks[bi];
          if (mode === 'move') {
            b.x = snap(Math.max(0, Math.min(w - b.w, b0.x + dx)));
            b.y = snap(Math.max(0, Math.min(h - b.h, b0.y + dy)));
          } else {
            b.w = snap(Math.max(0.4, b0.w + dx));
            b.h = snap(Math.max(0.4, b0.h + dy));
          }
        },
        { history: false },
      );
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      store.commit();
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  return (
    <div className="page-editor">
      <div className="page-tabs">
        {project.pages.map((p) => (
          <button key={p.id} className={cx('page-tab', p.id === page.id && 'active')} onClick={() => store.set({ activePage: p.id })}>
            {p.name}
          </button>
        ))}
        <span className="grow" />
        <span style={{ fontSize: 11.5, color: '#5b665d' }}>Drag blocks to arrange; drag the blue corner to resize.</span>
      </div>
      <div className="page-stage" ref={stageRef} onPointerDown={() => store.set((s) => ({ toolOpts: { ...s.toolOpts, activeBlock: undefined } }))}>
        <div className="page-sheet" style={{ width: w * ppi, height: h * ppi }}>
          <canvas ref={canvasRef} />
          {page.blocks.map((b) => (
            <div key={b.id} className={cx('block-frame', activeBlock === b.id && 'selected')} style={{ left: b.x * ppi, top: b.y * ppi, width: b.w * ppi, height: b.h * ppi }} onPointerDown={(e) => drag(e, b.id, 'move')}>
              {activeBlock === b.id && <div className="block-handle" onPointerDown={(e) => drag(e, b.id, 'resize')} />}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
