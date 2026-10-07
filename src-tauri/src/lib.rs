mod arr_config;
mod credentials;
mod radarr;
mod seerr;
mod servers;
mod settings;
mod sonarr;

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
            arr_config::get_arr_config,
            arr_config::save_arr_config,
            credentials::save_arr_api_key,
            credentials::get_arr_api_key,
            credentials::delete_arr_api_key,
            sonarr::sonarr_test_connection,
            sonarr::sonarr_get_series,
            sonarr::sonarr_get_series_detail,
            sonarr::sonarr_update_series,
            sonarr::sonarr_delete_series,
            sonarr::sonarr_get_episodes,
            sonarr::sonarr_get_episode_files,
            sonarr::sonarr_update_episode_monitored,
            sonarr::sonarr_command_series_search,
            sonarr::sonarr_command_season_search,
            sonarr::sonarr_command_episode_search,
            sonarr::sonarr_get_releases_for_episode,
            sonarr::sonarr_grab_release,
            sonarr::sonarr_get_queue,
            sonarr::sonarr_remove_queue_item,
            sonarr::sonarr_get_history,
            sonarr::sonarr_get_calendar,
            sonarr::sonarr_get_quality_profiles,
            sonarr::sonarr_get_root_folders,
            sonarr::sonarr_get_tags,
            sonarr::sonarr_create_tag,
            radarr::radarr_test_connection,
            radarr::radarr_get_movies,
            radarr::radarr_get_movie_detail,
            radarr::radarr_update_movie,
            radarr::radarr_delete_movie,
            radarr::radarr_command_movie_search,
            radarr::radarr_get_releases_for_movie,
            radarr::radarr_grab_release,
            radarr::radarr_get_queue,
            radarr::radarr_remove_queue_item,
            radarr::radarr_get_history,
            radarr::radarr_get_calendar,
            radarr::radarr_get_quality_profiles,
            radarr::radarr_get_root_folders,
            radarr::radarr_get_tags,
            radarr::radarr_create_tag,
            seerr::seerr_test_connection,
            seerr::seerr_search,
            seerr::seerr_get_movie_details,
            seerr::seerr_get_tv_details,
            seerr::seerr_get_tv_season_details,
            seerr::seerr_get_radarr_services,
            seerr::seerr_get_sonarr_services,
            seerr::seerr_get_radarr_service_detail,
            seerr::seerr_get_sonarr_service_detail,
            seerr::seerr_request_movie,
            seerr::seerr_request_tv,
            seerr::seerr_get_requests,
            seerr::seerr_get_request_count,
            seerr::seerr_approve_request,
            seerr::seerr_decline_request,
            seerr::seerr_retry_request,
            seerr::seerr_delete_request,
            seerr::seerr_delete_media,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
