# Groundwork Windows Roadmap

Groundwork Windows wraps the full React + TypeScript + Three.js Groundwork engine in a native **Tauri v2** Windows desktop shell with automated one-click NSIS/MSI installer builds.

## Status

### Phase 1: Full App + One-Click Windows Installer (Done)
- [x] Tauri v2 Rust shell with Windows NSIS (`currentUser`, silent WebView2 bootstrapper) & MSI bundles
- [x] Groundwork app icons (`32x32.png`, `128x128.png`, `128x128@2x.png`, multi-size `icon.ico`)
- [x] GitHub Actions cloud build workflow (`.github/workflows/build-windows.yml`)
- [x] Full React + TypeScript + Three.js Groundwork engine integrated (`src/`)
- [x] Native Windows Open/Save dialogs wired for `.groundwork.json`, PDF, PNG/JPG, DXF, CSV, GLB, USDZ, and MP4 exports
- [x] Shared Mac Native catalogs (`public/catalogs/`) and sample fixture (`public/fixtures/`) bundled for parity work

### Phase 2: Mac Native Parity & Polish (Optional Follow-Ups)
- [ ] Merge the expanded 403-species plant catalog from `public/catalogs/plants.json` into `src/plants/data/`
- [ ] Add Wavefront OBJ export (with baked textures & cutout masks for Blender/Unity)
- [ ] Windows file-double-click launch handling (open `.groundwork.json` passed on command line)
- [ ] Optional Windows MCP helper (`groundwork-mcp.exe`) for Claude Desktop / ChatGPT Tunnel
- [ ] Windows Authenticode code signing to remove the first-run SmartScreen prompt
