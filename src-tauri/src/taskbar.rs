//! Windows taskbar feedback: the native progress strip under the app's
//! taskbar icon (playback position), set through Tauri's `WebviewWindow`
//! API (`ITaskbarList3`, wired up by Tauri/WRY), so it needs no
//! special-casing for this app's undecorated main window
//! (`decorations: false`, custom titlebar — see fullscreen_fix.rs).

use tauri::window::ProgressBarState;
use tauri::{AppHandle, Manager};

fn main_window(app: &AppHandle) -> Result<tauri::WebviewWindow, String> {
    app.get_webview_window("main")
        .ok_or_else(|| "main window not found".to_string())
}

/// Updates the native taskbar progress strip to the given 0-100 position.
/// Called from PlayerScreen's time-pos observer while a video is playing.
#[tauri::command]
pub fn set_playback_progress(app: AppHandle, progress: u64) -> Result<(), String> {
    let window = main_window(&app)?;
    window
        .set_progress_bar(ProgressBarState {
            status: Some(tauri::window::ProgressBarStatus::Normal),
            progress: Some(progress.min(100)),
        })
        .map_err(|e| e.to_string())
}

/// Clears the taskbar progress strip — call on pause, stop, or unmount.
#[tauri::command]
pub fn clear_playback_progress(app: AppHandle) -> Result<(), String> {
    let window = main_window(&app)?;
    window
        .set_progress_bar(ProgressBarState {
            status: Some(tauri::window::ProgressBarStatus::None),
            progress: None,
        })
        .map_err(|e| e.to_string())
}
