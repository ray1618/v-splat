//! Tauri commands voor de frontend.

use crate::binary_resolver::{BinaryResolver, ToolInfo};
use crate::projects::{Preset, Project, ProjectStore};
use serde::{Deserialize, Serialize};
use std::sync::Mutex;
use tauri::State;

pub struct AppState {
    pub store: Mutex<ProjectStore>,
    pub resolver: Mutex<BinaryResolver>,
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

#[tauri::command]
pub fn run_pipeline_phase(
    _state: State<AppState>,
    _project_id: String,
    _phase: String,
) -> Result<(), String> {
    // TODO stap 3: pipeline orchestratie
    Err("Pipeline nog niet geïmplementeerd (stap 3)".to_string())
}

#[tauri::command]
pub fn cancel_pipeline(_state: State<AppState>, _project_id: String) -> Result<(), String> {
    Ok(())
}

#[tauri::command]
pub fn load_splat_file(_path: String) -> Result<String, String> {
    // TODO: asset protocol URL teruggeven
    Ok(_path)
}

#[tauri::command]
pub fn export_splat(_project_id: String, _dest: String) -> Result<(), String> {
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
