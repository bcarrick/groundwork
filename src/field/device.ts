import type { Fix, Orientation } from './model';
import { fieldMotion, isNativeField } from './native';

export const noOrientation: Orientation = { heading: null, lookDown: null, reference: null };
type CompassEvent = DeviceOrientationEvent & { webkitCompassHeading?: number; webkitCompassAccuracy?: number };

export function cameraOrientation(event: Pick<CompassEvent, 'alpha' | 'beta' | 'gamma' | 'absolute' | 'webkitCompassHeading' | 'webkitCompassAccuracy'>): Orientation {
  if (event.beta == null || event.gamma == null) return noOrientation;
  const rad = Math.PI / 180;
  const b = event.beta * rad, g = event.gamma * rad;
  const down = Math.cos(b) * Math.cos(g);
  const lookDown = Math.asin(Math.max(-1, Math.min(1, down))) / rad;
  const compass = event.webkitCompassHeading;
  const magnetic = compass != null && Number.isFinite(compass) && compass >= 0 && (event.webkitCompassAccuracy ?? 0) >= 0;
  const alpha = magnetic ? -compass : event.absolute ? event.alpha : null;
  const east = -Math.sin(g), north = Math.sin(b) * Math.cos(g);
  const horizontal = Math.hypot(east, north);
  const heading = alpha === null || horizontal < 0.08 ? null
    : (Math.atan2(east, north) / rad - alpha + 720) % 360;
  return { heading, lookDown, reference: heading === null ? null : magnetic ? 'magnetic' : 'true' };
}

export async function observeOrientation(read: (value: Orientation) => void, fix?: Fix | null) {
  if (isNativeField) {
    const listener = await fieldMotion.addListener('pose', (pose) => read({
      heading: pose.heading ?? null, lookDown: pose.lookDown ?? null, reference: pose.reference ?? null,
    }));
    try {
      await fieldMotion.start(fix ? { lon: fix.point[0], lat: fix.point[1], alt: fix.altitude ?? 0, time: fix.time } : undefined);
    } catch (error) {
      await listener.remove();
      throw error;
    }
    return () => { void listener.remove(); void fieldMotion.stop(); };
  }
  if (!window.DeviceOrientationEvent) return () => {};
  const api = window.DeviceOrientationEvent as typeof DeviceOrientationEvent & { requestPermission?: () => Promise<string> };
  if (api.requestPermission && await api.requestPermission() !== 'granted') return () => {};
  let lastAbsolute = 0;
  const update = (event: Event) => {
    const raw = event as CompassEvent;
    const next = cameraOrientation(raw);
    if (next.heading !== null) lastAbsolute = Date.now();
    if (next.heading !== null || Date.now() - lastAbsolute > 1500) read(next);
  };
  window.addEventListener('deviceorientationabsolute', update);
  window.addEventListener('deviceorientation', update);
  return () => {
    window.removeEventListener('deviceorientationabsolute', update);
    window.removeEventListener('deviceorientation', update);
  };
}

const fixFrom = (p: { timestamp: number; coords: Pick<GeolocationCoordinates, 'longitude' | 'latitude' | 'accuracy' | 'altitude'> }): Fix => ({
  point: [p.coords.longitude, p.coords.latitude], accuracy: p.coords.accuracy, altitude: p.coords.altitude, time: p.timestamp,
});
const geolocateOptions = { enableHighAccuracy: true, maximumAge: 6000, timeout: 14_000 };
export function watchLocation(read: (fix: Fix) => void, failure: (error: { code: number; message: string }) => void) {
  if (isNativeField) {
    let closed = false;
    let id: string | undefined;
    void import('@capacitor/geolocation').then(async ({ Geolocation }) => {
      if (closed) return;
      id = await Geolocation.watchPosition(geolocateOptions, (result, error) => {
        if (closed) return;
        if (result) read(fixFrom(result));
        else if (error) failure({ code: nativePermissionError(error) ? 1 : 2, message: error.message ?? String(error) });
      });
      if (closed) await Geolocation.clearWatch({ id });
    }).catch((error) => {
      if (!closed) failure({ code: nativePermissionError(error) ? 1 : 2, message: error.message ?? String(error) });
    });
    return () => {
      closed = true;
      if (id) void import('@capacitor/geolocation').then(({ Geolocation }) => Geolocation.clearWatch({ id: id! })).catch(() => {});
    };
  }
  if (!navigator.geolocation) throw new Error('Location requires a supported browser on HTTPS.');
  const id = navigator.geolocation.watchPosition((position) => read(fixFrom(position)), failure, geolocateOptions);
  return () => navigator.geolocation.clearWatch(id);
}
const nativePermissionError = (error: { code?: string; message?: string }) =>
  error.code === 'OS-PLUG-GLOC-0003' || Boolean(error.message?.toLowerCase().includes('permission'));

export async function currentLocation(): Promise<Fix> {
  if (isNativeField) {
    const { Geolocation } = await import('@capacitor/geolocation');
    return fixFrom(await Geolocation.getCurrentPosition(geolocateOptions));
  }
  return new Promise<Fix>((resolve, reject) => {
    if (!navigator.geolocation) { reject(new Error('Location requires a supported browser on HTTPS.')); return; }
    navigator.geolocation.getCurrentPosition((p) => resolve(fixFrom(p)), (error) => reject(new Error(error.message)), geolocateOptions);
  });
}
export const recentFix = (fix: Fix | null) => fix && Date.now() - fix.time <= 25_000 ? fix : null;

export async function takePicture(video: HTMLVideoElement) {
  if (video.readyState < 2 || !video.videoWidth) throw new Error('Wait for the camera preview before taking a photo.');
  const canvas = document.createElement('canvas');
  const resize = Math.min(1, 1800 / Math.max(video.videoWidth, video.videoHeight));
  canvas.width = Math.max(1, Math.round(resize * video.videoWidth));
  canvas.height = Math.max(1, Math.round(resize * video.videoHeight));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('The camera frame could not be read.');
  ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
  return jpeg(canvas);
}

function jpeg(canvas: HTMLCanvasElement) {
  return new Promise<Blob>((resolve, reject) => canvas.toBlob((blob) => {
    if (blob?.size) resolve(blob);
    else reject(new Error('The picture could not be saved.'));
  }, 'image/jpeg', 0.86));
}

export async function prepareAttachment(file: File) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const canvas = document.createElement('canvas');
    const scale = Math.min(1, 1800 / Math.max(img.naturalWidth, img.naturalHeight));
    canvas.width = Math.max(1, Math.round(scale * img.naturalWidth));
    canvas.height = Math.max(1, Math.round(scale * img.naturalHeight));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('The photo could not be read.');
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return await jpeg(canvas);
  } finally { URL.revokeObjectURL(url); }
}

export async function recordMemo() {
  if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') throw new Error('Voice recording requires microphone access in a supported browser on HTTPS.');
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, noiseSuppression: true }, video: false });
  const release = () => stream.getTracks().forEach((track) => track.stop());
  try {
    const mimeType = ['audio/webm;codecs=opus', 'audio/mp4'].find((mime) => MediaRecorder.isTypeSupported(mime));
    const recorder = new MediaRecorder(stream, { ...(mimeType ? { mimeType } : {}), audioBitsPerSecond: 64_000 });
    const chunks: Blob[] = [];
    const result = new Promise<Blob>((resolve, reject) => {
      recorder.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
      recorder.onerror = () => { release(); reject(new Error('The microphone recording was interrupted.')); };
      recorder.onstop = () => {
        release();
        const audio = new Blob(chunks, { type: recorder.mimeType || mimeType || chunks[0]?.type });
        if (audio.size) resolve(audio);
        else reject(new Error('The microphone recorded no audio.'));
      };
    });
    recorder.start(1000);
    const stop = () => { if (recorder.state !== 'inactive') recorder.stop(); };
    const timer = window.setTimeout(stop, 5 * 60_000);
    return { result: result.finally(() => window.clearTimeout(timer)), stop };
  } catch (error) {
    release();
    throw error;
  }
}
