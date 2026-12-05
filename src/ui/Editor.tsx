import { useEffect, useRef, useState } from 'react';
import {
  Mountain,
  Home as HomeIcon,
  FilePlus2,
  Save,
  Undo2,
  Redo2,
  Settings,
  Images,
  Play,
  Zap,
  MapPin,
  BrickWall,
  LayoutGrid,
  Sprout,
  Shapes,
  Trees,
  Armchair,
  Palette,
  Sun,
  Camera,
  Calculator,
  FileText,
  Maximize,
  ZoomIn,
  ZoomOut,
  Footprints,
  Plane,
  Download,
  Upload,
  HelpCircle,
} from 'lucide-react';
import { store, useStore, setStage, type ViewMode } from '../app/store';
import type { StageId } from '../model/types';
import { PlanCanvas, cursorEvents } from '../plan/PlanCanvas';
import { Viewport3D, setViewport, viewport } from '../three/Viewport3D';
import { tools } from '../app/tools';
import { saveNow, newProjectFlow, exportFlow, importFlow } from '../app/commands';
import { setThumbnailProvider } from '../app/persistence';
import { fmtLen } from '../lib/units';
import { IconButton, cx, Kbd } from './kit';
import { Library } from './Library';
import { Panel } from './Panel';
import { ContextMenu, type CtxState } from './ContextMenu';
import { PageEditor } from '../construction/PageEditor';
import { PresentationOverlay } from '../presentation/PresentationOverlay';
import { AssistantsButton } from '../agent/AssistantsMenu';

export const STAGES: { id: StageId; label: string; icon: React.ReactNode; group: string }[] = [
  { id: 'project', label: 'Property', icon: <MapPin size={19} />, group: 'Site' },
  { id: 'house', label: 'House', icon: <HomeIcon size={19} />, group: 'Site' },
  { id: 'walls', label: 'Walls & Fences', icon: <BrickWall size={19} />, group: 'Site' },
  { id: 'terrain', label: 'Terrain', icon: <Mountain size={19} />, group: 'Site' },
  { id: 'hardscape', label: 'Hardscape & Decks', icon: <LayoutGrid size={19} />, group: 'Design' },
  { id: 'planters', label: 'Planters', icon: <Sprout size={19} />, group: 'Design' },
  { id: 'custom', label: 'Shapes & Pergolas', icon: <Shapes size={19} />, group: 'Design' },
  { id: 'plants', label: 'Plants', icon: <Trees size={19} />, group: 'Design' },
  { id: 'items', label: 'Objects', icon: <Armchair size={19} />, group: 'Design' },
  { id: 'materials', label: 'Materials', icon: <Palette size={19} />, group: 'Design' },
  { id: 'lighting', label: 'Time & Lights', icon: <Sun size={19} />, group: 'Design' },
  { id: 'presentation', label: 'Present', icon: <Camera size={19} />, group: 'Finalize' },
  { id: 'data', label: 'Smart Data', icon: <Calculator size={19} />, group: 'Finalize' },
  { id: 'construction', label: 'Construction', icon: <FileText size={19} />, group: 'Finalize' },
];

const LIB_STAGES: StageId[] = ['plants', 'items', 'materials'];

export function Editor() {
  const view = useStore((s) => s.view);
  const stage = useStore((s) => s.stage);
  const presentation = useStore((s) => s.presentation);
  const cview = useStore((s) => s.constructionView);
  const walk = useStore((s) => s.walk);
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
  }, [show3d, showPlan, stage, presentation]);

  const prevWalk = useRef<typeof walk>(null);
  useEffect(() => {
    if (!viewport) return;
    if (walk) viewport.enterWalk(walk);
    else if (prevWalk.current) viewport.exitWalk();
    prevWalk.current = walk;
  }, [walk]);

  const pages = stage === 'construction' && cview === 'pages' && !presentation;
  return (
    <div className="editor" style={presentation ? { gridTemplateRows: '0 1fr 0', gridTemplateColumns: '0 0 1fr 0' } : undefined}>
      {!presentation && <AppBar />}
      {!presentation && <StageNav />}
      <div className={cx('library', (presentation || !LIB_STAGES.includes(stage)) && 'hidden')}>{LIB_STAGES.includes(stage) && <Library />}</div>
      <div className="main">
        <div className="views" style={pages ? { visibility: 'hidden' } : undefined}>
          <div ref={planHost} className={cx('view-pane', !showPlan && 'hidden')}>
            <canvas ref={planRef} tabIndex={0} />
            {view === 'split' && <div className="view-label">2D Plan</div>}
            <PlanOverlay plan={plan} />
          </div>
          <div ref={vpHost} className={cx('view-pane', !show3d && 'hidden')}>
            {view === 'split' && !presentation && <div className="view-label">3D</div>}
            {!presentation && <View3DOverlay />}
          </div>
        </div>
        {pages && <PageEditor />}
        <HintBar />
        {ctx && <ContextMenu state={ctx} onClose={() => setCtx(null)} />}
      </div>
      {!presentation && (
        <div className={cx('panel', (stage === 'data' || stage === 'construction' || stage === 'presentation') && 'wide')}>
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
  const fast = useStore((s) => s.fastEdit);
  const time = useStore((s) => s.project.env.time);
  return (
    <div className="appbar">
      <div className="brand" onClick={() => store.set({ screen: 'home' })} title="Home">
        <div className="brand-logo">
          <Mountain size={16} color="#e8f5e9" />
        </div>
        Groundwork
      </div>
      <IconButton label="New project (Ctrl+N)" onClick={newProjectFlow}>
        <FilePlus2 size={17} />
      </IconButton>
      <IconButton label="Save (Ctrl+S)" onClick={saveNow}>
        <Save size={17} />
      </IconButton>
      <IconButton label="Import project file" onClick={importFlow}>
        <Upload size={17} />
      </IconButton>
      <IconButton label="Export project file" onClick={exportFlow}>
        <Download size={17} />
      </IconButton>
      <div className="sep" />
      <IconButton label="Undo (Ctrl+Z)" disabled={!canUndo} onClick={() => store.undo()}>
        <Undo2 size={17} />
      </IconButton>
      <IconButton label="Redo (Ctrl+Y)" disabled={!canRedo} onClick={() => store.redo()}>
        <Redo2 size={17} />
      </IconButton>
      <div className="sep" />
      <input className="project-name" value={name} onChange={(e) => store.update((p) => void (p.name = e.target.value), { history: false })} />
      {dirty && <span className="dirty-dot" title="Unsaved changes" />}
      <div className="grow" />
      <div className="view-toggle">
        {(['2d', 'split', '3d'] as ViewMode[]).map((v) => (
          <button key={v} className={cx(view === v && 'active')} onClick={() => store.set({ view: v, walk: null })} title={v === 'split' ? 'Side by side' : v.toUpperCase() + ' view (Tab toggles)'}>
            {v === 'split' ? '2D | 3D' : v.toUpperCase()}
          </button>
        ))}
      </div>
      <div className="time-mini" title="Time of day">
        <Sun size={14} />
        <input type="range" min={0} max={24} step={0.25} value={time} onChange={(e) => store.update((p) => void (p.env.time = Number(e.target.value)), { history: false })} />
        <span style={{ width: 44 }}>{fmtTime(time)}</span>
      </div>
      <div className="grow" />
      <IconButton label="Fast edit mode (turns off shadows and effects)" active={fast} onClick={() => store.set({ fastEdit: !fast })}>
        <Zap size={17} />
      </IconButton>
      <IconButton label="Capture Property from Address…" onClick={() => store.set({ dialog: { kind: 'property-capture' } })}>
        <Camera size={17} />
      </IconButton>
      <IconButton label="Media viewer (photos and videos)" onClick={() => store.set({ dialog: { kind: 'media' } })}>
        <Images size={17} />
      </IconButton>
      <IconButton label="Configuration (F7)" onClick={() => store.set({ dialog: { kind: 'config' } })}>
        <Settings size={17} />
      </IconButton>
      <IconButton label="Keyboard shortcuts" onClick={() => store.set({ dialog: { kind: 'help' } })}>
        <HelpCircle size={17} />
      </IconButton>
      <AssistantsButton dark />
      <button className="btn btn-primary btn-sm" onClick={() => store.set({ presentation: true, view: '3d', selection: [] })}>
        <Play size={14} /> Present
      </button>
    </div>
  );
}

export function fmtTime(t: number) {
  const h = Math.floor(t) % 24;
  const m = Math.round((t - Math.floor(t)) * 60);
  const ap = h >= 12 ? 'pm' : 'am';
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')}${ap}`;
}

function StageNav() {
  const stage = useStore((s) => s.stage);
  let lastGroup = '';
  return (
    <div className="stagenav">
      {STAGES.map((s, i) => {
        const head = s.group !== lastGroup ? <div className="stage-group">{s.group}</div> : null;
        lastGroup = s.group;
        return (
          <div key={s.id}>
            {head}
            <button className={cx('stage-btn', stage === s.id && 'active')} onClick={() => setStage(s.id)} title={s.label}>
              <span className="stage-num">{i + 1}</span>
              {s.icon}
              <span>{s.label}</span>
            </button>
          </div>
        );
      })}
    </div>
  );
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
  // scale bar: choose a round length around 100px
  let bar = { px: 100, label: '' };
  if (v) {
    const metric = store.get().config.units === 'metric';
    const unit = metric ? 1 : 0.3048;
    const target = 100 / v.zoom / unit;
    const nice = [1, 2, 5, 10, 20, 25, 50, 100, 200, 500].find((n) => n >= target) ?? 1000;
    bar = { px: nice * unit * v.zoom, label: fmtLen(nice * unit, { short: true }) };
  }
  return (
    <>
      <svg className="compass" viewBox="-30 -30 60 60" style={{ transform: `rotate(${north}deg)` }}>
        <circle r="26" fill="rgba(255,255,255,0.9)" stroke="#5b665d" />
        <path d="M0,-22 L7,6 L0,1 L-7,6 Z" fill="#c92a2a" />
        <path d="M0,22 L7,6 L0,1 L-7,6 Z" fill="#adb5bd" />
        <text y="-9" textAnchor="middle" fontSize="9" fontWeight="700" fill="#fff" style={{ display: 'none' }}>
          N
        </text>
        <text y="18" x="13" fontSize="10" fontWeight="800" fill="#1e2620">
          N
        </text>
      </svg>
      <div className="scalebar">
        {bar.label}
        <div className="bar" style={{ width: bar.px }} />
      </div>
      <div className="vp-tools">
        <IconButton label="Zoom in" onClick={() => p.plan.current?.zoomBy(1.25)}>
          <ZoomIn size={16} />
        </IconButton>
        <IconButton label="Zoom out" onClick={() => p.plan.current?.zoomBy(0.8)}>
          <ZoomOut size={16} />
        </IconButton>
        <IconButton label="Fit to site (F)" onClick={() => p.plan.current?.fit()}>
          <Maximize size={16} />
        </IconButton>
      </div>
    </>
  );
}

function View3DOverlay() {
  const walk = useStore((s) => s.walk);
  const gizmo = useStore((s) => s.toolOpts.gizmoMode ?? 'translate');
  const sel = useStore((s) => s.selection.length);
  return (
    <>
      <div className="vp-top">
        {sel > 0 && (
          <div className="floating">
            <button className={cx('btn btn-sm btn-ghost', gizmo === 'translate' && 'active')} onClick={() => store.set((s) => ({ toolOpts: { ...s.toolOpts, gizmoMode: 'translate' } }))}>
              Move
            </button>
            <button className={cx('btn btn-sm btn-ghost', gizmo === 'rotate' && 'active')} onClick={() => store.set((s) => ({ toolOpts: { ...s.toolOpts, gizmoMode: 'rotate' } }))}>
              Rotate
            </button>
          </div>
        )}
        <div className="floating">
          <IconButton label="Walk (Ctrl+W)" active={walk === 'walk'} onClick={() => store.set({ walk: walk === 'walk' ? null : 'walk' })}>
            <Footprints size={16} />
          </IconButton>
          <IconButton label="Fly (Ctrl+F)" active={walk === 'fly'} onClick={() => store.set({ walk: walk === 'fly' ? null : 'fly' })}>
            <Plane size={16} />
          </IconButton>
          <IconButton label="Frame the site" onClick={() => viewport?.frameSite()}>
            <Maximize size={16} />
          </IconButton>
        </div>
      </div>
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
      Click to add points · click the first point or <Kbd>Enter</Kbd> to finish · type a length then <Kbd>Enter</Kbd> · <Kbd>Shift</Kbd> locks angles · <Kbd>Alt</Kbd> disables snaps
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
      Click to place · <Kbd>[</Kbd> <Kbd>]</Kbd> rotate · <Kbd>Ctrl</Kbd> snaps · <Kbd>Esc</Kbd> to stop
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
  'terrain-raise': <>Drag to raise the ground</>,
  'terrain-lower': <>Drag to lower the ground</>,
  'terrain-smooth': <>Drag to smooth the ground</>,
  'terrain-flatten': <>Drag to flatten toward the height where you started</>,
  'terrain-paint': <>Drag to paint ground cover</>,
  text: <>Click to place text</>,
  dimension: <>Click two points, then click where the dimension line goes</>,
  callout: <>Click the point to call out, then where the label goes</>,
  'markup-line': <>Click to draw a line on the active layer · double-click to finish</>,
  symbol: <>Click to place the symbol</>,
  guide: <>Click two points to create a guide line</>,
  section: <>Click two points to create a cross-section cut</>,
  'background-scale': <>Click two points a known distance apart on the background image</>,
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
  const lastSaved = useStore((s) => s.lastSaved);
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
      <span style={{ width: 230 }}>{cur ? `X ${fmtLen(cur.x)}   Y ${fmtLen(cur.y)}   Elev ${fmtLen(h)}` : 'Move over the plan'}</span>
      <span>Snaps:</span>
      {(['grid', 'endpoint', 'midpoint', 'edge', 'center', 'angle', 'guides'] as const).map((k) => (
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
      <span>
        {sel ? `${sel} selected · ` : ''}
        {count} objects
      </span>
      <span>{units === 'imperial' ? 'Feet & inches' : 'Meters'}</span>
      <span>{lastSaved ? `Saved ${new Date(lastSaved).toLocaleTimeString()}` : 'Not saved'}</span>
    </div>
  );
}
