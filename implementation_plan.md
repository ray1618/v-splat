# Implementatieplan — Rayscape (Mac 3D Gaussian Splatting App)

## 1. Doel & Overzicht
**Rayscape** is een lokale macOS (Apple Silicon) desktop-applicatie waarmee je video's omzet in 3D Gaussian Splats en ze direct in een interactieve 3D-viewport bekijkt en bijstuurt.

### Gekozen Stack
- **Desktop shell & backend**: Tauri v2 (Rust)
- **Frontend UI**: Preact + TypeScript + Vite
- **3D Viewer**: PlayCanvas (`playcanvas` npm-pakket, `gsplat`-ondersteuning voor `.ply`, `.splat`, `.spz`, `.sog`)
- **Processing Pipeline**:
  1. `ffmpeg` (al geïnstalleerd) + frame-scherpte-selectie
  2. `colmap` 4.2+ via Homebrew (met ingebouwde `global_mapper` en `mapper`)
  3. `brush` (`ArthurBrussee/brush`, Metal-native op Apple Silicon)

---

## 2. Projectstructuur & Data Model

### Codebase in `/Users/ray/git/opleiding/rayscape`
```text
rayscape/
├── package.json
├── tsconfig.json
├── vite.config.ts
├── index.html
├── src/                        # Preact + TypeScript frontend
│   ├── main.tsx
│   ├── App.tsx                 # Studio-layout (sidebar, 3D viewport, inspector)
│   ├── types/                  # Project, Pipeline, Preset, Settings types
│   ├── services/
│   │   └── tauri.ts            # Typed wrappers rond invoke() en Tauri events
│   ├── viewer/
│   │   ├── PlayCanvasViewer.ts # Engine init, gsplat loader, camera modes, stats
│   │   └── cameraControllers.ts# Orbit + Free-fly (WASD) controllers
│   └── components/
│       ├── Sidebar.tsx         # Projectenlijst, + Nieuw project, Open losse splat
│       ├── PipelinePanel.tsx   # Fases, presets, geavanceerde opties, live logs
│       ├── InspectorPanel.tsx  # Camera, oriëntatie-fix, stats, export
│       └── SettingsModal.tsx   # Tool-status (preflight), pad-overrides, projectmap
└── src-tauri/                  # Rust backend
    ├── Cargo.toml
    ├── tauri.conf.json
    └── src/
        ├── main.rs
        ├── lib.rs
        ├── binary_resolver.rs  # Tool-lookup (PATH + Mac-paden + overrides)
        ├── projects.rs         # Project CRUD & project.json persistentie
        ├── sharpness.rs        # Frame-scherpte-score (anti-motion-blur)
        ├── pipeline/
        │   ├── mod.rs          # Orchestratie, proces-annulering, event-streaming
        │   ├── ffmpeg.rs       # Video inspectie & frame-extractie
        │   ├── colmap.rs       # feature_extractor, matcher, global_mapper/mapper
        │   └── brush.rs        # Headless Brush training + checkpoint watcher
        └── commands.rs         # Tauri commands voor frontend
```

### Opslag per Project (standaard `~/Movies/Rayscape/<project-id>/`)
```text
<project-id>/
├── project.json     # Naam, bronvideo, gekozen preset/opties, fase-status, oriëntatie (X/Y/Z)
├── frames/          # Scherp geselecteerde PNG/JPG-frames (input voor COLMAP & Brush)
├── colmap/
│   ├── database.db
│   └── sparse/0/    # Camera poses & sparse point cloud
└── exports/
    ├── export_xxxx.ply  # Tussentijdse checkpoints (tijdens training)
    └── final.ply        # Laatste resultaat
```

---

## 3. Pipeline & Technische Details

### Tool-beheer (`BinaryResolver`)
- Alle externe aanroepen (`ffmpeg`, `colmap`, `brush`) lopen via één `BinaryResolver`-module.
- Automatische zoekvolgorde: handmatige override (uit instellingen) → `$PATH` → standaard Mac-locaties (`/opt/homebrew/bin`, `/usr/local/bin`, `~/.local/bin`, `~/.cargo/bin`).
- Hierdoor draait alles nu direct met lokale installs, en is eventuele bundeling als Tauri sidecar later zonder pipeline-refactor mogelijk.

### Fase 1: Video → Scherpe Frames (`ffmpeg` + `sharpness.rs`)
1. `ffprobe` leest duur, FPS en resolutie uit de gekozen video.
2. `ffmpeg` extraheert kandidaat-frames naar een tijdelijke map volgens de preset-resolutie en sample-rate.
3. Per tijdvenster selecteert Rust het scherpste frame (Laplacian-variantie op grijswaarden) en verplaatst de winnende frames genummerd naar `frames/`.
4. **Presets** (met inklapbare geavanceerde overrides):
   - **Snel**: ~70 frames, max 1080px breed, `global_mapper`, 5.000 Brush steps.
   - **Gebalanceerd**: ~140 frames, max 1600px breed, `global_mapper`, 15.000 Brush steps.
   - **Detail**: ~240 frames, max 2160px breed, `mapper` (of `global_mapper`), 30.000 Brush steps.

### Fase 2: Camera-Poses (`colmap`)
- `colmap feature_extractor --database_path ... --image_path ... --ImageReader.single_camera 1`
- `colmap sequential_matcher` (standaard voor video) of `exhaustive_matcher` (optie voor korte/vrije clips).
- `colmap global_mapper` (snel) of `colmap mapper` (incrementeel fallback/nauwkeurig).
- Elke fase slaat status op in `project.json`, zodat je fases kunt overslaan of los opnieuw kunt draaien (bijv. opnieuw trainen zonder COLMAP opnieuw te draaien).

### Fase 3: Splat Training (`brush`) + Live Preview
- Brush draait headless met `--total-steps`, `--export-every` en `--export-path` (exacte CLI-vlaggen worden tijdens stap 1 geverifieerd via `brush --help`).
- Stdout/stderr wordt gestreamd naar de UI voor live stapvoortgang en logs.
- Zodra een nieuw checkpoint-`.ply` verschijnt in `exports/`, stuurt Rust een event naar de frontend en ververst PlayCanvas de splat **zonder de huidige camerapositie te resetten**.
- Een actieve run is elk moment veilig te stoppen via een **Annuleren**-knop (actief kindproces wordt direct beëindigd).

---

## 4. Studio UI & PlayCanvas 3D-Viewer

- **Linker paneel**:
  - Projectenlijst (recente projecten heropenen), `+ Nieuw project (Video)`, `Open losse splat`.
  - Pipeline-stappen (Frames → COLMAP → Brush) met statusbadges, presets, inklapbare geavanceerde opties en live logvenster.
- **Midden (PlayCanvas 3D-Viewport)**:
  - Laadt lokale `.ply`/`.splat`/`.spz`/`.sog` bestanden via Tauri's asset-protocol (met fallback/stream indien nodig).
  - Biedt zowel **Orbit-camera** als **Free-fly (WASD + muis)**, plus **Auto-center / Reset camera**.
- **Rechter / onderste inklapbare Inspector**:
  - **Oriëntatie-correctie**: X / Y / Z rotatie-sliders (opgeslagen in `project.json`).
  - **Weergave & Stats**: achtergrondkleur, aantal splats, FPS.
  - **Export**: `.ply` kopiëren/opslaan naar gekozen locatie + "Toon in Finder".
- **Preflight / Instellingen**:
  - Toont bij opstarten (of via tandwiel-icoon) de gevonden versies/paden van `ffmpeg`, `colmap` en `brush` en de standaard projectmap.

---

## 5. Uitvoeringsfases & Verificatie

1. **Dependencies installeren & verifiëren**:
   - `brew install colmap` en `brush` installeren (prebuilt macOS binary of `cargo build --release` uit `ArthurBrussee/brush`).
   - Exacte CLI-flags en versies vaststellen met `colmap -h` / `colmap global_mapper -h` en `brush --help`.
2. **Tauri + Preact + PlayCanvas scaffolden**:
   - Project initialiseren in `/Users/ray/git/opleiding/rayscape` (`package.json`, Vite, Preact, TypeScript, PlayCanvas, Tauri v2).
3. **Rust Backend & Pipeline bouwen**:
   - `BinaryResolver`, `ProjectStore`, `sharpness.rs`, `ffmpeg.rs`, `colmap.rs`, `brush.rs`, `commands.rs`.
   - Unit tests voor `BinaryResolver`, `ProjectStore` en `sharpness.rs`.
4. **Preact Studio UI & PlayCanvas Viewer bouwen**:
   - Studio-layout, Orbit/WASD controllers, live checkpoint-herladen, oriëntatie-sliders, export en settings/preflight.
5. **Verificatie**:
   - `cargo test` en `cargo check` / `pnpm build` (TypeScript + Vite build) zonder fouten.
   - Starten van de Tauri app (`pnpm tauri dev`) en controleren van preflight-detectie, projectaanmaak en het laden van een `.ply` in de PlayCanvas-viewport.
