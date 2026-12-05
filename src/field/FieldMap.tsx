import { Crosshair, Layers3, Minus, Plus } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { buildingsOnSite, esriTiles, packBounds } from './gis';
import { distance, kinds, projectPoint, terrainAt, type Bounds, type Fix, type JobPack, type Position, type TerrainPatch, type Visit } from './model';

export type Layer = 'nys' | 'esri' | 'terrain' | 'plan';
const layers: Record<Layer, string> = { nys: 'NYS aerial', esri: 'Esri imagery', terrain: 'LiDAR terrain', plan: 'Parcel plan' };
interface MapProps {
  visit: Visit; pack?: JobPack; fix: Fix | null; selected: string | null; draft?: Position[];
  draftPolygon?: boolean; checkpoint?: Position; online: boolean;
  onTap: (point: Position) => void; onMapNote?: (message: string) => void;
}

function terrainImage(terrain: TerrainPatch) {
  const size = terrain.size;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  let min = Infinity, max = -Infinity;
  for (const v of terrain.values) { min = Math.min(min, v); max = Math.max(max, v); }
  const [w, s, e, n] = terrain.bounds;
  const meters = projectPoint([w, s], [e, n]);
  const height = (x: number, y: number) => terrain.values[Math.max(0, Math.min(size - 1, y)) * size + Math.max(0, Math.min(size - 1, x))];
  const image = ctx.createImageData(size, size);
  for (let r = 0; r < size; r++) {
    const y = size - r - 1;
    for (let x = 0; x < size; x++) {
      const h = height(x, y);
      const gx = (height(x + 1, y) - height(x - 1, y)) * size / (2 * meters.x);
      const gy = (height(x, y + 1) - height(x, y - 1)) * size / (2 * meters.y);
      const shade = Math.max(-18, Math.min(25, (gx - gy) * 45));
      const value = ((h - min) / (max - min || 1)) * 70 + shade;
      const i = (r * size + x) * 4;
      image.data.set([29 + value, 71 + value, 62 + value, 255], i);
    }
  }
  ctx.putImageData(image, 0, 0);
  if (max - min < 0.65) return canvas.toDataURL('image/png');

  const rendered = document.createElement('canvas');
  rendered.width = rendered.height = Math.max(512, (size - 1) * 2);
  const map = rendered.getContext('2d');
  if (!map) return canvas.toDataURL('image/png');
  map.drawImage(canvas, 0, 0, rendered.width, rendered.height);
  const scale = rendered.width / (size - 1);
  const interval = 0.6096 * Math.max(1, Math.ceil((max - min) / 7 / 0.6096));
  map.strokeStyle = '#b0d3a477';
  map.lineWidth = 1.25;
  map.beginPath();
  for (let level = (Math.floor(min / interval) + 1) * interval; level < max; level += interval) {
    for (let y = 0; y < size - 1; y++) {
      for (let x = 0; x < size - 1; x++) {
        const a = height(x, y), b = height(x + 1, y), c = height(x + 1, y + 1), d = height(x, y + 1);
        if ((a < level) === (b < level) && (a < level) === (c < level) && (a < level) === (d < level)) continue;
        const corners = [[x, y], [x + 1, y], [x + 1, y + 1], [x, y + 1]];
        const values = [a, b, c, d];
        const crossings = [];
        for (let i = 0; i < 4; i++) {
          const j = (i + 1) % 4;
          if ((values[i] < level) === (values[j] < level)) continue;
          const fraction = (level - values[i]) / (values[j] - values[i]);
          crossings.push([
            (corners[i][0] + (corners[j][0] - corners[i][0]) * fraction) * scale,
            (size - 1 - corners[i][1] - (corners[j][1] - corners[i][1]) * fraction) * scale,
          ]);
        }
        // In a saddle cell the center height determines which crossings should meet.
        if (crossings.length === 4 && (values[0] < level) === (values.reduce((a, b) => a + b, 0) / 4 < level)) {
          crossings.push(crossings.shift()!);
        }
        for (let i = 0; i < crossings.length; i += 2) {
          map.moveTo(crossings[i][0], crossings[i][1]);
          map.lineTo(crossings[i + 1][0], crossings[i + 1][1]);
        }
      }
    }
  }
  map.stroke();
  return rendered.toDataURL('image/png');
}

export function FieldMap({ visit, pack, fix, selected, draft, draftPolygon, checkpoint, online, onTap, onMapNote }: MapProps) {
  const svg = useRef<SVGSVGElement>(null);
  const [size, setSize] = useState({ x: 700, y: 480 });
  const [camera, setCamera] = useState({ x: 0, y: 0, zoom: 1 });
  const [layer, setLayer] = useState<Layer>(visit.practice ? 'terrain' : 'nys');
  const [tileSources, setTileSources] = useState<Record<string, string>>({});
  const [menu, setMenu] = useState(false);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<{ x: number; y: number; zoom: number; moved: boolean; pinch?: number; anchor?: { x: number; y: number } } | null>(null);
  const bounds = useMemo(() => pack?.bounds ?? packBounds(visit), [visit.target, visit.parcel, pack?.bounds]);
  const streamed = useMemo(() => esriTiles(bounds), [bounds]);
  const buildings = useMemo(() => buildingsOnSite(visit, pack), [visit.target, visit.parcel, pack?.buildings]);
  const { x: west, y: south } = projectPoint(visit.target, [bounds[0], bounds[1]]);
  const { x: east, y: north } = projectPoint(visit.target, [bounds[2], bounds[3]]);
  const baseScale = Math.max(0.05, Math.min(size.x * 0.85 / (east - west), size.y * 0.86 / (north - south)));
  const scale = camera.zoom * baseScale;
  const cx = (west + east) / 2 + camera.x;
  const cy = (south + north) / 2 + camera.y;
  const terrainSrc = useMemo(() => pack?.terrain && layer === 'terrain' ? terrainImage(pack.terrain) : '', [pack?.terrain, layer]);

  useEffect(() => {
    const view = svg.current;
    if (!view) return;
    const ro = new ResizeObserver(([entry]) => setSize({ x: entry.contentRect.width, y: entry.contentRect.height }));
    ro.observe(view);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const sources = Object.fromEntries((pack?.tiles ?? []).map((tile) => [tile.id, URL.createObjectURL(tile.blob)]));
    setTileSources(sources);
    return () => Object.values(sources).forEach((url) => URL.revokeObjectURL(url));
  }, [pack?.tiles]);

  function pixel(p: Position) {
    const { x, y } = projectPoint(visit.target, p);
    return { x: size.x / 2 + (x - cx) * scale, y: size.y / 2 - (y - cy) * scale };
  }
  function point(x: number, y: number): Position {
    const lx = cx + (x - size.x / 2) / scale, ly = cy - (y - size.y / 2) / scale;
    const { x: unitX } = projectPoint(visit.target, [visit.target[0] + 0.001, visit.target[1]]);
    const { y: unitY } = projectPoint(visit.target, [visit.target[0], visit.target[1] + 0.001]);
    return [visit.target[0] + lx / (unitX * 1000), visit.target[1] + ly / (unitY * 1000)];
  }
  function drawPath(points: Position[], closed: boolean) {
    return points.map((p, i) => {
      const { x, y } = pixel(p);
      return `${i ? 'L' : 'M'}${x.toFixed(2)},${y.toFixed(2)}`;
    }).join(' ') + (closed ? 'Z' : '');
  }
  function raster(key: string, b: Bounds, src: string | undefined, style?: string) {
    const tl = pixel([b[0], b[3]]), br = pixel([b[2], b[1]]);
    return src ? <image key={key} href={src} x={tl.x} y={tl.y} width={br.x - tl.x + 0.35} height={br.y - tl.y + 0.35}
      preserveAspectRatio="none" className={style} /> : null;
  }
  function relative(e: ReactPointerEvent<SVGSVGElement>) {
    const box = svg.current!.getBoundingClientRect();
    return { x: e.clientX - box.x, y: e.clientY - box.y };
  }
  function start(e: ReactPointerEvent<SVGSVGElement>) {
    if (e.button !== 0) return;
    const p = relative(e);
    e.currentTarget.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, p);
    const all = [...pointers.current.values()];
    if (all.length === 1) gesture.current = { ...p, zoom: camera.zoom, moved: false, anchor: camera };
    if (all.length === 2) {
      const [a, b] = all;
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      gesture.current = { ...mid, zoom: camera.zoom, moved: true, anchor: camera, pinch: Math.hypot(a.x - b.x, a.y - b.y) };
    }
  }
  function move(e: ReactPointerEvent<SVGSVGElement>) {
    const g = gesture.current;
    if (!pointers.current.has(e.pointerId) || !g?.anchor) return;
    const p = relative(e);
    pointers.current.set(e.pointerId, p);
    const [a, b] = pointers.current.values();
    const fixed = baseScale * g.zoom;
    if (g.pinch && a && b) {
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const zoom = Math.max(0.4, Math.min(12, g.zoom * Math.hypot(a.x - b.x, a.y - b.y) / g.pinch));
      setCamera({ zoom, x: g.anchor.x + (g.x - size.x / 2) / fixed - (mid.x - size.x / 2) / (baseScale * zoom),
        y: g.anchor.y - (g.y - size.y / 2) / fixed + (mid.y - size.y / 2) / (baseScale * zoom) });
    } else if (!g.pinch && (g.moved || Math.hypot(g.x - p.x, g.y - p.y) > 5)) {
      g.moved = true;
      setCamera({ zoom: g.zoom, x: g.anchor.x - (p.x - g.x) / fixed, y: g.anchor.y + (p.y - g.y) / fixed });
    }
  }
  function end(e: ReactPointerEvent<SVGSVGElement>, cancelled = false) {
    if (!pointers.current.delete(e.pointerId)) return;
    const g = gesture.current;
    if (!pointers.current.size) {
      gesture.current = null;
      if (g && !g.moved && !cancelled) {
        const p = relative(e);
        const pos = point(p.x, p.y);
        onTap(pos);
        if (!draft && layer === 'terrain' && pack?.terrain) {
          const height = terrainAt(pack.terrain, pos);
          if (height !== null) onMapNote?.(`Ground elevation ${Math.round(height * 3.28084).toLocaleString()} ft above sea level`);
        }
      }
    }
  }

  const stepFt = [2, 5, 10, 20, 50, 100, 200, 500, 1000].find((ft) => ft * 0.3048 * scale >= 45) ?? 1000;
  const gps = fix ? pixel(fix.point) : null;
  const nearby = fix && distance(fix.point, visit.target) < Math.max(east - west, north - south) * 2;
  const pin = checkpoint ? pixel(checkpoint) : null;
  const hasNys = Boolean(pack?.tiles.length);
  const layerWarning = layer === 'nys' && !hasNys ? 'Download NYS imagery in the job pack'
    : layer === 'esri' && !online ? 'Esri imagery requires a connection'
    : layer === 'terrain' && !pack?.terrain ? 'Download 3DEP terrain in the job pack' : '';
  const credit = visit.practice ? 'Training map · sample geometry' : layer === 'nys' && hasNys ? pack?.imagery : layer === 'esri' && online ? 'Esri, Maxar, Earthstar Geographics and the GIS User Community'
    : layer === 'terrain' && pack?.terrain ? 'USGS 3DEP · bare-earth elevation' : 'Monroe County, NY · tax parcel';

  return <div className="field-map">
    <svg ref={svg} aria-label="Site map" onPointerDown={start} onPointerMove={move}
      onPointerUp={end} onPointerCancel={(e) => end(e, true)} className={draft ? 'is-drawing' : undefined}>
      <defs><pattern id="field-grid" width={25} height={25} patternUnits="userSpaceOnUse">
        <path d="M25 0H0V25" stroke="#577364" strokeWidth=".45" fill="none" />
      </pattern></defs>
      <rect width="100%" height="100%" fill="#213d33" />
      <rect width="100%" height="100%" fill="url(#field-grid)" />
      {layer === 'nys' && (pack?.tiles ?? []).map((tile) => raster(tile.id, tile.bounds, tileSources[tile.id], 'map-aerial'))}
      {layer === 'esri' && online && streamed.map((tile) => raster(tile.id, tile.bounds, tile.url, 'map-aerial'))}
      {layer === 'terrain' && pack?.terrain && raster('terrain', pack.terrain.bounds, terrainSrc)}
      {visit.parcel && <path d={visit.parcel.rings.map((ring) => drawPath(ring, true)).join(' ')}
        fill="#b9de99" fillOpacity=".095" fillRule="evenodd" stroke="#dfefbc" strokeWidth="2" strokeDasharray="6 4" />}
      {buildings.map((b, i) => <path key={i} d={drawPath(b.points, true)} stroke="#e7eee3" strokeWidth="1.2" fill="#272e2e" fillOpacity=".68" />)}
      {visit.zones.map((z) => {
        const kind = kinds[z.kind];
        const active = z.id === selected;
        if (kind.shape === 'point') {
          const p = pixel(z.points[0]);
          return <g key={z.id}><circle cx={p.x} cy={p.y} r={active ? 11 : 7} stroke="#20312b" strokeWidth="2" fill={kind.color} />
            {active && <text x={p.x + 14} y={p.y + 4} className="map-label">{z.name}</text>}</g>;
        }
        const center = z.points.reduce<Position>((sum, p) => [sum[0] + p[0] / z.points.length, sum[1] + p[1] / z.points.length], [0, 0]);
        const pos = pixel(center);
        return <g key={z.id}><path d={drawPath(z.points, kind.shape === 'polygon')} stroke={active ? '#edfbd9' : kind.color}
          strokeWidth={active ? 3 : 2} fill={kind.shape === 'polygon' ? kind.color : 'none'} fillOpacity=".37" />
          {(active || scale > baseScale * 0.91) && <text x={pos.x} y={pos.y} textAnchor="middle" className="map-label">{z.name}</text>}</g>;
      })}
      {visit.photos.filter((p) => p.fix).map((photo) => {
        const pos = pixel(photo.fix!.point);
        return <g key={photo.id} transform={`translate(${pos.x},${pos.y})`} opacity=".87">
          <rect x="-5" y="-4" width="10" height="8" rx="2" fill="#edf4dc" stroke="#1c3a32" />
          <circle r="2" fill="#1c3a32" /></g>;
      })}
      {draft && <g>
        <path d={drawPath(draft, Boolean(draftPolygon && draft.length > 2))} stroke="#f0de9c" strokeWidth="2" strokeDasharray="4 3"
          fill={draftPolygon ? '#f0de9c' : 'none'} fillOpacity=".24" />
        {draft.map((p, i) => { const px = pixel(p); return <circle key={i} cx={px.x} cy={px.y} r="4" fill="#f5e9b0" stroke="#2f402c" strokeWidth="2" />; })}
      </g>}
      {pin && <g><circle cx={pin.x} cy={pin.y} r="17" fill="#ffc260" fillOpacity=".22" />
        <circle cx={pin.x} cy={pin.y} r="7" fill="#ffc260" stroke="#fff0c5" strokeWidth="2" /></g>}
      {gps && nearby && <g><circle cx={gps.x} cy={gps.y} r={Math.min(500, fix!.accuracy * scale)} stroke="#86dbff" strokeWidth="1" fill="#7acfff" fillOpacity=".14" />
        <circle cx={gps.x} cy={gps.y} r="6" stroke="#f0fbff" strokeWidth="2" fill="#3389d2" /></g>}
    </svg>
    <div className="map-top">
      <div className="map-layer-wrap">
        <button className="map-button" onClick={() => setMenu(!menu)} aria-expanded={menu}><Layers3 size={16} /> {layers[layer]}</button>
        {menu && <div className="map-menu">{Object.entries(layers).map(([key, label]) => <button type="button" key={key} onClick={() => { setLayer(key as Layer); setMenu(false); }} aria-pressed={key === layer}>{label}</button>)}</div>}
      </div>
      <div className="map-north" title="North is up"><span>N</span><span>▲</span></div>
    </div>
    {layerWarning && <span className="map-warning">{layerWarning}</span>}
    <div className="map-controls">
      <button className="map-button" aria-label="Zoom in" onClick={() => setCamera((c) => ({ ...c, zoom: Math.min(12, c.zoom * 1.4) }))}><Plus size={19} /></button>
      <button className="map-button" aria-label="Zoom out" onClick={() => setCamera((c) => ({ ...c, zoom: Math.max(0.4, c.zoom / 1.4) }))}><Minus size={19} /></button>
      <button className="map-button" aria-label="Fit parcel" onClick={() => setCamera({ x: 0, y: 0, zoom: 1 })}><Crosshair size={17} /></button>
    </div>
    <div className="map-bottom"><span className="map-scale" style={{ width: stepFt * 0.3048 * scale }}>{stepFt} ft</span><small>{credit}</small></div>
  </div>;
}
