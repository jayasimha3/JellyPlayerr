// Radarr API v3 client wrapper. Mirrors lib/sonarr.ts exactly — all
// requests happen in Rust (src-tauri/src/radarr.rs) for the same CORS/
// secret-key reasons, so this module is just typed `invoke()` calls plus
// the same error-class split.
import { invoke } from "@tauri-apps/api/core";

export class RadarrUnreachableError extends Error {
  constructor(message = "Could not reach Radarr. Check the URL and your network connection.") {
    super(message);
    this.name = "RadarrUnreachableError";
  }
}

export class RadarrUnauthorizedError extends Error {
  constructor(message = "Radarr rejected the API key.") {
    super(message);
    this.name = "RadarrUnauthorizedError";
  }
}

export class RadarrNotFoundError extends Error {
  constructor(message = "Not found in Radarr.") {
    super(message);
    this.name = "RadarrNotFoundError";
  }
}

/** Same {kind, message} normalization as lib/sonarr.ts's toSonarrError. */
function toRadarrError(err: unknown): Error {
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
      return new RadarrUnreachableError(message);
    case "Unauthorized":
      return new RadarrUnauthorizedError(message);
    case "NotFound":
      return new RadarrNotFoundError(message);
    default:
      return new Error(message || "Radarr request failed.");
  }
}

async function call<T>(command: string, args: Record<string, unknown>): Promise<T> {
  try {
    return await invoke<T>(command, args);
  } catch (err) {
    throw toRadarrError(err);
  }
}

// --- Types (subset of Radarr v3's fields actually used by the UI, same
// passthrough approach as lib/sonarr.ts) ---

export interface RadarrImage {
  coverType: string;
  remoteUrl?: string;
  url?: string;
}

export interface RadarrMovieFile {
  id: number;
  size: number;
  quality?: { quality: { name: string } };
  [key: string]: unknown;
}

export type RadarrMovieStatus = "tba" | "announced" | "inCinemas" | "released" | "deleted";

export interface RadarrMovieStatistics {
  sizeOnDisk?: number;
}

export interface RadarrMovie {
  id: number;
  title: string;
  sortTitle?: string;
  status: RadarrMovieStatus;
  overview?: string;
  studio?: string;
  year?: number;
  path?: string;
  qualityProfileId: number;
  minimumAvailability?: string;
  monitored: boolean;
  isAvailable?: boolean;
  rootFolderPath?: string;
  tags?: number[];
  tmdbId: number;
  imdbId?: string;
  titleSlug?: string;
  images: RadarrImage[];
  movieFile?: RadarrMovieFile;
  hasFile: boolean;
  sizeOnDisk?: number;
  statistics?: RadarrMovieStatistics;
  added?: string;
  inCinemas?: string;
  physicalRelease?: string;
  digitalRelease?: string;
  runtime?: number;
  genres?: string[];
  [key: string]: unknown;
}

export interface RadarrQualityProfile {
  id: number;
  name: string;
}

export interface RadarrRootFolder {
  id: number;
  path: string;
}

export interface RadarrTag {
  id: number;
  label: string;
}

export interface RadarrQueueItem {
  id: number;
  movieId?: number;
  movie?: { title: string };
  quality?: { quality: { name: string } };
  size: number;
  sizeleft: number;
  timeleft?: string;
  status: string;
  trackedDownloadStatus?: string;
  trackedDownloadState?: string;
  statusMessages?: { title: string; messages: string[] }[];
  protocol?: string;
  downloadId?: string;
  [key: string]: unknown;
}

export interface RadarrHistoryRecord {
  id: number;
  movieId?: number;
  sourceTitle: string;
  eventType: string;
  date: string;
  movie?: { title: string };
  data?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface RadarrHistoryPage {
  records: RadarrHistoryRecord[];
  totalRecords: number;
}

/** One candidate file from `GET /manualimport` for a given queue item's download. */
export interface RadarrManualImportItem {
  id: number;
  path: string;
  relativePath?: string;
  folderName?: string;
  name?: string;
  size: number;
  movie?: { id: number; title: string };
  movieFileId?: number;
  quality?: { quality: { name: string } };
  languages?: { id: number; name: string }[];
  releaseGroup?: string;
  downloadId?: string;
  indexerFlags?: number;
  rejections?: { reason: string }[];
  [key: string]: unknown;
}

export interface RadarrCalendarEntry {
  id: number;
  title: string;
  year?: number;
  inCinemas?: string;
  physicalRelease?: string;
  digitalRelease?: string;
  hasFile: boolean;
  monitored: boolean;
  images: RadarrImage[];
  [key: string]: unknown;
}

export interface RadarrReleaseLanguage {
  id: number;
  name: string;
}

export interface RadarrRelease {
  guid: string;
  indexerId: number;
  indexer: string;
  title: string;
  size: number;
  seeders?: number;
  leechers?: number;
  age: number;
  ageHours?: number;
  ageMinutes?: number;
  rejected: boolean;
  rejections?: string[];
  quality: { quality: { name: string } };
  languages?: RadarrReleaseLanguage[];
  protocol: string;
  [key: string]: unknown;
}

export interface RadarrSystemStatus {
  version: string;
  app_data: string | null;
}

/** One entry from `GET /health` — same shape as Sonarr's, see lib/sonarr.ts's SonarrHealthCheck. */
export interface RadarrHealthCheck {
  source: string;
  type: "ok" | "notice" | "warning" | "error";
  message: string;
  wikiUrl?: string;
}

// --- Commands ---

export function testConnection(baseUrl: string, apiKey: string): Promise<RadarrSystemStatus> {
  return call("radarr_test_connection", { baseUrl, apiKey });
}

export function getHealth(baseUrl: string, apiKey: string): Promise<RadarrHealthCheck[]> {
  return call("radarr_get_health", { baseUrl, apiKey });
}

export function getMovies(baseUrl: string, apiKey: string): Promise<RadarrMovie[]> {
  return call("radarr_get_movies", { baseUrl, apiKey });
}

/** The library movie with this TMDB id, if any — filtered server-side, so it doesn't download the whole library. */
export async function findMovieByTmdbId(baseUrl: string, apiKey: string, tmdbId: number): Promise<RadarrMovie | undefined> {
  const matches: RadarrMovie[] = await call("radarr_get_movies", { baseUrl, apiKey, tmdbId });
  return matches.find((m) => m.tmdbId === tmdbId);
}

export function getMovieDetail(baseUrl: string, apiKey: string, movieId: number): Promise<RadarrMovie> {
  return call("radarr_get_movie_detail", { baseUrl, apiKey, movieId });
}

export function updateMovie(baseUrl: string, apiKey: string, movie: RadarrMovie): Promise<RadarrMovie> {
  return call("radarr_update_movie", { baseUrl, apiKey, movie });
}

export function deleteMovie(
  baseUrl: string,
  apiKey: string,
  movieId: number,
  deleteFiles: boolean,
): Promise<void> {
  return call("radarr_delete_movie", { baseUrl, apiKey, movieId, deleteFiles });
}

export function searchMovie(baseUrl: string, apiKey: string, movieId: number): Promise<unknown> {
  return call("radarr_command_movie_search", { baseUrl, apiKey, movieId });
}

export function getReleasesForMovie(
  baseUrl: string,
  apiKey: string,
  movieId: number,
): Promise<RadarrRelease[]> {
  return call("radarr_get_releases_for_movie", { baseUrl, apiKey, movieId });
}

export function grabRelease(baseUrl: string, apiKey: string, release: RadarrRelease): Promise<unknown> {
  return call("radarr_grab_release", { baseUrl, apiKey, release });
}

export function getManualImportItems(
  baseUrl: string,
  apiKey: string,
  downloadId: string,
): Promise<RadarrManualImportItem[]> {
  return call("radarr_get_manual_import_items", { baseUrl, apiKey, downloadId });
}

/**
 * `files` must already be in the `/command` ManualImport executor's shape
 * (flat `movieId`, not the nested `movie` object `getManualImportItems`
 * returns) — see ManualImportModal's `toCommandFile`.
 */
export function executeManualImport(
  baseUrl: string,
  apiKey: string,
  files: Record<string, unknown>[],
  importMode: "move" | "copy" = "move",
): Promise<unknown> {
  return call("radarr_execute_manual_import", { baseUrl, apiKey, files, importMode });
}

export function getQueue(baseUrl: string, apiKey: string): Promise<{ records: RadarrQueueItem[] }> {
  return call("radarr_get_queue", { baseUrl, apiKey });
}

export function removeQueueItem(
  baseUrl: string,
  apiKey: string,
  queueId: number,
  removeFromClient: boolean,
): Promise<void> {
  return call("radarr_remove_queue_item", { baseUrl, apiKey, queueId, removeFromClient });
}

export function getHistory(baseUrl: string, apiKey: string, movieId?: number): Promise<RadarrHistoryPage> {
  return call("radarr_get_history", { baseUrl, apiKey, movieId: movieId ?? null });
}

export function getCalendar(
  baseUrl: string,
  apiKey: string,
  start: string,
  end: string,
): Promise<RadarrCalendarEntry[]> {
  return call("radarr_get_calendar", { baseUrl, apiKey, start, end });
}

export function getQualityProfiles(baseUrl: string, apiKey: string): Promise<RadarrQualityProfile[]> {
  return call("radarr_get_quality_profiles", { baseUrl, apiKey });
}

export function getRootFolders(baseUrl: string, apiKey: string): Promise<RadarrRootFolder[]> {
  return call("radarr_get_root_folders", { baseUrl, apiKey });
}

export function getTags(baseUrl: string, apiKey: string): Promise<RadarrTag[]> {
  return call("radarr_get_tags", { baseUrl, apiKey });
}

export function createTag(baseUrl: string, apiKey: string, label: string): Promise<RadarrTag> {
  return call("radarr_create_tag", { baseUrl, apiKey, label });
}

/** Finds a poster-type image URL from a movie's `images` array, if any. */
export function getMoviePosterUrl(movie: RadarrMovie): string | undefined {
  return movie.images.find((img) => img.coverType === "poster")?.remoteUrl;
}

export function getMovieFanartUrl(movie: RadarrMovie): string | undefined {
  return movie.images.find((img) => img.coverType === "fanart")?.remoteUrl;
}
