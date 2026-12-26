# Changelog

All notable changes per release (generated from git tags + gitmoji commits — `npm run changelog`)

## v0.1.0

### Features
- feat: camera-startpositie per project opslaan + geanimeerde 'terug naar startpositie' (2s ease-in-out, interrupt bij input) + vitest tests
- feat: bij selecteren project direct recentste splat (final/export .ply) in viewer laden, anders preview legen
- feat: auto-start Frames fase na aanmaken project met video

### Fixes
- fix: InspectorPanel (sliders) verdween na reload — canvas gebruikte FILLMODE_FILL_WINDOW en werd vensterbreed
- fix: live voortgang in viewport (ProgressOverlay), race-vrije event-subscriptions, brush cache buiten projectmap + debug-logging/autotest
- fix: pipeline errors nu zichtbaar in UI (rode banner + logvenster) + [v-splat] terminal logging
- fix: UI freeze tijdens pipeline (sync command → main thread) + auto-chain alle fases
- fix: zichtbare feedback bij project aanmaken (lege naam disabled knop + error banner, geen stille failures)
- fix: WASD-toetsen blokkeerde input-velden ("henk" → "hnk") + video file-picker bij nieuw project
- fix: stats (splat count + FPS) nu als overlay in viewport + robuuste frame-counter
- fix: test splat als binary_little_endian PLY (PlayCanvas parser accepteert geen ascii) + zichtbare viewer errors

### Refactor
- refactor: hernoem project Rayscape → v-splat

### Docs
- docs: README.md — features, vereisten, run, pipeline, tests

### Other
- Initial commit
- 🏁 feat: stap 4 af (WASD free-fly camera) + stap 5 e2e verificatie geslaagd
- 🎨 feat: pipeline fase 3 — Brush training + live checkpoint watcher
- 👁️ feat: stap 4 — PlayCanvas gsplat viewer + dialogs + export
- 🧭 feat: pipeline fase 2 — COLMAP camera poses (feature_extractor → matcher → mapper)
- ⚙️ feat: pipeline fase 1 — video → scherpe frames (ffmpeg + Laplacian selectie)
- 🏗️ feat: scaffold Tauri v2 + Preact + PlayCanvas projectstructuur
- 🎯 feat: init Rayscape project met implementatieplan

## v0.2.0

### Features
- feat: Lucide icons ipv emoji's (lucide-preact) + fix .btn.icon-btn specificity (tandwiel 20×20)
- feat: reset-camera-knop in viewport naast fullscreen (⌂ icon + hover-title)
- feat: verwijder-bevestiging als in-app modal (ConfirmDeleteModal, Esc/backdrop = Cancel) — geen window.confirm meer
- feat: 32×32 project thumbnail in sidebar list
- feat: ⚙ Settings naar sidebar-footer (altijd klikbaar bij veel projecten) + ⌘, shortcut
- feat: frame-browser (🖼 Frames knop in Inspector, pijltjestoetsen/Esc, thumbnail-timeline) vervangt de 3D-preview + fix canvas hoogte
- feat: projectgrootte (HD-gebruik) tonen in sidebar-lijst en Inspector (dir_size_bytes + formatBytes)
- feat: auto horizon (knop + COLMAP orientation_aligner in pipeline) en splat draait om eigen middelpunt (pivot)
- feat: preset-badge toont preset waarmee de splat is gemaakt (used_preset) + invert muis Y standaard aan
- feat: 'Alles opnieuw' knop (auto-chain met confirm) + fase-tijden bijhouden (per fase + totaal, live teller)
- feat: invert muis Y (omhoog/omlaag) schakelbaar in Inspector — werkt in orbit én free-fly

### Fixes
- fix: pin @tauri-apps/api=2.12.5 + plugin-dialog=2.4.2 zodat tauri:build versie-check slaagt (matcht Rust crates 2.12.7/2.4.0)

### Style
- style: delete-knop in projectlijst alleen zichtbaar/klikbaar bij hover over de regel (focus-within houdt toetsenbord-toegang)
- minor logo styling fix

### Refactor
- refactor: output-mappen legen vóór herrun (schone re-run bij andere preset) + preset direct persisteren in project.json + versiebeheer (npm run version, tag, badge in UI) + preset-badge in viewport

### Docs
- docs: Dependencies-sectie in README (externe tools + npm + cargo, incl. pins)
- docs: README naar Engels + bijgewerkte features/presets/test-info
- docs: AGENTS.md — tests alleen draaien bij code-wijzigingen, devlog-log als beschikbaar
- docs: AGENTS.md — elke feature een test, voor commit/push volledige test-suite groen

### Release
- feat: versiebeheer — versiescript + versie in sidebar

### Other
- 👮 updated agent.md
- 📖 docs: in-app Help via ⌘? (HelpModal + ❓ knop) met leesbare secties + README-vermelding
- 🎨 feat: thema-systeem (dark/light) met dropdown in Instellingen, localStorage + inline vars (geen flash)
- 🌐 i18n: alle zichtbare UI-teksten naar Engels (frontend + backend log/foutmeldingen) + ✨ fullscreen viewer (⛶ knop + F, Esc sluit)
- 🎨 feat: logo met tekst (transparante achtergrond, 102px) linksboven + instellingenknop rechtsonder in viewport
- 🎨 feat: V-Splat logo als app-icons (tauri icon) + logo in sidebar header ([logo]Splat, verticaal gecentreerd)

## v0.2.1

### Features
- feat: ⋮ project-menu (Rename inline / Duplicate / Delete) — v0.2.0

## v0.3.0

### Fixes
- fix: ⋮-knop zonder achtergrond/outline (alleen hover) — v0.2.1
