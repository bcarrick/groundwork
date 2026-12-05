// Right panel: stage tools plus properties of the selection.
import React from 'react';
import {
  MousePointer2,
  Spline,
  Square,
  Circle,
  PenLine,
  Waves,
  Scissors,
  Ruler,
  DoorOpen,
  AppWindow,
  Fence,
  Footprints,
  Mountain,
  ArrowUp,
  ArrowDown,
  Brush,
  Eraser,
  MapPin,
  Type,
  Image as ImageIcon,
  Lightbulb,
  Hand,
  Spline as Curve,
  Grid3x3,
  Layers,
  Crosshair,
  Eye,
  EyeOff,
  Lock,
  Unlock,
  Upload,
  Camera,
} from 'lucide-react';
import { store, useStore, addObjects, select, type ToolId, type CreateSpec } from '../app/store';
import { startDrawing } from '../app/tools';
import { STAGES } from './Editor';
import { Section, Row, Button, Toggle, Select, Slider, LengthInput, NumberInput, TextInput, Segmented, MaterialField, cx, Empty } from './kit';
import { Properties } from './Properties';
import { WALL_PRESETS, applyWallPreset } from '../app/templates';
import { newHouse, newLabel, TYPE_LABELS } from '../model/defaults';
import { rectPath } from '../geom/path';
import { FT, IN, fmtLen } from '../lib/units';
import { DataPanel } from '../data/DataPanel';
import { ConstructionPanel } from '../construction/ConstructionPanel';
import { PresentationPanel } from '../presentation/PresentationPanel';
import { pickFile, readFileAsDataURL } from '../app/persistence';
import { parseSurveyPoints } from '../gis/survey';
import { uid } from '../lib/random';
import { fmtTime } from './Editor';
import type { Surroundings } from '../model/types';

export function Panel() {
  const stage = useStore((s) => s.stage);
  const selCount = useStore((s) => s.selection.length);
  const meta = STAGES.find((s) => s.id === stage)!;
  const wide = stage === 'data' || stage === 'construction' || stage === 'presentation';
  return (
    <div>
      <div className="panel-title">
        {meta.icon}
        {meta.label}
      </div>
      {stage === 'data' ? (
        <DataPanel />
      ) : stage === 'construction' ? (
        <ConstructionPanel />
      ) : stage === 'presentation' ? (
        <PresentationPanel />
      ) : (
        <StageTools />
      )}
      {selCount > 0 && !wide && <Properties />}
      {selCount > 0 && wide && stage === 'construction' && <Properties />}
      {!wide && <DesignObjectsSection />}
    </div>
  );
}

function DesignObjectsSection() {
  const objects = useStore((s) => s.project.objects);
  const selection = useStore((s) => s.selection);
  const [query, setQuery] = React.useState('');
  const q = query.trim().toLowerCase();
  const filtered = objects.filter((o) => {
    if (!q) return true;
    const label = (o.name || TYPE_LABELS[o.type] || o.type).toLowerCase();
    return label.includes(q) || o.type.toLowerCase().includes(q) || ('kind' in o && String((o as any).kind).toLowerCase().includes(q));
  });
  return (
    <Section title={`Design Objects (${objects.length})`} defaultOpen={false}>
      <TextInput value={query} onChange={setQuery} placeholder="Search objects…" />
      <div style={{ maxHeight: 220, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 3, marginTop: 6 }}>
        {filtered.slice(0, 120).map((o) => {
          const active = selection.includes(o.id);
          const label = o.name || `${TYPE_LABELS[o.type] || o.type}${'kind' in o && (o as any).kind ? ` (${(o as any).kind})` : ''}`;
          return (
            <div
              key={o.id}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 4,
                padding: '3px 6px',
                borderRadius: 4,
                fontSize: 12,
                background: active ? 'rgba(47,107,59,0.16)' : 'transparent',
                opacity: o.hidden ? 0.5 : 1,
                cursor: 'pointer',
              }}
              onClick={() => select([o.id])}
            >
              <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{label}</span>
              <button
                className="icon-btn"
                title={o.hidden ? 'Show object' : 'Hide object'}
                onClick={(e) => {
                  e.stopPropagation();
                  store.update((p) => {
                    const target = p.objects.find((x) => x.id === o.id);
                    if (target) target.hidden = !target.hidden;
                  });
                }}
              >
                {o.hidden ? <EyeOff size={13} /> : <Eye size={13} />}
              </button>
              <button
                className="icon-btn"
                title={o.locked ? 'Unlock object' : 'Lock object'}
                onClick={(e) => {
                  e.stopPropagation();
                  store.update((p) => {
                    const target = p.objects.find((x) => x.id === o.id);
                    if (target) target.locked = !target.locked;
                  });
                }}
              >
                {o.locked ? <Lock size={13} /> : <Unlock size={13} />}
              </button>
            </div>
          );
        })}
        {filtered.length === 0 && <div className="empty">No matching objects</div>}
      </div>
    </Section>
  );
}

// ------------------------------------------------------------------ shared tool buttons
function ToolBtn(p: { tool: ToolId; create?: CreateSpec | null; icon: React.ReactNode; label: string; opts?: Record<string, any> }) {
  const tool = useStore((s) => s.tool);
  const create = useStore((s) => s.create);
  const active = tool === p.tool && (p.create === undefined || (create?.type === p.create?.type && create?.kind === p.create?.kind));
  return (
    <button
      className={cx('tool-btn', active && 'active')}
      onClick={() => {
        startDrawing(p.tool, p.create === undefined ? store.get().create : p.create);
        if (p.opts) store.set((s) => ({ toolOpts: { ...s.toolOpts, ...p.opts } }));
      }}
    >
      {p.icon}
      {p.label}
    </button>
  );
}

function DrawTools(p: { create: CreateSpec; open?: boolean; extra?: React.ReactNode }) {
  const S = 18;
  return (
    <div className="tool-grid cols-4">
      <ToolBtn tool="select" create={null} icon={<MousePointer2 size={S} />} label="Select" />
      {!p.open && <ToolBtn tool="rect" create={p.create} icon={<Square size={S} />} label="Rectangle" />}
      <ToolBtn tool="line" create={p.create} icon={<PenLine size={S} />} label="Line" />
      <ToolBtn tool="arc" create={p.create} icon={<Spline size={S} />} label="Arc" />
      {!p.open && <ToolBtn tool="circle" create={p.create} icon={<Circle size={S} />} label="Circle" />}
      <ToolBtn tool="curve" create={p.create} icon={<Waves size={S} />} label="Curve" />
      <ToolBtn tool="freehand" create={p.create} icon={<Hand size={S} />} label="Freehand" />
      {p.extra}
    </div>
  );
}

function Opt<K extends string>(p: { k: K; label: string; children: (v: any, set: (v: any) => void) => React.ReactNode; def?: any }) {
  const v = useStore((s) => s.toolOpts[p.k] ?? p.def);
  const set = (nv: any) => store.set((s) => ({ toolOpts: { ...s.toolOpts, [p.k]: nv } }));
  return <Row label={p.label}>{p.children(v, set)}</Row>;
}

function Tip(p: { children: React.ReactNode }) {
  const show = useStore((s) => s.config.showTips);
  return show ? <div className="tip">{p.children}</div> : null;
}

function StageTools() {
  const stage = useStore((s) => s.stage);
  switch (stage) {
    case 'project':
      return <ProjectTools />;
    case 'house':
      return <HouseTools />;
    case 'walls':
      return <WallTools />;
    case 'terrain':
      return <TerrainTools />;
    case 'hardscape':
      return <HardscapeTools />;
    case 'planters':
      return <PlanterTools />;
    case 'custom':
      return <CustomTools />;
    case 'plants':
      return <PlantTools />;
    case 'items':
      return <ItemTools />;
    case 'materials':
      return <MaterialTools />;
    case 'lighting':
      return <LightingTools />;
  }
  return null;
}

// ------------------------------------------------------------------ Property / project
function ProjectTools() {
  const p = useStore((s) => s.project);
  const bg = p.background;
  const up = (fn: (d: typeof p) => void) => store.update(fn as any);
  return (
    <>
      <div className="panel-sub">Set up the client, lot size and property line. Load the lot from an address or trace a plot plan.</div>
      <Section title="Client & project">
        <Row label="Client">
          <TextInput value={p.info.client} onChange={(v) => up((d) => void (d.info.client = v))} />
        </Row>
        <Row label="Plan style">
          <Segmented
            value={p.planAppearance?.style ?? 'standard'}
            onChange={(v) => up((d) => void (d.planAppearance = { ...(d.planAppearance ?? { style: 'standard' }), style: v as 'standard' | 'cad' | 'color-wash' }))}
            options={[
              { value: 'standard', label: 'Standard' },
              { value: 'cad', label: 'CAD' },
              { value: 'color-wash', label: 'Color Wash' },
            ]}
          />
        </Row>
        <Row label="Phone">
          <TextInput value={p.info.clientPhone} onChange={(v) => up((d) => void (d.info.clientPhone = v))} />
        </Row>
        <Row label="Email">
          <TextInput value={p.info.clientEmail} onChange={(v) => up((d) => void (d.info.clientEmail = v))} />
        </Row>
        <Row label="Address">
          <TextInput value={p.info.address} onChange={(v) => up((d) => void (d.info.address = v))} />
        </Row>
        <Row label="Designer">
          <TextInput value={p.info.designer} onChange={(v) => up((d) => void (d.info.designer = v))} />
        </Row>
        <Row label="Notes">
          <TextInput multiline value={p.info.notes} onChange={(v) => up((d) => void (d.info.notes = v))} />
        </Row>
      </Section>
      <Section title="Lot & site">
        <Row label="Units">
          <Segmented
            value={p.units}
            onChange={(v) => {
              up((d) => void (d.units = v));
              store.set((s) => ({ config: { ...s.config, units: v } }));
            }}
            options={[
              { value: 'imperial', label: 'Feet' },
              { value: 'metric', label: 'Meters' },
            ]}
          />
        </Row>
        <Row label="Site width">
          <LengthInput value={p.site.width} min={3} max={777} onChange={(v) => up((d) => void ((d.site.x = -v / 2), (d.site.width = v)))} />
        </Row>
        <Row label="Site depth">
          <LengthInput value={p.site.depth} min={3} max={777} onChange={(v) => up((d) => void ((d.site.y = -v / 2), (d.site.depth = v)))} />
        </Row>
        <Row label="North">
          <NumberInput value={p.site.north} step={5} suffix="°" onChange={(v) => up((d) => void (d.site.north = v))} />
        </Row>
        <Row label="USDA zone">
          <Select value={String(p.site.zone ?? '')} onChange={(v) => up((d) => void (d.site.zone = v ? Number(v) : null))} options={[{ value: '', label: 'Not set' }, ...Array.from({ length: 13 }, (_, i) => ({ value: String(i + 1), label: `Zone ${i + 1}` }))]} />
        </Row>
        <Button onClick={() => store.set({ dialog: { kind: 'gis' } })} icon={<MapPin size={14} />}>
          Load lot from address (GIS)
        </Button>
        <Button onClick={() => store.set({ dialog: { kind: 'property-capture' } })} icon={<Camera size={14} />}>
          Capture Property from Address…
        </Button>
      </Section>
      <Section title="Property line">
        <div className="tool-grid cols-4">
          <ToolBtn tool="line" create={{ type: 'propertyLine', closed: true }} icon={<PenLine size={18} />} label="Draw" />
          <ToolBtn tool="rect" create={{ type: 'propertyLine', closed: true }} icon={<Square size={18} />} label="Rectangle" />
        </div>
        <Button small onClick={() => store.set({ dialog: { kind: 'bearings' } })}>
          Enter bearings & distances
        </Button>
        <Tip>Bearings and distances are labeled on each side. Set a setback on the property line to show the buildable area.</Tip>
      </Section>
      <Section title="Background / plot plan">
        <div className="btn-row">
          <Button
            small
            icon={<ImageIcon size={14} />}
            onClick={async () => {
              const f = await pickFile('image/*');
              if (!f) return;
              const url = await readFileAsDataURL(f);
              const img = new Image();
              img.onload = () => {
                const scale = p.site.width / img.width;
                up((d) => void (d.background = { image: url, x: p.site.x, y: p.site.y + p.site.depth / 2 + (img.height * scale) / 2, scale, rotation: 0, opacity: 0.8, visible: true, show3d: false, locked: true, source: f.name }));
                store.toast('Image imported. Use "Scale from two points" to set its true size.');
              };
              img.src = url;
            }}
          >
            Import image
          </Button>
          <Button small onClick={() => store.set({ dialog: { kind: 'dxf-import' } })}>
            Import DXF
          </Button>
        </div>
        {bg && (
          <>
            <Row label="Visible">
              <Toggle value={bg.visible} onChange={(v) => up((d) => void (d.background!.visible = v))} />
            </Row>
            <Row label="Show in 3D">
              <Toggle value={bg.show3d} onChange={(v) => up((d) => void (d.background!.show3d = v))} />
            </Row>
            <Row label="Opacity">
              <Slider value={bg.opacity} min={0.1} max={1} onChange={(v) => up((d) => void (d.background!.opacity = v))} />
            </Row>
            <Row label="Rotation">
              <NumberInput value={bg.rotation} step={1} suffix="°" onChange={(v) => up((d) => void (d.background!.rotation = v))} />
            </Row>
            <Row label="Position X">
              <LengthInput value={bg.x} onChange={(v) => up((d) => void (d.background!.x = v))} />
            </Row>
            <Row label="Position Y">
              <LengthInput value={bg.y} onChange={(v) => up((d) => void (d.background!.y = v))} />
            </Row>
            <div className="btn-row">
              <ToolBtn tool="background-scale" create={null} icon={<Ruler size={18} />} label="Scale from 2 points" />
              <Button small variant="danger" onClick={() => up((d) => void (d.background = null))}>
                Remove
              </Button>
            </div>
          </>
        )}
      </Section>
      <Section title="Labels & guides" defaultOpen={false}>
        <div className="tool-grid cols-4">
          <button
            className="tool-btn"
            onClick={() => {
              const c = { x: p.site.x + p.site.width / 2, y: p.site.y + p.site.depth / 2 };
              store.update((d) => void d.objects.push(newLabel(c.x, c.y, 'Label')));
            }}
          >
            <Type size={18} />
            Label
          </button>
          <ToolBtn tool="guide" create={null} icon={<Crosshair size={18} />} label="Guide" />
          <ToolBtn tool="measure" create={null} icon={<Ruler size={18} />} label="Measure" />
        </div>
      </Section>
    </>
  );
}

// ------------------------------------------------------------------ House
function HouseTools() {
  const kind = useStore((s) => s.toolOpts.openingKind ?? 'window');
  return (
    <>
      <div className="panel-sub">Trace the client's house. Each house shape gets walls, a roof, and the doors and windows you add.</div>
      <Section title="Draw house">
        <DrawTools create={{ type: 'house', closed: true }} />
        <Button
          small
          onClick={() => {
            const s = store.get().project.site;
            const w = 50 * FT,
              d = 32 * FT;
            const x0 = s.x + s.width / 2 - w / 2,
              y0 = s.y + s.depth - d - 25 * FT;
            const h = newHouse(rectPath(x0, y0, x0 + w, y0 + d));
            store.update((p) => void p.objects.push(h));
            store.set({ selection: [h.id] });
          }}
        >
          Quick start: 50' × 32' house
        </Button>
        <Tip>Draw the outside face of the walls. Draw extra house shapes for wings with different heights or roof lines.</Tip>
      </Section>
      <Section title="Doors & windows">
        <Row label="Type">
          <Select
            value={kind}
            onChange={(v) => store.set((s) => ({ toolOpts: { ...s.toolOpts, openingKind: v } }))}
            options={[
              { value: 'window', label: 'Window' },
              { value: 'picture', label: 'Picture window' },
              { value: 'door', label: 'Entry door' },
              { value: 'french', label: 'French doors' },
              { value: 'slider', label: 'Sliding glass door' },
              { value: 'garage', label: 'Garage door' },
              { value: 'opening', label: 'Open archway' },
            ]}
          />
        </Row>
        <div className="tool-grid cols-4">
          <ToolBtn tool="opening" create={null} icon={kind === 'window' || kind === 'picture' ? <AppWindow size={18} /> : <DoorOpen size={18} />} label="Place on wall" />
        </div>
      </Section>
    </>
  );
}

// ------------------------------------------------------------------ Walls
function WallTools() {
  const kind = useStore((s) => s.toolOpts.wallKind ?? 'wall');
  const create: CreateSpec = { type: 'wall', kind, closed: false };
  const sel = useStore((s) => (s.selection.length === 1 ? s.project.objects.find((o) => o.id === s.selection[0]) : undefined));
  return (
    <>
      <div className="panel-sub">Every line or arc you draw becomes a wall, fence, railing or hedge that steps with the terrain.</div>
      <Section title="Type">
        <Segmented
          value={kind}
          onChange={(v) => store.set((s) => ({ toolOpts: { ...s.toolOpts, wallKind: v }, create: { type: 'wall', kind: v, closed: false } }))}
          options={[
            { value: 'wall', label: 'Wall' },
            { value: 'retaining', label: 'Retaining' },
            { value: 'fence', label: 'Fence' },
            { value: 'railing', label: 'Railing' },
            { value: 'hedge', label: 'Hedge' },
          ]}
        />
        <DrawTools create={create} open extra={<ToolBtn tool="gate" create={null} icon={<Fence size={18} />} label="Gate" />} />
      </Section>
      <Section title="Presets">
        <div className="panel-sub" style={{ padding: 0 }}>
          {sel?.type === 'wall' ? 'Click a preset to apply it to the selected wall.' : 'Select a wall, then click a preset. Presets set the style for the selected wall.'}
        </div>
        {WALL_PRESETS.map((pr) => (
          <div
            key={pr.id}
            className="list-item"
            onClick={() => {
              if (sel?.type === 'wall') applyWallPreset(sel.id, pr);
              else {
                store.set((s) => ({ toolOpts: { ...s.toolOpts, wallKind: pr.kind, defaults: { ...(s.toolOpts.defaults ?? {}), ['wall:' + pr.kind]: pr.patch } } }));
                startDrawing('line', { type: 'wall', kind: pr.kind, closed: false });
              }
            }}
          >
            <Fence size={14} />
            {pr.name}
          </div>
        ))}
      </Section>
    </>
  );
}

// ------------------------------------------------------------------ Terrain
function TerrainTools() {
  const t = useStore((s) => s.project.terrain);
  const tool = useStore((s) => s.tool);
  const up = (fn: (d: any) => void) => store.update(fn);
  return (
    <>
      <div className="panel-sub">Shape the ground: a single overall slope, elevation points and contour lines in 2D, or sculpt and paint directly in 3D.</div>
      <Section title="Single slope">
        <Row label="Enabled">
          <Toggle value={t.slope.enabled} onChange={(v) => up((d) => void (d.terrain.slope.enabled = v))} />
        </Row>
        {t.slope.enabled && (
          <>
            <Row label="Downhill toward">
              <Select
                value={String(t.slope.angle)}
                onChange={(v) => up((d) => void (d.terrain.slope.angle = Number(v)))}
                options={[
                  { value: '90', label: 'Front (south) is low' },
                  { value: '270', label: 'Back (north) is low' },
                  { value: '0', label: 'Left (west) is low' },
                  { value: '180', label: 'Right (east) is low' },
                  { value: '45', label: 'Front-left low' },
                  { value: '135', label: 'Front-right low' },
                ]}
              />
            </Row>
            {t.slope.points.map((pt, i) => (
              <Row key={i} label={i === 0 ? 'Low side height' : i === t.slope.points.length - 1 ? 'High side height' : `Point ${i + 1}`}>
                <LengthInput value={pt.h} onChange={(v) => up((d) => void (d.terrain.slope.points[i].h = v))} />
              </Row>
            ))}
            <Row label="Transition">
              <Slider value={t.detail} min={0} max={1} onChange={(v) => up((d) => void (d.terrain.detail = v))} format={(v) => (v < 0.3 ? 'linear' : v > 0.7 ? 'smooth' : 'mixed')} />
            </Row>
          </>
        )}
      </Section>
      <Section title="Elevation points & terrain lines">
        <Opt k="elevation" label="New elevation" def={1}>
          {(v, set) => <LengthInput value={v} onChange={set} />}
        </Opt>
        <div className="tool-grid cols-4">
          <ToolBtn tool="select" create={null} icon={<MousePointer2 size={18} />} label="Select" />
          <ToolBtn tool="terrain-point" create={null} icon={<MapPin size={18} />} label="Point" />
          <ToolBtn tool="line" create={{ type: 'terrainLine', closed: false }} icon={<Curve size={18} />} label="Terrain line" />
          <ToolBtn tool="curve" create={{ type: 'terrainLine', closed: false }} icon={<Waves size={18} />} label="Curved line" />
        </div>
        <Tip>Terrain lines work like contour lines: the ground passes through each line at its elevation and blends smoothly between them.</Tip>
      </Section>
      <Section title="3D sculpt & paint">
        <div className="tool-grid cols-4">
          <ToolBtn tool="terrain-raise" create={null} icon={<ArrowUp size={18} />} label="Raise" />
          <ToolBtn tool="terrain-lower" create={null} icon={<ArrowDown size={18} />} label="Lower" />
          <ToolBtn tool="terrain-smooth" create={null} icon={<Waves size={18} />} label="Smooth" />
          <ToolBtn tool="terrain-flatten" create={null} icon={<Mountain size={18} />} label="Flatten" />
          <ToolBtn tool="terrain-paint" create={null} icon={<Brush size={18} />} label="Paint" opts={{ paintErase: false }} />
          <ToolBtn tool="terrain-paint" create={null} icon={<Eraser size={18} />} label="Erase paint" opts={{ paintErase: true }} />
        </div>
        <Opt k="brushRadius" label="Brush size" def={2}>
          {(v, set) => <Slider value={v} min={0.3} max={10} step={0.1} onChange={set} format={(x) => fmtLen(x, { short: true })} />}
        </Opt>
        <Opt k="brushStrength" label="Strength" def={0.5}>
          {(v, set) => <Slider value={v} min={0.05} max={1} onChange={set} />}
        </Opt>
        {tool === 'terrain-paint' && (
          <Opt k="paintMaterial" label="Paint" def="mulch-brown">
            {(v, set) => <MaterialField value={{ id: v }} showAdjust={false} categories={['grass', 'mulch', 'gravel', 'soil', 'sand', 'natural-stone']} onChange={(m) => set(m.id)} />}
          </Opt>
        )}
        <div className="btn-row">
          <Button small onClick={() => up((d) => void (d.terrain.sculpt = null))}>
            Reset sculpting
          </Button>
          <Button small onClick={() => up((d) => void (d.terrain.paint = []))}>
            Clear paint
          </Button>
        </div>
      </Section>
      <Section title="Ground">
        <Row label="Base ground">
          <MaterialField value={t.material} categories={['grass', 'soil', 'sand', 'gravel', 'mulch']} onChange={(m) => up((d) => void (d.terrain.material = m))} showAdjust={false} />
        </Row>
        <Row label="Mesh detail">
          <Select
            value={String(t.resolution)}
            onChange={(v) => up((d) => void (d.terrain.resolution = Number(v)))}
            options={[
              { value: '0.25', label: 'Fine (10")' },
              { value: '0.4', label: 'Normal (16")' },
              { value: '0.8', label: 'Coarse (32")' },
            ]}
          />
        </Row>
        <CutFill />
        <Button
          small
          icon={<Upload size={14} />}
          onClick={async () => {
            const f = await pickFile('.csv,.tsv,.txt,text/csv,text/tab-separated-values');
            if (!f) return;
            const res = parseSurveyPoints(await f.text(), store.get().project.units);
            if (!res.points.length) {
              store.toast('No valid (x, y, elevation) rows found in survey file.', 'error');
              return;
            }
            addObjects(res.points);
            store.toast(`Imported ${res.points.length} survey elevation points${res.skipped ? ` (${res.skipped} skipped)` : ''}`, 'success');
          }}
        >
          Import Survey CSV / TSV…
        </Button>
      </Section>
    </>
  );
}

function CutFill() {
  useStore((s) => s.project);
  const cf = store.site().terrain.cutFill();
  const yd = 0.764555;
  return (
    <div className="info-grid">
      <span className="info-k">Cut</span>
      <span className="info-v">{(cf.cut / yd).toFixed(1)} cu yd</span>
      <span className="info-k">Fill</span>
      <span className="info-v">{(cf.fill / yd).toFixed(1)} cu yd</span>
    </div>
  );
}

// ------------------------------------------------------------------ Hardscape & decks
function HardscapeTools() {
  const kind = useStore((s) => s.toolOpts.hardscapeKind ?? 'patio');
  const create: CreateSpec = kind === 'deck' ? { type: 'deck', closed: true } : kind === 'kitchen-island' ? { type: 'kitchen', closed: false } : { type: 'hardscape', kind, closed: true };
  return (
    <>
      <div className="panel-sub">Draw patios, walkways, driveways, steps, lawn and bed areas, wood decks and outdoor kitchens. Each shape calculates its area as you draw.</div>
      <Section title="What to draw">
        <Select
          value={kind}
          onChange={(v) => store.set((s) => ({ toolOpts: { ...s.toolOpts, hardscapeKind: v }, create: null, tool: 'select' }))}
          options={[
            { value: 'patio', label: 'Patio (level, with coping)' },
            { value: 'walkway', label: 'Walkway (follows terrain)' },
            { value: 'driveway', label: 'Driveway (follows terrain)' },
            { value: 'step', label: 'Raised step / landing' },
            { value: 'deck', label: 'Wood deck' },
            { value: 'kitchen-island', label: 'Outdoor kitchen island' },
            { value: 'kitchen', label: 'Kitchen base (shape)' },
            { value: 'lawn', label: 'Lawn area' },
            { value: 'bed', label: 'Mulch bed' },
            { value: 'gravel', label: 'Gravel area' },
            { value: 'pool', label: 'Swimming pool (freeform)' },
            { value: 'spa', label: 'Spa / hot tub' },
            { value: 'pond', label: 'Pond' },
            { value: 'stream', label: 'Stream' },
            { value: 'other', label: 'Other hardscape' },
          ]}
        />
        <DrawTools create={create} open={kind === 'kitchen-island'} extra={<ToolBtn tool="carve" create={null} icon={<Scissors size={18} />} label="Carve hole" />} />
      </Section>
      <Section title="Steps, stairs & details">
        <div className="tool-grid cols-4">
          <ToolBtn tool="stairs" create={null} icon={<Footprints size={18} />} label="Steps" />
          <ToolBtn tool="deck-stair" create={null} icon={<Layers size={18} />} label="Deck stairs" />
          <ToolBtn tool="score" create={null} icon={<Grid3x3 size={18} />} label="Score line" />
          <ToolBtn tool="measure" create={null} icon={<Ruler size={18} />} label="Measure" />
        </div>
        <Tip>Patios sit level and grade the ground around them. Walkways and driveways follow the terrain. Select a shape to change height, coping, borders and materials.</Tip>
      </Section>
    </>
  );
}

function PlanterTools() {
  return (
    <>
      <div className="panel-sub">Raised or sunken planters, curbs and edging. Set a negative height to cut the planter into the ground.</div>
      <Section title="Draw planter">
        <DrawTools create={{ type: 'planter', closed: true }} extra={<ToolBtn tool="carve" create={null} icon={<Scissors size={18} />} label="Carve hole" />} />
        <Tip>Select a planter to add a curb, change the soil or mulch fill, and see the fill volume.</Tip>
      </Section>
    </>
  );
}

function CustomTools() {
  const kind = useStore((s) => s.toolOpts.customKind ?? 'custom');
  return (
    <>
      <div className="panel-sub">Draw anything: seat walls, benches, bars, columns and arches with custom shapes, plus pergolas and patio covers in a few clicks.</div>
      <Section title="What to draw">
        <Segmented
          value={kind}
          onChange={(v) => store.set((s) => ({ toolOpts: { ...s.toolOpts, customKind: v }, create: null, tool: 'select' }))}
          options={[
            { value: 'custom', label: 'Custom shape' },
            { value: 'pergola', label: 'Pergola / cover' },
            { value: 'string', label: 'String lights' },
          ]}
        />
        {kind === 'string' ? (
          <div className="tool-grid cols-4">
            <ToolBtn tool="line" create={{ type: 'stringLights', closed: false }} icon={<Lightbulb size={18} />} label="Draw lights" />
          </div>
        ) : (
          <DrawTools create={kind === 'pergola' ? { type: 'pergola', closed: true } : { type: 'custom', closed: true }} extra={kind === 'custom' ? <ToolBtn tool="carve" create={null} icon={<Scissors size={18} />} label="Carve hole" /> : undefined} />
        )}
        <Tip>
          {kind === 'pergola'
            ? 'Draw the footprint; posts, beams, rafters and slats are generated. Attach one side to the house to drop the posts on that side.'
            : 'Custom shapes extrude to a height at an elevation. Tilt one 90° to stand it upright for arches and panels. Turn on "Fire" to make a fire feature.'}
        </Tip>
      </Section>
    </>
  );
}

function PlantTools() {
  return (
    <>
      <div className="panel-sub">Pick a plant from the library on the left and click in the plan or 3D view to place it. Click repeatedly to place several.</div>
      <Section title="Tools">
        <div className="tool-grid cols-4">
          <ToolBtn tool="select" create={null} icon={<MousePointer2 size={18} />} label="Select" />
        </div>
        <Tip>Choose the container size before placing for an accurate plant legend. Select a plant to switch its plan symbol, size or species.</Tip>
      </Section>
    </>
  );
}

function ItemTools() {
  return (
    <>
      <div className="panel-sub">Furniture, outdoor kitchen appliances, fire features, lights, decor and more. Click an object, then click to place it.</div>
      <Section title="Tools">
        <div className="tool-grid cols-4">
          <ToolBtn tool="select" create={null} icon={<MousePointer2 size={18} />} label="Select" />
          <ToolBtn tool="line" create={{ type: 'stringLights', closed: false }} icon={<Lightbulb size={18} />} label="String lights" />
          <button
            className="tool-btn"
            onClick={async () => {
              const f = await pickFile('image/*');
              if (!f) return;
              const url = await readFileAsDataURL(f);
              const img = new Image();
              img.onload = () => {
                store.set((s) => ({ tool: 'image3d', toolOpts: { ...s.toolOpts, image3d: url, image3dAspect: img.width / img.height } }));
              };
              img.src = url;
            }}
          >
            <ImageIcon size={18} />
            3D image
          </button>
          <ToolBtn tool="measure3d" create={null} icon={<Ruler size={18} />} label="3D measure" />
        </div>
        <Tip>Objects snap onto patios, decks and counters automatically. Kitchen appliances sit on top of kitchen islands.</Tip>
      </Section>
    </>
  );
}

function MaterialTools() {
  const brush = useStore((s) => s.materialBrush);
  const custom = useStore((s) => s.project.customMaterials);
  return (
    <>
      <div className="panel-sub">Choose a material on the left, then click surfaces to apply it. Hold Shift to apply to the secondary surface (coping, roof, wall cap, counter, planter fill). Click empty ground to change the lawn.</div>
      <Section title="Current material">
        {brush ? <MaterialField value={{ id: brush }} showAdjust={false} onChange={(m) => store.set({ materialBrush: m.id })} /> : <Empty>No material picked</Empty>}
        {brush && (
          <Button small onClick={() => store.set({ materialBrush: null })}>
            Stop applying
          </Button>
        )}
      </Section>
      <Section title="Import a texture">
        <Button
          small
          icon={<ImageIcon size={14} />}
          onClick={async () => {
            const f = await pickFile('image/*');
            if (!f) return;
            const url = await readFileAsDataURL(f);
            const w = prompt('Real-world width of this image (e.g. 4\' or 1.2m)', "4'");
            const { parseLength } = await import('../lib/units');
            const size = parseLength(w ?? "4'") ?? 1.2;
            const id = 'custom:' + uid('m');
            store.update((p) => void p.customMaterials.push({ id, name: f.name.replace(/\.[^.]+$/, ''), image: url, size, roughness: 0.8, color: '#9a9a9a' }));
            store.set({ materialBrush: id });
          }}
        >
          Import image as material
        </Button>
        {custom.map((c) => (
          <div key={c.id} className="list-item" onClick={() => store.set({ materialBrush: c.id })}>
            <img src={c.image} width={28} height={28} style={{ borderRadius: 4, objectFit: 'cover' }} />
            <span className="grow">{c.name}</span>
            <span className="lib-sub">{fmtLen(c.size)}</span>
          </div>
        ))}
      </Section>
    </>
  );
}

// ------------------------------------------------------------------ Lighting & environment
function LightingTools() {
  const env = useStore((s) => s.project.env);
  const site = useStore((s) => s.project.site);
  const up = (fn: (d: any) => void, history = true) => store.update(fn, { history });
  return (
    <>
      <div className="panel-sub">Move from day to dusk to night. Landscape, house and decorative lights turn on when the sun sets.</div>
      <Section title="Time of day">
        <div className="btn-row">
          <Button small onClick={() => up((d) => void (d.env.time = 13))}>
            Day
          </Button>
          <Button small onClick={() => up((d) => void (d.env.time = 19.6))}>
            Dusk
          </Button>
          <Button small onClick={() => up((d) => void (d.env.time = 22))}>
            Night
          </Button>
        </div>
        <Row label="Time">
          <Slider value={env.time} min={0} max={24} step={0.1} format={fmtTime} onChange={(v) => up((d) => void (d.env.time = v), false)} />
        </Row>
        <Row label="True sun position">
          <Toggle value={env.realSun} onChange={(v) => up((d) => void (d.env.realSun = v))} label={site.lat === null ? 'needs lot location' : ''} />
        </Row>
        {env.realSun && (
          <Row label="Date">
            <input className="input" type="date" value={env.date} onChange={(e) => up((d) => void (d.env.date = e.target.value))} />
          </Row>
        )}
        {env.realSun && site.lat === null && (
          <Row label="Latitude">
            <NumberInput value={35} onChange={(v) => up((d) => void ((d.site.lat = v), (d.site.lon = d.site.lon ?? -100)))} />
          </Row>
        )}
      </Section>
      <Section title="Lights">
        <Row label="Automatic">
          <Toggle value={env.lightsAuto} onChange={(v) => up((d) => void (d.env.lightsAuto = v))} label="on after sunset" />
        </Row>
        {!env.lightsAuto && (
          <Row label="Lights on">
            <Toggle value={env.lightsOn} onChange={(v) => up((d) => void (d.env.lightsOn = v))} />
          </Row>
        )}
        <Row label="Fire features">
          <Toggle value={env.fireOn} onChange={(v) => up((d) => void (d.env.fireOn = v))} />
        </Row>
        <Tip>Add path lights, uplights, sconces and more from the Objects stage. Select a light to change its color, brightness and aim.</Tip>
      </Section>
      <Section title="Sky & surroundings">
        <Row label="Sky">
          <Select
            value={env.sky}
            onChange={(v) => up((d) => void (d.env.sky = v))}
            options={[
              { value: 'clear', label: 'Clear' },
              { value: 'partly-cloudy', label: 'Partly cloudy' },
              { value: 'overcast', label: 'Overcast' },
            ]}
          />
        </Row>
        <Row label="Surroundings">
          <Select<Surroundings>
            value={env.surroundings}
            onChange={(v) => up((d) => void (d.env.surroundings = v))}
            options={[
              { value: 'suburban', label: 'Suburban neighborhood' },
              { value: 'forest', label: 'Wooded' },
              { value: 'meadow', label: 'Open meadow' },
              { value: 'mountains', label: 'Mountains' },
              { value: 'desert', label: 'Desert' },
              { value: 'ocean', label: 'Ocean' },
              { value: 'none', label: 'None' },
            ]}
          />
        </Row>
        <Row label="Season">
          <Segmented
            value={env.season}
            onChange={(v) => up((d) => void (d.env.season = v))}
            options={[
              { value: 'spring', label: 'Spring' },
              { value: 'summer', label: 'Summer' },
              { value: 'fall', label: 'Fall' },
              { value: 'winter', label: 'Winter' },
            ]}
          />
        </Row>
        <Row label="Haze">
          <Slider value={env.fog} min={0} max={1} onChange={(v) => up((d) => void (d.env.fog = v), false)} />
        </Row>
        <Row label="Exposure">
          <Slider value={env.exposure} min={0.4} max={2} onChange={(v) => up((d) => void (d.env.exposure = v), false)} />
        </Row>
        <Row label="Plant growth">
          <Slider
            value={env.plantGrowthYears ?? 0}
            min={0}
            max={20}
            step={1}
            format={(v) => (v === 0 ? 'Mature' : `${v} yr`)}
            onChange={(v) => up((d) => void (d.env.plantGrowthYears = v), false)}
          />
        </Row>
        <Row label="Snow cover">
          <Slider value={env.snowCover ?? 0} min={0} max={1} step={0.05} format={(v) => `${Math.round(v * 100)}%`} onChange={(v) => up((d) => void (d.env.snowCover = v), false)} />
        </Row>
        <Row label="Ground variation">
          <Slider value={env.groundVariation ?? 0.35} min={0} max={1} step={0.05} format={(v) => `${Math.round(v * 100)}%`} onChange={(v) => up((d) => void (d.env.groundVariation = v), false)} />
        </Row>
        <Row label="Panoramic sky">
          <div style={{ display: 'flex', gap: 6 }}>
            <Button
              small
              onClick={async () => {
                const f = await pickFile('image/*');
                if (!f) return;
                const url = await readFileAsDataURL(f);
                up((d) => void (d.env.importedSky = url));
              }}
            >
              {env.importedSky ? 'Replace…' : 'Import 360°…'}
            </Button>
            {env.importedSky && (
              <Button small onClick={() => up((d) => void (d.env.importedSky = undefined))}>
                Clear
              </Button>
            )}
          </div>
        </Row>
      </Section>
    </>
  );
}

export { IN };
