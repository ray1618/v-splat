# V-Splat

Lokale macOS (Apple Silicon) desktop-app om **video's om te zetten in 3D Gaussian Splats** en ze direct in een interactieve 3D-viewport te bekijken en bij te sturen.

![stack](https://img.shields.io/badge/stack-Tauri%20v2%20%2B%20Rust%20%2B%20Preact%20%2B%20PlayCanvas-blue)

## Features

- **Video → scherpe frames** — `ffmpeg` extractie + Laplacian-scherpte-selectie per tijdvenster (anti-motion-blur)
- **Camera poses** — COLMAP `feature_extractor` → matcher → `global_mapper`/`mapper`
- **Splat training** — Brush (Metal-native, headless) met **live checkpoints** die direct in de viewer verschijnen zonder camera-reset
- **PlayCanvas 3D-viewer** — Orbit + Free-fly (WASD + muis) camera, oriëntatie-correctie (X/Y/Z), achtergrondkleur, live stats overlay (splat count · FPS)
- **Presets** — Snel (~70 frames, 5k steps) · Gebalanceerd (~140 frames, 15k steps) · Detail (~240 frames, 30k steps)
- **Projectbeheer** — projectmap in `~/Movies/V-Splat/<id>/`, fases individually (her)startbaar, annuleren op elk moment
- **Export** — `.ply` opslaan + "Toon in Finder"

## Vereisten

- macOS op Apple Silicon + Xcode Command Line Tools
- `brew install ffmpeg colmap`
- **Brush**: prebuilt Apple Silicon binary van [ArthurBrussee/brush releases](https://github.com/ArthurBrussee/brush/releases) → plak als `~/.local/bin/brush`
- Node.js 20+ en Rust (stable)

## Installatie & run

```bash
npm install
npm run tauri:dev      # development (vite + tauri)
npm run tauri:build    # release build (.app / .dmg)
```

Bij opstarten checkt de ⚙ preflight welke tools gevonden zijn (versie + pad).

## Gebruik

1. **+ Nieuw project** — naam, pad naar video, preset
2. Draai de fases in het onderste paneel: **Frames → COLMAP → Brush** (live logs onderin)
3. Tijdens Brush verschijnen checkpoints live in de 3D-viewport
4. **Open losse splat** — laad een bestaand `.ply`/`.splat`/`.spz`/`.sog`
5. Inspector rechts: oriëntatie-sliders, stats, **Exporteer .ply**

**Help:** in de app via **⌘?** (of ❓ Help linksonder) — sneltoetsen, presets, viewer-bediening, export en troubleshooting.

## Projectstructuur

```
v-splat/
├── src/                  # Preact + TypeScript frontend
│   ├── App.tsx           # studio-layout (sidebar | viewport | inspector)
│   ├── components/       # Sidebar, PipelinePanel, InspectorPanel, SettingsModal
│   ├── viewer/           # PlayCanvasViewer (gsplat), cameraControllers (orbit/fly)
│   └── services/tauri.ts # typed invoke() + event wrappers
├── src-tauri/            # Rust backend (Tauri v2)
│   └── src/
│       ├── pipeline/     # ffmpeg.rs · colmap.rs · brush.rs · mod.rs (orchestratie, cancel, events)
│       ├── projects.rs     # project CRUD + project.json
│       ├── binary_resolver.rs  # tool lookup (PATH, homebrew, overrides)
│       ├── sharpness.rs    # Laplacian-variantie frame scoring
│       └── commands.rs     # Tauri commands
├── src-tauri/examples/   # e2e tests (cargo run --example ...)
└── test-assets/          # test_splat.ply (binary PLY, 800 splats)
```

## Pipeline

```
video ──► ffmpeg extract ──► sharpness bucket-selectie ──► frames/
                                                            │
final.ply ◄── Brush training (checkpoints live) ◄── COLMAP sparse/0
   ▲                                                          ▲
   └────────────── colmap/images symlink ─────────────────────┘
```

Per project (in `~/Movies/V-Splat/<id>/`): `project.json`, `frames/`, `colmap/` (database.db, sparse/0, images→frames symlink), `exports/` (export_*.ply + final.ply).

## Tests

```bash
cd src-tauri
cargo test                            # 14 unit tests
cargo run --example test_frames       # fase 1 e2e: video → 70 scherpe frames
cargo run --example test_colmap       # fase 2 e2e: 40 frames → COLMAP model
cargo run --example test_brush        # fase 3 e2e: COLMAP → Brush → final.ply
cargo run --example test_pipeline     # VOLLEDIGE pipeline e2e: video → splat
```

## Let op

- PlayCanvas' PLY parser accepteert **alleen `binary_little_endian`** PLY (geen ascii)
- COLMAP 4.x schrijft binair (`*.bin`) — V-Splat runt automatisch `model_converter` naar TXT
- De Homebrew COLMAP build is CPU-only; bundle adjustment draait op CPU
