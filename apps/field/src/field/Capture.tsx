import { Camera, Compass, ImagePlus, LocateFixed, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { currentLocation, noOrientation, observeOrientation, prepareAttachment, recentFix, takePicture } from './device';
import { isNativeField, takeNativePhoto } from './native';
import type { Fix, Orientation } from './model';

interface CameraProps {
  fix: Fix | null; target: string; checkpoint?: string;
  close: () => void; onSave: (blob: Blob, fix: Fix | null, orientation: Orientation) => Promise<void>;
}
export function CameraDialog({ fix, target, checkpoint, close, onSave }: CameraProps) {
  const video = useRef<HTMLVideoElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const stream = useRef<MediaStream>(null);
  const cleanupOrientation = useRef<() => void>(() => {});
  const alive = useRef(true);
  const pose = useRef(noOrientation);
  const [orientation, setOrientation] = useState(noOrientation);
  const [preview, setPreview] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    dialog.current?.showModal();
    return () => {
      alive.current = false;
      cleanupOrientation.current();
      stream.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  async function start() {
    setBusy(true);
    setError('');
    const sensors = observeOrientation((data) => {
      pose.current = data;
      setOrientation(data);
    }, recentFix(fix)).catch(() => () => {});
    void sensors.then((cleanup) => {
      if (alive.current) cleanupOrientation.current = cleanup;
      else cleanup();
    });
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('Use HTTPS to access the camera.');
      const active = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1440 } }, audio: false,
      });
      if (!alive.current) { active.getTracks().forEach((t) => t.stop()); return; }
      stream.current = active;
      video.current!.srcObject = active;
      await video.current!.play();
      setPreview(true);
    } catch (e) {
      stream.current?.getTracks().forEach((t) => t.stop());
      setError(e instanceof Error ? e.message : 'Camera access failed.');
    } finally { setBusy(false); }
  }

  async function commit(create: () => Promise<Blob>, attach = false) {
    setError('');
    setBusy(true);
    const location = attach ? null : recentFix(fix);
    const reading = attach ? noOrientation : pose.current;
    try {
      await onSave(await create(), location, reading);
      if (!alive.current) return;
      setSaved(true);
      close();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The photo could not be saved.');
    } finally { setBusy(false); }
  }
  async function nativeCapture() {
    setError('');
    setBusy(true);
    try {
      const previous = recentFix(fix);
      // Keep acquiring the current fix while the user frames the picture in the system camera.
      const current = currentLocation().catch(() => null);
      const blob = await takeNativePhoto();
      await onSave(blob, recentFix(await current) ?? recentFix(previous), noOrientation);
      close();
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      if (!/cancel/i.test(message)) setError(message);
    } finally { setBusy(false); }
  }
  const gps = recentFix(fix);
  return <dialog ref={dialog} className="field-dialog camera-dialog" onCancel={(e) => { e.preventDefault(); if (!busy) close(); }}>
    <div className="field-dialog-head"><div><p className="field-eyebrow">Field photo</p><h2>{checkpoint ?? target}</h2></div>
      <button className="field-icon" aria-label="Close camera" disabled={busy && preview} onClick={close}><X size={21} /></button></div>
    <div className="camera-preview">
      <video ref={video} muted playsInline autoPlay className={preview ? 'has-feed' : undefined} />
      {!preview && <Camera size={42} strokeWidth={1.2} />}
      {preview && <div className="camera-frame" />}
    </div>
    <div className="field-sensors"><span><LocateFixed size={15} /> {gps ? `GPS ±${Math.round(gps.accuracy)} m` : 'Waiting for GPS'}</span>
      <span><Compass size={15} /> {orientation.heading !== null ? `${Math.round(orientation.heading)}° ${orientation.reference}` : 'Heading unavailable'}</span>
      {orientation.lookDown !== null && <span>{Math.round(orientation.lookDown)}° look-down</span>}</div>
    {error && <p role="alert" className="field-error">{error}</p>}
    <div className="field-actions">
      <button className="field-btn secondary" disabled={busy || saved} onClick={() => file.current?.click()}><ImagePlus size={17} /> Attach image</button>
      <input hidden type="file" accept="image/*" ref={file} onChange={(e) => {
        const picked = e.target.files?.[0];
        if (picked) void commit(() => prepareAttachment(picked), true);
        e.target.value = '';
      }} />
      {preview ? <button className="field-btn primary" disabled={busy || saved} onClick={() => void commit(() => takePicture(video.current!))}>
        <Camera size={19} /> Take photo</button>
        : <button className="field-btn primary" disabled={busy} onClick={() => void start()}><Camera size={19} /> {busy ? 'Opening…' : 'Start camera'}</button>}
      {isNativeField && !preview && <button className="field-btn tertiary" disabled={busy} onClick={() => void nativeCapture()}>Use phone camera</button>}
    </div>
  </dialog>;
}

export function BlobMedia({ blob, label, kind }: { blob: Blob; label: string; kind: 'image' | 'audio' }) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    const source = URL.createObjectURL(blob);
    setUrl(source);
    return () => URL.revokeObjectURL(source);
  }, [blob]);
  if (!url) return null;
  return kind === 'audio' ? <audio controls src={url} aria-label={label} preload="none" /> : <img src={url} alt={label} loading="lazy" />;
}
