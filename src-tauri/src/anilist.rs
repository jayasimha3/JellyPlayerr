//! AniList GraphQL client, exposed as one Tauri command.
//!
//! Unlike the arr-stack services there's a single fixed endpoint and every
//! operation is a GraphQL document, so instead of a command per operation
//! the renderer sends the query text plus variables (src/lib/anilist.ts owns
//! the documents and their types). Requests still go through Rust for the
//! same reasons as sonarr.rs/seerr.rs — and, more to the point here, so the
//! OAuth token is read from the OS keychain on this side and never has to
//! sit in renderer memory. Reuses `ArrApiError` so the renderer branches on
//! `kind` the same way it does for every other integration.

use std::time::Duration;

use reqwest::{Method, StatusCode};
use serde_json::{json, Value};

use crate::arr_api::ArrApiError;
use crate::credentials::get_arr_api_key_internal;

const ENDPOINT: &str = "https://graphql.anilist.co";
const TIMEOUT: Duration = Duration::from_secs(15);
/// Keychain slot name (stored as "arr-anilist", see credentials.rs).
const KEYCHAIN_ID: &str = "anilist";

/// Runs one GraphQL operation and returns its `data` object. Sends the saved
/// token when there is one; public queries work without it, and the renderer
/// only calls the viewer/list/activity operations once a token is saved.
#[tauri::command]
pub async fn anilist_query(query: String, variables: Option<Value>) -> Result<Value, ArrApiError> {
    let token = get_arr_api_key_internal(KEYCHAIN_ID).map_err(ArrApiError::Other)?;
    let client = crate::http::client_with_timeout(TIMEOUT).map_err(ArrApiError::Other)?;
    let mut req = client
        .request(Method::POST, ENDPOINT)
        .header("Accept", "application/json")
        .json(&json!({ "query": query, "variables": variables.unwrap_or(Value::Null) }));
    if let Some(token) = &token {
        req = req.bearer_auth(token);
    }

    let response = req.send().await.map_err(|e| {
        if e.is_timeout() || e.is_connect() {
            ArrApiError::Unreachable("Could not reach AniList. Check your network connection.".into())
        } else {
            ArrApiError::Unreachable(format!("Request to AniList failed: {e}"))
        }
    })?;

    let status = response.status();
    if status == StatusCode::TOO_MANY_REQUESTS {
        let retry = response
            .headers()
            .get("retry-after")
            .and_then(|v| v.to_str().ok())
            .map(|s| format!(" Try again in {s}s."))
            .unwrap_or_default();
        return Err(ArrApiError::Other(format!("AniList rate limit reached.{retry}")));
    }
    let text = response.text().await.unwrap_or_default();
    let body: Value = serde_json::from_str(&text).map_err(|_| {
        ArrApiError::Unreachable(format!("AniList returned an unexpected response ({status})."))
    })?;

    // GraphQL reports failures in an `errors` array, usually alongside a 4xx.
    if let Some(first) = body.get("errors").and_then(|e| e.get(0)) {
        let message = first.get("message").and_then(Value::as_str).unwrap_or("unknown error");
        let err_status = first.get("status").and_then(Value::as_u64).unwrap_or(status.as_u16() as u64);
        return Err(match err_status {
            401 | 403 => ArrApiError::Unauthorized("AniList rejected the saved token. Log in again.".into()),
            404 => ArrApiError::NotFound("Not found on AniList.".into()),
            _ => ArrApiError::Other(format!("AniList: {message}")),
        });
    }
    if !status.is_success() {
        return Err(ArrApiError::Other(format!("AniList returned {status}.")));
    }
    Ok(body.get("data").cloned().unwrap_or(Value::Null))
}
