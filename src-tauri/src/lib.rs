pub mod binary_resolver;
pub mod commands;
pub mod pipeline;
pub mod projects;
pub mod sharpness;

use commands::AppState;
use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let store = projects::ProjectStore::new(projects::ProjectStore::default_root());
    let _ = std::fs::create_dir_all(&store.root);

    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .manage(AppState {
            store: std::sync::Mutex::new(store),
            resolver: std::sync::Mutex::new(binary_resolver::BinaryResolver::new()),
            active_job: std::sync::Mutex::new(None),
        })
        .setup(|app| {
            // Log app data dir for debugging
            if let Some(data_dir) = app.path().app_data_dir().ok() {
                println!("V-Splat app data dir: {}", data_dir.display());
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_tool_status,
            commands::list_projects,
            commands::create_project,
            commands::delete_project,
            commands::rename_project,
            commands::duplicate_project,
            commands::open_project,
            commands::save_view,
            commands::estimate_horizon,
            commands::run_pipeline_phase,
            commands::cancel_pipeline,
            commands::load_splat_file,
            commands::export_splat,
            commands::latest_export_path,
            commands::list_frames,
            commands::debug_log,
            commands::autotest_video,
            commands::get_settings,
            commands::save_settings,
        ])
        .run(tauri::generate_context!())
        .expect("error while running V-Splat");
}
