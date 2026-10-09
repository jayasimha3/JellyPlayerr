//! Prowlarr API v1 client, exposed as Tauri commands.
//!
//! Same shape as sonarr.rs/radarr.rs — requests happen in Rust because
//! Prowlarr's default install doesn't send CORS headers either, and the API
//! key is a secret that shouldn't sit in renderer JS memory (see
//! credentials.rs). Unlike Sonarr/Radarr this integration is read-only
//! maintenance: list indexers and test one (or all), nothing else — no
//! "add to library" workflow, so there's no series/movie-shaped surface
//! here at all.

use serde::{Deserialize, Serialize};
use serde_json::Value;

const USER_AGENT: &str = "JellyPlayerr";

/// Mirrors SonarrApiError/RadarrApiError's kind split so the frontend can
/// show the right message instead of one generic error for every failure.
#[derive(Debug, Serialize, Deserialize)]
#[serde(tag = "kind", content = "message")]
pub enum ProwlarrApiError {
    /// Network failure, timeout, or a response that doesn't look like Prowlarr.
    Unreachable(String),
    /// 401/403 — reachable, but the API key is missing/wrong.
    Unauthorized(String),
    /// 404 on a resource lookup (e.g. an indexer id that no longer exists).
    NotFound(String),
    Other(String),
}

impl std::fmt::Display for ProwlarrApiError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            ProwlarrApiError::Unreachable(m)
            | ProwlarrApiError::Unauthorized(m)
            | ProwlarrApiError::NotFound(m)
            | ProwlarrApiError::Other(m) => write!(f, "{m}"),
        }
    }
}

impl From<ProwlarrApiError> for String {
    fn from(e: ProwlarrApiError) -> String {
        serde_json::to_string(&e).unwrap_or_else(|_| e.to_string())
    }
}

fn client() -> Result<reqwest::Client, ProwlarrApiError> {
    client_with_timeout(std::time::Duration::from_secs(15))
}

/// Testing an indexer (`POST /indexer/test/{id}`) has Prowlarr reach out to
/// that indexer live, same reasoning as Sonarr's search_client — a plain
/// 15s budget routinely isn't enough and would surface as a misleading
/// "Could not reach Prowlarr" even though the connection itself is fine.
fn test_client() -> Result<reqwest::Client, ProwlarrApiError> {
    client_with_timeout(std::time::Duration::from_secs(60))
}

fn client_with_timeout(timeout: std::time::Duration) -> Result<reqwest::Client, ProwlarrApiError> {
    reqwest::Client::builder()
        .user_agent(USER_AGENT)
        .timeout(timeout)
        .build()
        .map_err(|e| ProwlarrApiError::Other(format!("could not build HTTP client: {e}")))
}

fn normalize_base_url(base_url: &str) -> String {
    base_url.trim().trim_end_matches('/').to_string()
}

/// Shared request helper: builds `{base}/api/v1{path}`, attaches the API
/// key header, and maps transport/status failures onto ProwlarrApiError.
async fn request(
    http_client: fn() -> Result<reqwest::Client, ProwlarrApiError>,
    method: reqwest::Method,
    base_url: &str,
    api_key: &str,
    path: &str,
    body: Option<Value>,
) -> Result<Value, ProwlarrApiError> {
    let url = format!("{}/api/v1{}", normalize_base_url(base_url), path);
    let client = http_client()?;
    let mut req = client.request(method, &url).header("X-Api-Key", api_key);
    if let Some(b) = &body {
        req = req.json(b);
    }

    let response = req.send().await.map_err(|e| {
        if e.is_timeout() || e.is_connect() {
            ProwlarrApiError::Unreachable(
                "Could not reach Prowlarr. Check the URL and your network connection.".into(),
            )
        } else {
            ProwlarrApiError::Unreachable(format!("Request to Prowlarr failed: {e}"))
        }
    })?;

    let status = response.status();
    if status == reqwest::StatusCode::UNAUTHORIZED || status == reqwest::StatusCode::FORBIDDEN {
        return Err(ProwlarrApiError::Unauthorized(
            "Prowlarr rejected the API key.".into(),
        ));
    }
    if status == reqwest::StatusCode::NOT_FOUND {
        return Err(ProwlarrApiError::NotFound("Not found in Prowlarr.".into()));
    }
    if !status.is_success() {
        let text = response.text().await.unwrap_or_default();
        return Err(ProwlarrApiError::Other(format!(
            "Prowlarr returned {status}: {text}"
        )));
    }

    let text = response.text().await.unwrap_or_default();
    if text.trim().is_empty() {
        return Ok(Value::Null);
    }
    serde_json::from_str(&text).map_err(|e| {
        ProwlarrApiError::Unreachable(format!(
            "That URL did not respond like a Prowlarr server (bad JSON: {e})"
        ))
    })
}

async fn get(base_url: &str, api_key: &str, path: &str) -> Result<Value, ProwlarrApiError> {
    request(client, reqwest::Method::GET, base_url, api_key, path, None).await
}

async fn post(
    http_client: fn() -> Result<reqwest::Client, ProwlarrApiError>,
    base_url: &str,
    api_key: &str,
    path: &str,
    body: Value,
) -> Result<Value, ProwlarrApiError> {
    request(http_client, reqwest::Method::POST, base_url, api_key, path, Some(body)).await
}

// --- System / connectivity ---

#[derive(Debug, Serialize, Deserialize)]
pub struct ProwlarrSystemStatus {
    pub version: String,
}

#[tauri::command]
pub async fn prowlarr_test_connection(
    base_url: String,
    api_key: String,
) -> Result<ProwlarrSystemStatus, ProwlarrApiError> {
    let value = get(&base_url, &api_key, "/system/status").await?;
    let version = value
        .get("version")
        .and_then(Value::as_str)
        .unwrap_or("unknown")
        .to_string();
    Ok(ProwlarrSystemStatus { version })
}

// --- Indexers ---

#[tauri::command]
pub async fn prowlarr_get_indexers(base_url: String, api_key: String) -> Result<Value, ProwlarrApiError> {
    get(&base_url, &api_key, "/indexer").await
}

/// `GET /indexerstatus` — failure/back-off state per indexer (disabledTill,
/// mostRecentFailure, initialFailure). `/indexer` itself carries no live
/// health, just config, so the Maintenance page's per-row status pill
/// combines this with each indexer's `enable` flag instead.
#[tauri::command]
pub async fn prowlarr_get_indexer_status(base_url: String, api_key: String) -> Result<Value, ProwlarrApiError> {
    get(&base_url, &api_key, "/indexerstatus").await
}

/// `POST /indexer/test` — tests one indexer live and returns Prowlarr's
/// validation result (empty body/array on success, a list of field-level
/// errors otherwise). Unlike Sonarr/Radarr's "test download client" style
/// calls, Prowlarr's test action takes no id in the URL at all — it's bound
/// to `[FromBody] TProviderResource`, so the full indexer definition (as
/// returned by `GET /indexer/{id}`) has to be sent as the POST body, or
/// ASP.NET's routing treats the id-shaped path as a 405 against the
/// GET/PUT/DELETE-only `/indexer/{id}` route instead of ever reaching Test().
/// Uses test_client's longer timeout, same reasoning as Sonarr's
/// interactive-search release fetch.
#[tauri::command]
pub async fn prowlarr_test_indexer(
    base_url: String,
    api_key: String,
    indexer_id: i64,
) -> Result<Value, ProwlarrApiError> {
    let definition = get(&base_url, &api_key, &format!("/indexer/{indexer_id}")).await?;
    post(test_client, &base_url, &api_key, "/indexer/test", definition).await
}

/// `POST /indexer/testall` — tests every indexer at once; Prowlarr fans this
/// out itself, so it gets the same long budget as a single test.
#[tauri::command]
pub async fn prowlarr_test_all_indexers(base_url: String, api_key: String) -> Result<Value, ProwlarrApiError> {
    post(test_client, &base_url, &api_key, "/indexer/testall", Value::Null).await
}
