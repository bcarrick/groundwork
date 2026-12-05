// Property Capture modal: search an address, collect public aerial/map/street imagery + USA Structures / OSM
// building outlines + county parcels + USGS 3DEP 1 m elevation & LiDAR into a folder with context.md,
// metadata.json, and <address>.gwnative for 3D modeling or AI assistants.

import { useEffect, useRef, useState } from 'react';
import { Camera, FolderOpen, FileText, MapPin, Search, X, CheckCircle2, Layers, Radio, AlertTriangle } from 'lucide-react';
import { store, addObjects } from '../app/store';
import { Button, Row, Segmented, TextInput, Toggle } from '../ui/kit';
import {
  defaultCaptureFolder,
  openInExplorerNative,
  openPathDefaultNative,
  pickFolderNative,
  isTauri,
} from '../app/desktop';
import {
  runPropertyCapture,
  searchAddresses,
  type AddressMatch,
  type CaptureOptions,
  type CoverageLevel,
  type PropertyReport,
} from './propertyCapture';
import type { Project } from '../model/types';
import { loadGis } from './gis';
import { CaptureTargetPicker } from './CaptureTargetPicker';

const FOLDER_KEY = 'groundwork.captureFolder.v1';
const GKEY_STORAGE = 'groundwork.googleMapsKey.v1';

interface Thumb {
  id: string;
  src: string;
  label: string;
}

export function PropertyCaptureDialog({ onClose }: { onClose: () => void }) {
  const projectAddress = store.get().project.info.address;
  const [address, setAddress] = useState(projectAddress || '');
  const [matches, setMatches] = useState<AddressMatch[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [targetPick, setTargetPick] = useState<{ lat: number; lon: number } | undefined>(undefined);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState('');

  const [googleKey, setGoogleKey] = useState(() => {
    try {
      return localStorage.getItem(GKEY_STORAGE) || '';
    } catch {
      return '';
    }
  });
  const [baseFolder, setBaseFolder] = useState(() => {
    try {
      return localStorage.getItem(FOLDER_KEY) || '';
    } catch {
      return '';
    }
  });
  const [options, setOptions] = useState<CaptureOptions>(() => ({
    siteInfo: true,
    lidar: false,
    aerial: true,
    usgsAerial: true,
    osmMap: true,
    streetView: !!googleKey,
    googleSatellite: false,
    coverage: 'standard',
  }));

  const [phase, setPhase] = useState<'setup' | 'running' | 'finished' | 'cancelled' | 'failed'>('setup');
  const [errorMsg, setErrorMsg] = useState('');
  const [done, setDone] = useState(0);
  const [design, setDesign] = useState<Project | null>(null);
  const [total, setTotal] = useState(1);
  const [statusMsg, setStatusMsg] = useState('');
  const [lidarStatus, setLidarStatus] = useState<string | undefined>(undefined);
  const [thumbs, setThumbs] = useState<Thumb[]>([]);
  const [outputFolder, setOutputFolder] = useState<string | null>(null);
  const [lastReport, setLastReport] = useState<PropertyReport | null>(null);
  const [loadingLot, setLoadingLot] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!baseFolder) {
      void defaultCaptureFolder().then((f) => setBaseFolder(f));
    }
  }, [baseFolder]);

  const selectedMatch = matches.find((m) => m.id === selectedId) ?? null;

  const doSearch = async () => {
    const q = address.trim();
    if (!q || searching) return;
    setSearching(true);
    setSearchError('');
    try {
      const found = await searchAddresses(q);
      setMatches(found);
      setSelectedId(found[0]?.id ?? null);
      setTargetPick(undefined);
      if (!found.length) setSearchError('No matches. Try adding city, state, or ZIP code.');
    } catch (e) {
      setSearchError(e instanceof Error ? e.message : String(e));
    }
    setSearching(false);
  };

  const chooseFolder = async () => {
    const picked = await pickFolderNative(baseFolder || undefined);
    if (!picked) return;
    setBaseFolder(picked);
    try {
      localStorage.setItem(FOLDER_KEY, picked);
    } catch {
      /* ignore */
    }
  };

  const startCapture = async () => {
    if (!selectedMatch) return;
    const key = googleKey.trim();
    try {
      if (key) localStorage.setItem(GKEY_STORAGE, key);
      else localStorage.removeItem(GKEY_STORAGE);
    } catch {
      /* ignore */
    }
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setPhase('running');
    setDone(0);
    setTotal(1);
    setStatusMsg('Starting…');
    setLidarStatus(undefined);
    setThumbs([]);
    setOutputFolder(null);
    setLastReport(null);
    setDesign(null);
    setErrorMsg('');

    try {
      const targetBase = baseFolder || (await defaultCaptureFolder());
      const res = await runPropertyCapture({
        match: selectedMatch,
        address: address.trim() || selectedMatch.label,
        options: { ...options, targetLat: targetPick?.lat, targetLon: targetPick?.lon },
        googleKey: key,
        baseFolder: targetBase,
        signal: ctrl.signal,
        onEvent: (ev) => {
          setDone(ev.done);
          setTotal(Math.max(1, ev.total));
          setStatusMsg(ev.message);
          setLidarStatus(ev.background);
          if (ev.previewDataUrl) {
            setThumbs((prev) => [{ id: `${ev.file ?? prev.length}-${Date.now()}`, src: ev.previewDataUrl!, label: ev.file ?? '' }, ...prev].slice(0, 48));
          }
        },
      });
      setOutputFolder(res.folder);
      setLastReport(res.report);
      setDesign(res.design ?? null);
      setPhase('finished');
    } catch (e) {
      if ((e as Error)?.name === 'AbortError') {
        setPhase('cancelled');
      } else {
        setErrorMsg(e instanceof Error ? e.message : String(e));
        setPhase('failed');
      }
    } finally {
      abortRef.current = null;
    }
  };

  const openDesign = () => {
    if (!design) return;
    store.loadProject(structuredClone(design));
    store.toast(`Opened ${lastReport?.designFile ?? 'the captured design'}`, 'success');
    onClose();
  };

  const loadIntoEditor = async () => {
    if (!selectedMatch) return;
    setLoadingLot(true);
    try {
      const geo = { lat: lastReport?.lat ?? selectedMatch.lat, lon: lastReport?.lon ?? selectedMatch.lon, label: selectedMatch.label };
      const patch = await loadGis(
        store.get().project,
        geo,
        { imagery: true, source: 'esri', terrain: true, buildings: true },
        () => undefined,
      );
      const { houses, ...rest } = patch;
      store.update((p) => {
        Object.assign(p, rest);
        p.info.address = address.trim() || selectedMatch.label;
      });
      if (houses.length) addObjects(houses, false);
      store.toast('Loaded captured lot imagery, terrain, and buildings into editor', 'success');
      onClose();
    } catch (e) {
      store.toast('Failed to load lot into editor: ' + (e instanceof Error ? e.message : String(e)), 'error');
    }
    setLoadingLot(false);
  };

  const progressPct = Math.min(100, Math.round((done / Math.max(1, total)) * 100));
  const check = lastReport?.addressCheck;

  return (
    <div className="modal-back" onPointerDown={(e) => e.target === e.currentTarget && phase !== 'running' && onClose()}>
      <div className="modal wide" style={{ maxWidth: 680 }}>
        <div className="modal-head">
          <Camera size={16} />
          <span className="grow">Capture Property from Address</span>
          <button className="icon-btn" onClick={() => (phase === 'running' ? abortRef.current?.abort() : onClose())} aria-label="Close">
            <X size={16} />
          </button>
        </div>

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {phase === 'setup' ? (
            <>
              <div className="tip" style={{ marginTop: 0 }}>
                Collects top-down aerials (Esri &amp; USGS), building outlines &amp; addresses (USA Structures with OpenStreetMap fallback), county tax parcels &amp; assessor details, 1 m USGS 3DEP bare-earth terrain &amp; LiDAR (with Terrarium fallback), street map, optional Google Street View photos, contact sheets, and a Blender/AI-ready <code>context.md</code> into <code>&lt;address&gt;.groundwork</code>, plus a Groundwork design (<code>&lt;address&gt;.gwnative</code>).
              </div>

              <div style={{ display: 'flex', gap: 8 }}>
                <div style={{ flex: 1 }}>
                  <TextInput
                    value={address}
                    onChange={setAddress}
                    placeholder="Street address, city, state or ZIP"
                  />
                </div>
                <Button variant="primary" icon={<Search size={14} />} disabled={searching || !address.trim()} onClick={doSearch}>
                  {searching ? 'Searching…' : 'Search'}
                </Button>
              </div>

              {searchError && <div style={{ color: '#c92a2a', fontSize: 12 }}>{searchError}</div>}

              {matches.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4, maxHeight: 150, overflowY: 'auto', border: '1px solid var(--border)', borderRadius: 6, padding: 6 }}>
                  {matches.map((m) => (
                    <div
                      key={m.id}
                      onClick={() => {
                        if (m.id !== selectedId) setTargetPick(undefined);
                        setSelectedId(m.id);
                      }}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 8,
                        padding: '6px 8px',
                        borderRadius: 4,
                        fontSize: 12,
                        cursor: 'pointer',
                        background: m.id === selectedId ? 'rgba(47,107,59,0.18)' : 'transparent',
                      }}
                    >
                      <MapPin size={13} />
                      <span style={{ flex: 1 }}>{m.label}</span>
                      <span style={{ opacity: 0.6, fontSize: 11 }}>{m.lat.toFixed(4)}, {m.lon.toFixed(4)}</span>
                    </div>
                  ))}
                </div>
              )}

              {selectedMatch && (
                <CaptureTargetPicker
                  key={selectedMatch.id}
                  lat={selectedMatch.lat}
                  lon={selectedMatch.lon}
                  pick={targetPick}
                  onPick={setTargetPick}
                />
              )}

              <Row label="Coverage">
                <Segmented<CoverageLevel>
                  value={options.coverage}
                  onChange={(v) => setOptions({ ...options, coverage: v })}
                  options={[
                    { value: 'quick', label: 'Quick' },
                    { value: 'standard', label: 'Standard' },
                    { value: 'detailed', label: 'Detailed' },
                  ]}
                />
              </Row>

              <Row label="Site & records">
                <Toggle
                  value={options.siteInfo}
                  onChange={(v) => setOptions({ ...options, siteInfo: v })}
                  label="USA Structures & OSM outline, county parcel & 3DEP 1 m slope"
                />
              </Row>
              <Row label="USGS LiDAR (US)">
                <Toggle
                  value={Boolean(options.lidar)}
                  onChange={(v) => setOptions({ ...options, lidar: v })}
                  label="Roof heights/planes, trees, .ply point cloud & 1 m .obj mesh (sets up Python once)"
                />
              </Row>
              <Row label="Esri aerials">
                <Toggle value={options.aerial} onChange={(v) => setOptions({ ...options, aerial: v })} label="Top-down, annotated (outlines/lot/scale), close-up" />
              </Row>
              <Row label="USGS aerial">
                <Toggle value={options.usgsAerial} onChange={(v) => setOptions({ ...options, usgsAerial: v })} label="Public-domain US orthoimagery" />
              </Row>
              <Row label="Street map">
                <Toggle value={options.osmMap} onChange={(v) => setOptions({ ...options, osmMap: v })} label="300 m OpenStreetMap context map" />
              </Row>
              <Row label="Street View">
                <Toggle value={options.streetView} onChange={(v) => setOptions({ ...options, streetView: v })} label="Google Street View (uses your API key)" />
              </Row>
              <Row label="Google Satellite">
                <Toggle value={options.googleSatellite} onChange={(v) => setOptions({ ...options, googleSatellite: v })} label="Google Static Satellite zoom 19 (uses API key)" />
              </Row>

              {(options.streetView || options.googleSatellite) && (
                <Row label="Google API Key">
                  <TextInput value={googleKey} onChange={setGoogleKey} placeholder="AIza… (Street View Static / Maps Static API)" />
                </Row>
              )}

              <Row label="Save folder">
                <div style={{ display: 'flex', gap: 6, alignItems: 'center', width: '100%' }}>
                  <input className="input" style={{ flex: 1 }} value={baseFolder} readOnly />
                  {isTauri() && (
                    <Button small icon={<FolderOpen size={13} />} onClick={chooseFolder}>
                      Choose…
                    </Button>
                  )}
                </div>
              </Row>
            </>
          ) : (
            <>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                {phase === 'finished' && <CheckCircle2 size={18} color="#2f9e44" />}
                <strong style={{ fontSize: 13 }}>
                  {phase === 'running'
                    ? statusMsg
                    : phase === 'finished'
                      ? `Captured ${lastReport?.images.length ?? thumbs.length} images into folder`
                      : phase === 'cancelled'
                        ? 'Capture cancelled (partial results were saved)'
                        : `Capture failed: ${errorMsg}`}
                </strong>
              </div>

              <div className="progress">
                <div style={{ width: `${phase === 'finished' ? 100 : progressPct}%` }} />
              </div>

              {lidarStatus && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, opacity: 0.85 }}>
                  <Radio size={13} />
                  <span>LiDAR: {lidarStatus}</span>
                </div>
              )}

              {phase === 'finished' && check && (
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: 8,
                    padding: '8px 10px',
                    borderRadius: 6,
                    fontSize: 12,
                    background:
                      check.verdict === 'confirmed'
                        ? 'rgba(47, 158, 68, 0.14)'
                        : check.verdict === 'mismatch'
                          ? 'rgba(230, 119, 0, 0.16)'
                          : 'rgba(134, 142, 150, 0.14)',
                    border:
                      check.verdict === 'confirmed'
                        ? '1px solid rgba(47, 158, 68, 0.35)'
                        : check.verdict === 'mismatch'
                          ? '1px solid rgba(230, 119, 0, 0.45)'
                          : '1px solid var(--border)',
                  }}
                >
                  {check.verdict === 'confirmed' ? (
                    <CheckCircle2 size={15} color="#2f9e44" style={{ marginTop: 1, flexShrink: 0 }} />
                  ) : (
                    <AlertTriangle
                      size={15}
                      color={check.verdict === 'mismatch' ? '#f08c00' : '#868e96'}
                      style={{ marginTop: 1, flexShrink: 0 }}
                    />
                  )}
                  <div>
                    <div style={{ fontWeight: 600 }}>
                      {check.verdict === 'confirmed'
                        ? 'Address confirmed'
                        : check.verdict === 'mismatch'
                          ? 'This may not be the right house'
                          : 'Address not verified'}
                    </div>
                    <div style={{ opacity: 0.85 }}>{check.summary}</div>
                  </div>
                </div>
              )}

              {outputFolder && (
                <div style={{ fontSize: 12, opacity: 0.8, wordBreak: 'break-all' }}>
                  Folder: <code>{outputFolder}</code>
                </div>
              )}

              {thumbs.length > 0 && (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 6, maxHeight: 280, overflowY: 'auto' }}>
                  {thumbs.map((t) => (
                    <div key={t.id} style={{ border: '1px solid var(--border)', borderRadius: 4, overflow: 'hidden', background: '#111' }}>
                      <img src={t.src} alt={t.label} style={{ width: '100%', height: 90, objectFit: 'cover', display: 'block' }} />
                      <div style={{ fontSize: 10, padding: '2px 4px', color: '#ddd', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {t.label.split('/').pop()}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>

        <div className="modal-foot">
          {phase === 'setup' ? (
            <>
              <Button onClick={onClose}>Close</Button>
              <Button variant="primary" icon={<Camera size={14} />} disabled={!selectedMatch} onClick={startCapture}>
                Start Capture
              </Button>
            </>
          ) : phase === 'running' ? (
            <Button onClick={() => abortRef.current?.abort()}>Cancel Capture</Button>
          ) : (
            <>
              <Button onClick={() => setPhase('setup')}>New Capture</Button>
              {outputFolder && isTauri() && (
                <>
                  <Button icon={<FolderOpen size={14} />} onClick={() => void openInExplorerNative(`${outputFolder}\\context.md`)}>
                    Open Folder
                  </Button>
                  <Button icon={<FileText size={14} />} onClick={() => void openPathDefaultNative(`${outputFolder}\\context.md`)}>
                    Open context.md
                  </Button>
                </>
              )}
              {design && (
                <Button variant="primary" icon={<Layers size={14} />} onClick={openDesign}>
                  Open in Groundwork
                </Button>
              )}
              {selectedMatch && (
                <Button variant={design ? undefined : 'primary'} icon={<Layers size={14} />} disabled={loadingLot} onClick={loadIntoEditor}>
                  {loadingLot ? 'Loading…' : 'Load Lot into Editor'}
                </Button>
              )}
              <Button onClick={onClose}>Done</Button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
