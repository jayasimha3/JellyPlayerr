//! Prowlarr API v1 client, exposed as Tauri commands.
//!
//! Same shape as sonarr.rs/radarr.rs — requests happen in Rust because
//! Prowlarr's default install doesn't send CORS headers either, and the API
//! key is a secret that shouldn't sit in renderer JS memory (see
//! credentials.rs). Unlike Sonarr/Radarr this integration is read-only
//! maintenance: list indexers and test one (or all), nothing else — no
//! "add to library" workflow, so there's no series/movie-shaped surface
//! here at all.

use std::time::Duration;

use reqwest::Method;
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::arr_api::{ArrService, DEFAULT_TIMEOUT};

pub type ProwlarrApiError = crate::arr_api::ArrApiError;

const PROWLARR: ArrService = ArrService { name: "Prowlarr", api_prefix: "/api/v1" };

/// Testing an indexer (`POST /indexer/test`) has Prowlarr reach out to
/// that indexer live, same reasoning as Sonarr's SEARCH_TIMEOUT — a plain
/// 15s budget routinely isn't enough and would surface as a misleading
/// "Could not reach Prowlarr" even though the connection itself is fine.
const TEST_TIMEOUT: Duration = Duration::from_secs(60);

async fn get(base_url: &str, api_key: &str, path: &str) -> Result<Value, ProwlarrApiError> {
    PROWLARR.request(DEFAULT_TIMEOUT, Method::GET, base_url, api_key, path, &[], None).await
}

async fn post(
    timeout: Duration,
    base_url: &str,
    api_key: &str,
    path: &str,
    body: Value,
) -> Result<Value, ProwlarrApiError> {
    PROWLARR.request(timeout, Method::POST, base_url, api_key, path, &[], Some(body)).await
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
    post(TEST_TIMEOUT, &base_url, &api_key, "/indexer/test", definition).await
}

/// `POST /indexer/testall` — tests every indexer at once; Prowlarr fans this
/// out itself, so it gets the same long budget as a single test.
#[tauri::command]
pub async fn prowlarr_test_all_indexers(base_url: String, api_key: String) -> Result<Value, ProwlarrApiError> {
    post(TEST_TIMEOUT, &base_url, &api_key, "/indexer/testall", Value::Null).await
}
