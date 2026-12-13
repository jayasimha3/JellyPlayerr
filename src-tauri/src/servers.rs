//! Persistence for known Jellyfin servers.
//!
//! The server list (id, name, url) is non-secret and lives in a plain JSON
//! file under the app's config directory. Auth tokens are secret and never
//! touch this file — they're stored separately via the OS keychain, see
//! `credentials.rs`.

use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;
use std::sync::Mutex;
use tauri::{AppHandle, Manager};

/// These commands run off the main thread (`command(async)`), so two can
/// overlap — held across each load→modify→save so one can't overwrite the
/// other's change with a stale copy of the list.
static WRITE_LOCK: Mutex<()> = Mutex::new(());

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Server {
    pub id: String,
    pub name: String,
    pub url: String,
}

#[derive(Debug, Serialize, Deserialize, Default)]
struct ServerList {
    servers: Vec<Server>,
}

fn servers_file_path(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_config_dir()
        .map_err(|e| format!("could not resolve app config directory: {e}"))?;
    fs::create_dir_all(&dir).map_err(|e| format!("could not create config directory: {e}"))?;
    Ok(dir.join("servers.json"))
}

fn load(app: &AppHandle) -> Result<ServerList, String> {
    let path = servers_file_path(app)?;
    if !path.exists() {
        return Ok(ServerList::default());
    }
    let contents =
        fs::read_to_string(&path).map_err(|e| format!("could not read servers.json: {e}"))?;
    if contents.trim().is_empty() {
        return Ok(ServerList::default());
    }
    serde_json::from_str(&contents).map_err(|e| format!("could not parse servers.json: {e}"))
}

fn save(app: &AppHandle, list: &ServerList) -> Result<(), String> {
    let path = servers_file_path(app)?;
    let contents = serde_json::to_string_pretty(list)
        .map_err(|e| format!("could not serialize server list: {e}"))?;
    fs::write(&path, contents).map_err(|e| format!("could not write servers.json: {e}"))
}

/// Returns all saved servers.
#[tauri::command(async)]
pub fn list_servers(app: AppHandle) -> Result<Vec<Server>, String> {
    Ok(load(&app)?.servers)
}

/// Adds a new server (or updates it, matched by id) and returns the full updated list.
#[tauri::command(async)]
pub fn save_server(app: AppHandle, name: String, url: String) -> Result<Server, String> {
    let _guard = WRITE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let mut list = load(&app)?;
    let url = url.trim_end_matches('/').to_string();

    // If a server with this exact URL already exists, update its name instead of duplicating.
    if let Some(existing) = list.servers.iter_mut().find(|s| s.url == url) {
        existing.name = name;
        let updated = existing.clone();
        save(&app, &list)?;
        return Ok(updated);
    }

    let server = Server {
        id: uuid::Uuid::new_v4().to_string(),
        name,
        url,
    };
    list.servers.push(server.clone());
    save(&app, &list)?;
    Ok(server)
}

/// Renames a saved server.
#[tauri::command(async)]
pub fn rename_server(app: AppHandle, id: String, name: String) -> Result<(), String> {
    let _guard = WRITE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let mut list = load(&app)?;
    let server = list
        .servers
        .iter_mut()
        .find(|s| s.id == id)
        .ok_or_else(|| "server not found".to_string())?;
    server.name = name;
    save(&app, &list)
}

/// Removes a saved server and its stored credential, if any.
#[tauri::command(async)]
pub fn delete_server(app: AppHandle, id: String) -> Result<(), String> {
    let _guard = WRITE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let mut list = load(&app)?;
    list.servers.retain(|s| s.id != id);
    save(&app, &list)?;

    // Best-effort: also clear any stored token for this server. Not finding one is fine.
    let _ = crate::credentials::delete_token_internal(&id);
    Ok(())
}
