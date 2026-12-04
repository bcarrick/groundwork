// Left library panel: plants, objects, templates and materials.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Search, Trash2 } from 'lucide-react';
import { store, useStore } from '../app/store';
import { startPlacing } from '../app/tools';
import { PLANTS, PLANT_CATEGORY_LABELS, CONTAINER_SIZES } from '../plants/catalog';
import { ITEMS, ITEM_CATEGORY_LABELS } from '../items/catalog';
import { thumbs } from '../three/thumbs';
import { listTemplates, deleteTemplate } from '../app/templates';
import { MaterialBrowser, cx, Select, Toggle, Slider } from './kit';
import { fmtLen } from '../lib/units';

export function Thumb(p: { kind: 'item' | 'plant'; id: string; size?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const size = p.size ?? 76;
  useEffect(() => {
    let done = false;
    const draw = () => {
      const c = thumbs.get(p.kind, p.id, 'persp', 128);
      if (c && ref.current) {
        const ctx = ref.current.getContext('2d')!;
        ctx.clearRect(0, 0, size, size);
        ctx.drawImage(c, 0, 0, size, size);
        done = true;
      }
      return !!c;
    };
    if (draw()) return;
    const unsub = thumbs.onReady(() => {
      if (!done) draw();
    });
    return () => {
      unsub();
    };
  }, [p.kind, p.id, size]);
  return <canvas ref={ref} width={size} height={size} />;
}

function useVisible<T extends HTMLElement>(): [React.RefObject<T | null>, boolean] {
  const ref = useRef<T>(null);
  const [vis, setVis] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver((e) => {
      if (e[0].isIntersecting) {
        setVis(true);
        io.disconnect();
      }
    });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return [ref, vis];
}

function Card(p: { kind: 'item' | 'plant'; id: string; title: string; sub?: string; badge?: string; active: boolean; onClick: () => void }) {
  const [ref, vis] = useVisible<HTMLDivElement>();
  return (
    <div ref={ref} className={cx('lib-card', p.active && 'active')} onClick={p.onClick} title={p.title + (p.sub ? ` (${p.sub})` : '')}>
      <div className="lib-thumb">{vis && <Thumb kind={p.kind} id={p.id} />}</div>
      <span>{p.title}</span>
      {p.sub && <span className="lib-sub">{p.sub}</span>}
      {p.badge && <span className="zone-badge">{p.badge}</span>}
    </div>
  );
}

export function Library() {
  const stage = useStore((s) => s.stage);
  if (stage === 'materials') return <MaterialsLibrary />;
  if (stage === 'items') return <ItemsLibrary />;
  return <PlantsLibrary />;
}

function PlantsLibrary() {
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('');
  const [onlyUsed, setOnlyUsed] = useState(false);
  const placing = useStore((s) => s.placing);
  const zone = useStore((s) => s.project.site.zone);
  const zoneFilter = useStore((s) => s.project.plantZoneFilter);
  const objects = useStore((s) => s.project.objects);
  const container = useStore((s) => s.toolOpts.container ?? '5gal');
  const scale = useStore((s) => s.toolOpts.plantScale ?? 1);
  const usedSpecies = useMemo(() => {
    const set = new Set<string>();
    for (const o of objects) if (o.type === 'plant') set.add(o.species);
    return set;
  }, [objects]);
  const list = useMemo(() => {
    const ql = q.toLowerCase();
    return PLANTS.filter(
      (p) =>
        (!cat || p.category === cat) &&
        (!ql || p.common.toLowerCase().includes(ql) || p.botanical.toLowerCase().includes(ql) || p.tags?.some((t) => t.includes(ql))) &&
        (!zoneFilter || !zone || (zone >= p.zones[0] && zone <= p.zones[1])) &&
        (!onlyUsed || usedSpecies.has(p.id)),
    );
  }, [q, cat, zone, zoneFilter, onlyUsed, usedSpecies]);
  const cats = [...new Set(PLANTS.map((p) => p.category))];
  return (
    <>
      <div className="lib-tabs">
        <button className="active">Plants & Trees ({PLANTS.length})</button>
      </div>
      <div className="lib-search">
        <Search size={14} color="#8a948b" />
        <input className="input" placeholder="Search common or botanical name" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <div className="section-body" style={{ paddingTop: 8 }}>
        <div className="row">
          <span className="row-label">Category</span>
          <Select value={cat} onChange={setCat} options={[{ value: '', label: 'All plants' }, ...cats.map((c) => ({ value: c, label: PLANT_CATEGORY_LABELS[c] }))]} />
        </div>
        <div className="row">
          <span className="row-label">Planting zone</span>
          <span className="row-ctl">
            <Toggle value={zoneFilter} onChange={(v) => store.update((p) => void (p.plantZoneFilter = v))} label={zone ? `USDA ${zone} only` : 'set zone in Property'} />
          </span>
        </div>
        <div className="row">
          <span className="row-label">Filter</span>
          <span className="row-ctl">
            <Toggle value={onlyUsed} onChange={setOnlyUsed} label={`Currently used (${usedSpecies.size})`} />
          </span>
        </div>
        <div className="row">
          <span className="row-label">Container</span>
          <Select value={container} onChange={(v) => store.set((s) => ({ toolOpts: { ...s.toolOpts, container: v } }))} options={CONTAINER_SIZES.map((c) => ({ value: c.id, label: c.label }))} />
        </div>
        <div className="row">
          <span className="row-label">Size</span>
          <Slider value={scale} min={0.15} max={1.5} step={0.05} format={(v) => (v >= 0.99 && v <= 1.01 ? 'mature' : Math.round(v * 100) + '%')} onChange={(v) => store.set((s) => ({ toolOpts: { ...s.toolOpts, plantScale: v } }))} />
        </div>
      </div>
      <div className="lib-body">
        <div className="lib-grid">
          {list.map((p) => (
            <Card key={p.id} kind="plant" id={p.id} title={p.common} sub={`${fmtLen(p.height, { short: true })} tall`} badge={`Z${p.zones[0]}-${p.zones[1]}`} active={placing?.id === p.id} onClick={() => startPlacing('plant', p.id)} />
          ))}
        </div>
        {!list.length && <div className="empty">No plants match. Turn off the zone filter or clear the search.</div>}
      </div>
    </>
  );
}

function ItemsLibrary() {
  const [tab, setTab] = useState<'objects' | 'templates'>('objects');
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('');
  const placing = useStore((s) => s.placing);
  const [tpls, setTpls] = useState(listTemplates());
  const list = useMemo(() => {
    const ql = q.toLowerCase();
    return ITEMS.filter((i) => (!cat || i.category === cat) && (!ql || i.name.toLowerCase().includes(ql) || i.tags?.some((t) => t.includes(ql))));
  }, [q, cat]);
  const cats = [...new Set(ITEMS.map((i) => i.category))];
  return (
    <>
      <div className="lib-tabs">
        <button className={cx(tab === 'objects' && 'active')} onClick={() => setTab('objects')}>
          Objects ({ITEMS.length})
        </button>
        <button
          className={cx(tab === 'templates' && 'active')}
          onClick={() => {
            setTpls(listTemplates());
            setTab('templates');
          }}
        >
          My Templates
        </button>
      </div>
      {tab === 'objects' ? (
        <>
          <div className="lib-search">
            <Search size={14} color="#8a948b" />
            <input className="input" placeholder="Search objects" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <div className="chips">
            <button className={cx('chip', !cat && 'active')} onClick={() => setCat('')}>
              All
            </button>
            {cats.map((c) => (
              <button key={c} className={cx('chip', cat === c && 'active')} onClick={() => setCat(c)}>
                {ITEM_CATEGORY_LABELS[c]}
              </button>
            ))}
          </div>
          <div className="lib-body">
            <div className="lib-grid">
              {list.map((i) => (
                <Card key={i.id} kind="item" id={i.id} title={i.name} active={placing?.id === i.id} onClick={() => startPlacing('item', i.id)} />
              ))}
            </div>
          </div>
        </>
      ) : (
        <div className="lib-body">
          <div className="panel-sub" style={{ paddingTop: 10 }}>
            Select objects, right-click, and choose "Save to library as template". Click a template, then click in the plan to insert it.
          </div>
          {tpls.map((t) => (
            <div key={t.id} className={cx('list-item', placing?.id === t.id && 'active')} onClick={() => startPlacing('template', t.id)}>
              <span className="grow">
                <b>{t.name}</b>
                <br />
                <span className="lib-sub">{t.count} objects</span>
              </span>
              <button
                className="icon-btn"
                onClick={(e) => {
                  e.stopPropagation();
                  deleteTemplate(t.id);
                  setTpls(listTemplates());
                }}
              >
                <Trash2 size={14} />
              </button>
            </div>
          ))}
          {!tpls.length && <div className="empty">No templates yet.</div>}
        </div>
      )}
    </>
  );
}

function MaterialsLibrary() {
  const brush = useStore((s) => s.materialBrush);
  return (
    <>
      <div className="lib-tabs">
        <button className="active">Materials</button>
      </div>
      <div className="panel-sub" style={{ paddingTop: 10 }}>
        Pick a material, then click any surface in the 2D plan or 3D view to apply it. Esc stops painting.
      </div>
      <MaterialBrowser inline selected={brush ?? undefined} onPick={(id) => store.set({ materialBrush: id, tool: 'select' })} />
    </>
  );
}
