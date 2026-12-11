// Groundwork Native (Mac) Property Capture's Google 3D views: the same renderer and plan as Studio,
// bundled by scripts/export-native-interop.mjs into the Mac app's Resources/google3d/google3d.js and
// run in a hidden web view (apps/mac Sources/GroundworkCore/PropertyCapture/Google3DViews.swift).
//
// The page is served from the gw3d: scheme by the app, which also fetches Google's tiles for it
// (gw3d://fetch/?url=…), so the key never meets CORS or a referrer check. Each view goes back to the
// app as a "shot" message; capture() resolves with the summary.
import { captureGoogle3DViews } from '../src/gis/google3dTiles';
import { isKeyOrbit3D, orbit3DDescription, orbit3DFileName, orbit3DFraming, orbit3DPlan, ORBIT3D_FOV } from '../src/gis/orbit3d';
import type { CoverageLevel } from '../src/gis/propertyCapture';

declare global {
  interface Window {
    webkit?: { messageHandlers?: Record<string, { postMessage(m: unknown): void }> };
  }
}

const post = (m: unknown) => window.webkit?.messageHandlers?.gw3d?.postMessage(m);

export async function capture(p: {
  apiKey: string;
  lat: number;
  lon: number;
  coverage: CoverageLevel;
  footprint?: [number, number][];
  parcelOutline?: [number, number][];
}): Promise<{ error?: string; attribution: string; lowDetail: boolean; planned: number; target: [number, number]; baseDistance: number }> {
  const plan = orbit3DPlan(p.coverage);
  const { target, baseDistance } = orbit3DFraming(p);
  post({ type: 'plan', count: plan.length, target, baseDistance });
  const res = await captureGoogle3DViews({
    apiKey: p.apiKey,
    lat: p.lat,
    lon: p.lon,
    target,
    baseDistance,
    shots: plan,
    dracoPaths: { js: 'gw3d://app/draco_wasm_wrapper.js', wasm: 'gw3d://app/draco_decoder.wasm' },
    fetchBytes: async (url) => {
      const r = await fetch(`gw3d://fetch/?url=${encodeURIComponent(url)}`);
      return { status: r.status, contentType: r.headers.get('content-type') ?? '', bytes: new Uint8Array(await r.arrayBuffer()) };
    },
    signal: new AbortController().signal,
    onStatus: (message) => post({ type: 'status', message }),
    onShot: async (r, shot, index) => {
      if (!r) return;
      post({
        type: 'shot',
        index,
        file: orbit3DFileName(shot, baseDistance),
        ring: shot.ring,
        description: orbit3DDescription(shot),
        headingDeg: shot.headingDeg,
        lookDownDeg: shot.lookDownDeg,
        distanceM: r.distanceM,
        camera: r.camera,
        fovDeg: ORBIT3D_FOV,
        key: isKeyOrbit3D(shot),
        attribution: r.attribution,
        jpegBase64: r.dataUrl.slice(r.dataUrl.indexOf(',') + 1),
      });
    },
  });
  return { error: res.error, attribution: res.attribution, lowDetail: !!res.lowDetail, planned: plan.length, target, baseDistance };
}
