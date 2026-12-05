import { useEffect, useRef, useState } from 'react';
import {
  Mountain,
  Save,
  Undo2,
  Redo2,
  Settings,
  Images,
  Play,
  Zap,
  Camera,
  Calculator,
  FileText,
  Maximize,
  Minus,
  Plus,
  Download,
  Upload,
  HelpCircle,
  PanelLeft,
  PanelRight,
  Map as MapIcon,
  Box,
  Sparkles,
} from 'lucide-react';
import { store, useStore, setStage, type ViewMode } from '../app/store';
import type { StageId } from '../model/types';
import { PlanCanvas, cursorEvents } from '../plan/PlanCanvas';
import { Viewport3D, setViewport, viewport } from '../three/Viewport3D';
import { tools } from '../app/tools';
import { saveNow, exportFlow, importFlow } from '../app/commands';
import { setThumbnailProvider } from '../app/persistence';
import { fmtLen } from '../lib/units';
import { IconButton, cx, Kbd } from './kit';
import { Library } from './Library';
import { Panel } from './Panel';
import { ContextMenu, type CtxState } from './ContextMenu';
import { PageEditor } from '../construction/PageEditor';
import { PresentationOverlay } from '../presentation/PresentationOverlay';
import { AssistantsButton } from '../agent/AssistantsMenu';

export function Editor() {
  const view = useStore((s) => s.view);
  const stage = useStore((s) => s.stage);
  const presentation = useStore((s) => s.presentation);
  const cview = useStore((s) => s.constructionView);
  const walk = useStore((s) => s.walk);
  const leftOpen = useStore((s) => s.panel.left);
  const rightOpen = useStore((s) => s.panel.right);

  const planHost = useRef<HTMLDivElement>(null);
  const planRef = useRef<HTMLCanvasElement>(null);
  const vpHost = useRef<HTMLDivElement>(null);
  const plan = useRef<PlanCanvas | null>(null);
  const [ctx, setCtx] = useState<CtxState | null>(null);

  useEffect(() => {
    const pc = new PlanCanvas(planRef.current!);
    plan.current = pc;
    pc.onContextMenu = (x, y, id, p) => {
      if (id && !store.get().selection.includes(id)) store.set({ selection: [id], sub: null });
      setCtx({ x, y, id, view: '2d', p });
    };
    const vp = new Viewport3D(vpHost.current!);
    setViewport(vp);
    vp.onContextMenu = (x, y, id) => {
      if (id && !store.get().selection.includes(id)) store.set({ selection: [id], sub: null });
      setCtx({ x, y, id, view: '3d' });
    };
    setThumbnailProvider(async () => {
      const c = await vp.capture(320, 200);
      return c.toDataURL('image/jpeg', 0.75);
    });
    const fit = () => pc.fit();
    window.addEventListener('gw-fit', fit);
    return () => {
      window.removeEventListener('gw-fit', fit);
      pc.dispose();
      vp.dispose();
      setViewport(null);
    };
  }, []);

  const showPlan = !presentation && (view === '2d' || view === 'split');
  const show3d = presentation || view === '3d' || view === 'split';
  useEffect(() => {
    viewport?.setVisible(show3d);
    plan.current?.resize();
    requestAnimationFrame(() => {
      plan.current?.resize();
      viewport?.resize();
    });
  }, [show3d, showPlan, stage, presentation, leftOpen, rightOpen]);

  const prevWalk = useRef<typeof walk>(null);
  useEffect(() => {
    if (!viewport) return;
    if (walk) viewport.enterWalk(walk);
    else if (prevWalk.current) viewport.exitWalk();
    prevWalk.current = walk;
  }, [walk]);

  const pages = stage === 'construction' && cview === 'pages' && !presentation;
  const widePanel = stage === 'data' || stage === 'construction' || stage === 'presentation';

  return (
    <div
      className="editor"
      style={presentation ? { gridTemplateRows: '0 1fr 0', gridTemplateColumns: '0 1fr 0' } : undefined}
    >
      {!presentation && <AppBar />}
      <div className={cx('library', (presentation || !leftOpen) && 'hidden')}>
        <Library />
      </div>

      <div className="main">
        <div className="views" style={pages ? { visibility: 'hidden' } : undefined}>
          {/* 2D Site Plan Pane */}
          <div className={cx('view-pane', !showPlan && 'hidden')}>
            <div className="pane-head">
              <MapIcon size={13} />
              <span>Site plan</span>
              <div className="grow" />
              <IconButton label="Zoom out" onClick={() => plan.current?.zoomBy(0.8)}>
                <Minus size={13} />
              </IconButton>
              <IconButton label="Zoom in" onClick={() => plan.current?.zoomBy(1.25)}>
                <Plus size={13} />
              </IconButton>
              <IconButton label="Fit to site (F)" onClick={() => plan.current?.fit()}>
                <Maximize size={13} />
              </IconButton>
            </div>
            <div ref={planHost} className="pane-canvas plan-paper">
              <canvas ref={planRef} tabIndex={0} />
              <PlanOverlay plan={plan} />
            </div>
          </div>

          {/* 3D Preview Pane */}
          <div className={cx('view-pane', !show3d && 'hidden')}>
            {!presentation && (
              <div className="pane-head">
                <Box size={13} />
                <span>3D preview</span>
                <div className="grow" />
                <div className="pane-seg">
                  <button
                    className={cx(!walk && 'active')}
                    onClick={() => store.set({ walk: null })}
                    title="Orbit camera"
                  >
                    Orbit
                  </button>
                  <button
                    className={cx(walk === 'walk' && 'active')}
                    onClick={() => store.set({ walk: walk === 'walk' ? null : 'walk' })}
                    title="Walkthrough (Ctrl+W)"
                  >
                    Walk
                  </button>
                  <button
                    className={cx(walk === 'fly' && 'active')}
                    onClick={() => store.set({ walk: walk === 'fly' ? null : 'fly' })}
                    title="Fly camera (Ctrl+F)"
                  >
                    Fly
                  </button>
                </div>
                <IconButton label="Frame the site" onClick={() => viewport?.frameSite()}>
                  <Maximize size={13} />
                </IconButton>
              </div>
            )}
            <div ref={vpHost} className="pane-canvas">
              {!presentation && <View3DOverlay />}
            </div>
          </div>
        </div>

        {pages && <PageEditor />}
        <HintBar />
        {ctx && <ContextMenu state={ctx} onClose={() => setCtx(null)} />}
      </div>

      {!presentation && (
        <div className={cx('panel', widePanel && 'wide', !rightOpen && 'hidden')}>
          <Panel />
        </div>
      )}
      {!presentation && <StatusBar />}
      {presentation && <PresentationOverlay />}
    </div>
  );
}

function AppBar() {
  const name = useStore((s) => s.project.name);
  const dirty = useStore((s) => s.dirty);
  const canUndo = useStore((s) => s.canUndo);
  const canRedo = useStore((s) => s.canRedo);
  const view = useStore((s) => s.view);
  const stage = useStore((s) => s.stage);
  const fast = useStore((s) => s.fastEdit);
  const leftOpen = useStore((s) => s.panel.left);
  const rightOpen = useStore((s) => s.panel.right);

  const toggleDrawer = (target: StageId) => {
    if (stage === target && rightOpen) {
      setStage('project');
    } else {
      setStage(target);
      if (!rightOpen) store.set((s) => ({ panel: { ...s.panel, right: true } }));
    }
  };

  return (
    <div className="appbar">
      <button
        className="icon-btn"
        onClick={() => store.set({ screen: 'home' })}
        title="Documents & Home"
        style={{ padding: 0 }}
      >
        <div className="brand-logo">
          <Mountain size={14} color="#e8f5e9" />
        </div>
      </button>

      <IconButton
        label="Toggle Library sidebar"
        active={leftOpen}
        onClick={() => store.set((s) => ({ panel: { ...s.panel, left: !s.panel.left } }))}
      >
        <PanelLeft size={16} />
      </IconButton>

      <div className="sep" />

      <AssistantsButton dark align="left" />

      <input
        className="project-name"
        value={name}
        onChange={(e) => store.update((p) => void (p.name = e.target.value), { history: false })}
      />
      {dirty && <span className="dirty-dot" title="Unsaved changes" />}

      <div className="sep" />

      <IconButton label="Undo (Ctrl+Z)" disabled={!canUndo} onClick={() => store.undo()}>
        <Undo2 size={15} />
      </IconButton>
      <IconButton label="Redo (Ctrl+Y)" disabled={!canRedo} onClick={() => store.redo()}>
        <Redo2 size={15} />
      </IconButton>
      <IconButton label="Save (Ctrl+S)" onClick={saveNow}>
        <Save size={15} />
      </IconButton>
      <IconButton label="Open project file" onClick={importFlow}>
        <Upload size={15} />
      </IconButton>
      <IconButton label="Export design (.gwnative, opens on Mac and Windows)" onClick={exportFlow}>
        <Download size={15} />
      </IconButton>

      <div className="grow" />

      {/* Center Mac-style Plan | Split | 3D segmented control */}
      <div className="view-toggle">
        {(
          [
            ['2d', 'Plan'],
            ['split', 'Split'],
            ['3d', '3D'],
          ] as [ViewMode, string][]
        ).map(([v, label]) => (
          <button
            key={v}
            className={cx(view === v && 'active')}
            onClick={() => store.set({ view: v, walk: null })}
            title={v === 'split' ? 'Side by side' : label + ' view (Tab toggles)'}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="grow" />

      {/* Right Mac-style studio actions */}
      <IconButton
        label="Capture Property from Address…"
        onClick={() => store.set({ dialog: { kind: 'property-capture' } })}
      >
        <Camera size={16} />
      </IconButton>

      <button
        className={cx('toolbar-pill', stage === 'presentation' && rightOpen && 'active')}
        onClick={() => toggleDrawer('presentation')}
        title="Renders, 360° Panoramas, Photo Design, Video & Export"
      >
        <Sparkles size={13} /> Present
      </button>

      <button
        className={cx('toolbar-pill', stage === 'construction' && rightOpen && 'active')}
        onClick={() => toggleDrawer('construction')}
        title="Markup Layers, Page Layout, PDF & DXF"
      >
        <FileText size={13} /> Plans
      </button>

      <button
        className={cx('toolbar-pill', stage === 'data' && rightOpen && 'active')}
        onClick={() => toggleDrawer('data')}
        title="Quantities, Plant Schedule & Cost Estimates"
      >
        <Calculator size={13} /> Data
      </button>

      <div className="sep" />

      <IconButton label="Client full-screen walkthrough" onClick={() => store.set({ presentation: true, view: '3d', selection: [] })}>
        <Play size={15} />
      </IconButton>
      <IconButton label="Media viewer" onClick={() => store.set({ dialog: { kind: 'media' } })}>
        <Images size={15} />
      </IconButton>
      <IconButton label="Fast edit mode (disables shadows)" active={fast} onClick={() => store.set({ fastEdit: !fast })}>
        <Zap size={15} />
      </IconButton>
      <IconButton label="Settings (F7)" onClick={() => store.set({ dialog: { kind: 'config' } })}>
        <Settings size={15} />
      </IconButton>
      <IconButton label="Keyboard shortcuts" onClick={() => store.set({ dialog: { kind: 'help' } })}>
        <HelpCircle size={15} />
      </IconButton>
      <IconButton
        label="Toggle Inspector sidebar"
        active={rightOpen}
        onClick={() => store.set((s) => ({ panel: { ...s.panel, right: !s.panel.right } }))}
      >
        <PanelRight size={16} />
      </IconButton>
    </div>
  );
}

export function fmtTime(t: number) {
  const h = Math.floor(t) % 24;
  const m = Math.round((t - Math.floor(t)) * 60);
  const ap = h >= 12 ? 'pm' : 'am';
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')}${ap}`;
}

function PlanOverlay(p: { plan: React.MutableRefObject<PlanCanvas | null> }) {
  const north = useStore((s) => s.project.site.north);
  const [, force] = useState(0);
  useEffect(() => {
    const unsub = store.subscribe(() => force((n) => n + 1));
    return () => {
      unsub();
    };
  }, []);
  const v = p.plan.current?.view;
  let bar = { px: 80, label: '' };
  if (v) {
    const metric = store.get().config.units === 'metric';
    const unit = metric ? 1 : 0.3048;
    const target = 90 / v.zoom / unit;
    const nice = [1, 2, 5, 10, 20, 25, 50, 100, 200, 500].find((n) => n >= target) ?? 1000;
    bar = { px: nice * unit * v.zoom, label: fmtLen(nice * unit, { short: true }) };
  }
  return (
    <>
      <div className="scalebar">
        {bar.label}
        <div className="bar" style={{ width: bar.px }} />
      </div>
      <svg className="compass" viewBox="-30 -30 60 60" style={{ transform: `rotate(${north}deg)` }}>
        <circle r="24" fill="rgba(255,255,255,0.9)" stroke="rgba(30,38,32,0.22)" />
        <path d="M0,-18 L6,5 L0,1 L-6,5 Z" fill="#c92a2a" />
        <path d="M0,18 L6,5 L0,1 L-6,5 Z" fill="#adb5bd" />
        <text y="16" x="11" fontSize="10" fontWeight="800" fill="#1e2620">
          N
        </text>
      </svg>
    </>
  );
}

function View3DOverlay() {
  const walk = useStore((s) => s.walk);
  const gizmo = useStore((s) => s.toolOpts.gizmoMode ?? 'translate');
  const sel = useStore((s) => s.selection.length);
  return (
    <>
      {sel > 0 && (
        <div className="vp-top">
          <div className="floating">
            <button
              className={cx('btn btn-sm btn-ghost', gizmo === 'translate' && 'active')}
              onClick={() => store.set((s) => ({ toolOpts: { ...s.toolOpts, gizmoMode: 'translate' } }))}
            >
              Move
            </button>
            <button
              className={cx('btn btn-sm btn-ghost', gizmo === 'rotate' && 'active')}
              onClick={() => store.set((s) => ({ toolOpts: { ...s.toolOpts, gizmoMode: 'rotate' } }))}
            >
              Rotate
            </button>
          </div>
        </div>
      )}
      {walk && (
        <div className="walk-hud">
          <Kbd>W</Kbd>
          <Kbd>A</Kbd>
          <Kbd>S</Kbd>
          <Kbd>D</Kbd> move · drag to look · <Kbd>Shift</Kbd> run {walk === 'fly' && <>· <Kbd>E</Kbd>/<Kbd>Q</Kbd> up/down</>} · <Kbd>Esc</Kbd> exit
        </div>
      )}
    </>
  );
}

const TOOL_HINTS: Record<string, React.ReactNode> = {
  line: (
    <>
      Click to add points · click first point or <Kbd>Enter</Kbd> to finish · type a length then <Kbd>Enter</Kbd> · <Kbd>Shift</Kbd> locks angles
    </>
  ),
  polygon: <>Click to add points · double-click or click the first point to finish</>,
  arc: <>Click start, click end, move to bend, click to confirm · double-click to finish</>,
  curve: <>Click control points for a smooth curve · double-click to finish</>,
  rect: <>Drag from corner to corner</>,
  circle: <>Drag from the center outward</>,
  freehand: <>Press and drag to sketch a shape</>,
  carve: <>Draw a closed shape inside the selected object to cut a hole</>,
  place: (
    <>
      Click to place · <Kbd>[</Kbd> <Kbd>]</Kbd> rotate · <Kbd>Esc</Kbd> to stop
    </>
  ),
  measure: <>Click and drag to measure distance and elevation change</>,
  measure3d: <>In 3D, click two points on any surface to add a 3D measurement</>,
  opening: <>Click on a house wall to add the selected door or window</>,
  gate: <>Click on a wall or fence to add a gate</>,
  'deck-stair': <>Click on a deck edge to add stairs</>,
  stairs: <>Click the top edge of the steps and drag in the direction they go down</>,
  score: <>Click two points across a concrete slab to add a score line</>,
  'terrain-point': <>Click to add an elevation point</>,
  'terrain-raise': <>Drag on the site to raise the ground</>,
  'terrain-lower': <>Drag on the site to lower the ground</>,
  'terrain-smooth': <>Drag on the site to smooth the ground</>,
  'terrain-flatten': <>Drag to flatten toward the starting height</>,
  'terrain-paint': <>Drag on the site to paint ground cover</>,
  text: <>Click to place text</>,
  dimension: <>Click two points, then click where the dimension line goes</>,
  callout: <>Click the point to call out, then where the label goes</>,
  'markup-line': <>Click to draw a line on the active layer · double-click to finish</>,
  symbol: <>Click to place the symbol</>,
  guide: <>Click two points to create a guide line</>,
  section: <>Click two points to create a cross-section cut</>,
  'background-scale': <>Click two points a known distance apart on the plot plan</>,
  triangulate: <>Pick reference points A and B, then click shapes to add layout dimensions</>,
};

function HintBar() {
  const tool = useStore((s) => s.tool);
  useStore((s) => s.overlayTick);
  const hint = tools.overlay.hint;
  const h = TOOL_HINTS[tool];
  if (tool === 'select' || (!h && !hint)) return null;
  return <div className="hint-bar">{hint && tool === 'triangulate' ? hint : h}</div>;
}

function StatusBar() {
  const snaps = useStore((s) => s.snaps);
  const units = useStore((s) => s.config.units);
  const sel = useStore((s) => s.selection.length);
  const count = useStore((s) => s.project.objects.length);
  const grid = useStore((s) => s.showGrid);
  const contours = useStore((s) => s.showContours);
  const slope = useStore((s) => s.slopeMap);
  const [cur, setCur] = useState<{ x: number; y: number } | null>(null);
  useEffect(() => {
    const f = (e: Event) => setCur((e as CustomEvent).detail);
    cursorEvents.addEventListener('cursor', f);
    return () => cursorEvents.removeEventListener('cursor', f);
  }, []);
  const toggle = (k: keyof typeof snaps) => store.set({ snaps: { ...snaps, [k]: !snaps[k] } });
  const h = cur ? store.site().terrain.heightAt(cur.x, cur.y) : 0;
  return (
    <div className="statusbar">
      <span style={{ minWidth: 215, color: 'var(--text-2)' }}>
        {cur ? `X ${fmtLen(cur.x)}  ·  Y ${fmtLen(cur.y)}  ·  Elev ${fmtLen(h)}` : 'Select a shape in the library to start drawing.'}
      </span>
      {(['grid', 'endpoint', 'midpoint', 'edge', 'angle'] as const).map((k) => (
        <button key={k} className={cx('snap', snaps[k] && 'on')} onClick={() => toggle(k)}>
          {k}
        </button>
      ))}
      <span className="grow" />
      <button className={cx('snap', grid && 'on')} onClick={() => store.set({ showGrid: !grid })}>
        grid
      </button>
      <button className={cx('snap', contours && 'on')} onClick={() => store.set({ showContours: !contours })}>
        contours
      </button>
      <button className={cx('snap', slope && 'on')} onClick={() => store.set({ slopeMap: !slope })}>
        slope map
      </button>
      <span style={{ color: 'var(--text-2)' }}>
        {sel ? `${sel} selected · ` : ''}
        {count} objects
      </span>
      <span>{units === 'imperial' ? 'Feet & inches' : 'Meters'}</span>
    </div>
  );
}
