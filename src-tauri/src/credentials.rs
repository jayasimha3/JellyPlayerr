//! Secure storage for Jellyfin auth tokens, backed by the OS keychain
//! (Windows Credential Manager / macOS Keychain / Linux Secret Service)
//! via the `keyring` crate. Tokens never touch disk in plain text.

use keyring::Entry;
use serde::{Deserialize, Serialize};

const SERVICE: &str = "com.ankit.jellyplayerr";

#[derive(Debug, Serialize, Deserialize)]
pub struct StoredCredential {
    pub user_id: String,
    pub access_token: String,
}

fn entry_for(server_id: &str) -> Result<Entry, String> {
    Entry::new(SERVICE, server_id).map_err(|e| format!("could not access OS keychain: {e}"))
}

/// Saves the access token + user id for a server, keyed by the server's id.
#[tauri::command(async)]
pub fn save_token(server_id: String, user_id: String, access_token: String) -> Result<(), String> {
    let entry = entry_for(&server_id)?;
    let payload = serde_json::to_string(&StoredCredential {
        user_id,
        access_token,
    })
    .map_err(|e| format!("could not serialize credential: {e}"))?;
    entry
        .set_password(&payload)
        .map_err(|e| format!("could not save token to keychain: {e}"))
}

/// Retrieves the saved access token + user id for a server, if any.
#[tauri::command(async)]
pub fn get_token(server_id: String) -> Result<Option<StoredCredential>, String> {
    let entry = entry_for(&server_id)?;
    match entry.get_password() {
        Ok(payload) => {
            let cred: StoredCredential = serde_json::from_str(&payload)
                .map_err(|e| format!("could not parse stored credential: {e}"))?;
            Ok(Some(cred))
        }
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(format!("could not read token from keychain: {e}")),
    }
}

/// Deletes the saved token for a server, if any.
#[tauri::command(async)]
pub fn delete_token(server_id: String) -> Result<(), String> {
    delete_token_internal(&server_id)
}

/// Non-command helper so `servers::delete_server` can clean up credentials too.
pub fn delete_token_internal(server_id: &str) -> Result<(), String> {
    let entry = entry_for(server_id)?;
    match entry.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(format!("could not delete token from keychain: {e}")),
    }
}

// --- Arr-stack (Sonarr, Radarr) API keys ---
//
// Same OS-keychain storage as Jellyfin tokens above, just keyed by a fixed
// per-integration name instead of a server id — there's only ever one
// configured Sonarr/Radarr instance each (see arr_config.rs for their
// non-secret base_urls). Shared by both integrations: callers pass
// "sonarr" or "radarr" as `integration`.

fn arr_entry_for(integration: &str) -> Result<Entry, String> {
    Entry::new(SERVICE, &format!("arr-{integration}"))
        .map_err(|e| format!("could not access OS keychain: {e}"))
}

/// Saves the API key for an arr-stack integration (e.g. "sonarr").
#[tauri::command(async)]
pub fn save_arr_api_key(integration: String, api_key: String) -> Result<(), String> {
    let entry = arr_entry_for(&integration)?;
    entry
        .set_password(&api_key)
        .map_err(|e| format!("could not save API key to keychain: {e}"))
}

/// Retrieves the saved API key for an arr-stack integration, if any.
#[tauri::command(async)]
pub fn get_arr_api_key(integration: String) -> Result<Option<String>, String> {
    let entry = arr_entry_for(&integration)?;
    match entry.get_password() {
        Ok(key) => Ok(Some(key)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(format!("could not read API key from keychain: {e}")),
    }
}

/// Non-command read of an integration's key, for Rust modules (anilist.rs)
/// that attach the secret themselves so it never has to pass through the
/// renderer on every request.
pub fn get_arr_api_key_internal(integration: &str) -> Result<Option<String>, String> {
    get_arr_api_key(integration.to_string())
}

/// Deletes the saved API key for an arr-stack integration, if any.
#[tauri::command(async)]
pub fn delete_arr_api_key(integration: String) -> Result<(), String> {
    let entry = arr_entry_for(&integration)?;
    match entry.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(format!("could not delete API key from keychain: {e}")),
    }
}
