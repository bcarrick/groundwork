// Small aerial map for Property Capture: click the house to capture when the geocoded address point
// lands on the wrong building. The pick is passed to the engine as CaptureOptions.targetLat/targetLon,
// where chooseCaptureTarget snaps it to the USA Structures or OpenStreetMap outline within 15 m.

import { MapPin, RotateCcw } from 'lucide-react';

const TILE_URL = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}';
const ZOOM = 19;
const VIEW_PX = 320;

function project(lat: number, lon: number, z: number): { x: number; y: number } {
  const n = 256 * Math.pow(2, z);
  const s = Math.sin((lat * Math.PI) / 180);
  return {
    x: ((lon + 180) / 360) * n,
    y: (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n,
  };
}

function unproject(x: number, y: number, z: number): { lat: number; lon: number } {
  const n = 256 * Math.pow(2, z);
  return {
    lon: (x / n) * 360 - 180,
    lat: (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n))) * 180) / Math.PI,
  };
}

export function CaptureTargetPicker(props: {
  lat: number;
  lon: number;
  pick?: { lat: number; lon: number };
  onPick: (pick: { lat: number; lon: number } | undefined) => void;
}) {
  const { lat, lon, pick, onPick } = props;
  const c = project(lat, lon, ZOOM);
  const x0 = c.x - VIEW_PX / 2;
  const y0 = c.y - VIEW_PX / 2;
  const tiles: Array<{ key: string; src: string; left: number; top: number }> = [];
  const maxTile = Math.pow(2, ZOOM);
  for (let ty = Math.floor(y0 / 256); ty <= Math.floor((y0 + VIEW_PX) / 256); ty++) {
    for (let tx = Math.floor(x0 / 256); tx <= Math.floor((x0 + VIEW_PX) / 256); tx++) {
      if (ty < 0 || ty >= maxTile) continue;
      const wx = ((tx % maxTile) + maxTile) % maxTile;
      tiles.push({
        key: `${tx}/${ty}`,
        src: TILE_URL.replace('{z}', String(ZOOM)).replace('{y}', String(ty)).replace('{x}', String(wx)),
        left: tx * 256 - x0,
        top: ty * 256 - y0,
      });
    }
  }
  const pickPx = pick ? project(pick.lat, pick.lon, ZOOM) : undefined;

  return (
    <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
      <div
        role="button"
        aria-label="Aerial map: click the house to capture"
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          const px = ((e.clientX - r.left) / r.width) * VIEW_PX;
          const py = ((e.clientY - r.top) / r.height) * VIEW_PX;
          onPick(unproject(x0 + px, y0 + py, ZOOM));
        }}
        style={{
          position: 'relative',
          width: VIEW_PX,
          height: VIEW_PX,
          overflow: 'hidden',
          borderRadius: 6,
          border: '1px solid var(--border)',
          background: '#7a8a6a',
          cursor: 'crosshair',
          flexShrink: 0,
        }}
      >
        {tiles.map((t) => (
          <img
            key={t.key}
            src={t.src}
            alt=""
            draggable={false}
            style={{ position: 'absolute', left: t.left, top: t.top, width: 256, height: 256, pointerEvents: 'none', userSelect: 'none' }}
          />
        ))}
        {/* geocoded address point */}
        <div
          title="Geocoded address point"
          style={{
            position: 'absolute',
            left: VIEW_PX / 2 - 5,
            top: VIEW_PX / 2 - 5,
            width: 10,
            height: 10,
            borderRadius: '50%',
            border: '2px solid #fff',
            background: pick ? 'rgba(255,255,255,0.35)' : '#1c7ed6',
            boxShadow: '0 0 2px rgba(0,0,0,0.8)',
            pointerEvents: 'none',
          }}
        />
        {pickPx && (
          <div
            style={{
              position: 'absolute',
              left: pickPx.x - x0 - 11,
              top: pickPx.y - y0 - 22,
              pointerEvents: 'none',
              filter: 'drop-shadow(0 0 2px rgba(0,0,0,0.9))',
            }}
          >
            <MapPin size={22} color="#ff2619" fill="rgba(255,38,25,0.35)" />
          </div>
        )}
        <div
          style={{
            position: 'absolute',
            right: 4,
            bottom: 2,
            fontSize: 9,
            color: '#fff',
            textShadow: '0 0 2px #000',
            pointerEvents: 'none',
          }}
        >
          Esri World Imagery
        </div>
      </div>
      <div style={{ fontSize: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div style={{ opacity: 0.85 }}>
          {pick
            ? 'Capturing the building at the red pin.'
            : 'Capturing the building at the address point (blue). If that is the wrong house, click the right one.'}
        </div>
        {pick && (
          <>
            <div style={{ opacity: 0.6, fontSize: 11 }}>
              {pick.lat.toFixed(6)}, {pick.lon.toFixed(6)}
            </div>
            <button
              type="button"
              className="icon-btn"
              onClick={() => onPick(undefined)}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 4, width: 'auto', padding: '2px 6px', fontSize: 12 }}
            >
              <RotateCcw size={12} /> Use the address point
            </button>
          </>
        )}
      </div>
    </div>
  );
}
