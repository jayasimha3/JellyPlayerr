// Thin wrapper around the Rust-side server list + keychain commands.
import { invoke } from "@tauri-apps/api/core";

export interface SavedServer {
  id: string;
  name: string;
  url: string;
}

export interface StoredCredential {
  user_id: string;
  access_token: string;
}

export function listServers(): Promise<SavedServer[]> {
  return invoke("list_servers");
}

export function saveServer(name: string, url: string): Promise<SavedServer> {
  return invoke("save_server", { name, url });
}

export function renameServer(id: string, name: string): Promise<void> {
  return invoke("rename_server", { id, name });
}

export function deleteServer(id: string): Promise<void> {
  return invoke("delete_server", { id });
}

export function saveToken(
  serverId: string,
  userId: string,
  accessToken: string,
): Promise<void> {
  return invoke("save_token", { serverId, userId, accessToken });
}

export function getToken(serverId: string): Promise<StoredCredential | null> {
  return invoke("get_token", { serverId });
}

export function deleteToken(serverId: string): Promise<void> {
  return invoke("delete_token", { serverId });
}

/** The most recently signed-in server id: restores its saved session on launch, and preselects it on the login screen. */
const LAST_SERVER_KEY = "jellyplayerr-last-server-id";

export function getLastServerId(): string | null {
  return localStorage.getItem(LAST_SERVER_KEY);
}

export function setLastServerId(serverId: string): void {
  localStorage.setItem(LAST_SERVER_KEY, serverId);
}
