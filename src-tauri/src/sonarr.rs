//! Sonarr API v3 client, exposed as Tauri commands.
//!
//! Lives in Rust (not a renderer-side `fetch`) for two reasons: Sonarr's
//! default install doesn't send CORS headers, so a webview-side fetch would
//! just be blocked; and the API key is a secret that shouldn't sit in
//! renderer JS memory/devtools any more than the Jellyfin access token
//! does (see credentials.rs, same keychain storage tier).
//!
//! Connection config (base_url + api_key) is passed into every command from
//! the frontend rather than cached here — the frontend already holds both
//! (base_url from arr_config.rs, api_key from the keychain via
//! credentials.rs) to drive the Settings screen's test-connection flow, and
//! threading them through avoids a second source of truth for "is Sonarr
//! configured" on the Rust side.

use serde::{Deserialize, Serialize};
use serde_json::Value;

const USER_AGENT: &str = "JellyPlayerr";

/// Mirrors the Jellyfin-side ServerUnreachableError/InvalidCredentialsError
/// split (see src/lib/jellyfin.ts) so the frontend can show the right
/// message instead of one generic error for every failure.
#[derive(Debug, Serialize, Deserialize)]
#[serde(tag = "kind", content = "message")]
pub enum SonarrApiError {
    /// Network failure, timeout, or a response that doesn't look like Sonarr.
    Unreachable(String),
    /// 401/403 — reachable, but the API key is missing/wrong.
    Unauthorized(String),
    /// 404 on a resource lookup (e.g. a series id that no longer exists).
    NotFound(String),
    Other(String),
}

impl std::fmt::Display for SonarrApiError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            SonarrApiError::Unreachable(m)
            | SonarrApiError::Unauthorized(m)
            | SonarrApiError::NotFound(m)
            | SonarrApiError::Other(m) => write!(f, "{m}"),
        }
    }
}

// Tauri commands must return a `serde::Serialize` error (or String); we
// serialize SonarrApiError as a {kind, message} object so the frontend can
// branch on `kind` the same way it branches on the Jellyfin error classes.
impl From<SonarrApiError> for String {
    fn from(e: SonarrApiError) -> String {
        serde_json::to_string(&e).unwrap_or_else(|_| e.to_string())
    }
}

fn client() -> Result<reqwest::Client, SonarrApiError> {
    client_with_timeout(std::time::Duration::from_secs(15))
}

/// Interactive search (`GET /release`) has Sonarr query every configured
/// indexer live and wait on all of them, which routinely takes well past
/// the plain 15s timeout above — that's a local DB read vs. a multi-indexer
/// network fan-out, so it gets its own much longer budget instead of
/// sharing the default (which surfaced as a misleading "Could not reach
/// Sonarr" even though the connection itself was fine).
fn search_client() -> Result<reqwest::Client, SonarrApiError> {
    client_with_timeout(std::time::Duration::from_secs(120))
}

fn client_with_timeout(timeout: std::time::Duration) -> Result<reqwest::Client, SonarrApiError> {
    reqwest::Client::builder()
        .user_agent(USER_AGENT)
        .timeout(timeout)
        .build()
        .map_err(|e| SonarrApiError::Other(format!("could not build HTTP client: {e}")))
}

fn normalize_base_url(base_url: &str) -> String {
    base_url.trim().trim_end_matches('/').to_string()
}

/// Shared request helper: builds `{base}/api/v3{path}`, attaches the API
/// key header, and maps transport/status failures onto SonarrApiError.
/// `http_client` is a factory rather than a shared/cached instance so each
/// call can pick its own timeout (see `client` vs. `search_client`).
async fn request(
    http_client: fn() -> Result<reqwest::Client, SonarrApiError>,
    method: reqwest::Method,
    base_url: &str,
    api_key: &str,
    path: &str,
    query: &[(&str, String)],
    body: Option<Value>,
) -> Result<Value, SonarrApiError> {
    let url = format!("{}/api/v3{}", normalize_base_url(base_url), path);
    let client = http_client()?;
    let mut req = client
        .request(method, &url)
        .header("X-Api-Key", api_key)
        .query(query);
    if let Some(b) = &body {
        req = req.json(b);
    }

    let response = req.send().await.map_err(|e| {
        if e.is_timeout() || e.is_connect() {
            SonarrApiError::Unreachable(
                "Could not reach Sonarr. Check the URL and your network connection.".into(),
            )
        } else {
            SonarrApiError::Unreachable(format!("Request to Sonarr failed: {e}"))
        }
    })?;

    let status = response.status();
    if status == reqwest::StatusCode::UNAUTHORIZED || status == reqwest::StatusCode::FORBIDDEN {
        return Err(SonarrApiError::Unauthorized(
            "Sonarr rejected the API key.".into(),
        ));
    }
    if status == reqwest::StatusCode::NOT_FOUND {
        return Err(SonarrApiError::NotFound("Not found in Sonarr.".into()));
    }
    if !status.is_success() {
        let text = response.text().await.unwrap_or_default();
        return Err(SonarrApiError::Other(format!(
            "Sonarr returned {status}: {text}"
        )));
    }

    // Some endpoints (e.g. DELETE, episode monitor PUT) return no body.
    let text = response.text().await.unwrap_or_default();
    if text.trim().is_empty() {
        return Ok(Value::Null);
    }
    serde_json::from_str(&text).map_err(|e| {
        SonarrApiError::Unreachable(format!(
            "That URL did not respond like a Sonarr server (bad JSON: {e})"
        ))
    })
}

async fn get(base_url: &str, api_key: &str, path: &str, query: &[(&str, String)]) -> Result<Value, SonarrApiError> {
    request(client, reqwest::Method::GET, base_url, api_key, path, query, None).await
}

async fn post(base_url: &str, api_key: &str, path: &str, body: Value) -> Result<Value, SonarrApiError> {
    request(client, reqwest::Method::POST, base_url, api_key, path, &[], Some(body)).await
}

async fn put(base_url: &str, api_key: &str, path: &str, body: Value) -> Result<Value, SonarrApiError> {
    request(client, reqwest::Method::PUT, base_url, api_key, path, &[], Some(body)).await
}

async fn delete(base_url: &str, api_key: &str, path: &str, query: &[(&str, String)]) -> Result<Value, SonarrApiError> {
    request(client, reqwest::Method::DELETE, base_url, api_key, path, query, None).await
}

/// Same as `get`, but with `search_client`'s much longer timeout — for the
/// handful of endpoints that fan out to live indexers (see `search_client`).
/// Automatic search (`/command` with SeriesSearch/SeasonSearch/EpisodeSearch)
/// doesn't need this: Sonarr queues those as a background job and returns
/// immediately, unlike `/release`, which blocks on every indexer itself.
async fn get_long(base_url: &str, api_key: &str, path: &str, query: &[(&str, String)]) -> Result<Value, SonarrApiError> {
    request(search_client, reqwest::Method::GET, base_url, api_key, path, query, None).await
}

// --- System / connectivity ---

#[derive(Debug, Serialize, Deserialize)]
pub struct SonarrSystemStatus {
    pub version: String,
    #[serde(rename = "appData")]
    pub app_data: Option<String>,
}

#[tauri::command]
pub async fn sonarr_test_connection(
    base_url: String,
    api_key: String,
) -> Result<SonarrSystemStatus, SonarrApiError> {
    let value = get(&base_url, &api_key, "/system/status", &[]).await?;
    let version = value
        .get("version")
        .and_then(Value::as_str)
        .unwrap_or("unknown")
        .to_string();
    let app_data = value
        .get("appData")
        .and_then(Value::as_str)
        .map(str::to_string);
    Ok(SonarrSystemStatus { version, app_data })
}

/// `GET /health` — Sonarr's own self-diagnostics (indexer/download-client
/// failures, update available, root folder missing, etc.), the same list
/// shown as the bell icon in Sonarr's own web UI. Powers the app's
/// Notification Center.
#[tauri::command]
pub async fn sonarr_get_health(base_url: String, api_key: String) -> Result<Value, SonarrApiError> {
    get(&base_url, &api_key, "/health", &[]).await
}

// --- Series ---

#[tauri::command]
pub async fn sonarr_get_series(base_url: String, api_key: String) -> Result<Value, SonarrApiError> {
    get(&base_url, &api_key, "/series", &[]).await
}

#[tauri::command]
pub async fn sonarr_get_series_detail(
    base_url: String,
    api_key: String,
    series_id: i64,
) -> Result<Value, SonarrApiError> {
    get(&base_url, &api_key, &format!("/series/{series_id}"), &[]).await
}

/// Full series object round-trips through the frontend (fetched via
/// sonarr_get_series_detail, mutated there, sent back here) rather than a
/// narrow "set monitored" command — Sonarr's PUT /series expects the whole
/// resource, and sending a partial object risks clobbering fields (quality
/// profile, tags, etc.) the frontend never touched.
#[tauri::command]
pub async fn sonarr_update_series(
    base_url: String,
    api_key: String,
    series: Value,
) -> Result<Value, SonarrApiError> {
    let id = series
        .get("id")
        .and_then(Value::as_i64)
        .ok_or_else(|| SonarrApiError::Other("series object is missing an id".into()))?;
    put(&base_url, &api_key, &format!("/series/{id}"), series).await
}

#[tauri::command]
pub async fn sonarr_delete_series(
    base_url: String,
    api_key: String,
    series_id: i64,
    delete_files: bool,
) -> Result<(), SonarrApiError> {
    delete(
        &base_url,
        &api_key,
        &format!("/series/{series_id}"),
        &[("deleteFiles", delete_files.to_string())],
    )
    .await?;
    Ok(())
}

// --- Episodes ---

#[tauri::command]
pub async fn sonarr_get_episodes(
    base_url: String,
    api_key: String,
    series_id: i64,
) -> Result<Value, SonarrApiError> {
    get(
        &base_url,
        &api_key,
        "/episode",
        &[("seriesId", series_id.to_string())],
    )
    .await
}

#[tauri::command]
pub async fn sonarr_get_episode_files(
    base_url: String,
    api_key: String,
    series_id: i64,
) -> Result<Value, SonarrApiError> {
    get(
        &base_url,
        &api_key,
        "/episodefile",
        &[("seriesId", series_id.to_string())],
    )
    .await
}

#[tauri::command]
pub async fn sonarr_update_episode_monitored(
    base_url: String,
    api_key: String,
    episode_ids: Vec<i64>,
    monitored: bool,
) -> Result<(), SonarrApiError> {
    put(
        &base_url,
        &api_key,
        "/episode/monitor",
        serde_json::json!({ "episodeIds": episode_ids, "monitored": monitored }),
    )
    .await?;
    Ok(())
}

// --- Commands (automatic search) ---

#[tauri::command]
pub async fn sonarr_command_series_search(
    base_url: String,
    api_key: String,
    series_id: i64,
) -> Result<Value, SonarrApiError> {
    post(
        &base_url,
        &api_key,
        "/command",
        serde_json::json!({ "name": "SeriesSearch", "seriesId": series_id }),
    )
    .await
}

#[tauri::command]
pub async fn sonarr_command_season_search(
    base_url: String,
    api_key: String,
    series_id: i64,
    season_number: i64,
) -> Result<Value, SonarrApiError> {
    post(
        &base_url,
        &api_key,
        "/command",
        serde_json::json!({
            "name": "SeasonSearch",
            "seriesId": series_id,
            "seasonNumber": season_number
        }),
    )
    .await
}

#[tauri::command]
pub async fn sonarr_command_episode_search(
    base_url: String,
    api_key: String,
    episode_ids: Vec<i64>,
) -> Result<Value, SonarrApiError> {
    post(
        &base_url,
        &api_key,
        "/command",
        serde_json::json!({ "name": "EpisodeSearch", "episodeIds": episode_ids }),
    )
    .await
}

// --- Interactive search (manual release grab) ---

#[tauri::command]
pub async fn sonarr_get_releases_for_episode(
    base_url: String,
    api_key: String,
    episode_id: i64,
) -> Result<Value, SonarrApiError> {
    get_long(
        &base_url,
        &api_key,
        "/release",
        &[("episodeId", episode_id.to_string())],
    )
    .await
}

#[tauri::command]
pub async fn sonarr_grab_release(
    base_url: String,
    api_key: String,
    release: Value,
) -> Result<Value, SonarrApiError> {
    post(&base_url, &api_key, "/release", release).await
}

// --- Manual import ---

/// `GET /manualimport?downloadId=` — the files Sonarr found inside a given
/// queue item's download folder, each with its already-detected
/// series/episode/quality guess. `filterExistingFiles=false` because a
/// queue item being manually imported is by definition not imported yet,
/// but Sonarr's own default would otherwise hide files it thinks are
/// already-imported duplicates.
#[tauri::command]
pub async fn sonarr_get_manual_import_items(
    base_url: String,
    api_key: String,
    download_id: String,
) -> Result<Value, SonarrApiError> {
    get(
        &base_url,
        &api_key,
        "/manualimport",
        &[
            ("downloadId", download_id),
            ("filterExistingFiles", "false".to_string()),
        ],
    )
    .await
}

/// Commits a manual import: `files` is the (frontend-filtered) subset of
/// `ManualImportResource` items from `sonarr_get_manual_import_items`, sent
/// back as-is — same round-trip shape as `sonarr_grab_release`. `importMode`
/// is Sonarr's own "move" vs "copy" choice (mirrors the web UI's dialog).
///
/// `POST /command` only *queues* the job and returns immediately with
/// status "queued"/"started" — a 200 here says nothing about whether the
/// import actually succeeded. So this polls `GET /command/{id}` until
/// Sonarr reports a terminal status, same as its own web UI does, and
/// surfaces a failure (status "failed", with Sonarr's `exception` message)
/// as a real error instead of a silent no-op.
#[tauri::command]
pub async fn sonarr_execute_manual_import(
    base_url: String,
    api_key: String,
    files: Vec<Value>,
    import_mode: String,
) -> Result<Value, SonarrApiError> {
    let queued = post(
        &base_url,
        &api_key,
        "/command",
        serde_json::json!({ "name": "ManualImport", "files": files, "importMode": import_mode }),
    )
    .await?;

    let command_id = queued
        .get("id")
        .and_then(Value::as_i64)
        .ok_or_else(|| SonarrApiError::Other("Sonarr didn't return a command id for the import.".into()))?;

    for _ in 0..60 {
        tokio::time::sleep(std::time::Duration::from_millis(500)).await;
        let status = get(&base_url, &api_key, &format!("/command/{command_id}"), &[]).await?;
        match status.get("status").and_then(Value::as_str) {
            Some("completed") => return Ok(status),
            Some("failed") | Some("aborted") | Some("cancelled") => {
                let message = status
                    .get("exception")
                    .and_then(Value::as_str)
                    .or_else(|| status.get("message").and_then(Value::as_str))
                    .unwrap_or("Sonarr could not complete the import.");
                return Err(SonarrApiError::Other(message.to_string()));
            }
            _ => continue,
        }
    }

    Err(SonarrApiError::Other(
        "Import is taking longer than expected — check Sonarr's Activity queue.".into(),
    ))
}

// --- Queue / history (activity) ---

#[tauri::command]
pub async fn sonarr_get_queue(base_url: String, api_key: String) -> Result<Value, SonarrApiError> {
    get(
        &base_url,
        &api_key,
        "/queue",
        &[
            ("pageSize", "50".to_string()),
            ("includeSeries", "true".to_string()),
            ("includeEpisode", "true".to_string()),
        ],
    )
    .await
}

#[tauri::command]
pub async fn sonarr_remove_queue_item(
    base_url: String,
    api_key: String,
    queue_id: i64,
    remove_from_client: bool,
) -> Result<(), SonarrApiError> {
    delete(
        &base_url,
        &api_key,
        &format!("/queue/{queue_id}"),
        &[("removeFromClient", remove_from_client.to_string())],
    )
    .await?;
    Ok(())
}

#[tauri::command]
pub async fn sonarr_get_history(
    base_url: String,
    api_key: String,
    series_id: Option<i64>,
) -> Result<Value, SonarrApiError> {
    let mut query = vec![
        ("pageSize".to_string(), "50".to_string()),
        ("sortKey".to_string(), "date".to_string()),
        ("sortDirection".to_string(), "descending".to_string()),
        ("includeSeries".to_string(), "true".to_string()),
        ("includeEpisode".to_string(), "true".to_string()),
    ];
    if let Some(id) = series_id {
        query.push(("seriesId".to_string(), id.to_string()));
    }
    let query_refs: Vec<(&str, String)> = query.iter().map(|(k, v)| (k.as_str(), v.clone())).collect();
    get(&base_url, &api_key, "/history", &query_refs).await
}

// --- Quality profiles / root folders / tags (Edit Series dropdowns) ---

#[tauri::command]
pub async fn sonarr_get_quality_profiles(base_url: String, api_key: String) -> Result<Value, SonarrApiError> {
    get(&base_url, &api_key, "/qualityprofile", &[]).await
}

#[tauri::command]
pub async fn sonarr_get_root_folders(base_url: String, api_key: String) -> Result<Value, SonarrApiError> {
    get(&base_url, &api_key, "/rootfolder", &[]).await
}

#[tauri::command]
pub async fn sonarr_get_tags(base_url: String, api_key: String) -> Result<Value, SonarrApiError> {
    get(&base_url, &api_key, "/tag", &[]).await
}

/// Edit Series' tag picker lets the user type a brand-new tag label, which
/// Sonarr itself resolves to an id by creating the tag on the fly — this
/// mirrors that (`POST /tag` with just a `label`) rather than requiring the
/// tag to already exist.
#[tauri::command]
pub async fn sonarr_create_tag(base_url: String, api_key: String, label: String) -> Result<Value, SonarrApiError> {
    post(&base_url, &api_key, "/tag", serde_json::json!({ "label": label })).await
}

// --- Calendar ---

/// `start`/`end` are ISO 8601 dates (`YYYY-MM-DD`) — the frontend computes
/// the 7-day window and passes both ends explicitly rather than this command
/// guessing "today" itself, so the window follows the user's local clock,
/// not the machine the Tauri backend happens to render ticks on.
#[tauri::command]
pub async fn sonarr_get_calendar(
    base_url: String,
    api_key: String,
    start: String,
    end: String,
) -> Result<Value, SonarrApiError> {
    get(
        &base_url,
        &api_key,
        "/calendar",
        &[
            ("start", start),
            ("end", end),
            ("includeSeries", "true".to_string()),
        ],
    )
    .await
}

