# ReaTune

A premium music player — black + blood crimson, with a glossy liquid widget that reacts to music beats and album colors.

## Stack

- **Frontend**: React 19 + TypeScript + Vite + Motion + custom CSS (liquid-glass design system)
- **Audio**: Web Audio API (`decodeAudioData` + `AnalyserNode`, 24-band spectrum)
- **Library**: File System Access API (recursive folder scan), iTunes metadata enrichment, ID3 art extraction
- **Widget**: WebGL2 fragment-shader liquid blob (beat-reactive, album-color driven)

## Run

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
web/            React frontend (landing page + app)
  app/          Player app source
  landing.*     Marketing landing page
app/            Blood native experiment (paused)
pkg/            Vendored Blood packages
workspace.blood Blood workspace
```
