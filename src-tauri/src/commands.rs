//! Tauri commands voor de frontend.

use crate::binary_resolver::{BinaryResolver, ToolInfo};
use crate::pipeline::{self, PipelineJob};
use crate::projects::{PhaseState, Preset, Project, ProjectStore};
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
    let store = state.store.lock().unwrap();
    store.create(&name, source_video, preset).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn delete_project(state: State<AppState>, id: String) -> Result<(), String> {
    let store = state.store.lock().unwrap();
    store.delete(&id).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn open_project(state: State<AppState>, id: String) -> Result<Project, String> {
    let store = state.store.lock().unwrap();
    store.load(&id).map_err(|e| e.to_string())
}

/// Start een pipeline-fase voor een project. Streamt logs via "pipeline-log" events.
#[tauri::command]
pub fn run_pipeline_phase(
    app: AppHandle,
    state: State<AppState>,
    project_id: String,
    phase: String,
) -> Result<(), String> {
    // Laad project
    let mut project = {
        let store = state.store.lock().unwrap();
        store.load(&project_id).map_err(|e| e.to_string())?
    };

    // Maak job aan en registreer
    let job = PipelineJob::new();
    {
        let mut active = state.active_job.lock().unwrap();
        if active.is_some() {
            return Err("er draait al een pipeline-job".to_string());
        }
        *active = Some(job.clone());
    }

    let result = run_phase(&app, &state, &mut project, &phase, &job);

    // Update phase status + persist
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

fn run_phase(
    app: &AppHandle,
    state: &State<AppState>,
    project: &mut Project,
    phase: &str,
    job: &Arc<PipelineJob>,
) -> anyhow::Result<String> {
    pipeline::emit_phase(app, &project.id, phase, "running", None);

    let resolver = state.resolver.lock().unwrap().clone_resolver();
    match phase {
        "frames" => {
            let count = pipeline::run_frames_phase(app, &resolver, project, job)?;
            Ok(format!("{} frames geselecteerd", count))
        }
        "colmap" => {
            if project.phase_status.frames != PhaseState::Done {
                return Err(anyhow::anyhow!(
                    "fase 'frames' is nog niet voltooid — draai die eerst"
                ));
            }
            let stats = pipeline::run_colmap_phase(app, &resolver, project, job)?;
            Ok(format!(
                "COLMAP klaar: {} images, {} cameras, {} 3D points",
                stats.images_registered, stats.cameras, stats.points3d
            ))
        }
        "brush" => Err(anyhow::anyhow!("Brush fase nog niet geïmplementeerd (fase 3 van stap 3)")),
        other => Err(anyhow::anyhow!("onbekende fase: {}", other)),
    }
}

#[tauri::command]
pub fn cancel_pipeline(state: State<AppState>, project_id: String) -> Result<(), String> {
    let active = state.active_job.lock().unwrap();
    if let Some(job) = active.as_ref() {
        job.cancel();
        Ok(())
    } else {
        Err(format!("geen actieve job voor project {}", project_id))
    }
}

#[tauri::command]
pub fn load_splat_file(path: String) -> Result<String, String> {
    // Geeft een asset-protocol URL terug voor de frontend
    Ok(format!("asset://localhost/{}", path.replace(' ', "%20")))
}

#[tauri::command]
pub fn export_splat(project_id: String, dest: String) -> Result<(), String> {
    let store = {
        // even locken om project dir op te halen
        // (State niet nodig hier; we gebruiken een korte lock via state in echte versie)
        dest
    };
    let _ = (project_id, store);
    Ok(())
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
