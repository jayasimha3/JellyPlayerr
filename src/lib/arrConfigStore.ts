// Thin wrapper around the Rust-side arr-stack config/credential commands
// (src-tauri/src/arr_config.rs, src-tauri/src/credentials.rs). Same split as
// Jellyfin's own server list/credentials: base_url is non-secret and lives
// in a plain JSON file; the API key is secret and lives in the OS keychain.
// Jellyseerr rides along here too (see arr_config.rs) even though it isn't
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
  jellyseerr: ArrServerConfig | null;
}

export const DEFAULT_ARR_CONFIG: ArrConfig = {
  sonarr: null,
  radarr: null,
  jellyseerr: null,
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

export async function getJellyseerrApiKey(): Promise<string | null> {
  return invoke<string | null>("get_arr_api_key", { integration: "jellyseerr" });
}

export async function saveJellyseerrApiKey(apiKey: string): Promise<void> {
  await invoke("save_arr_api_key", { integration: "jellyseerr", apiKey });
}

export async function deleteJellyseerrApiKey(): Promise<void> {
  await invoke("delete_arr_api_key", { integration: "jellyseerr" });
}

/** Same as getSonarrConnection, for Jellyseerr. */
export async function getJellyseerrConnection(): Promise<{ baseUrl: string; apiKey: string } | null> {
  const config = await getArrConfig();
  if (!config.jellyseerr || !config.jellyseerr.enabled) return null;
  const apiKey = await getJellyseerrApiKey();
  if (!apiKey) return null;
  return { baseUrl: config.jellyseerr.base_url, apiKey };
}
