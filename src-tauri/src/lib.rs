mod credentials;
mod servers;
mod settings;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_libmpv::init())
        .invoke_handler(tauri::generate_handler![
            servers::list_servers,
            servers::save_server,
            servers::rename_server,
            servers::delete_server,
            credentials::save_token,
            credentials::get_token,
            credentials::delete_token,
            settings::get_settings,
            settings::save_settings,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
