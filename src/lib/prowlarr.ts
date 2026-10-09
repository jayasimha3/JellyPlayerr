// Prowlarr API v1 client wrapper. All requests happen in Rust
// (src-tauri/src/prowlarr.rs) for the same reasons as sonarr.ts/radarr.ts:
// no CORS headers from a default Prowlarr install, and the API key
// shouldn't live in renderer-reachable fetch calls.
import { invoke } from "@tauri-apps/api/core";

export class ProwlarrUnreachableError extends Error {
  constructor(message = "Could not reach Prowlarr. Check the URL and your network connection.") {
    super(message);
    this.name = "ProwlarrUnreachableError";
  }
}

export class ProwlarrUnauthorizedError extends Error {
  constructor(message = "Prowlarr rejected the API key.") {
    super(message);
    this.name = "ProwlarrUnauthorizedError";
  }
}

export class ProwlarrNotFoundError extends Error {
  constructor(message = "Not found in Prowlarr.") {
    super(message);
    this.name = "ProwlarrNotFoundError";
  }
}

/** Same {kind, message}-or-plain-string normalization as sonarr.ts's toSonarrError. */
function toProwlarrError(err: unknown): Error {
  let kind: string | undefined;
  let message: string | undefined;

  if (typeof err === "object" && err !== null && "kind" in err) {
    kind = String((err as { kind: unknown }).kind);
    message = String((err as { message?: unknown }).message ?? "");
  } else if (typeof err === "string") {
    try {
      const parsed = JSON.parse(err);
      kind = parsed?.kind;
      message = parsed?.message;
    } catch {
      message = err;
    }
  }

  switch (kind) {
    case "Unreachable":
      return new ProwlarrUnreachableError(message);
    case "Unauthorized":
      return new ProwlarrUnauthorizedError(message);
    case "NotFound":
      return new ProwlarrNotFoundError(message);
    default:
      return new Error(message || "Prowlarr request failed.");
  }
}

async function call<T>(command: string, args: Record<string, unknown>): Promise<T> {
  try {
    return await invoke<T>(command, args);
  } catch (err) {
    throw toProwlarrError(err);
  }
}

export interface ProwlarrSystemStatus {
  version: string;
}

/** A subset of Prowlarr's IndexerResource — only what the Maintenance page's indexer list shows. */
export interface ProwlarrIndexer {
  id: number;
  name: string;
  protocol: "usenet" | "torrent";
  enable: boolean;
  priority: number;
}

/**
 * Prowlarr's own health concept for an indexer: `GET /indexer` carries no
 * live status, just config, so per-row health is derived client-side by
 * joining this (`GET /indexerstatus`, keyed by indexerId — only indexers
 * with a back-off record show up here at all) against each indexer's
 * `enable` flag. `disabledTill` in the future means Prowlarr is currently
 * backing off that indexer after repeated failures.
 */
export interface ProwlarrIndexerStatus {
  indexerId: number;
  disabledTill?: string | null;
  mostRecentFailure?: string | null;
}

export async function testConnection(baseUrl: string, apiKey: string): Promise<ProwlarrSystemStatus> {
  return call("prowlarr_test_connection", { baseUrl, apiKey });
}

export async function getIndexers(baseUrl: string, apiKey: string): Promise<ProwlarrIndexer[]> {
  return call("prowlarr_get_indexers", { baseUrl, apiKey });
}

export async function getIndexerStatus(baseUrl: string, apiKey: string): Promise<ProwlarrIndexerStatus[]> {
  return call("prowlarr_get_indexer_status", { baseUrl, apiKey });
}

/**
 * Prowlarr returns 200 with an empty validation-failure list on success, and
 * 400 plus a list of {errorMessage} objects (via ProwlarrApiError::Other,
 * since it's not a 401/403/404) when the indexer itself rejects the test —
 * this surfaces as a thrown Error either way, which the caller catches to
 * show the row's failure reason.
 */
export async function testIndexer(baseUrl: string, apiKey: string, indexerId: number): Promise<void> {
  await call("prowlarr_test_indexer", { baseUrl, apiKey, indexerId });
}

export async function testAllIndexers(baseUrl: string, apiKey: string): Promise<void> {
  await call("prowlarr_test_all_indexers", { baseUrl, apiKey });
}
