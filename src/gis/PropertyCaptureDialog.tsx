// Property Capture modal: search an address, collect public aerial/map/street imagery + USA Structures / OSM
// building outlines + county parcels + USGS 3DEP 1 m elevation into a folder with context.md,
// metadata.json, and <address>.gwnative for 3D modeling or AI assistants. In the browser the folder is
// built in memory and downloaded as a ZIP; the captured design can be opened straight into the editor.

import { useEffect, useRef, useState } from 'react';
import { Camera, Download, MapPin, Search, X, CheckCircle2, Layers, AlertTriangle, Copy, Check } from 'lucide-react';
import { store, addObjects } from '../app/store';
import { Button, Row, Segmented, TextInput, Toggle } from '../ui/kit';
import { captureFolderFileCount, defaultCaptureFolder, discardCaptureFolder, downloadCaptureFolder } from '../app/desktop';
import {
  buildCapturePrompt,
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

const GKEY_STORAGE = 'groundwork.googleMapsKey.v1';
const BUILD_GOOGLE_KEY = (import.meta.env.VITE_GOOGLE_MAPS_KEY ?? '').trim();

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
    if (BUILD_GOOGLE_KEY) return BUILD_GOOGLE_KEY;
    try {
      return localStorage.getItem(GKEY_STORAGE) || '';
    } catch {
      return '';
    }
  });
  const [options, setOptions] = useState<CaptureOptions>(() => ({
    siteInfo: true,
    lidar: false, // LiDAR point clouds need the desktop app (Python); not offered on the web
    aerial: true,
    usgsAerial: true,
    osmMap: true,
    streetView: !!googleKey,
    googleSatellite: !!BUILD_GOOGLE_KEY,
    coverage: 'standard',
  }));

  const [phase, setPhase] = useState<'setup' | 'running' | 'finished' | 'cancelled' | 'failed'>('setup');
  const [errorMsg, setErrorMsg] = useState('');
  const [done, setDone] = useState(0);
  const [design, setDesign] = useState<Project | null>(null);
  const [total, setTotal] = useState(1);
  const [statusMsg, setStatusMsg] = useState('');
  const [thumbs, setThumbs] = useState<Thumb[]>([]);
  const [outputFolder, setOutputFolder] = useState<string | null>(null);
  const [lastReport, setLastReport] = useState<PropertyReport | null>(null);
  const [loadingLot, setLoadingLot] = useState(false);
  const [zipping, setZipping] = useState(false);
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const folderRef = useRef<string | null>(null);

  // Captured files live in memory until downloaded; free them when the dialog closes.
  useEffect(
    () => () => {
      if (folderRef.current) discardCaptureFolder(folderRef.current);
    },
    [],
  );

  const downloadZip = async () => {
    if (!outputFolder || zipping) return;
    setZipping(true);
    try {
      if (await downloadCaptureFolder(outputFolder)) store.toast(`Downloaded ${outputFolder}.zip`, 'success');
      else store.toast('Nothing was captured to download', 'info');
    } catch (e) {
      store.toast('Could not build the ZIP: ' + (e instanceof Error ? e.message : String(e)), 'error');
    }
    setZipping(false);
  };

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

  const startCapture = async () => {
    if (!selectedMatch) return;
    const key = googleKey.trim();
    if (!BUILD_GOOGLE_KEY) {
      try {
        if (key) localStorage.setItem(GKEY_STORAGE, key);
        else localStorage.removeItem(GKEY_STORAGE);
      } catch {
        /* ignore */
      }
    }
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setPhase('running');
    setDone(0);
    setTotal(1);
    setStatusMsg('Starting…');
    setThumbs([]);
    if (folderRef.current) discardCaptureFolder(folderRef.current);
    folderRef.current = null;
    setOutputFolder(null);
    setLastReport(null);
    setDesign(null);
    setErrorMsg('');

    try {
      const targetBase = await defaultCaptureFolder();
      const res = await runPropertyCapture({
        match: selectedMatch,
        address: address.trim() || selectedMatch.label,
        options: { ...options, targetLat: targetPick?.lat, targetLon: targetPick?.lon },
        googleKey: key,
        baseFolder: targetBase,
        signal: ctrl.signal,
        onFolder: (f) => {
          folderRef.current = f;
          setOutputFolder(f);
        },
        onEvent: (ev) => {
          setDone(ev.done);
          setTotal(Math.max(1, ev.total));
          setStatusMsg(ev.message);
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
                Collects top-down aerials (Esri &amp; USGS), building outlines &amp; addresses (USA Structures with OpenStreetMap fallback), county tax parcels &amp; assessor details, 1 m USGS 3DEP bare-earth terrain (with Terrarium fallback), a street map, optional Google Street View photos, contact sheets, and a Blender/AI-ready <code>context.md</code>, plus a Groundwork design you can open right away. Everything downloads as one ZIP (<code>&lt;address&gt;.groundwork.zip</code>).
              </div>

              <form
                style={{ display: 'flex', gap: 8 }}
                onSubmit={(e) => {
                  e.preventDefault();
                  void doSearch();
                }}
              >
                <div style={{ flex: 1 }}>
                  <TextInput
                    value={address}
                    onChange={setAddress}
                    placeholder="Street address, city, state or ZIP"
                  />
                </div>
                <Button type="submit" variant="primary" icon={<Search size={14} />} disabled={searching || !address.trim()}>
                  {searching ? 'Searching…' : 'Search'}
                </Button>
              </form>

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
                <Toggle
                  value={options.streetView}
                  onChange={(v) => setOptions({ ...options, streetView: v })}
                  label={BUILD_GOOGLE_KEY ? 'Google Street View' : 'Google Street View (uses your API key)'}
                />
              </Row>
              <Row label="Google Satellite">
                <Toggle
                  value={options.googleSatellite}
                  onChange={(v) => setOptions({ ...options, googleSatellite: v })}
                  label={BUILD_GOOGLE_KEY ? 'Google Static Satellite zoom 19' : 'Google Static Satellite zoom 19 (uses API key)'}
                />
              </Row>

              {!BUILD_GOOGLE_KEY && (options.streetView || options.googleSatellite) && (
                <>
                  <Row label="Google API Key">
                    <TextInput value={googleKey} onChange={setGoogleKey} placeholder="AIza… (Street View Static / Maps Static API)" />
                  </Row>
                  <div className="tip" style={{ marginTop: -4 }}>
                    The key is stored only in this browser. If you restrict it by website, allow this site's address.
                  </div>
                </>
              )}
            </>
          ) : (
            <>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                {phase === 'finished' && <CheckCircle2 size={18} color="#2f9e44" />}
                <strong style={{ fontSize: 13 }}>
                  {phase === 'running'
                    ? statusMsg
                    : phase === 'finished'
                      ? `Captured ${lastReport?.images.length ?? thumbs.length} images${design ? ' and a Groundwork design' : ''}`
                      : phase === 'cancelled'
                        ? 'Capture cancelled — you can still download what was collected'
                        : `Capture failed: ${errorMsg}`}
                </strong>
              </div>

              <div className="progress">
                <div style={{ width: `${phase === 'finished' ? 100 : progressPct}%` }} />
              </div>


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

              {outputFolder && phase !== 'running' && captureFolderFileCount(outputFolder) > 0 && (
                <div style={{ fontSize: 12, opacity: 0.8, wordBreak: 'break-all' }}>
                  {captureFolderFileCount(outputFolder)} files ready to download as <code>{outputFolder}.zip</code>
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
              {lastReport && (
                <Button
                  icon={copiedPrompt ? <Check size={14} /> : <Copy size={14} />}
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(buildCapturePrompt(lastReport));
                      setCopiedPrompt(true);
                      store.toast('Copied capture prompt to clipboard', 'success');
                      setTimeout(() => setCopiedPrompt(false), 2000);
                    } catch {
                      store.toast('Could not copy prompt — open context.md in the ZIP', 'info');
                    }
                  }}
                >
                  {copiedPrompt ? 'Copied' : 'Copy Prompt'}
                </Button>
              )}
              {outputFolder && captureFolderFileCount(outputFolder) > 0 && (
                <Button icon={<Download size={14} />} disabled={zipping} onClick={downloadZip}>
                  {zipping ? 'Zipping…' : 'Download ZIP'}
                </Button>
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
