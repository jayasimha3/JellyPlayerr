//! Jellyseerr API v1 client, exposed as Tauri commands.
//!
//! Same rationale as sonarr.rs/radarr.rs (no guaranteed CORS headers, API
//! key shouldn't sit in renderer JS memory) and the same request/error
//! plumbing, just pointed at Jellyseerr's own endpoints. Unlike Sonarr/
//! Radarr, Jellyseerr isn't a library manager — it's a discovery/request
//! layer in front of them, so its commands are narrower: search TMDB,
//! fetch per-title detail (for the season picker), and file a request.

use serde::{Deserialize, Serialize};
use serde_json::Value;

const USER_AGENT: &str = "JellyPlayerr";

/// Mirrors SonarrApiError/RadarrApiError so the frontend can branch on
/// `kind` the same way for all three integrations.
#[derive(Debug, Serialize, Deserialize)]
#[serde(tag = "kind", content = "message")]
pub enum JellyseerrApiError {
    Unreachable(String),
    Unauthorized(String),
    NotFound(String),
    Other(String),
}

impl std::fmt::Display for JellyseerrApiError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            JellyseerrApiError::Unreachable(m)
            | JellyseerrApiError::Unauthorized(m)
            | JellyseerrApiError::NotFound(m)
            | JellyseerrApiError::Other(m) => write!(f, "{m}"),
        }
    }
}

impl From<JellyseerrApiError> for String {
    fn from(e: JellyseerrApiError) -> String {
        serde_json::to_string(&e).unwrap_or_else(|_| e.to_string())
    }
}

fn client() -> Result<reqwest::Client, JellyseerrApiError> {
    client_with_timeout(std::time::Duration::from_secs(15))
}

fn client_with_timeout(timeout: std::time::Duration) -> Result<reqwest::Client, JellyseerrApiError> {
    reqwest::Client::builder()
        .user_agent(USER_AGENT)
        .timeout(timeout)
        .build()
        .map_err(|e| JellyseerrApiError::Other(format!("could not build HTTP client: {e}")))
}

fn normalize_base_url(base_url: &str) -> String {
    base_url.trim().trim_end_matches('/').to_string()
}

/// Shared request helper, identical in shape to sonarr.rs's `request`.
/// Jellyseerr's REST API accepts the same `X-Api-Key` header style as
/// Sonarr/Radarr (Settings → General → API Key).
async fn request(
    method: reqwest::Method,
    base_url: &str,
    api_key: &str,
    path: &str,
    query: &[(&str, String)],
    body: Option<Value>,
) -> Result<Value, JellyseerrApiError> {
    let url = format!("{}/api/v1{}", normalize_base_url(base_url), path);
    let client = client()?;
    let mut req = client
        .request(method, &url)
        .header("X-Api-Key", api_key)
        .query(query);
    if let Some(b) = &body {
        req = req.json(b);
    }

    let response = req.send().await.map_err(|e| {
        if e.is_timeout() || e.is_connect() {
            JellyseerrApiError::Unreachable(
                "Could not reach Jellyseerr. Check the URL and your network connection.".into(),
            )
        } else {
            JellyseerrApiError::Unreachable(format!("Request to Jellyseerr failed: {e}"))
        }
    })?;

    let status = response.status();
    if status == reqwest::StatusCode::UNAUTHORIZED || status == reqwest::StatusCode::FORBIDDEN {
        return Err(JellyseerrApiError::Unauthorized(
            "Jellyseerr rejected the API key.".into(),
        ));
    }
    if status == reqwest::StatusCode::NOT_FOUND {
        return Err(JellyseerrApiError::NotFound("Not found in Jellyseerr.".into()));
    }
    if !status.is_success() {
        let text = response.text().await.unwrap_or_default();
        return Err(JellyseerrApiError::Other(format!(
            "Jellyseerr returned {status}: {text}"
        )));
    }

    let text = response.text().await.unwrap_or_default();
    if text.trim().is_empty() {
        return Ok(Value::Null);
    }
    serde_json::from_str(&text).map_err(|e| {
        JellyseerrApiError::Unreachable(format!(
            "That URL did not respond like a Jellyseerr server (bad JSON: {e})"
        ))
    })
}

async fn get(base_url: &str, api_key: &str, path: &str, query: &[(&str, String)]) -> Result<Value, JellyseerrApiError> {
    request(reqwest::Method::GET, base_url, api_key, path, query, None).await
}

async fn post(base_url: &str, api_key: &str, path: &str, body: Value) -> Result<Value, JellyseerrApiError> {
    request(reqwest::Method::POST, base_url, api_key, path, &[], Some(body)).await
}

// --- System / connectivity ---

#[derive(Debug, Serialize, Deserialize)]
pub struct JellyseerrStatus {
    pub version: String,
}

#[tauri::command]
pub async fn jellyseerr_test_connection(
    base_url: String,
    api_key: String,
) -> Result<JellyseerrStatus, JellyseerrApiError> {
    let value = get(&base_url, &api_key, "/status", &[]).await?;
    let version = value
        .get("version")
        .and_then(Value::as_str)
        .unwrap_or("unknown")
        .to_string();
    Ok(JellyseerrStatus { version })
}

// --- Search ---

/// Multi-search across movies/TV/people, same endpoint Jellyseerr's own UI
/// uses. Results carry a `mediaInfo` object (when Jellyseerr already knows
/// about the title) with its availability status against the connected
/// Jellyfin/Sonarr/Radarr instances, which is how the frontend decides
/// whether to show a Request button at all.
#[tauri::command]
pub async fn jellyseerr_search(
    base_url: String,
    api_key: String,
    query: String,
) -> Result<Value, JellyseerrApiError> {
    get(&base_url, &api_key, "/search", &[("query", query)]).await
}

// --- Detail (for the TV season picker) ---

#[tauri::command]
pub async fn jellyseerr_get_movie_details(
    base_url: String,
    api_key: String,
    tmdb_id: i64,
) -> Result<Value, JellyseerrApiError> {
    get(&base_url, &api_key, &format!("/movie/{tmdb_id}"), &[]).await
}

#[tauri::command]
pub async fn jellyseerr_get_tv_details(
    base_url: String,
    api_key: String,
    tmdb_id: i64,
) -> Result<Value, JellyseerrApiError> {
    get(&base_url, &api_key, &format!("/tv/{tmdb_id}"), &[]).await
}

// --- Requests ---

#[tauri::command]
pub async fn jellyseerr_request_movie(
    base_url: String,
    api_key: String,
    tmdb_id: i64,
) -> Result<Value, JellyseerrApiError> {
    post(
        &base_url,
        &api_key,
        "/request",
        serde_json::json!({ "mediaType": "movie", "mediaId": tmdb_id }),
    )
    .await
}

/// `seasons` is the list of season numbers to request (Jellyseerr also
/// accepts the string "all", but the frontend always resolves the season
/// picker's checkboxes to explicit numbers so there's one code path).
#[tauri::command]
pub async fn jellyseerr_request_tv(
    base_url: String,
    api_key: String,
    tmdb_id: i64,
    seasons: Vec<i64>,
) -> Result<Value, JellyseerrApiError> {
    post(
        &base_url,
        &api_key,
        "/request",
        serde_json::json!({ "mediaType": "tv", "mediaId": tmdb_id, "seasons": seasons }),
    )
    .await
}
