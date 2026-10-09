//! One process-wide HTTP client shared by the Sonarr/Radarr/Seerr/Prowlarr
//! modules.
//!
//! Each of those used to build a fresh `reqwest::Client` per request so it
//! could pick its own timeout — but a Client owns the connection pool and
//! the rustls config (root store included), so that meant reloading the
//! root store and doing a full TCP+TLS handshake on every single call, with
//! no keep-alive reuse even for the 3-4 parallel requests one screen fires
//! at the same host. Timeouts are per-request instead (`RequestBuilder::
//! timeout`), carried by `TimedClient`, so every module keeps its own
//! default/search/test budgets on top of the one shared pool.

use std::sync::OnceLock;
use std::time::Duration;

const USER_AGENT: &str = "JellyPlayerr";

fn shared() -> Result<&'static reqwest::Client, String> {
    static CLIENT: OnceLock<Result<reqwest::Client, String>> = OnceLock::new();
    CLIENT
        .get_or_init(|| {
            reqwest::Client::builder()
                .user_agent(USER_AGENT)
                .build()
                .map_err(|e| format!("could not build HTTP client: {e}"))
        })
        .as_ref()
        .map_err(Clone::clone)
}

/// The shared client plus the timeout every request built from it gets.
pub struct TimedClient {
    inner: &'static reqwest::Client,
    timeout: Duration,
}

impl TimedClient {
    pub fn request(&self, method: reqwest::Method, url: &str) -> reqwest::RequestBuilder {
        self.inner.request(method, url).timeout(self.timeout)
    }
}

pub fn client_with_timeout(timeout: Duration) -> Result<TimedClient, String> {
    shared().map(|inner| TimedClient { inner, timeout })
}
