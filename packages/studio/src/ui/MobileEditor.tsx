// Phone and tablet project viewer. The design is view-only here (orbit/pinch the 3D, pan/zoom the plan, tap
// to inspect); what people do on a phone is look, present, and fill in text: client details, notes, stage.
// Drawing and moving stay on the desktop editor. `store.viewOnly` makes the plan and 3D refuse edits.
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  Box,
  Map as MapIcon,
  Maximize2,
  Phone,
  Mail,
  MapPin,
  Sun,
  Sunset,
  Moon,
  Eye,
  Camera,
  X,
  Check,
  Loader2,
  CloudOff,
} from 'lucide-react';
import { store, useStore } from '../app/store';
import { goHomeFlow } from '../app/commands';
import { PlanCanvas } from '../plan/PlanCanvas';
import { Viewport3D, setViewport, viewport } from '../three/Viewport3D';
import { setThumbnailProvider } from '../app/persistence';
import { computeEstimate } from '../data/smartData';
import { fmtArea, fmtMoney } from '../lib/units';
import { pathArea } from '../geom/path';
import { TYPE_LABELS } from '../model/defaults';
import { getPlantDef } from '../plants/catalog';
import { getItemDef } from '../items/catalog';
import { PIPELINE_STAGES, defaultProjectCrm, type ProjectStatus } from '../crm/types';
import { fmtTime } from './Editor';
import { cx } from './kit';
import { setLayoutOverride } from './device';
import { edition } from '@landscapelogics/edition';
import type { AnyObject } from '../model/types';

type SheetTab = 'details' | 'views' | 'estimate';

export function MobileEditor() {
  const project = useStore((s) => s.project);
  const dirty = useStore((s) => s.dirty);
  const saveState = useStore((s) => s.saveState);
  const selection = useStore((s) => s.selection);
  const [view, setView] = useState<'3d' | 'plan'>('3d');
  const [tab, setTab] = useState<SheetTab>('details');
  const [open, setOpen] = useState(false);
  const planRef = useRef<HTMLCanvasElement>(null);
  const vpHost = useRef<HTMLDivElement>(null);
  const plan = useRef<PlanCanvas | null>(null);

  useEffect(() => {
    store.set({ tool: 'select', create: null, placing: null, materialBrush: null, walk: null, presentation: false, selection: [] });
    const pc = new PlanCanvas(planRef.current!);
    plan.current = pc;
    const vp = new Viewport3D(vpHost.current!);
    setViewport(vp);
    setThumbnailProvider(async () => (await vp.capture(320, 200)).toDataURL('image/jpeg', 0.75));
    return () => {
      pc.dispose();
      vp.dispose();
      setViewport(null);
    };
  }, []);

  useEffect(() => {
    viewport?.setVisible(view === '3d');
    requestAnimationFrame(() => {
      plan.current?.resize();
      viewport?.resize();
      if (view === 'plan') plan.current?.fit();
      else viewport?.frameSite();
    });
  }, [view, open]);

  const selected = selection.length ? (project.objects.find((o) => o.id === selection[0]) ?? null) : null;
  useEffect(() => {
    if (selected) setOpen(true);
  }, [selected?.id]);

  const pickTab = (t: SheetTab) => {
    if (t === tab) setOpen((v) => !v);
    else {
      setTab(t);
      setOpen(true);
    }
  };

  const busy = dirty || saveState === 'saving';
  return (
    <div className={cx('m-editor', open && 'sheet-open')}>
      <header className="m-top">
        <button className="m-icon" aria-label="All projects" onClick={goHomeFlow}>
          <ChevronLeft size={22} />
        </button>
        <input
          className="m-title"
          value={project.name}
          aria-label="Project name"
          onChange={(e) => store.update((d) => void (d.name = e.target.value), { history: false })}
        />
        <span className={cx('m-save', saveState === 'error' && 'error')} aria-live="polite" title={busy ? 'Saving…' : saveState === 'error' ? 'Not saved' : 'Saved'}>
          {saveState === 'error' ? <CloudOff size={16} /> : busy ? <Loader2 size={16} className="spin" /> : <Check size={16} />}
        </span>
      </header>

      <div className="m-stage">
        <div className={cx('m-canvas plan-paper', view !== 'plan' && 'hidden')}>
          <canvas ref={planRef} />
        </div>
        <div ref={vpHost} className={cx('m-canvas', view !== '3d' && 'hidden')} />
        <div className="m-float">
          <div className="m-seg" role="tablist" aria-label="View">
            <button role="tab" aria-selected={view === '3d'} className={cx(view === '3d' && 'active')} onClick={() => setView('3d')}>
              <Box size={15} /> 3D
            </button>
            <button role="tab" aria-selected={view === 'plan'} className={cx(view === 'plan' && 'active')} onClick={() => setView('plan')}>
              <MapIcon size={15} /> Plan
            </button>
          </div>
          <button
            className="m-icon m-fab"
            aria-label="Show the whole site"
            onClick={() => (view === 'plan' ? plan.current?.fit() : viewport?.frameSite())}
          >
            <Maximize2 size={17} />
          </button>
        </div>
        <div className="m-hint">{view === '3d' ? 'Drag to orbit · pinch to zoom · tap to inspect' : 'Drag to move · pinch to zoom · tap to inspect'}</div>
      </div>

      <section className="m-sheet" aria-label="Project panel">
        <button className="m-handle" aria-label={open ? 'Collapse panel' : 'Expand panel'} onClick={() => setOpen((v) => !v)}>
          <span />
        </button>
        {selected && <SelectedCard o={selected} />}
        <nav className="m-tabs" role="tablist">
          {(
            [
              ['details', 'Details'],
              ['views', 'Views'],
              ['estimate', 'Estimate'],
            ] as [SheetTab, string][]
          ).map(([id, label]) => (
            <button key={id} role="tab" aria-selected={tab === id && open} className={cx(tab === id && 'active')} onClick={() => pickTab(id)}>
              {label}
            </button>
          ))}
        </nav>
        {open && (
          <div className="m-sheet-body">
            {tab === 'details' && <DetailsTab />}
            {tab === 'views' && <ViewsTab onPick={() => setView('3d')} />}
            {tab === 'estimate' && <EstimateTab />}
          </div>
        )}
      </section>
    </div>
  );
}

function SelectedCard({ o }: { o: AnyObject }) {
  const pts = (o as { points?: { x: number; y: number }[] }).points;
  const kind = (o as { kind?: string }).kind;
  const area = pts && pts.length > 2 ? pathArea(pts as never, ((o as { holes?: never[] }).holes ?? []) as never) : 0;
  const catalogName =
    o.type === 'plant' ? getPlantDef((o as { species: string }).species)?.common : o.type === 'item' ? getItemDef((o as { item: string }).item)?.name : undefined;
  const name = (o as { name?: string }).name || catalogName;
  const label = TYPE_LABELS[o.type] ?? o.type;
  return (
    <div className="m-selected">
      <div>
        <b>{name || (kind ? kind[0].toUpperCase() + kind.slice(1) : label)}</b>
        <span>
          {label}
          {area > 0.5 ? ` · ${fmtArea(area)}` : ''}
        </span>
      </div>
      <button className="m-icon" aria-label="Clear selection" onClick={() => store.set({ selection: [], sub: null })}>
        <X size={17} />
      </button>
    </div>
  );
}

function Field(p: { label: string; value: string; onChange: (v: string) => void; type?: string; multiline?: boolean; action?: React.ReactNode; placeholder?: string; autoComplete?: string }) {
  return (
    <label className="m-field">
      <span>{p.label}</span>
      <div className="m-field-row">
        {p.multiline ? (
          <textarea rows={4} value={p.value} placeholder={p.placeholder} onChange={(e) => p.onChange(e.target.value)} />
        ) : (
          <input type={p.type ?? 'text'} value={p.value} placeholder={p.placeholder} autoComplete={p.autoComplete} onChange={(e) => p.onChange(e.target.value)} />
        )}
        {p.action}
      </div>
    </label>
  );
}

function DetailsTab() {
  const info = useStore((s) => s.project.info);
  const status = useStore((s) => s.project.crm?.status ?? 'designing');
  const set = (k: keyof typeof info, v: string) => store.update((d) => void ((d.info as Record<string, string>)[k] = v), { history: false });
  const phone = info.clientPhone?.trim();
  const email = info.clientEmail?.trim();
  const addr = info.address?.trim();
  return (
    <div className="m-form">
      <Field label="Client" value={info.client ?? ''} onChange={(v) => set('client', v)} autoComplete="name" />
      <Field
        label="Phone"
        type="tel"
        value={info.clientPhone ?? ''}
        onChange={(v) => set('clientPhone', v)}
        autoComplete="tel"
        action={phone ? <a className="m-act" href={`tel:${phone}`} aria-label="Call"><Phone size={17} /></a> : null}
      />
      <Field
        label="Email"
        type="email"
        value={info.clientEmail ?? ''}
        onChange={(v) => set('clientEmail', v)}
        autoComplete="email"
        action={email ? <a className="m-act" href={`mailto:${email}`} aria-label="Email"><Mail size={17} /></a> : null}
      />
      <Field
        label="Address"
        value={info.address ?? ''}
        onChange={(v) => set('address', v)}
        autoComplete="street-address"
        action={
          addr ? (
            <a className="m-act" href={`https://maps.google.com/?q=${encodeURIComponent(addr)}`} target="_blank" rel="noreferrer" aria-label="Open in Maps">
              <MapPin size={17} />
            </a>
          ) : null
        }
      />
      <label className="m-field">
        <span>Stage</span>
        <select
          value={status}
          onChange={(e) =>
            store.update(
              (d) => void (d.crm = { ...defaultProjectCrm(d.id), ...(d.crm ?? {}), status: e.target.value as ProjectStatus }),
              { history: false },
            )
          }
        >
          {PIPELINE_STAGES.map((s) => (
            <option key={s.id} value={s.id}>
              {s.label}
            </option>
          ))}
        </select>
      </label>
      <Field label="Notes" multiline value={info.notes ?? ''} onChange={(v) => set('notes', v)} placeholder="Site visit notes, client wishes, measurements…" />
      {edition.FieldSummariesList && (
        <>
          <div className="m-group-label">Reviewed field summaries</div>
          <edition.FieldSummariesList variant="mobile" />
        </>
      )}
      <p className="m-note">
        Everything here saves automatically (field summaries are read-only). Drawing and moving things is done in the full editor, best with a mouse:{' '}
        <button className="link-btn" onClick={() => setLayoutOverride('desktop')}>
          open the full editor
        </button>
        .
      </p>
    </div>
  );
}

function ViewsTab({ onPick }: { onPick: () => void }) {
  const cameras = useStore((s) => s.project.cameras);
  const time = useStore((s) => s.project.env.time);
  const setTime = (t: number) => store.update((d) => void (d.env.time = t), { history: false });
  return (
    <div className="m-form">
      <div className="m-group-label">Look from</div>
      <div className="m-chips">
        <button
          onClick={() => {
            onPick();
            viewport?.frameSite();
          }}
        >
          <Box size={15} /> Whole site
        </button>
        <button
          onClick={() => {
            onPick();
            viewport?.frameEyeLevel();
          }}
        >
          <Eye size={15} /> Eye level
        </button>
        {cameras.map((c) => (
          <button
            key={c.id}
            onClick={() => {
              onPick();
              if (c.time !== undefined) setTime(c.time);
              viewport?.animateTo({ position: c.position, target: c.target, fov: c.fov }, 0.8);
            }}
          >
            <Camera size={15} /> {c.name}
          </button>
        ))}
      </div>
      <div className="m-group-label">Time of day · {fmtTime(time)}</div>
      <div className="m-chips">
        <button className={cx(time >= 7 && time < 17.5 && 'active')} onClick={() => setTime(13)}>
          <Sun size={15} /> Day
        </button>
        <button className={cx(time >= 17.5 && time < 20.5 && 'active')} onClick={() => setTime(19.6)}>
          <Sunset size={15} /> Dusk
        </button>
        <button className={cx((time >= 20.5 || time < 7) && 'active')} onClick={() => setTime(22)}>
          <Moon size={15} /> Night
        </button>
      </div>
      <input
        className="m-range"
        type="range"
        min={5}
        max={23.5}
        step={0.25}
        value={time}
        aria-label="Time of day"
        onChange={(e) => setTime(Number(e.target.value))}
      />
    </div>
  );
}

const CATEGORY_LABELS: Record<string, string> = { Plant: 'Plants', Light: 'Lighting', Wall: 'Walls', Stairs: 'Steps', Planter: 'Planters', Fence: 'Fencing' };

function EstimateTab() {
  const project = useStore((s) => s.project);
  const lines = useMemo(() => {
    try {
      return computeEstimate(project, store.site());
    } catch {
      return [];
    }
  }, [project]);
  const total = lines.reduce((s, l) => s + l.total, 0);
  const byCat = useMemo(() => {
    const m = new Map<string, number>();
    for (const l of lines) m.set(l.category, (m.get(l.category) ?? 0) + l.total);
    return [...m.entries()].filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
  }, [lines]);
  return (
    <div className="m-form">
      <div className="m-total">
        <span>Estimated installed cost</span>
        <b>{fmtMoney(total)}</b>
      </div>
      {byCat.length === 0 ? (
        <p className="m-note">Nothing to estimate yet. Add hardscape, plants and structures on a computer.</p>
      ) : (
        <ul className="m-lines">
          {byCat.map(([cat, v]) => (
            <li key={cat}>
              <span>{CATEGORY_LABELS[cat] ?? cat}</span>
              <b>{fmtMoney(v)}</b>
            </li>
          ))}
        </ul>
      )}
      <p className="m-note">A rough guide from current quantities. Edit prices and line items in Data on a computer.</p>
    </div>
  );
}
