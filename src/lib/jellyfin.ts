// Jellyfin SDK wrapper: client/device identity, connectivity checks, and auth.
import { Jellyfin, type Api } from "@jellyfin/sdk";
import { getSystemApi } from "@jellyfin/sdk/lib/utils/api/system-api";
import { getAuthenticationApi } from "@jellyfin/sdk/lib/utils/api/authentication-api";
import { getSessionApi } from "@jellyfin/sdk/lib/utils/api/session-api";

const APP_NAME = "JellyPlayerr";
const APP_VERSION = "0.1.0";
const DEVICE_ID_KEY = "jellyplayerr-device-id";

function getDeviceId(): string {
  let id = localStorage.getItem(DEVICE_ID_KEY);
  if (!id) {
    id = crypto.randomUUID();
    localStorage.setItem(DEVICE_ID_KEY, id);
  }
  return id;
}

/** Shared SDK instance: identifies this app/device to any server it talks to. */
export const jellyfin = new Jellyfin({
  clientInfo: { name: APP_NAME, version: APP_VERSION },
  deviceInfo: { id: getDeviceId(), name: "JellyPlayerr Desktop" },
});

export class ServerUnreachableError extends Error {
  constructor(message = "Could not reach the server. Check the URL and your network connection.") {
    super(message);
    this.name = "ServerUnreachableError";
  }
}

export class InvalidCredentialsError extends Error {
  constructor(message = "Incorrect username or password.") {
    super(message);
    this.name = "InvalidCredentialsError";
  }
}

/** Normalizes user input (may be missing scheme/have trailing slash) into a base URL. */
export function normalizeServerUrl(input: string): string {
  let url = input.trim().replace(/\/+$/, "");
  if (!/^https?:\/\//i.test(url)) {
    url = `http://${url}`;
  }
  return url;
}

/**
 * Checks that a URL actually points at a reachable Jellyfin server by hitting
 * its public system info endpoint (no auth required). Throws ServerUnreachableError
 * on any network failure, timeout, or non-Jellyfin response.
 */
export async function checkServerReachable(
  url: string,
): Promise<{ serverName: string; version: string; id: string }> {
  const api = jellyfin.createApi(url);
  try {
    const response = await getSystemApi(api).getPublicSystemInfo({
      signal: AbortSignal.timeout(8000),
    });
    const info = response.data;
    if (!info || typeof info.Version !== "string") {
      throw new ServerUnreachableError("That URL did not respond like a Jellyfin server.");
    }
    return {
      serverName: info.ServerName ?? "Jellyfin Server",
      version: info.Version,
      id: info.Id ?? "",
    };
  } catch (err) {
    if (err instanceof ServerUnreachableError) throw err;
    throw new ServerUnreachableError();
  }
}

/**
 * Authenticates a user against a server. Distinguishes network failure
 * (ServerUnreachableError) from bad credentials (InvalidCredentialsError)
 * so the UI can show the right message instead of one generic error.
 */
export async function authenticate(
  serverUrl: string,
  username: string,
  password: string,
): Promise<{ api: Api; userId: string; accessToken: string }> {
  const api = jellyfin.createApi(serverUrl);
  try {
    const response = await getAuthenticationApi(api).authenticateUserByName({
      authenticateUserByName: { Username: username, Pw: password },
    });
    const result = response.data;
    const userId = result.User?.Id;
    const accessToken = result.AccessToken;
    if (!userId || !accessToken) {
      throw new InvalidCredentialsError();
    }
    return { api, userId, accessToken };
  } catch (err) {
    if (err instanceof InvalidCredentialsError) throw err;
    const status = (err as { response?: { status?: number } } | null)?.response?.status;
    if (status === 401 || status === 400) {
      throw new InvalidCredentialsError();
    }
    throw new ServerUnreachableError();
  }
}

/** Builds an authenticated Api instance from a stored server + token. */
export function createAuthenticatedApi(serverUrl: string, accessToken: string): Api {
  return jellyfin.createApi(serverUrl, accessToken);
}

/**
 * Revokes the access token server-side (`POST /Sessions/Logout`) so it
 * stops working and the device drops off the server's session list —
 * deleting it from the keychain alone leaves it valid forever. Best-effort:
 * a short timeout and swallowed errors, so an unreachable server never
 * blocks logging out locally.
 */
export async function revokeSession(api: Api): Promise<void> {
  try {
    await getSessionApi(api).reportSessionEnded({ timeout: 5000 });
  } catch {
    // Server down or token already invalid — nothing left to revoke.
  }
}
