//! Persistence for arr-stack (Sonarr, Radarr, Prowlarr) and Seerr server config.
//!
//! Same shape as `servers.rs` — base URL is non-secret and lives in a plain
//! JSON file under the app's config directory. The API key is secret and
//! never touches this file; it's stored separately via the OS keychain
//! (see `arr_credentials.rs`), same split as Jellyfin's servers.rs/credentials.rs.
//! Seerr isn't technically part of the "arr stack", but it reuses this
//! same base_url+enabled shape and the same keychain-key convention
//! (credentials.rs's arr_* commands are already generic over an
//! `integration` string), so it rides along in this one file rather than
//! duplicating the config plumbing for a third time.
//!
//! The field/JSON-key and keychain `integration` id were renamed from
//! `jellyseerr` to `seerr` as part of the Jellyseerr→Seerr rename, with no
//! migration — anyone with a previously-saved connection needs to re-enter
//! the URL/API key once after this change (a deliberate tradeoff, not an
//! oversight).

use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;
use tauri::{AppHandle, Manager};

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct ArrServerConfig {
    pub base_url: String,
    /// Lets a user keep saved settings around but temporarily disable the
    /// integration (hides the Sonarr nav tab/inline controls) without
    /// losing the base_url/API key.
    #[serde(default)]
    pub enabled: bool,
    /// Seerr only: whether detail pages fetch Rotten Tomatoes/IMDb ratings
    /// through it. `None` (never saved, or a non-Seerr service) means on —
    /// only an explicit `false` disables it. Has to be declared here even
    /// though the frontend owns its meaning, or a save would silently drop it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub show_ratings: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct ArrConfig {
    /// Shared host (scheme + hostname, no port) the Settings UI defaults
    /// each service's URL to. Purely a UI convenience — each service's own
    /// `base_url` below is still the complete URL actually used for
    /// requests, so this field has no effect on sonarr.rs/radarr.rs/etc.
    #[serde(default)]
    pub shared_address: Option<String>,
    #[serde(default)]
    pub sonarr: Option<ArrServerConfig>,
    #[serde(default)]
    pub radarr: Option<ArrServerConfig>,
    #[serde(default)]
    pub seerr: Option<ArrServerConfig>,
    #[serde(default)]
    pub prowlarr: Option<ArrServerConfig>,
}

fn arr_config_file_path(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_config_dir()
        .map_err(|e| format!("could not resolve app config directory: {e}"))?;
    fs::create_dir_all(&dir).map_err(|e| format!("could not create config directory: {e}"))?;
    Ok(dir.join("arr_config.json"))
}

/// Returns the saved arr-stack config, or defaults (nothing configured) if none saved yet.
#[tauri::command(async)]
pub fn get_arr_config(app: AppHandle) -> Result<ArrConfig, String> {
    let path = arr_config_file_path(&app)?;
    if !path.exists() {
        return Ok(ArrConfig::default());
    }
    let contents =
        fs::read_to_string(&path).map_err(|e| format!("could not read arr_config.json: {e}"))?;
    if contents.trim().is_empty() {
        return Ok(ArrConfig::default());
    }
    serde_json::from_str(&contents).map_err(|e| format!("could not parse arr_config.json: {e}"))
}

/// Replaces the saved arr-stack config wholesale.
#[tauri::command(async)]
pub fn save_arr_config(app: AppHandle, config: ArrConfig) -> Result<(), String> {
    // Runs off the main thread (`command(async)`), so two saves can overlap —
    // serialize the file write so they can't interleave into a torn file.
    static WRITE_LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());
    let _guard = WRITE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let path = arr_config_file_path(&app)?;
    let contents = serde_json::to_string_pretty(&config)
        .map_err(|e| format!("could not serialize arr config: {e}"))?;
    fs::write(&path, contents).map_err(|e| format!("could not write arr_config.json: {e}"))
}
