# ReaTune

A premium music player — black + blood crimson, with a glossy liquid widget that reacts to music beats and album colors.

## Stack

- **Frontend**: React 19 + TypeScript + Vite + Motion + custom CSS (liquid-glass design system)
- **Audio**: Web Audio API (`decodeAudioData` + `AnalyserNode`, 24-band spectrum)
- **Library**: File System Access API (recursive folder scan), iTunes metadata enrichment, ID3 art extraction
- **Widget**: WebGL2 fragment-shader liquid blob (beat-reactive, album-color driven)

## Download / Install

Prebuilt release binaries live in [`release/`](release/):

| File | Platform | Install |
|---|---|---|
| `ReaTune-setup-x64.exe` | Windows 10/11 **x64** | Double-click → branded installer (logo, welcome/finish pages, per-user install, Start Menu shortcut) |
| `ReaTune-setup-arm64.exe` | Windows 11 **ARM64** | Same installer, native ARM64 build |
| `ReaTune-x64.exe` / `ReaTune-arm64.exe` | Windows | Portable — run directly, no install needed |
| `ReaTune.apk` | Android 8.0+ (arm64) | Transfer to device → tap to install (allow "install unknown apps" once) |

Requirements: Windows needs the WebView2 Runtime (preinstalled on Windows 10/11); Android needs a standard WebView. The app only reads folders you pick yourself — no accounts, no cloud, no tracking.

## Run (development)

```sh
cd web
npm install
npm run dev
```

Open `http://localhost:5173/app/` — choose a music folder, press play, toggle the liquid widget with `W`.

## Features

- Local folder scanning with persisted library (IndexedDB)
- Embedded album art (ID3 APIC) + dominant-color extraction driving the widget palette
- Beat-reactive liquid widget: Subtle / Moderate / Intense
- Color modes: Album Art / Liquid Red / Custom
- Settings panel (gear icon), keyboard shortcuts (Space, ←/→, ↑/↓, N/P, W)
- Spotify URL input (metadata), iTunes catalog enrichment for `Artist - Track` filenames

## Structure

```
web/            React frontend (landing page + app) + Tauri shell
  src-tauri/    Rust backend, NSIS installer config, custom media commands
  app/          Player app source
  landing.*     Marketing landing page
release/        Built installers + APK (gitignored)
app/            Blood native experiment (paused)
pkg/            Vendored Blood packages
workspace.blood Blood workspace
```
