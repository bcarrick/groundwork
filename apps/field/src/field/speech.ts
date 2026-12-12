import { isNativeField } from './native';

const path = '/field/speech';
const cacheName = 'groundwork-speech-en-us-v1';
const engine = `${path}/vosk.js`;
// Android's resource packager strips .gz from asset filenames. Keep the compressed
// model in a file with a stable extension across the stores and browser builds.
const archive = `${path}/en-us.model`;

interface Message { result?: { text?: string }; error?: string }
interface Recognizer {
  on(event: 'result' | 'error', callback: (message: Message) => void): void;
  acceptWaveformFloat(samples: Float32Array, sampleRate: number): void;
  retrieveFinalResult(): void;
  remove(): void;
}
interface SpeechModel {
  KaldiRecognizer: new (rate: number) => Recognizer;
  terminate(): void;
}
declare global {
  interface Window {
    Vosk?: { Model: new (url: string, logLevel: number) => SpeechModel & { on(event: 'load' | 'error', callback: (event: { result?: boolean }) => void): void } };
  }
}
export async function speechReady() {
  if (isNativeField) return true;
  if (!window.caches) return false;
  const cache = await caches.open(cacheName);
  return Boolean(await cache.match(engine) && await cache.match(archive));
}

export async function prepareSpeech(progress: (s: string) => void) {
  if (!window.caches || !navigator.serviceWorker?.controller) throw new Error('Open the installed app or reload once so it can save the speech model offline.');
  const cache = await caches.open(cacheName);
  for (const [url, message] of [[engine, 'Downloading speech runtime…'], [archive, 'Downloading English speech model · about 40 MB…']]) {
    if (await cache.match(url)) continue;
    progress(message);
    const response = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(180_000) });
    if (!response.ok || (response.headers.get('content-type') ?? '').includes('text/html')) {
      throw new Error('This Landscape Logics server is missing its English speech assets.');
    }
    await cache.put(url, response);
  }
  progress('Offline English is ready.');
}

let engineLoad: Promise<void> | undefined;
function loadEngine() {
  if (window.Vosk) return Promise.resolve();
  return engineLoad ??= new Promise<void>((resolve, reject) => {
    const node = document.createElement('script');
    node.src = engine;
    node.onload = () => window.Vosk ? resolve() : reject(new Error('The offline speech runtime could not start.'));
    node.onerror = () => { node.remove(); reject(new Error('Download the offline English model before transcribing.')); };
    document.head.append(node);
  }).catch((error) => { engineLoad = undefined; throw error; });
}

async function loadModel() {
  await loadEngine();
  // A same-origin absolute URL lets the Vosk worker load the archive through the service worker.
  const bundledArchive = isNativeField ? URL.createObjectURL(await fetch(archive).then((r) => {
    if (!r.ok) throw new Error('The native build is missing its English speech model.');
    return r.blob();
  })) : null;
  const releaseArchive = () => { if (bundledArchive) URL.revokeObjectURL(bundledArchive); };
  const model = new window.Vosk!.Model(bundledArchive ?? new URL(archive, location.href).href, -1);
  return new Promise<SpeechModel>((resolve, reject) => {
    const fail = () => {
      clearTimeout(timeout);
      model.terminate();
      releaseArchive();
      reject(new Error('The offline speech model could not start on this device.'));
    };
    const timeout = setTimeout(fail, 45_000);
    model.on('error', fail);
    model.on('load', (event) => {
      if (!event.result) { fail(); return; }
      clearTimeout(timeout);
      releaseArchive();
      resolve(model);
    });
  });
}

export async function transcribe(audio: Blob): Promise<string> {
  if (!await speechReady()) throw new Error('Download the offline English model first. Your audio is saved.');
  const audioContext = new AudioContext();
  let decoded: AudioBuffer;
  try { decoded = await audioContext.decodeAudioData(await audio.arrayBuffer()); } finally { await audioContext.close(); }
  const sampleRate = 16_000;
  const resampler = new OfflineAudioContext(1, Math.ceil(decoded.duration * sampleRate), sampleRate);
  const input = resampler.createBufferSource();
  input.buffer = decoded;
  input.connect(resampler.destination);
  input.start();
  const buffer = (await resampler.startRendering()).getChannelData(0);
  const model = await loadModel();
  const recognizer = new model.KaldiRecognizer(sampleRate);
  try {
    const results = await new Promise<string[]>((resolve, reject) => {
      const lines: string[] = [];
      let count = 0;
      const remaining = Math.ceil(buffer.length / 16_000) + 1;
      const finish = () => { clearTimeout(timeout); resolve(lines); };
      const timeout = setTimeout(() => reject(new Error('Transcription took too long. The recording is saved.')), 150_000);
      recognizer.on('result', (message) => {
        const text = message.result?.text?.trim();
        if (text) lines.push(text);
        count++;
        // Some chunks yield a partial event. Use a final-result request after the worker has
        // processed every chunk, tracked in message order below.
        if (count >= remaining) finish();
      });
      recognizer.on('error', () => { clearTimeout(timeout); reject(new Error('The recording could not be transcribed.')); });
      const finishPort = recognizer as Recognizer & { on(event: 'partialresult', callback: () => void): void };
      finishPort.on('partialresult', () => { count++; });
      for (let i = 0; i < buffer.length; i += 16_000) recognizer.acceptWaveformFloat(buffer.slice(i, i + 16_000), sampleRate);
      recognizer.retrieveFinalResult();
    });
    return results.join(' ');
  } finally {
    recognizer.remove();
    model.terminate();
  }
}
