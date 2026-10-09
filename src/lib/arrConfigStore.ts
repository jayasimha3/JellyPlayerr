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

export async function getArrConfig(): Promise<ArrConfig> {
  return invoke<ArrConfig>("get_arr_config");
}

export async function saveArrConfig(config: ArrConfig): Promise<void> {
  await invoke("save_arr_config", { config });
}

export async function getSonarrApiKey(): Promise<string | null> {
  return invoke<string | null>("get_arr_api_key", { integration: "sonarr" });
}

export async function saveSonarrApiKey(apiKey: string): Promise<void> {
  await invoke("save_arr_api_key", { integration: "sonarr", apiKey });
}

export async function deleteSonarrApiKey(): Promise<void> {
  await invoke("delete_arr_api_key", { integration: "sonarr" });
}

/**
 * Loads the full Sonarr connection (base_url + api_key) in one call, for
 * every screen besides Settings that just needs "am I configured, and what
 * do I call". Returns null if not configured or disabled.
 */
export async function getSonarrConnection(): Promise<{ baseUrl: string; apiKey: string } | null> {
  const config = await getArrConfig();
  if (!config.sonarr || !config.sonarr.enabled) return null;
  const apiKey = await getSonarrApiKey();
  if (!apiKey) return null;
  return { baseUrl: config.sonarr.base_url, apiKey };
}

export async function getRadarrApiKey(): Promise<string | null> {
  return invoke<string | null>("get_arr_api_key", { integration: "radarr" });
}

export async function saveRadarrApiKey(apiKey: string): Promise<void> {
  await invoke("save_arr_api_key", { integration: "radarr", apiKey });
}

export async function deleteRadarrApiKey(): Promise<void> {
  await invoke("delete_arr_api_key", { integration: "radarr" });
}

/** Same as getSonarrConnection, for Radarr. */
export async function getRadarrConnection(): Promise<{ baseUrl: string; apiKey: string } | null> {
  const config = await getArrConfig();
  if (!config.radarr || !config.radarr.enabled) return null;
  const apiKey = await getRadarrApiKey();
  if (!apiKey) return null;
  return { baseUrl: config.radarr.base_url, apiKey };
}

export async function getSeerrApiKey(): Promise<string | null> {
  return invoke<string | null>("get_arr_api_key", { integration: "seerr" });
}

export async function saveSeerrApiKey(apiKey: string): Promise<void> {
  await invoke("save_arr_api_key", { integration: "seerr", apiKey });
}

export async function deleteSeerrApiKey(): Promise<void> {
  await invoke("delete_arr_api_key", { integration: "seerr" });
}

/** Same as getSonarrConnection, for Seerr. */
export async function getSeerrConnection(): Promise<{ baseUrl: string; apiKey: string } | null> {
  const config = await getArrConfig();
  if (!config.seerr || !config.seerr.enabled) return null;
  const apiKey = await getSeerrApiKey();
  if (!apiKey) return null;
  return { baseUrl: config.seerr.base_url, apiKey };
}

export async function getProwlarrApiKey(): Promise<string | null> {
  return invoke<string | null>("get_arr_api_key", { integration: "prowlarr" });
}

export async function saveProwlarrApiKey(apiKey: string): Promise<void> {
  await invoke("save_arr_api_key", { integration: "prowlarr", apiKey });
}

export async function deleteProwlarrApiKey(): Promise<void> {
  await invoke("delete_arr_api_key", { integration: "prowlarr" });
}

/** Same as getSonarrConnection, for Prowlarr. */
export async function getProwlarrConnection(): Promise<{ baseUrl: string; apiKey: string } | null> {
  const config = await getArrConfig();
  if (!config.prowlarr || !config.prowlarr.enabled) return null;
  const apiKey = await getProwlarrApiKey();
  if (!apiKey) return null;
  return { baseUrl: config.prowlarr.base_url, apiKey };
}
