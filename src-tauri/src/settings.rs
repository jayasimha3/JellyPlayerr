//! Persistence for app-level playback preferences.
//!
//! Same shape as `servers.rs` (plain JSON file under the app config dir) —
//! this is non-secret, user-chosen preference, not credentials.

use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;
use tauri::{AppHandle, Manager};

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct Settings {
    /// ISO 639-2/B language code (e.g. "eng"), used to auto-pick an audio
    /// track when a title has more than one and the server's own default
    /// doesn't match. `None` means "use the server's default track".
    pub preferred_audio_language: Option<String>,
    /// Same, for subtitles. Ignored entirely if `subtitles_default_off` is set.
    pub preferred_subtitle_language: Option<String>,
    /// If true, playback starts with subtitles off regardless of the
    /// server's default subtitle track or `preferred_subtitle_language`.
    #[serde(default)]
    pub subtitles_default_off: bool,
}

fn settings_file_path(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_config_dir()
        .map_err(|e| format!("could not resolve app config directory: {e}"))?;
    fs::create_dir_all(&dir).map_err(|e| format!("could not create config directory: {e}"))?;
    Ok(dir.join("settings.json"))
}

/// Returns the saved settings, or defaults if none have been saved yet.
#[tauri::command]
pub fn get_settings(app: AppHandle) -> Result<Settings, String> {
    let path = settings_file_path(&app)?;
    if !path.exists() {
        return Ok(Settings::default());
    }
    let contents =
        fs::read_to_string(&path).map_err(|e| format!("could not read settings.json: {e}"))?;
    if contents.trim().is_empty() {
        return Ok(Settings::default());
    }
    serde_json::from_str(&contents).map_err(|e| format!("could not parse settings.json: {e}"))
}

/// Replaces the saved settings wholesale.
#[tauri::command]
pub fn save_settings(app: AppHandle, settings: Settings) -> Result<(), String> {
    let path = settings_file_path(&app)?;
    let contents = serde_json::to_string_pretty(&settings)
        .map_err(|e| format!("could not serialize settings: {e}"))?;
    fs::write(&path, contents).map_err(|e| format!("could not write settings.json: {e}"))
}
