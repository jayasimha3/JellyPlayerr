//! Request/error plumbing shared by the Sonarr/Radarr/Seerr/Prowlarr
//! clients.
//!
//! All four speak the same dialect: `{base}{api_prefix}{path}`, an
//! `X-Api-Key` header, JSON in and out, and the same status codes for the
//! same failures — so the URL building, transport/status → error mapping
//! and empty-body handling live here once, parameterized by an `ArrService`
//! (display name + API prefix). Each module keeps its own thin
//! get/post/put/delete wrappers and its own timeout budgets.

use std::time::Duration;

use serde::{Deserialize, Serialize};
use serde_json::Value;

/// The default per-request budget. Endpoints that fan out to live indexers
/// (interactive search, indexer tests) pass their own longer timeout.
pub const DEFAULT_TIMEOUT: Duration = Duration::from_secs(15);

/// Mirrors the Jellyfin-side ServerUnreachableError/InvalidCredentialsError
/// split (see src/lib/jellyfin.ts) so the frontend can show the right
/// message instead of one generic error for every failure. Serialized as a
/// `{kind, message}` object; every integration's TS wrapper branches on
/// `kind` the same way.
#[derive(Debug, Serialize, Deserialize)]
#[serde(tag = "kind", content = "message")]
pub enum ArrApiError {
    /// Network failure, timeout, or a response that doesn't look like the service.
    Unreachable(String),
    /// 401/403 — reachable, but the API key is missing/wrong.
    Unauthorized(String),
    /// 404 on a resource lookup (e.g. an id that no longer exists).
    NotFound(String),
    Other(String),
}

impl std::fmt::Display for ArrApiError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            ArrApiError::Unreachable(m)
            | ArrApiError::Unauthorized(m)
            | ArrApiError::NotFound(m)
            | ArrApiError::Other(m) => write!(f, "{m}"),
        }
    }
}

// Tauri commands must return a `serde::Serialize` error (or String); this
// keeps the {kind, message} shape when a caller wants a plain String.
impl From<ArrApiError> for String {
    fn from(e: ArrApiError) -> String {
        serde_json::to_string(&e).unwrap_or_else(|_| e.to_string())
    }
}

/// One *arr-style service: the name used in error messages and the API
/// version prefix every path is appended to.
pub struct ArrService {
    pub name: &'static str,
    pub api_prefix: &'static str,
}

fn normalize_base_url(base_url: &str) -> String {
    base_url.trim().trim_end_matches('/').to_string()
}

impl ArrService {
    /// Sends the request and maps transport/status failures onto
    /// ArrApiError, returning the successful response unread.
    async fn send(
        &self,
        timeout: Duration,
        method: reqwest::Method,
        base_url: &str,
        api_key: &str,
        path: &str,
        query: &[(&str, String)],
        body: Option<Value>,
    ) -> Result<reqwest::Response, ArrApiError> {
        let name = self.name;
        let url = format!("{}{}{}", normalize_base_url(base_url), self.api_prefix, path);
        let client = crate::http::client_with_timeout(timeout).map_err(ArrApiError::Other)?;
        let mut req = client
            .request(method, &url)
            .header("X-Api-Key", api_key)
            .query(query);
        if let Some(b) = &body {
            req = req.json(b);
        }

        let response = req.send().await.map_err(|e| {
            if e.is_timeout() || e.is_connect() {
                ArrApiError::Unreachable(format!(
                    "Could not reach {name}. Check the URL and your network connection."
                ))
            } else {
                ArrApiError::Unreachable(format!("Request to {name} failed: {e}"))
            }
        })?;

        let status = response.status();
        if status == reqwest::StatusCode::UNAUTHORIZED || status == reqwest::StatusCode::FORBIDDEN {
            return Err(ArrApiError::Unauthorized(format!("{name} rejected the API key.")));
        }
        if status == reqwest::StatusCode::NOT_FOUND {
            return Err(ArrApiError::NotFound(format!("Not found in {name}.")));
        }
        if !status.is_success() {
            let text = response.text().await.unwrap_or_default();
            return Err(ArrApiError::Other(format!("{name} returned {status}: {text}")));
        }
        Ok(response)
    }

    /// Sends the request and parses the JSON body. Some endpoints (DELETE,
    /// monitor PUTs, approve/decline) return no body at all; that comes
    /// back as `Value::Null` rather than a parse error.
    pub async fn request(
        &self,
        timeout: Duration,
        method: reqwest::Method,
        base_url: &str,
        api_key: &str,
        path: &str,
        query: &[(&str, String)],
        body: Option<Value>,
    ) -> Result<Value, ArrApiError> {
        let response = self
            .send(timeout, method, base_url, api_key, path, query, body)
            .await?;
        let text = response.text().await.unwrap_or_default();
        if text.trim().is_empty() {
            return Ok(Value::Null);
        }
        serde_json::from_str(&text).map_err(|e| {
            ArrApiError::Unreachable(format!(
                "That URL did not respond like a {} server (bad JSON: {e})",
                self.name
            ))
        })
    }

    /// For endpoints whose success body is irrelevant (and not guaranteed to
    /// be JSON) — only the status code matters.
    pub async fn request_no_body(
        &self,
        timeout: Duration,
        method: reqwest::Method,
        base_url: &str,
        api_key: &str,
        path: &str,
    ) -> Result<(), ArrApiError> {
        self.send(timeout, method, base_url, api_key, path, &[], None)
            .await
            .map(|_| ())
    }
}
