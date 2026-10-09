//! Radarr API v3 client, exposed as Tauri commands.
//!
//! Mirrors sonarr.rs exactly — same reasons (no CORS headers on Radarr's
//! default install, API key shouldn't sit in renderer JS memory) and the
//! same request/error plumbing, just pointed at Radarr's own endpoints.
//! Movies are a flatter model than series/episodes: one monitored flag and
//! one file per movie instead of per-season/per-episode, so there's no
//! equivalent of sonarr.rs's season/episode sections.

use serde::{Deserialize, Serialize};
use serde_json::Value;

const USER_AGENT: &str = "JellyPlayerr";

/// Mirrors SonarrApiError (see sonarr.rs) so the frontend can branch on
/// `kind` the same way for both integrations.
#[derive(Debug, Serialize, Deserialize)]
#[serde(tag = "kind", content = "message")]
pub enum RadarrApiError {
    Unreachable(String),
    Unauthorized(String),
    NotFound(String),
    Other(String),
}

impl std::fmt::Display for RadarrApiError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            RadarrApiError::Unreachable(m)
            | RadarrApiError::Unauthorized(m)
            | RadarrApiError::NotFound(m)
            | RadarrApiError::Other(m) => write!(f, "{m}"),
        }
    }
}

impl From<RadarrApiError> for String {
    fn from(e: RadarrApiError) -> String {
        serde_json::to_string(&e).unwrap_or_else(|_| e.to_string())
    }
}

fn client() -> Result<reqwest::Client, RadarrApiError> {
    client_with_timeout(std::time::Duration::from_secs(15))
}

/// Same rationale as sonarr.rs's search_client: interactive search fans out
/// to every configured indexer live and routinely takes well past the
/// plain timeout.
fn search_client() -> Result<reqwest::Client, RadarrApiError> {
    client_with_timeout(std::time::Duration::from_secs(120))
}

fn client_with_timeout(timeout: std::time::Duration) -> Result<reqwest::Client, RadarrApiError> {
    reqwest::Client::builder()
        .user_agent(USER_AGENT)
        .timeout(timeout)
        .build()
        .map_err(|e| RadarrApiError::Other(format!("could not build HTTP client: {e}")))
}

fn normalize_base_url(base_url: &str) -> String {
    base_url.trim().trim_end_matches('/').to_string()
}

/// Shared request helper, identical in shape to sonarr.rs's `request`.
async fn request(
    http_client: fn() -> Result<reqwest::Client, RadarrApiError>,
    method: reqwest::Method,
    base_url: &str,
    api_key: &str,
    path: &str,
    query: &[(&str, String)],
    body: Option<Value>,
) -> Result<Value, RadarrApiError> {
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
            RadarrApiError::Unreachable(
                "Could not reach Radarr. Check the URL and your network connection.".into(),
            )
        } else {
            RadarrApiError::Unreachable(format!("Request to Radarr failed: {e}"))
        }
    })?;

    let status = response.status();
    if status == reqwest::StatusCode::UNAUTHORIZED || status == reqwest::StatusCode::FORBIDDEN {
        return Err(RadarrApiError::Unauthorized(
            "Radarr rejected the API key.".into(),
        ));
    }
    if status == reqwest::StatusCode::NOT_FOUND {
        return Err(RadarrApiError::NotFound("Not found in Radarr.".into()));
    }
    if !status.is_success() {
        let text = response.text().await.unwrap_or_default();
        return Err(RadarrApiError::Other(format!(
            "Radarr returned {status}: {text}"
        )));
    }

    let text = response.text().await.unwrap_or_default();
    if text.trim().is_empty() {
        return Ok(Value::Null);
    }
    serde_json::from_str(&text).map_err(|e| {
        RadarrApiError::Unreachable(format!(
            "That URL did not respond like a Radarr server (bad JSON: {e})"
        ))
    })
}

async fn get(base_url: &str, api_key: &str, path: &str, query: &[(&str, String)]) -> Result<Value, RadarrApiError> {
    request(client, reqwest::Method::GET, base_url, api_key, path, query, None).await
}

async fn post(base_url: &str, api_key: &str, path: &str, body: Value) -> Result<Value, RadarrApiError> {
    request(client, reqwest::Method::POST, base_url, api_key, path, &[], Some(body)).await
}

async fn put(base_url: &str, api_key: &str, path: &str, body: Value) -> Result<Value, RadarrApiError> {
    request(client, reqwest::Method::PUT, base_url, api_key, path, &[], Some(body)).await
}

async fn delete(base_url: &str, api_key: &str, path: &str, query: &[(&str, String)]) -> Result<Value, RadarrApiError> {
    request(client, reqwest::Method::DELETE, base_url, api_key, path, query, None).await
}

async fn get_long(base_url: &str, api_key: &str, path: &str, query: &[(&str, String)]) -> Result<Value, RadarrApiError> {
    request(search_client, reqwest::Method::GET, base_url, api_key, path, query, None).await
}

// --- System / connectivity ---

#[derive(Debug, Serialize, Deserialize)]
pub struct RadarrSystemStatus {
    pub version: String,
    #[serde(rename = "appData")]
    pub app_data: Option<String>,
}

#[tauri::command]
pub async fn radarr_test_connection(
    base_url: String,
    api_key: String,
) -> Result<RadarrSystemStatus, RadarrApiError> {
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
    Ok(RadarrSystemStatus { version, app_data })
}

/// `GET /health` — same self-diagnostics list as sonarr_get_health, pointed
/// at Radarr. Powers the app's Notification Center.
#[tauri::command]
pub async fn radarr_get_health(base_url: String, api_key: String) -> Result<Value, RadarrApiError> {
    get(&base_url, &api_key, "/health", &[]).await
}

// --- Movies ---

#[tauri::command]
pub async fn radarr_get_movies(base_url: String, api_key: String) -> Result<Value, RadarrApiError> {
    get(&base_url, &api_key, "/movie", &[]).await
}

#[tauri::command]
pub async fn radarr_get_movie_detail(
    base_url: String,
    api_key: String,
    movie_id: i64,
) -> Result<Value, RadarrApiError> {
    get(&base_url, &api_key, &format!("/movie/{movie_id}"), &[]).await
}

/// Full movie object round-trips through the frontend, same reasoning as
/// sonarr_update_series: PUT /movie expects the whole resource back.
#[tauri::command]
pub async fn radarr_update_movie(
    base_url: String,
    api_key: String,
    movie: Value,
) -> Result<Value, RadarrApiError> {
    let id = movie
        .get("id")
        .and_then(Value::as_i64)
        .ok_or_else(|| RadarrApiError::Other("movie object is missing an id".into()))?;
    put(&base_url, &api_key, &format!("/movie/{id}"), movie).await
}

#[tauri::command]
pub async fn radarr_delete_movie(
    base_url: String,
    api_key: String,
    movie_id: i64,
    delete_files: bool,
) -> Result<(), RadarrApiError> {
    delete(
        &base_url,
        &api_key,
        &format!("/movie/{movie_id}"),
        &[("deleteFiles", delete_files.to_string())],
    )
    .await?;
    Ok(())
}

// --- Commands (automatic search) ---

#[tauri::command]
pub async fn radarr_command_movie_search(
    base_url: String,
    api_key: String,
    movie_id: i64,
) -> Result<Value, RadarrApiError> {
    post(
        &base_url,
        &api_key,
        "/command",
        serde_json::json!({ "name": "MoviesSearch", "movieIds": [movie_id] }),
    )
    .await
}

// --- Interactive search (manual release grab) ---

#[tauri::command]
pub async fn radarr_get_releases_for_movie(
    base_url: String,
    api_key: String,
    movie_id: i64,
) -> Result<Value, RadarrApiError> {
    get_long(
        &base_url,
        &api_key,
        "/release",
        &[("movieId", movie_id.to_string())],
    )
    .await
}

#[tauri::command]
pub async fn radarr_grab_release(
    base_url: String,
    api_key: String,
    release: Value,
) -> Result<Value, RadarrApiError> {
    post(&base_url, &api_key, "/release", release).await
}

// --- Manual import ---

/// `GET /manualimport?downloadId=` — mirrors sonarr_get_manual_import_items;
/// each item's detected match is a `movie` (Radarr is flatter than Sonarr's
/// series/episode model) instead of series/episode.
#[tauri::command]
pub async fn radarr_get_manual_import_items(
    base_url: String,
    api_key: String,
    download_id: String,
) -> Result<Value, RadarrApiError> {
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

/// Mirrors sonarr_execute_manual_import, including the post-queue status
/// polling — `POST /command` only queues the job, so a 200 here doesn't
/// mean the import actually succeeded.
#[tauri::command]
pub async fn radarr_execute_manual_import(
    base_url: String,
    api_key: String,
    files: Vec<Value>,
    import_mode: String,
) -> Result<Value, RadarrApiError> {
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
        .ok_or_else(|| RadarrApiError::Other("Radarr didn't return a command id for the import.".into()))?;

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
                    .unwrap_or("Radarr could not complete the import.");
                return Err(RadarrApiError::Other(message.to_string()));
            }
            _ => continue,
        }
    }

    Err(RadarrApiError::Other(
        "Import is taking longer than expected — check Radarr's Activity queue.".into(),
    ))
}

// --- Queue / history (activity) ---

#[tauri::command]
pub async fn radarr_get_queue(base_url: String, api_key: String) -> Result<Value, RadarrApiError> {
    get(
        &base_url,
        &api_key,
        "/queue",
        &[
            ("pageSize", "50".to_string()),
            ("includeMovie", "true".to_string()),
        ],
    )
    .await
}

#[tauri::command]
pub async fn radarr_remove_queue_item(
    base_url: String,
    api_key: String,
    queue_id: i64,
    remove_from_client: bool,
) -> Result<(), RadarrApiError> {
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
pub async fn radarr_get_history(
    base_url: String,
    api_key: String,
    movie_id: Option<i64>,
) -> Result<Value, RadarrApiError> {
    let mut query = vec![
        ("pageSize".to_string(), "50".to_string()),
        ("sortKey".to_string(), "date".to_string()),
        ("sortDirection".to_string(), "descending".to_string()),
        ("includeMovie".to_string(), "true".to_string()),
    ];
    if let Some(id) = movie_id {
        query.push(("movieId".to_string(), id.to_string()));
    }
    let query_refs: Vec<(&str, String)> = query.iter().map(|(k, v)| (k.as_str(), v.clone())).collect();
    get(&base_url, &api_key, "/history", &query_refs).await
}

// --- Quality profiles / root folders / tags (Edit Movie dropdowns) ---

#[tauri::command]
pub async fn radarr_get_quality_profiles(base_url: String, api_key: String) -> Result<Value, RadarrApiError> {
    get(&base_url, &api_key, "/qualityprofile", &[]).await
}

#[tauri::command]
pub async fn radarr_get_root_folders(base_url: String, api_key: String) -> Result<Value, RadarrApiError> {
    get(&base_url, &api_key, "/rootfolder", &[]).await
}

#[tauri::command]
pub async fn radarr_get_tags(base_url: String, api_key: String) -> Result<Value, RadarrApiError> {
    get(&base_url, &api_key, "/tag", &[]).await
}

#[tauri::command]
pub async fn radarr_create_tag(base_url: String, api_key: String, label: String) -> Result<Value, RadarrApiError> {
    post(&base_url, &api_key, "/tag", serde_json::json!({ "label": label })).await
}

// --- Calendar ---

#[tauri::command]
pub async fn radarr_get_calendar(
    base_url: String,
    api_key: String,
    start: String,
    end: String,
) -> Result<Value, RadarrApiError> {
    get(
        &base_url,
        &api_key,
        "/calendar",
        &[
            ("start", start),
            ("end", end),
            ("includeMovie", "true".to_string()),
        ],
    )
    .await
}
