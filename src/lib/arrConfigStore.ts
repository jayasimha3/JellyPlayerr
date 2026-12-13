// Thin wrapper around the Rust-side arr-stack config/credential commands
// (src-tauri/src/arr_config.rs, src-tauri/src/credentials.rs). Same split as
// Jellyfin's own server list/credentials: base_url is non-secret and lives
// in a plain JSON file; the API key is secret and lives in the OS keychain.
// Seerr rides along here too (see arr_config.rs) even though it isn't
// actually part of the "arr stack" — same base_url+enabled shape, same
// keychain-key convention, no reason to duplicate this module for it.
import { invoke } from "@tauri-apps/api/core";

export interface ArrServerConfig {
  base_url: string;
  enabled: boolean;
  /** Seerr only: fetch Rotten Tomatoes/IMDb ratings for detail pages. Unset means on — only an explicit `false` turns it off. */
  show_ratings?: boolean;
}

export interface ArrConfig {
  /**
   * Shared host (scheme + hostname, no port — e.g. "http://192.168.1.50")
   * that each service's card defaults its URL to, since the arr stack is
   * usually one box with each app on its own port. Each service still
   * stores its own full base_url (see ArrServerConfig) so nothing
   * downstream (sonarr.rs, radarr.rs, etc.) needs to know about this split
   * — it's purely a Settings-UI convenience for composing that base_url.
   */
  shared_address: string | null;
  sonarr: ArrServerConfig | null;
  radarr: ArrServerConfig | null;
  seerr: ArrServerConfig | null;
  prowlarr: ArrServerConfig | null;
}

export const DEFAULT_ARR_CONFIG: ArrConfig = {
  shared_address: null,
  sonarr: null,
  radarr: null,
  seerr: null,
  prowlarr: null,
};

/** Default port each service listens on — used to compose base_url from the shared address. */
export const ARR_DEFAULT_PORTS = {
  sonarr: 8989,
  radarr: 7878,
  seerr: 5055,
  prowlarr: 9696,
} as const;

/**
 * Splits a full base_url like "http://192.168.1.50:8989" into its host
 * ("http://192.168.1.50") and port (8989), for pre-filling the Settings UI's
 * per-card port field and for detecting whether a card's URL still matches
 * the shared address (vs. having been overridden to a different host).
 */
export function splitAddressAndPort(baseUrl: string): { address: string; port: number | null } {
  try {
    const url = new URL(baseUrl);
    const port = url.port ? Number(url.port) : null;
    url.port = "";
    const address = url.toString().replace(/\/$/, "");
    return { address, port };
  } catch {
    return { address: baseUrl, port: null };
  }
}

/** Composes a full base_url from a shared/override address plus a port. */
export function composeBaseUrl(address: string, port: number | null): string {
  const trimmed = address.replace(/\/$/, "");
  if (port === null) return trimmed;
  try {
    const url = new URL(trimmed);
    url.port = String(port);
    return url.toString().replace(/\/$/, "");
  } catch {
    return trimmed;
  }
}

// Frontend-side cache of the config and API keys. Every write to either goes
// through this module (save/delete below), so it's invalidated exactly when
// the backing data changes — no TTL needed. Caching the promise (not the
// value) also dedupes concurrent callers, e.g. several connection hooks
// mounting on the same screen. A rejected read is evicted so the next call
// retries instead of replaying the failure forever.
let configPromise: Promise<ArrConfig> | null = null;
const apiKeyPromises = new Map<ArrIntegration, Promise<string | null>>();
const configListeners = new Set<(config: ArrConfig) => void>();

export type ArrIntegration = "sonarr" | "radarr" | "seerr" | "prowlarr";

/** What every non-Settings screen needs to call an integration. */
export type ArrConnection = { baseUrl: string; apiKey: string };

export function getArrConfig(): Promise<ArrConfig> {
  if (!configPromise) {
    const promise = invoke<ArrConfig>("get_arr_config");
    configPromise = promise;
    promise.catch(() => {
      if (configPromise === promise) configPromise = null;
    });
  }
  return configPromise;
}

export async function saveArrConfig(config: ArrConfig): Promise<void> {
  try {
    await invoke("save_arr_config", { config });
  } finally {
    // Dropped even on failure — a partial write leaves the file state unknown.
    configPromise = null;
  }
  configListeners.forEach((listener) => listener(config));
}

/** Called with the new config after every successful saveArrConfig. Returns an unsubscribe function. */
export function subscribeArrConfig(listener: (config: ArrConfig) => void): () => void {
  configListeners.add(listener);
  return () => {
    configListeners.delete(listener);
  };
}

function getApiKey(integration: ArrIntegration): Promise<string | null> {
  let promise = apiKeyPromises.get(integration);
  if (!promise) {
    const fresh = invoke<string | null>("get_arr_api_key", { integration });
    promise = fresh;
    apiKeyPromises.set(integration, fresh);
    fresh.catch(() => {
      if (apiKeyPromises.get(integration) === fresh) apiKeyPromises.delete(integration);
    });
  }
  return promise;
}

async function saveApiKey(integration: ArrIntegration, apiKey: string): Promise<void> {
  try {
    await invoke("save_arr_api_key", { integration, apiKey });
  } finally {
    apiKeyPromises.delete(integration);
  }
}

async function deleteApiKey(integration: ArrIntegration): Promise<void> {
  try {
    await invoke("delete_arr_api_key", { integration });
  } finally {
    apiKeyPromises.delete(integration);
  }
}

export function getSonarrApiKey(): Promise<string | null> {
  return getApiKey("sonarr");
}

export function saveSonarrApiKey(apiKey: string): Promise<void> {
  return saveApiKey("sonarr", apiKey);
}

export function deleteSonarrApiKey(): Promise<void> {
  return deleteApiKey("sonarr");
}

/**
 * Loads an integration's full connection (base_url + api_key) in one call,
 * for every screen besides Settings that just needs "am I configured, and
 * what do I call". Returns null if not configured or disabled.
 */
export async function getArrConnection(integration: ArrIntegration): Promise<ArrConnection | null> {
  const server = (await getArrConfig())[integration];
  if (!server || !server.enabled) return null;
  const apiKey = await getApiKey(integration);
  if (!apiKey) return null;
  return { baseUrl: server.base_url, apiKey };
}

export function getRadarrApiKey(): Promise<string | null> {
  return getApiKey("radarr");
}

export function saveRadarrApiKey(apiKey: string): Promise<void> {
  return saveApiKey("radarr", apiKey);
}

export function deleteRadarrApiKey(): Promise<void> {
  return deleteApiKey("radarr");
}

export function getSeerrApiKey(): Promise<string | null> {
  return getApiKey("seerr");
}

export function saveSeerrApiKey(apiKey: string): Promise<void> {
  return saveApiKey("seerr", apiKey);
}

export function deleteSeerrApiKey(): Promise<void> {
  return deleteApiKey("seerr");
}

export function getProwlarrApiKey(): Promise<string | null> {
  return getApiKey("prowlarr");
}

export function saveProwlarrApiKey(apiKey: string): Promise<void> {
  return saveApiKey("prowlarr", apiKey);
}

export function deleteProwlarrApiKey(): Promise<void> {
  return deleteApiKey("prowlarr");
}
