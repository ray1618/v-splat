# AGENTS.md — V-Splat

Project-specific instructions for AI agents working in this repo.

## Project

V-Splat: local macOS (Tauri v2 + Rust backend, Preact/TypeScript frontend, PlayCanvas 3D viewer)
that turns a video into a 3D Gaussian Splat.

- Pipeline: ffmpeg (frames) → COLMAP (camera poses) → Brush (splat training)
- Presets: `snel` / `gebalanceerd` / `detail` (see `PRESET_PARAMS` in `src/types/index.ts`)
- Projects live in `~/Movies/V-Splat/<id>/` (`project.json` + `frames/` + `colmap/` + `exports/`)

## Commands

- Dev app: `npm run tauri:dev`
- Frontend tests: `npx vitest run` (or `npm test`)
- Backend tests: `cd src-tauri && cargo test`
- Typecheck + build: `npx tsc --noEmit && npm run build`
- Version bump (package.json + tauri.conf.json + Cargo.toml + git tag): `npm run version -- x.y.z`

## Rules

- **Every new feature must come with a test** (vitest for frontend, `cargo test` for Rust).
  If a feature cannot be tested automatically, say so explicitly in the commit message.
  Only run test if you made changes to the frontend or backend code.
- **Before every commit and push, run the full test suite** (`npx vitest run`, `cargo test`,
  `npx tsc --noEmit`, `npm run build`) and make sure everything is green before continuing.
  Never commit or push with failing tests.
- UI text is in English; code identifiers/comments follow the global rules in
  `~/.config/opencode/AGENTS.md`.
- Commit messages use gitmoji. This project is under `opleiding/`, so committing and pushing
  directly to `main` is allowed.
- Log work in `agent_log/<date-time>-<action>.md` and in the Obsidian devlog if available.
- Every feature added, bump the version minor
- For security patches or dependancy updates bump version patch
- Releases: `npm run version -- x.y.z` also regenerates `CHANGELOG.md` (from git tags + gitmoji
  commits). Keep the README short — details live in CHANGELOG.md.

## Known issues / follow-ups

- COLMAP build is CPU-only (`without GPU support`); the `detail` preset is slow (exhaustive
  matcher on 240 frames). Planned: switch detail to sequential matcher / global mapper, and
  optionally support a Metal-SIFT COLMAP fork as an alternative backend.
- COLMAP can be paused (Cancel) and resumed (Start again resumes from `database.db`);
  "Run all" wipes outputs first.
