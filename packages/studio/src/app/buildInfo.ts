// Which build of the app is running: stamped by each app's vite.config.ts (scripts/build-stamp.mjs at the top of
// the monorepo). Property Capture writes it into every capture, so a capture says exactly what made it.
import type { CaptureGenerator } from '../gis/captureReport';

declare const __GW_BUILD__: CaptureGenerator | undefined;

/** This build, or undefined when it wasn't stamped (unit tests, and the Mac's capture page, whose host passes its own). */
export function appBuild(): CaptureGenerator | undefined {
  return typeof __GW_BUILD__ === 'undefined' ? undefined : __GW_BUILD__;
}
