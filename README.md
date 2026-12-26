# V-Splat

Local macOS (Apple Silicon) desktop app to **convert videos into 3D Gaussian Splats** and view and adjust them directly in an interactive 3D viewport.

![stack](https://img.shields.io/badge/stack-Tauri%20v2%20%2B%20Rust%20%2B%20Preact%20%2B%20PlayCanvas-blue)

## Features

- **Video → sharp frames** — `ffmpeg` extraction + Laplacian sharpness selection per time bucket (anti-motion-blur)
- **Camera poses** — COLMAP with automatic horizon alignment (`model_orientation_aligner`)
- **Splat training** — Brush (Metal-native) with live checkpoints in the viewer
- **PlayCanvas 3D viewer** — Orbit/Free-fly camera, orientation sliders, fullscreen (F), frame browser (🖼 + arrow keys)
- **Project management** — ⋮ menu per project (Rename / Duplicate / Delete), collapsible Inspector sections, themes (Dark/Light), disk usage per project
- **Export** — `.ply` export + Show in Finder; **Help** via ⌘?

See [CHANGELOG.md](CHANGELOG.md) for all changes per release (auto-generated from git tags — `npm run changelog`).

## Requirements

- macOS on Apple Silicon + Xcode Command Line Tools
- `brew install ffmpeg colmap`
- **Brush**: prebuilt Apple Silicon binary from [ArthurBrussee/brush releases](https://github.com/ArthurBrussee/brush/releases) → place as `~/.local/bin/brush`
- Node.js 20+ and Rust (stable)

## Install & run

```bash
npm install
npm run tauri:dev      # development (vite + tauri)
npm run tauri:build    # release build (.app / .dmg)
```

At startup the ⚙ preflight checks which tools are found (version + path). Settings open with **⌘,** or the ⚙ button bottom-left.

## Dependencies

External tools (installed manually, see Requirements):

| Tool             | Install                                | Used for                                                   |
| ---------------- | -------------------------------------- | ---------------------------------------------------------- |
| ffmpeg / ffprobe | `brew install ffmpeg`                  | Phase 1: frame extraction                                  |
| colmap 4.x       | `brew install colmap`                  | Phase 2: camera poses (CPU-only build) + horizon alignment |
| brush            | prebuilt binary → `~/.local/bin/brush` | Phase 3: splat training (Metal)                            |

npm (installed via `npm install`, from `package.json`):

| Package                          | Version  | Used for                                                        |
| -------------------------------- | -------- | --------------------------------------------------------------- |
| `@tauri-apps/api`                | =2.12.5  | frontend ↔ Rust bridge (pinned to match the Rust `tauri` crate) |
| `@tauri-apps/plugin-dialog`      | =2.4.2   | native file dialogs (pinned, 2.9+ needs rustc 1.94)             |
| `@tauri-apps/plugin-opener`      | ^2.7.3   | reveal files in Finder                                          |
| `preact`                         | ^10.24.0 | UI framework                                                    |
| `playcanvas`                     | ^2.3.0   | 3D viewer (gsplat)                                              |
| `vite` / `typescript` / `vitest` | devDeps  | dev server, typecheck, frontend tests                           |
| `@tauri-apps/cli`                | devDep   | `tauri dev/build`                                               |

Rust crates (fetched by cargo, from `src-tauri/Cargo.toml`): `tauri` 2 (shell + `protocol-asset`), `tauri-plugin-dialog` =2.4.0, `tauri-plugin-opener` 2, `serde`/`serde_json` (project.json), `tokio`, `anyhow`/`thiserror`, `image` + `walkdir` (sharpness scoring), `uuid`, `chrono`.

## Usage

1. **+ New project** — name, video path, preset (the pipeline starts automatically)
2. Run the phases in the bottom panel: **Frames → COLMAP → Brush** (live logs at the bottom), or **🔄 Run all**
3. During Brush, checkpoints appear live in the 3D viewport
4. **Open splat file** — load an existing `.ply`/`.splat`/`.spz`/`.sog`
5. Inspector on the right: orientation sliders, auto horizon, stats, **Export .ply**, **🖼 Frames**

**Help:** in the app via **⌘?** (or the ? button bottom-left) — shortcuts, presets, viewer controls, export and troubleshooting.

## Project structure

```
v-splat/
├── src/                  # Preact + TypeScript frontend
│   ├── App.tsx           # studio layout (sidebar | viewport | inspector)
│   ├── components/       # Sidebar, PipelinePanel, InspectorPanel, SettingsModal, HelpModal, FrameBrowser
│   ├── viewer/           # PlayCanvasViewer (gsplat), cameraControllers (orbit/fly)
│   └── services/tauri.ts # typed invoke() + event wrappers
├── src-tauri/            # Rust backend (Tauri v2)
│   └── src/
│       ├── pipeline/     # ffmpeg.rs · colmap.rs · brush.rs · horizon.rs · mod.rs (orchestration, cancel, events)
│       ├── projects.rs     # project CRUD + project.json
│       ├── binary_resolver.rs  # tool lookup (PATH, homebrew, overrides)
│       ├── sharpness.rs    # Laplacian-variance frame scoring
│       └── commands.rs     # Tauri commands
├── src-tauri/examples/   # e2e tests (cargo run --example ...)
└── test-assets/          # test_splat.ply (binary PLY, 800 splats)
```

## Pipeline

```
video ──► ffmpeg extract ──► sharpness bucket selection ──► frames/
                                                             │
final.ply ◄── Brush training (live checkpoints) ◄── COLMAP sparse/0
   ▲                                                          ▲
   └────────────── colmap/images symlink ─────────────────────┘
```

Per project (in `~/Movies/V-Splat/<id>/`): `project.json`, `frames/`, `colmap/` (database.db, sparse/0, images→frames symlink), `exports/` (export\_\*.ply + final.ply).

## Tests

```bash
npx vitest run                       # frontend unit tests
cd src-tauri
cargo test                           # backend unit tests
cargo run --example test_frames       # phase 1 e2e: video → 70 sharp frames
cargo run --example test_colmap       # phase 2 e2e: 40 frames → COLMAP model
cargo run --example test_brush        # phase 3 e2e: COLMAP → Brush → final.ply
cargo run --example test_pipeline     # FULL pipeline e2e: video → splat
```

See `AGENTS.md` for the rule that every feature comes with a test and the full suite must be green before committing.

## Notes

- PlayCanvas' PLY parser accepts **only `binary_little_endian`** PLY (no ascii)
- COLMAP 4.x writes binary (`*.bin`) — V-Splat automatically runs `model_converter` to TXT
- The Homebrew COLMAP build is CPU-only; bundle adjustment runs on CPU, so the Detailed preset can take a long time
