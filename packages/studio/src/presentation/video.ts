// Storyboard playback and MP4 rendering.
import { Output, Mp4OutputFormat, BufferTarget, CanvasSource, AudioBufferSource, QUALITY_HIGH, canEncodeVideo, canEncodeAudio } from 'mediabunny';
import type { Storyboard, VideoKey } from '../model/types';
import { viewport, type CameraState } from '../three/Viewport3D';
import { store } from '../app/store';

export const RES: Record<Storyboard['resolution'], [number, number]> = {
  '720p': [1280, 720],
  '1080p': [1920, 1080],
  '1440p': [2560, 1440],
};

export interface FrameState {
  cam: CameraState;
  time?: number;
  text?: string;
  /** 0..1 black overlay for fades */
  fade: number;
}

export function totalDuration(keys: VideoKey[]): number {
  if (!keys.length) return 0;
  let t = 0;
  keys.forEach((k, i) => {
    t += k.hold;
    if (i < keys.length - 1) t += k.transition === 'cut' ? 0 : k.duration;
  });
  return Math.max(0.5, t + 0.5);
}

const ease = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const lerp3 = (a: [number, number, number], b: [number, number, number], t: number): [number, number, number] => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

export function frameAt(keys: VideoKey[], t: number): FrameState {
  const k0 = keys[0];
  let acc = 0;
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i];
    if (t <= acc + k.hold || i === keys.length - 1) return { cam: { position: k.position, target: k.target, fov: k.fov }, time: k.time, text: k.text, fade: 0 };
    acc += k.hold;
    const n = keys[i + 1];
    const d = k.transition === 'cut' ? 0 : k.duration;
    if (t <= acc + d) {
      const f = d > 0 ? (t - acc) / d : 1;
      if (k.transition === 'fade') {
        const src = f < 0.5 ? k : n;
        return { cam: { position: src.position, target: src.target, fov: src.fov }, time: src.time, fade: 1 - Math.abs(f - 0.5) * 2, text: undefined };
      }
      const e = k.transition === 'linear' ? f : ease(f);
      return {
        cam: { position: lerp3(k.position, n.position, e), target: lerp3(k.target, n.target, e), fov: lerp(k.fov, n.fov, e) },
        time: k.time !== undefined && n.time !== undefined ? lerp(k.time, n.time, e) : (k.time ?? n.time),
        fade: 0,
      };
    }
    acc += d;
  }
  return { cam: { position: k0.position, target: k0.target, fov: k0.fov }, fade: 0 };
}

function applyFrame(fs: FrameState) {
  viewport?.setCamera(fs.cam);
  if (fs.time !== undefined && Math.abs(store.get().project.env.time - fs.time) > 0.01) store.update((p) => void (p.env.time = fs.time!), { history: false });
}

/** Composite text and fade over a rendered frame. */
export function overlay(ctx: CanvasRenderingContext2D, w: number, h: number, fs: FrameState, title?: string) {
  const text = fs.text ?? title;
  if (text) {
    ctx.save();
    ctx.font = `700 ${Math.round(h * 0.055)}px Inter, system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.shadowColor = 'rgba(0,0,0,0.6)';
    ctx.shadowBlur = h * 0.02;
    ctx.fillStyle = '#fff';
    ctx.fillText(text, w / 2, h * 0.9);
    ctx.restore();
  }
  if (fs.fade > 0) {
    ctx.fillStyle = `rgba(0,0,0,${fs.fade})`;
    ctx.fillRect(0, 0, w, h);
  }
}

let previewStop: (() => void) | null = null;
export function previewStoryboard(sb: Storyboard, onEnd?: () => void) {
  stopPreview();
  if (!viewport || sb.keys.length === 0) return;
  const vp = viewport;
  const dur = totalDuration(sb.keys);
  const start = performance.now();
  vp.externalCamera = true;
  let audio: HTMLAudioElement | null = null;
  if (sb.music) {
    audio = new Audio(sb.music);
    audio.play().catch(() => undefined);
  }
  let raf = 0;
  const step = () => {
    const t = (performance.now() - start) / 1000;
    applyFrame(frameAt(sb.keys, t));
    if (t >= dur) {
      stopPreview();
      onEnd?.();
      return;
    }
    raf = requestAnimationFrame(step);
  };
  raf = requestAnimationFrame(step);
  previewStop = () => {
    cancelAnimationFrame(raf);
    audio?.pause();
    vp.externalCamera = false;
    vp.controls.target.fromArray(frameAt(sb.keys, 0).cam.target);
  };
}

export function stopPreview() {
  previewStop?.();
  previewStop = null;
}

/** Offline frame-by-frame MP4 render. Returns the video blob. */
export async function renderVideo(sb: Storyboard, onProgress: (f: number) => void, signal: { cancel: boolean }): Promise<Blob> {
  if (!viewport) throw new Error('3D view not ready');
  const vp = viewport;
  const [w, h] = RES[sb.resolution];
  const fps = sb.fps;
  const dur = totalDuration(sb.keys);
  const frames = Math.ceil(dur * fps);
  const frameCanvas = document.createElement('canvas');
  frameCanvas.width = w;
  frameCanvas.height = h;
  const fctx = frameCanvas.getContext('2d')!;
  const startTime = store.get().project.env.time;
  vp.externalCamera = true;
  try {
    const okVideo = typeof VideoEncoder !== 'undefined' && (await canEncodeVideo('avc', { width: w, height: h }));
    if (!okVideo) return await renderWithRecorder();
    const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target: new BufferTarget() });
    const video = new CanvasSource(frameCanvas, { codec: 'avc', bitrate: QUALITY_HIGH });
    output.addVideoTrack(video, { frameRate: fps });
    let audioSrc: AudioBufferSource | null = null;
    let audioBuf: AudioBuffer | null = null;
    if (sb.music && (await canEncodeAudio('aac'))) {
      try {
        const data = await (await fetch(sb.music)).arrayBuffer();
        const ac = new OfflineAudioContext(2, 44100, 44100);
        const decoded = await ac.decodeAudioData(data);
        const len = Math.min(decoded.length, Math.ceil(dur * decoded.sampleRate));
        audioBuf = new AudioBuffer({ length: len, numberOfChannels: decoded.numberOfChannels, sampleRate: decoded.sampleRate });
        for (let c = 0; c < decoded.numberOfChannels; c++) {
          const src = decoded.getChannelData(c).subarray(0, len);
          const dst = new Float32Array(len);
          for (let i = 0; i < len; i++) dst[i] = src[i] * Math.min(1, (len - i) / (decoded.sampleRate * 1.5));
          audioBuf.copyToChannel(dst, c);
        }
        audioSrc = new AudioBufferSource({ codec: 'aac', bitrate: QUALITY_HIGH });
        output.addAudioTrack(audioSrc);
      } catch {
        audioSrc = null;
      }
    }
    await output.start();
    for (let f = 0; f < frames; f++) {
      if (signal.cancel) {
        await output.cancel();
        throw new Error('canceled');
      }
      const t = f / fps;
      const fs = frameAt(sb.keys, t);
      applyFrame(fs);
      const src = vp.renderFrame(w, h);
      fctx.drawImage(src, 0, 0, w, h);
      overlay(fctx, w, h, fs, f / fps < 3 ? undefined : undefined);
      await video.add(t, 1 / fps);
      onProgress((f + 1) / frames);
    }
    if (audioSrc && audioBuf) await audioSrc.add(audioBuf);
    await output.finalize();
    return new Blob([(output.target as BufferTarget).buffer!], { type: 'video/mp4' });
  } finally {
    vp.externalCamera = false;
    vp.endFrameRendering();
    store.update((p) => void (p.env.time = startTime), { history: false });
  }

  async function renderWithRecorder(): Promise<Blob> {
    const stream = frameCanvas.captureStream(fps);
    const mime = MediaRecorder.isTypeSupported('video/mp4') ? 'video/mp4' : 'video/webm';
    const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 12_000_000 });
    const chunks: Blob[] = [];
    rec.ondataavailable = (e) => chunks.push(e.data);
    rec.start();
    const t0 = performance.now();
    for (let f = 0; f < frames; f++) {
      if (signal.cancel) break;
      const t = f / fps;
      const fs = frameAt(sb.keys, t);
      applyFrame(fs);
      fctx.drawImage(vp.renderFrame(w, h), 0, 0, w, h);
      overlay(fctx, w, h, fs);
      onProgress((f + 1) / frames);
      const wait = t0 + t * 1000 - performance.now();
      await new Promise((r) => setTimeout(r, Math.max(0, wait)));
    }
    rec.stop();
    await new Promise((r) => (rec.onstop = r));
    return new Blob(chunks, { type: mime });
  }
}
