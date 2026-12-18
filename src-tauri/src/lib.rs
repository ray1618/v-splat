mod binary_resolver;
mod commands;
mod pipeline;
mod projects;
mod sharpness;

use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            // Log app data dir for debugging
            if let Some(data_dir) = app.path().app_data_dir().ok() {
                println!("Rayscape app data dir: {}", data_dir.display());
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_tool_status,
            commands::list_projects,
            commands::create_project,
            commands::delete_project,
            commands::open_project,
            commands::run_pipeline_phase,
            commands::cancel_pipeline,
            commands::load_splat_file,
            commands::export_splat,
            commands::get_settings,
            commands::save_settings,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Rayscape");
}
