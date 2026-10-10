//! Seerr API v1 client, exposed as Tauri commands.
//!
//! "Seerr" here means Jellyseerr's successor project (Jellyseerr was
//! deprecated in favor of this unified fork) — same request/response
//! contract, so this client talks to either one. Same rationale as
//! sonarr.rs/radarr.rs (no guaranteed CORS headers, API key shouldn't sit
//! in renderer JS memory) and the same request/error plumbing, just pointed
//! at Seerr's own endpoints. Unlike Sonarr/Radarr, Seerr isn't a library
//! manager — it's a discovery/request layer in front of them, so its
//! commands are narrower: search TMDB, fetch per-title detail (for the
//! season picker), and file a request.

use reqwest::Method;
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::arr_api::{ArrService, DEFAULT_TIMEOUT};

pub type SeerrApiError = crate::arr_api::ArrApiError;

/// Seerr's REST API accepts the same `X-Api-Key` header style as
/// Sonarr/Radarr (Settings → General → API Key).
const SEERR: ArrService = ArrService { name: "Seerr", api_prefix: "/api/v1" };

async fn get(base_url: &str, api_key: &str, path: &str, query: &[(&str, String)]) -> Result<Value, SeerrApiError> {
    SEERR.request(DEFAULT_TIMEOUT, Method::GET, base_url, api_key, path, query, None).await
}

async fn post(base_url: &str, api_key: &str, path: &str, body: Value) -> Result<Value, SeerrApiError> {
    SEERR.request(DEFAULT_TIMEOUT, Method::POST, base_url, api_key, path, &[], Some(body)).await
}

// --- System / connectivity ---

#[derive(Debug, Serialize, Deserialize)]
pub struct SeerrStatus {
    pub version: String,
}

#[tauri::command]
pub async fn seerr_test_connection(
    base_url: String,
    api_key: String,
) -> Result<SeerrStatus, SeerrApiError> {
    let value = get(&base_url, &api_key, "/status", &[]).await?;
    let version = value
        .get("version")
        .and_then(Value::as_str)
        .unwrap_or("unknown")
        .to_string();
    Ok(SeerrStatus { version })
}

// --- Search ---

/// Multi-search across movies/TV/people, same endpoint Seerr's own UI
/// uses. Results carry a `mediaInfo` object (when Seerr already knows
/// about the title) with its availability status against the connected
/// Jellyfin/Sonarr/Radarr instances, which is how the frontend decides
/// whether to show a Request button at all.
#[tauri::command]
pub async fn seerr_search(
    base_url: String,
    api_key: String,
    query: String,
) -> Result<Value, SeerrApiError> {
    // Not passed via `.query()`: reqwest form-encodes spaces as `+`, and
    // Seerr's OpenAPI validator rejects any reserved character (`+`
    // included) in this param with a 400 — so every multi-word search
    // failed. Percent-encode it ourselves, the way Seerr's own UI does.
    let path = format!("/search?query={}", percent_encode_component(&query));
    get(&base_url, &api_key, &path, &[]).await
}

/// TMDB's weekly trending movies + TV (+ people), the same feed behind
/// Seerr's own "Trending" discover row. Same result shape as `/search`,
/// `mediaInfo` included.
#[tauri::command]
pub async fn seerr_get_trending(
    base_url: String,
    api_key: String,
    page: Option<u32>,
) -> Result<Value, SeerrApiError> {
    let page = page.unwrap_or(1).to_string();
    get(&base_url, &api_key, "/discover/trending", &[("page", page)]).await
}

/// Strict RFC 3986 component encoding: everything but unreserved
/// characters becomes `%XX` (spaces → `%20`, never `+`).
fn percent_encode_component(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for b in s.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => out.push(b as char),
            _ => out.push_str(&format!("%{b:02X}")),
        }
    }
    out
}

// --- Detail (for the TV season picker) ---

#[tauri::command]
pub async fn seerr_get_movie_details(
    base_url: String,
    api_key: String,
    tmdb_id: i64,
) -> Result<Value, SeerrApiError> {
    get(&base_url, &api_key, &format!("/movie/{tmdb_id}"), &[]).await
}

#[tauri::command]
pub async fn seerr_get_tv_details(
    base_url: String,
    api_key: String,
    tmdb_id: i64,
) -> Result<Value, SeerrApiError> {
    get(&base_url, &api_key, &format!("/tv/{tmdb_id}"), &[]).await
}

/// Seerr proxies TMDB's own `/tv/{id}/season/{season_number}` endpoint
/// (same one its webui's episode list uses) — the TV detail fetch above
/// only carries each season's name/episode count, not per-episode data, so
/// this is a separate round-trip, fetched lazily once a season tab is
/// selected on the detail page. Response includes an `episodes` array
/// with `episodeNumber`/`name`/`overview`/`stillPath`/`airDate`/`runtime`.
#[tauri::command]
pub async fn seerr_get_tv_season_details(
    base_url: String,
    api_key: String,
    tmdb_id: i64,
    season_number: i64,
) -> Result<Value, SeerrApiError> {
    get(
        &base_url,
        &api_key,
        &format!("/tv/{tmdb_id}/season/{season_number}"),
        &[],
    )
    .await
}

/// Rotten Tomatoes (+ IMDb, movies only) ratings, the same ones Seerr's
/// own detail page shows. Seerr has no combined endpoint for TV: movies use
/// `/movie/{id}/ratingscombined` (`{rt?, imdb?}`), TV uses
/// `/tv/{id}/ratings` (a bare RT object, no IMDb) — so the TV response is
/// wrapped as `{rt}` here, and the frontend always gets `{rt?, imdb?}`.
/// Seerr 404s when it can't find any rating for the title; that's an
/// expected outcome (not an error), so it's returned as `{}`.
#[tauri::command]
pub async fn seerr_get_ratings(
    base_url: String,
    api_key: String,
    media_type: String,
    tmdb_id: i64,
) -> Result<Value, SeerrApiError> {
    let is_tv = match media_type.as_str() {
        "movie" => false,
        "tv" => true,
        other => return Err(SeerrApiError::Other(format!("Unknown media type: {other}"))),
    };
    let path = if is_tv {
        format!("/tv/{tmdb_id}/ratings")
    } else {
        format!("/movie/{tmdb_id}/ratingscombined")
    };
    match get(&base_url, &api_key, &path, &[]).await {
        Ok(rt) if is_tv => Ok(serde_json::json!({ "rt": rt })),
        Ok(ratings) => Ok(ratings),
        Err(SeerrApiError::NotFound(_)) => Ok(serde_json::json!({})),
        Err(e) => Err(e),
    }
}

// --- Services (quality profiles / root folders / tags, for the request modal) ---

/// The bare `/service/radarr` and `/service/sonarr` list endpoints only
/// return each configured server's own settings (id/name/isDefault/
/// activeProfileId/activeDirectory/activeTags) — NOT its available
/// profiles/root folders/tags. Those live only on the per-server detail
/// endpoint below (`/service/radarr/:id`), which is why this is still
/// useful on its own: it's what populates the modal's initial server
/// picker, before any one server's details have been fetched.
#[tauri::command]
pub async fn seerr_get_radarr_services(base_url: String, api_key: String) -> Result<Value, SeerrApiError> {
    get(&base_url, &api_key, "/service/radarr", &[]).await
}

#[tauri::command]
pub async fn seerr_get_sonarr_services(base_url: String, api_key: String) -> Result<Value, SeerrApiError> {
    get(&base_url, &api_key, "/service/sonarr", &[]).await
}

/// Per-server detail — `{ server, profiles, rootFolders, tags }` — the
/// actual source of the request modal's quality-profile/root-folder/tags
/// dropdown options. Seerr's own webui calls this exact endpoint the
/// moment a server is selected in its Request dialog; mirrored here for
/// the same reason (the list endpoint above doesn't carry this data at all).
#[tauri::command]
pub async fn seerr_get_radarr_service_detail(
    base_url: String,
    api_key: String,
    radarr_id: i64,
) -> Result<Value, SeerrApiError> {
    get(&base_url, &api_key, &format!("/service/radarr/{radarr_id}"), &[]).await
}

#[tauri::command]
pub async fn seerr_get_sonarr_service_detail(
    base_url: String,
    api_key: String,
    sonarr_id: i64,
) -> Result<Value, SeerrApiError> {
    get(&base_url, &api_key, &format!("/service/sonarr/{sonarr_id}"), &[]).await
}

// --- Requests ---

/// Extra fields are all optional — omitted ones let Seerr fall back to the
/// relevant server's default profile/root folder/tags, same as leaving
/// them untouched in the webui's request dialog would.
#[tauri::command]
pub async fn seerr_request_movie(
    base_url: String,
    api_key: String,
    tmdb_id: i64,
    server_id: Option<i64>,
    profile_id: Option<i64>,
    root_folder: Option<String>,
    tags: Option<Vec<i64>>,
) -> Result<Value, SeerrApiError> {
    let mut body = serde_json::json!({ "mediaType": "movie", "mediaId": tmdb_id });
    merge_request_options(&mut body, server_id, profile_id, root_folder, tags);
    post(&base_url, &api_key, "/request", body).await
}

/// `seasons` is either an explicit list of season numbers or the literal
/// string `"all"` — Seerr's own `/request` endpoint accepts both (its
/// request-body type is `number[] | 'all'`), the latter being how its own
/// webui's "Request All Seasons" toggle is implemented. Passed through as
/// a bare `Value` rather than `Vec<i64>` so the frontend can send either
/// shape without this command needing to know which one it picked.
#[tauri::command]
pub async fn seerr_request_tv(
    base_url: String,
    api_key: String,
    tmdb_id: i64,
    seasons: Value,
    server_id: Option<i64>,
    profile_id: Option<i64>,
    root_folder: Option<String>,
    tags: Option<Vec<i64>>,
) -> Result<Value, SeerrApiError> {
    let mut body = serde_json::json!({ "mediaType": "tv", "mediaId": tmdb_id, "seasons": seasons });
    merge_request_options(&mut body, server_id, profile_id, root_folder, tags);
    post(&base_url, &api_key, "/request", body).await
}

/// Shared by both request commands — Seerr's `/request` body uses the same
/// field names (`serverId`, `profileId`, `rootFolder`, `tags`) for movies
/// and TV alike.
fn merge_request_options(
    body: &mut Value,
    server_id: Option<i64>,
    profile_id: Option<i64>,
    root_folder: Option<String>,
    tags: Option<Vec<i64>>,
) {
    let obj = body.as_object_mut().expect("body is always a JSON object");
    if let Some(v) = server_id {
        obj.insert("serverId".into(), serde_json::json!(v));
    }
    if let Some(v) = profile_id {
        obj.insert("profileId".into(), serde_json::json!(v));
    }
    if let Some(v) = root_folder {
        obj.insert("rootFolder".into(), serde_json::json!(v));
    }
    if let Some(v) = tags {
        obj.insert("tags".into(), serde_json::json!(v));
    }
}

// --- Request management (list/approve/decline/retry/delete) ---
//
// Seerr's own webui (RequestList) fetches this same `/request` list
// endpoint, then separately fetches `/movie/{tmdbId}` or `/tv/{tmdbId}` per
// row for title/poster (the request object itself only carries tmdbId, not
// any display fields) — mirrored here by having the frontend reuse the
// existing seerr_get_movie_details/seerr_get_tv_details commands per row
// rather than this module trying to enrich the list server-side.

/// `filter` is one of Seerr's own request-status filters: "all", "approved",
/// "pending", "unavailable", "failed", "completed", "available", "deleted".
/// `sort` is "added" (default, by id) or "modified". Mirrors the query
/// params Seerr's own RequestList component sends to this same endpoint.
#[tauri::command]
pub async fn seerr_get_requests(
    base_url: String,
    api_key: String,
    filter: Option<String>,
    take: Option<i64>,
    skip: Option<i64>,
    sort: Option<String>,
) -> Result<Value, SeerrApiError> {
    let mut query: Vec<(&str, String)> = vec![];
    if let Some(f) = filter {
        query.push(("filter", f));
    }
    query.push(("take", take.unwrap_or(20).to_string()));
    query.push(("skip", skip.unwrap_or(0).to_string()));
    if let Some(s) = sort {
        query.push(("sort", s));
    }
    get(&base_url, &api_key, "/request", &query).await
}

/// Counts per status bucket — populates the filter pills' badges without
/// having to page through the full list once just to count it. Seerr's own
/// webui calls this same `/request/count` endpoint for its sidebar badges.
#[tauri::command]
pub async fn seerr_get_request_count(base_url: String, api_key: String) -> Result<Value, SeerrApiError> {
    get(&base_url, &api_key, "/request/count", &[]).await
}

#[tauri::command]
pub async fn seerr_approve_request(
    base_url: String,
    api_key: String,
    request_id: i64,
) -> Result<Value, SeerrApiError> {
    post(&base_url, &api_key, &format!("/request/{request_id}/approve"), Value::Null).await
}

#[tauri::command]
pub async fn seerr_decline_request(
    base_url: String,
    api_key: String,
    request_id: i64,
) -> Result<Value, SeerrApiError> {
    post(&base_url, &api_key, &format!("/request/{request_id}/decline"), Value::Null).await
}

/// Re-sends a FAILED request to Radarr/Sonarr without the user having to
/// delete and re-request from scratch — same "Retry" action Seerr's own
/// webui exposes on a failed request row.
#[tauri::command]
pub async fn seerr_retry_request(
    base_url: String,
    api_key: String,
    request_id: i64,
) -> Result<Value, SeerrApiError> {
    post(&base_url, &api_key, &format!("/request/{request_id}/retry"), Value::Null).await
}

/// Shared by seerr_delete_request/seerr_delete_media — both are plain
/// `DELETE` calls with no request body and a 2xx-no-content success
/// response, just against different paths. `path` already includes
/// anything past `/api/v1` (id segments, query string).
async fn delete_no_body(base_url: &str, api_key: &str, path: &str) -> Result<(), SeerrApiError> {
    SEERR.request_no_body(DEFAULT_TIMEOUT, Method::DELETE, base_url, api_key, path).await
}

/// Deletes the request record itself (Seerr's own "Delete Request" — not to
/// be confused with removing the downloaded media, which is
/// seerr_delete_media below). Used for both "cancel my own pending request"
/// and "remove a declined/failed request from the list".
#[tauri::command]
pub async fn seerr_delete_request(
    base_url: String,
    api_key: String,
    request_id: i64,
) -> Result<(), SeerrApiError> {
    delete_no_body(&base_url, &api_key, &format!("/request/{request_id}")).await
}

/// Removes the actual media from Radarr/Sonarr — Seerr's own "Delete Media"
/// (confirmed against server/routes/media.ts's `DELETE /media/:id/file`
/// and server/api/servarr/radarr.ts's removeMovie, which calls Radarr's own
/// `DELETE /movie/:id?deleteFiles=true&addImportExclusion=false`; Sonarr's
/// removeSeries follows the same deleteFiles=true pattern). This is
/// destructive — it deletes downloaded files on disk, not just Seerr's
/// bookkeeping — distinct from seerr_delete_request, which only removes the
/// request record and leaves any already-downloaded media untouched.
///
/// `media_id` is the Seerr **Media** entity's own id (`request.media.id`),
/// NOT the tmdbId every other command here takes — Seerr's `/media/:id/file`
/// route is keyed by its own Media row, not TMDB's id space. `is4k` selects
/// which of the media's two (SD/4K) Radarr-or-Sonarr-side entries to remove.
#[tauri::command]
pub async fn seerr_delete_media(
    base_url: String,
    api_key: String,
    media_id: i64,
    is4k: bool,
) -> Result<(), SeerrApiError> {
    delete_no_body(
        &base_url,
        &api_key,
        &format!("/media/{media_id}/file?is4k={is4k}"),
    )
    .await
}
