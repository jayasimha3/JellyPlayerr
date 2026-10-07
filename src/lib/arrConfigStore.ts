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
  sonarr: ArrServerConfig | null;
  radarr: ArrServerConfig | null;
  seerr: ArrServerConfig | null;
}

export const DEFAULT_ARR_CONFIG: ArrConfig = {
  sonarr: null,
  radarr: null,
  seerr: null,
};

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
