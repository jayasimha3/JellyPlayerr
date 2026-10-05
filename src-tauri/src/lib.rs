mod credentials;
mod servers;
mod settings;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_libmpv::init())
        // Restores the main window's last size/position/maximized state on
        // startup and saves it on resize/move/close — the "window state
        // memory" half of the custom-titlebar work (the titlebar itself is
        // a React component since `decorations: false` removes the native
        // one entirely; see TitleBar.tsx). Default flags cover exactly
        // size+position+maximized+visibility, which is all this app wants
        // (no monitor/fullscreen-specific restore quirks).
        .plugin(tauri_plugin_window_state::Builder::default().build())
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
