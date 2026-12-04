# Groundwork Windows

Windows desktop port of Groundwork, the 3D landscape design app, built with **Tauri v2 (Rust)**, **TypeScript**, and **Three.js**.

It opens and saves the exact same `.groundwork.json` (format `"groundwork"`, version `1`) project files and shared catalogs (`plants.json`, `items.json`, `materials.json`, `wall-presets.json`) as **Groundwork Native** (macOS).

## One-Click Windows Installer (No Dev Tools Needed)

You do **not** need Node.js, Rust, or Visual Studio installed on your Windows PC to install and run Groundwork.

Every push to `main` (or tag `v*`) automatically runs [`.github/workflows/build-windows.yml`](.github/workflows/build-windows.yml) on GitHub's Windows build runner and produces ready-to-run installers:

- **NSIS Setup (`Groundwork_0.1.0_x64-setup.exe`)** — recommended one-click installer (installs for the current user with no admin prompt, and silently installs WebView2 if missing)
- **MSI (`Groundwork_0.1.0_x64_en-US.msi`)** — standard Windows Installer package

Download the latest build from your repository's **Actions → Build Windows Installer → Artifacts** (or **Releases** for tagged versions `v*`), double-click the `.exe`, and run Groundwork.

## Local Development Prerequisites (Windows 10 / 11)

1. **Node.js 20+** — https://nodejs.org
2. **Rust toolchain (rustup)** — https://rustup.rs
3. **Visual Studio C++ Build Tools** (Desktop development with C++) — required by Rust/Tauri on Windows
4. **WebView2 Runtime** — pre-installed on Windows 11 (and most Windows 10 systems)

## Quick Start

```powershell
npm install
npm run tauri dev
```

To test only the frontend viewport in a browser without building Rust:

```powershell
npm run dev
```

## Build a Windows Installer

```powershell
npm run tauri build
```

This produces Windows installers (`.exe` NSIS and `.msi`) under `src-tauri/target/release/bundle/`.

## Repository Layout

```text
public/
  catalogs/                 Shared plant (403), item (220), material (270), and wall preset JSON catalogs
  fixtures/                 Sample-Backyard.groundwork.json test project
src/
  main.ts                   App shell, Tauri open/save integration, catalog loader
  model/
    types.ts                .groundwork.json v1 TypeScript schema (matches Groundwork Native)
    project.ts              Project parser, serializer, and catalog loader
  scene/
    viewport.ts             Three.js 3D viewport with OrbitControls and starter object previews
src-tauri/
  Cargo.toml                Tauri v2 Rust backend
  tauri.conf.json           Window config, app icons, and Windows NSIS/MSI bundling
  src/lib.rs                Native file I/O commands (and future local MCP / GIS helpers)
```

## Coordinate Convention

Matches `groundwork-native` so projects round-trip identically:

- **Plan (2D):** `x` east, `y` north, meters
- **3D scene:** `(x, height, -y)` with Y up and north toward `-Z`
- **Paths:** DXF bulges (`b = tan(sweep / 4)`)
- **Rotation:** counter-clockwise in plan (positive rotation about `+Y` in 3D)

See [ROADMAP.md](ROADMAP.md) for the porting plan from Groundwork Native.
