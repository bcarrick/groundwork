// Landscape Logics for Mac's Property Capture: the shared engine (src/gis/propertyCapture.ts), the same code
// Studio runs on the web and Windows, bundled by scripts/export-native-interop.mjs into the Mac app's
// Resources/capture/ and run in a hidden web view (SharedCapture.swift). The Mac plugs in what only it
// has: Apple's satellite, 3D Flyover and Look Around (rendered by MapKit and saved by the app), and
// Apple's Vision for reading house numbers. @landscapelogics/platform is native-capture-platform.ts here.
import {
  runPropertyCapture,
  type AddressMatch,
  type CaptureOptions,
  type CaptureSource,
  type CaptureSourceResult,
} from '../src/gis/propertyCapture';
import { call, lidarStatus, post } from './native-capture-platform';
import type { CaptureGenerator } from '../src/gis/captureReport';

/** The source steps the app is reporting now, by source id. */
const steps = new Map<string, (message: string, file?: string) => void>();

/** The app reports a step of one of its sources (a Flyover view saved, say). */
export function sourceStep(id: string, message: string, file?: string | null) {
  steps.get(id)?.(message, file ?? undefined);
}
const statuses = new Map<string, (message: string) => void>();
/** The app reports what one of its sources is doing. */
export function sourceStatus(id: string, message: string) {
  statuses.get(id)?.(message);
}
export { lidarStatus };

export interface MacSource {
  id: string;
  stage: CaptureSource['stage'];
  planned: number;
}

export async function run(p: {
  match: AddressMatch;
  address: string;
  options: CaptureOptions;
  googleKey?: string;
  baseFolder: string;
  /** The Apple sources the app runs, in order. */
  sources: MacSource[];
  /** The Mac app's build (BuildInfo.generator in Swift). */
  generator?: CaptureGenerator;
}): Promise<{ folder: string; designFile?: string }> {
  let folder = '';
  const sources: CaptureSource[] = p.sources.map((s) => ({
    ...s,
    run: async (ctx) => {
      steps.set(s.id, ctx.step);
      statuses.set(s.id, ctx.status);
      try {
        return await call<CaptureSourceResult>('source', {
          id: s.id,
          folder: ctx.folder,
          coverage: ctx.coverage,
          buildingSize: ctx.buildingSize ?? null,
          report: JSON.parse(JSON.stringify(ctx.report)),
        });
      } finally {
        steps.delete(s.id);
        statuses.delete(s.id);
      }
    },
  }));
  const res = await runPropertyCapture({
    match: p.match,
    address: p.address,
    options: p.options,
    googleKey: p.googleKey,
    baseFolder: p.baseFolder,
    generator: p.generator,
    signal: new AbortController().signal,
    onFolder: (f) => {
      folder = f;
      post('folder', { folder: f });
    },
    onEvent: (ev) => post('event', { done: ev.done, total: ev.total, message: ev.message, file: ev.file ?? null, background: ev.background ?? null }),
    host: {
      sources,
      readNumbers: (file, expected) => call<string[]>('numbers', { folder, file, expected: expected ?? null }),
      readImage: (file) => call<string | null>('read', { folder, file }).then((d) => d ?? undefined),
      dracoPaths: { js: 'gwcap://app/draco_wasm_wrapper.js', wasm: 'gwcap://app/draco_decoder.wasm' },
    },
  });
  return { folder: res.folder, designFile: res.report.designFile };
}
