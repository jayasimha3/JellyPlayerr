// Jellyseerr API v1 client wrapper. Mirrors lib/radarr.ts / lib/sonarr.ts —
// all requests happen in Rust (src-tauri/src/jellyseerr.rs) for the same
// CORS/secret-key reasons, so this module is just typed `invoke()` calls
// plus the same error-class split.
import { invoke } from "@tauri-apps/api/core";

export class JellyseerrUnreachableError extends Error {
  constructor(message = "Could not reach Jellyseerr. Check the URL and your network connection.") {
    super(message);
    this.name = "JellyseerrUnreachableError";
  }
}

export class JellyseerrUnauthorizedError extends Error {
  constructor(message = "Jellyseerr rejected the API key.") {
    super(message);
    this.name = "JellyseerrUnauthorizedError";
  }
}

export class JellyseerrNotFoundError extends Error {
  constructor(message = "Not found in Jellyseerr.") {
    super(message);
    this.name = "JellyseerrNotFoundError";
  }
}

/** Same {kind, message} normalization as lib/radarr.ts's toRadarrError. */
function toJellyseerrError(err: unknown): Error {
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
      return new JellyseerrUnreachableError(message);
    case "Unauthorized":
      return new JellyseerrUnauthorizedError(message);
    case "NotFound":
      return new JellyseerrNotFoundError(message);
    default:
      return new Error(message || "Jellyseerr request failed.");
  }
}

async function call<T>(command: string, args: Record<string, unknown>): Promise<T> {
  try {
    return await invoke<T>(command, args);
  } catch (err) {
    throw toJellyseerrError(err);
  }
}

// --- Types (subset of Jellyseerr's fields actually used by the UI) ---

export type JellyseerrMediaType = "movie" | "tv";

/**
 * Jellyseerr's own numeric media status: 1 unknown, 2 pending, 3 processing
 * (approved/requested, not yet available), 4 partially available (some but
 * not all seasons/episodes), 5 available. Mirrors
 * server/constants/media.ts's MediaStatus enum in Jellyseerr itself.
 */
export enum JellyseerrMediaStatus {
  Unknown = 1,
  Pending = 2,
  Processing = 3,
  PartiallyAvailable = 4,
  Available = 5,
}

export interface JellyseerrSeasonInfo {
  seasonNumber: number;
  status: JellyseerrMediaStatus;
}

/** Present only once Jellyseerr already knows about a title (i.e. it's been searched/requested before). */
export interface JellyseerrMediaInfo {
  status: JellyseerrMediaStatus;
  seasons?: JellyseerrSeasonInfo[];
  [key: string]: unknown;
}

export interface JellyseerrSearchResult {
  id: number;
  mediaType: JellyseerrMediaType | "person";
  title?: string;
  name?: string;
  releaseDate?: string;
  firstAirDate?: string;
  posterPath?: string;
  overview?: string;
  mediaInfo?: JellyseerrMediaInfo;
  [key: string]: unknown;
}

export interface JellyseerrSearchResponse {
  page: number;
  totalPages: number;
  totalResults: number;
  results: JellyseerrSearchResult[];
}

export interface JellyseerrSeasonDetail {
  seasonNumber: number;
  name: string;
  episodeCount: number;
}

export interface JellyseerrTvDetail {
  id: number;
  name: string;
  seasons: JellyseerrSeasonDetail[];
  mediaInfo?: JellyseerrMediaInfo;
  [key: string]: unknown;
}

export interface JellyseerrMovieDetail {
  id: number;
  title: string;
  mediaInfo?: JellyseerrMediaInfo;
  [key: string]: unknown;
}

export interface JellyseerrStatus {
  version: string;
}

// --- Commands ---

export function testConnection(baseUrl: string, apiKey: string): Promise<JellyseerrStatus> {
  return call("jellyseerr_test_connection", { baseUrl, apiKey });
}

export function search(baseUrl: string, apiKey: string, query: string): Promise<JellyseerrSearchResponse> {
  return call("jellyseerr_search", { baseUrl, apiKey, query });
}

export function getMovieDetails(baseUrl: string, apiKey: string, tmdbId: number): Promise<JellyseerrMovieDetail> {
  return call("jellyseerr_get_movie_details", { baseUrl, apiKey, tmdbId });
}

export function getTvDetails(baseUrl: string, apiKey: string, tmdbId: number): Promise<JellyseerrTvDetail> {
  return call("jellyseerr_get_tv_details", { baseUrl, apiKey, tmdbId });
}

export function requestMovie(baseUrl: string, apiKey: string, tmdbId: number): Promise<unknown> {
  return call("jellyseerr_request_movie", { baseUrl, apiKey, tmdbId });
}

export function requestTv(baseUrl: string, apiKey: string, tmdbId: number, seasons: number[]): Promise<unknown> {
  return call("jellyseerr_request_tv", { baseUrl, apiKey, tmdbId, seasons });
}

/** Builds a full TMDB poster URL from the `posterPath` search results carry (TMDB's own image CDN, no auth needed). */
export function getPosterUrl(posterPath: string | undefined, width = 300): string | undefined {
  if (!posterPath) return undefined;
  return `https://image.tmdb.org/t/p/w${width}${posterPath}`;
}
