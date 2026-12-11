// Stands in for src/gis/google3dStudio.ts in the Mac's capture bundle: that file takes Vite's copies of the
// Draco decoder, and the Mac passes its own (CaptureHost.dracoPaths), so the engine never loads this.
export function captureGoogle3DViews(): never {
  throw new Error('Google 3D views need the Draco decoder paths from the app.');
}
