//! Tauri commands voor de frontend.

use crate::binary_resolver::{BinaryResolver, ToolInfo};
use crate::pipeline::{self, PipelineJob};
use crate::projects::{CameraState, Orientation, PhaseState, Preset, Project, ProjectStore};
use serde::{Deserialize, Serialize};
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter, State};

pub struct AppState {
    pub store: Mutex<ProjectStore>,
    pub resolver: Mutex<BinaryResolver>,
    pub active_job: Mutex<Option<Arc<PipelineJob>>>,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct Settings {
    pub projects_dir: String,
    pub tool_overrides: std::collections::HashMap<String, String>,
}

#[tauri::command]
pub fn get_tool_status(state: State<AppState>) -> Vec<ToolInfo> {
    let resolver = state.resolver.lock().unwrap();
    resolver.tool_status()
}

#[tauri::command]
pub fn list_projects(state: State<AppState>) -> Result<Vec<Project>, String> {
    let store = state.store.lock().unwrap();
    store.list().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn create_project(
    state: State<AppState>,
    name: String,
    source_video: Option<String>,
    preset: Preset,
) -> Result<Project, String> {
    if name.trim().is_empty() {
        return Err("Project name must not be empty".to_string());
    }
    let project = {
        let store = state.store.lock().unwrap();
        store
            .create(&name, source_video, preset)
            .map_err(|e| format!("Could not create project in {}: {}", store.root.display(), e))?
    };

    // Thumbnail uit de bronvideo genereren op een aparte thread — mag het aanmaken nooit blokkehren.
    if let Some(video) = &project.source_video {
        let resolver = state.resolver.lock().unwrap().clone_resolver();
        let video = video.clone();
        let dest = std::path::Path::new(&project.dir).join("thumbnail.jpg");
        std::thread::spawn(move || {
            if let Err(e) =
                pipeline::ffmpeg::generate_thumbnail(&resolver, std::path::Path::new(&video), &dest)
            {
                eprintln!("[v-splat] thumbnail generatie faalde voor {}: {}", video, e);
            }
        });
    }

    Ok(project)
}

#[tauri::command]
pub fn delete_project(state: State<AppState>, id: String) -> Result<(), String> {
    let store = state.store.lock().unwrap();
    store.delete(&id).map_err(|e| e.to_string())
}

/// Hernoem een project.
#[tauri::command]
pub fn rename_project(
    state: State<AppState>,
    project_id: String,
    name: String,
) -> Result<Project, String> {
    let name = name.trim().to_string();
    if name.is_empty() {
        return Err("Project name must not be empty".to_string());
    }
    let store = state.store.lock().unwrap();
    store.rename(&project_id, &name).map_err(|e| e.to_string())
}

/// Dupliceer een project (hele map kopiëren, nieuw id, naam + " (copy)").
#[tauri::command]
pub fn duplicate_project(
    state: State<AppState>,
    project_id: String,
) -> Result<Project, String> {
    let store = state.store.lock().unwrap();
    store.duplicate(&project_id).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn open_project(state: State<AppState>, id: String) -> Result<Project, String> {
    let store = state.store.lock().unwrap();
    store.load(&id).map_err(|e| e.to_string())
}

/// Sla de camera-startpositie (en evt. oriëntatie/preset) van een project op in project.json.
#[tauri::command]
pub fn save_view(
    state: State<AppState>,
    project_id: String,
    camera: Option<CameraState>,
    orientation: Option<Orientation>,
    preset: Option<Preset>,
) -> Result<Project, String> {
    let store = state.store.lock().unwrap();
    let mut project = store.load(&project_id).map_err(|e| e.to_string())?;
    if camera.is_some() {
        project.camera = camera;
    }
    if let Some(o) = orientation {
        project.orientation = o;
    }
    if let Some(p) = preset {
        project.preset = p;
    }
    store.save(&project).map_err(|e| e.to_string())?;
    Ok(project)
}

/// Start een pipeline-fase voor een project. Streamt logs via "pipeline-log" events.
/// `async` → Tauri draait dit op een aparte thread (spawn_blocking), dus de UI blijft reageren.
#[tauri::command(async)]
pub fn run_pipeline_phase(
    app: AppHandle,
    state: State<AppState>,
    project_id: String,
    phase: String,
) -> Result<(), String> {
    run_pipeline_phase_impl(&app, &state, project_id, phase)
}

/// Testbare impl (zonder Tauri State wrapper) — ook bruikbaar in tests met mock_app.
pub fn run_pipeline_phase_impl<R: tauri::Runtime>(
    app: &AppHandle<R>,
    state: &AppState,
    project_id: String,
    phase: String,
) -> Result<(), String> {
    eprintln!("[v-splat] run_pipeline_phase start: project={} phase={}", project_id, phase);
    // Laad project
    let mut project = {
        let store = state.store.lock().unwrap();
        store.load(&project_id).map_err(|e| {
            eprintln!("[v-splat] project load faalde: {}", e);
            e.to_string()
        })?
    };

    // Maak job aan en registreer
    let job = PipelineJob::new();
    {
        let mut active = state.active_job.lock().unwrap();
        if active.is_some() {
            return Err("a pipeline job is already running".to_string());
        }
        *active = Some(job.clone());
    }

    pipeline::phase_started(&mut project, &phase);
    let result = run_phase(app, state, &mut project, &phase, &job);
    if let Err(e) = &result {
        eprintln!("[v-splat] pipeline error phase={}: {}", phase, e);
        // Ook als log-event → zichtbaar in het UI-logvenster
        pipeline::emit_log(app, &project_id, &phase, &format!("❌ ERROR: {}", e));
    }

    // Timing afronden + phase status + persist
    pipeline::phase_finished(&mut project, &phase);
    // Bij succesvolle brush: registreer de preset waarmee de splat is gemaakt
    if phase == "brush" && result.is_ok() {
        project.used_preset = Some(project.preset);
    }
    // Na COLMAP: nieuw assenstelsel → oriëntatie automatisch waterpas zetten (horizon)
    if phase == "colmap" && result.is_ok() {
        let model_dir = std::path::Path::new(&project.dir).join("colmap/sparse/0");
        match pipeline::horizon::estimate_horizon(&model_dir) {
            Ok(h) => {
                project.orientation = Orientation { x: h.x as f32, y: h.y as f32, z: h.z as f32 };
                pipeline::emit_log(
                    app,
                    &project_id,
                    &phase,
                    &format!(
                        "🧭 horizon set automatically ({}): orientation ({}, {}, {})",
                        h.method, h.x, h.y, h.z
                    ),
                );
            }
            Err(e) => pipeline::emit_log(app, &project_id, &phase, &format!("⚠ could not determine horizon: {}", e)),
        }
    }
    let state_str = match &result {
        Ok(_) => PhaseState::Done,
        Err(e) if job.is_cancelled() => PhaseState::Todo,
        Err(_) => PhaseState::Failed,
    };
    pipeline::set_phase(&mut project, &phase, state_str);
    {
        let store = state.store.lock().unwrap();
        let _ = store.save(&project);
    }

    // Cleanup job
    {
        let mut active = state.active_job.lock().unwrap();
        *active = None;
    }

    let (event_state, detail) = match &result {
        Ok(msg) => ("done", Some(msg.clone())),
        Err(e) if job.is_cancelled() => ("cancelled", Some(e.to_string())),
        Err(e) => ("failed", Some(e.to_string())),
    };
    pipeline::emit_phase(&app, &project_id, &phase, event_state, detail.clone());
    let _ = app.emit(
        "project-updated",
        serde_json::json!({ "id": project_id, "phase": phase, "state": event_state }),
    );

    result.map(|_| ()).map_err(|e| e.to_string())
}

fn run_phase<R: tauri::Runtime>(
    app: &AppHandle<R>,
    state: &AppState,
    project: &mut Project,
    phase: &str,
    job: &Arc<PipelineJob>,
) -> anyhow::Result<String> {
    pipeline::emit_phase(app, &project.id, phase, "running", None);

    let resolver = state.resolver.lock().unwrap().clone_resolver();
    match phase {
        "frames" => {
            let count = pipeline::run_frames_phase(app, &resolver, project, job)?;
            Ok(format!("{} frames selected", count))
        }
        "colmap" => {
            if project.phase_status.frames != PhaseState::Done {
                return Err(anyhow::anyhow!(
                    "phase 'frames' is not done yet — run it first"
                ));
            }
            let stats = pipeline::run_colmap_phase(app, &resolver, project, job)?;
            Ok(format!(
                "COLMAP done: {} images, {} cameras, {} 3D points",
                stats.images_registered, stats.cameras, stats.points3d
            ))
        }
        "brush" => {
            if project.phase_status.colmap != PhaseState::Done {
                return Err(anyhow::anyhow!(
                    "phase 'colmap' is not done yet — run it first"
                ));
            }
            let stats = pipeline::run_brush_phase(app, &resolver, project, job)?;
            Ok(format!(
                "Brush done: {} steps, {} checkpoint exports{}",
                stats.steps,
                stats.exports,
                stats
                    .final_ply
                    .as_ref()
                    .map(|p| format!(" → {}", p))
                    .unwrap_or_default()
            ))
        }
        other => Err(anyhow::anyhow!("unknown phase: {}", other)),
    }
}

/// Bereken de oriëntatie die de splat waterpas zet (uit de COLMAP camera-poses).
/// Slaat niets op — de frontend zet de sliders en persisteert via save_view.
#[tauri::command]
pub fn estimate_horizon(
    state: State<AppState>,
    project_id: String,
) -> Result<pipeline::horizon::HorizonEstimate, String> {
    let dir = {
        let store = state.store.lock().unwrap();
        store.load(&project_id).map_err(|e| e.to_string())?.dir
    };
    let model_dir = std::path::Path::new(&dir).join("colmap/sparse/0");
    pipeline::horizon::estimate_horizon(&model_dir).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn cancel_pipeline(state: State<AppState>, project_id: String) -> Result<(), String> {
    let active = state.active_job.lock().unwrap();
    if let Some(job) = active.as_ref() {
        job.cancel();
        Ok(())
    } else {
        Err(format!("no active job for project {}", project_id))
    }
}

#[tauri::command]
pub fn load_splat_file(path: String) -> Result<String, String> {
    // Geeft een asset-protocol URL terug voor de frontend
    Ok(format!("asset://localhost/{}", path.replace(' ', "%20")))
}

/// Vind het recentste export-*.ply (of final.ply) in <project>/exports/.
pub fn latest_export(project_dir: &str) -> Option<std::path::PathBuf> {
    let exports = std::path::Path::new(project_dir).join("exports");
    let mut files: Vec<(std::time::SystemTime, std::path::PathBuf)> = std::fs::read_dir(&exports)
        .ok()?
        .filter_map(|e| e.ok())
        .map(|e| e.path())
        .filter(|p| p.extension().map_or(false, |x| x == "ply"))
        .filter_map(|p| {
            let mtime = std::fs::metadata(&p).and_then(|m| m.modified()).ok()?;
            Some((mtime, p))
        })
        .collect();
    files.sort_by(|a, b| a.0.cmp(&b.0));
    files.last().map(|(_, p)| p.clone())
}

/// Kopieer het recentste splat-export naar een gekozen bestemming.
#[tauri::command]
pub fn export_splat(state: State<AppState>, project_id: String, dest: String) -> Result<String, String> {
    let store = state.store.lock().unwrap();
    let project = store.load(&project_id).map_err(|e| e.to_string())?;
    drop(store);

    let src = latest_export(&project.dir)
        .ok_or_else(|| "no export-*.ply found — run the brush phase first".to_string())?;
    std::fs::copy(&src, &dest).map_err(|e| format!("copy failed: {}", e))?;
    Ok(dest)
}

/// Pad van het recentste export-bestand van een project (voor "Toon in Finder"/preview).
#[tauri::command]
pub fn latest_export_path(state: State<AppState>, project_id: String) -> Result<Option<String>, String> {
    let store = state.store.lock().unwrap();
    let project = store.load(&project_id).map_err(|e| e.to_string())?;
    Ok(latest_export(&project.dir).map(|p| p.display().to_string()))
}

/// Gesorteerde lijst met alle geëxtraheerde frame-paden van een project (voor de frame-browser).
#[tauri::command]
pub fn list_frames(state: State<AppState>, project_id: String) -> Result<Vec<String>, String> {
    let store = state.store.lock().unwrap();
    let project = store.load(&project_id).map_err(|e| e.to_string())?;
    let frames_dir = std::path::Path::new(&project.dir).join("frames");
    let mut files: Vec<std::path::PathBuf> = std::fs::read_dir(&frames_dir)
        .map(|rd| {
            rd.filter_map(|e| e.ok())
                .map(|e| e.path())
                .filter(|p| p.extension().map_or(false, |x| x == "jpg"))
                .collect()
        })
        .unwrap_or_default();
    files.sort();
    Ok(files.iter().map(|p| p.display().to_string()).collect())
}

#[tauri::command]
pub fn get_settings(state: State<AppState>) -> Result<Settings, String> {
    let store = state.store.lock().unwrap();
    Ok(Settings {
        projects_dir: store.root.display().to_string(),
        tool_overrides: Default::default(),
    })
}

#[tauri::command]
pub fn save_settings(_state: State<AppState>, _settings: Settings) -> Result<(), String> {
    Ok(())
}

/// Frontend → terminal logging (debug: zien wat de UI ontvangt).
#[tauri::command]
pub fn debug_log(message: String) {
    eprintln!("[v-splat][ui] {}", message);
}

/// Autotest: video-pad uit env var V_SPLAT_AUTOTEST (leeg = uit).
#[tauri::command]
pub fn autotest_video() -> Option<String> {
    std::env::var("V_SPLAT_AUTOTEST").ok().filter(|s| !s.is_empty())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::projects::ProjectStore;

    /// Integration test van de VOLLEDIGE command-body (incl. mock Tauri app):
    /// genereert een testvideo, maakt een project aan en draait fase "frames".
    /// Als dit slaagt, zit het "niets gebeurt"-probleem in de frontend/oude build — niet in de backend.
    #[test]
    fn pipeline_phase_frames_via_impl() {
        let app = tauri::test::mock_app();
        let handle = app.handle().clone();

        let tmp = std::env::temp_dir().join(format!("v-splat-cmd-test-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&tmp).unwrap();

        // 1. Testvideo genereren (2s, klein)
        let video = tmp.join("test.mp4");
        let ffmpeg = std::env::var("PATH").unwrap();
        let status = std::process::Command::new("ffmpeg")
            .args([
                "-y", "-f", "lavfi", "-i", "testsrc2=size=320x180:rate=10:duration=2",
                "-pix_fmt", "yuv420p", "-c:v", "libx264", "-preset", "ultrafast",
            ])
            .arg(&video)
            .status()
            .expect("ffmpeg moet draaien");
        assert!(status.success());
        let _ = ffmpeg;

        // 2. AppState met tmp project root
        let store = ProjectStore::new(tmp.join("projects"));
        let state = AppState {
            store: Mutex::new(store),
            resolver: Mutex::new(BinaryResolver::new()),
            active_job: Mutex::new(None),
        };

        // 3. Project aanmaken met video
        let project = {
            let store = state.store.lock().unwrap();
            store
                .create("test", Some(video.display().to_string()), Preset::Snel)
                .unwrap()
        };

        // 4. Fase "frames" via de echte command-impl
        let result = run_pipeline_phase_impl(&handle, &state, project.id.clone(), "frames".to_string());
        if let Err(e) = &result {
            eprintln!("TEST FAILED met error: {}", e);
        }
        assert!(result.is_ok(), "frames fase faalde: {:?}", result.err());

        // 5. Check: frames dir bevat files, phase status = done in project.json
        let frames_dir = std::path::Path::new(&project.dir).join("frames");
        let n = std::fs::read_dir(&frames_dir).unwrap().count();
        assert!(n > 0, "geen frames aangemaakt");
        eprintln!("✓ {} frames aangemaakt via command-impl", n);

        let reloaded = state.store.lock().unwrap().load(&project.id).unwrap();
        assert_eq!(reloaded.phase_status.frames, PhaseState::Done);

        // 6. Thumbnail fallback: frames-fase kopieert frame_0000.jpg → thumbnail.jpg
        let thumb = std::path::Path::new(&project.dir).join("thumbnail.jpg");
        assert!(thumb.is_file(), "thumbnail.jpg moet bestaan na frames-fase");
        assert!(reloaded.thumbnail.as_deref() == Some("thumbnail.jpg"));

        let _ = std::fs::remove_dir_all(&tmp);
    }
}
