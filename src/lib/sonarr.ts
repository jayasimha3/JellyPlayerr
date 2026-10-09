// Sonarr API v3 client wrapper. All requests actually happen in Rust
// (src-tauri/src/sonarr.rs) — Sonarr doesn't send CORS headers, and the API
// key shouldn't live in renderer-reachable fetch calls — so this module is
// just typed `invoke()` calls plus the error-class split used throughout
// the app (see lib/jellyfin.ts's ServerUnreachableError/InvalidCredentialsError).
import { invoke } from "@tauri-apps/api/core";

export class SonarrUnreachableError extends Error {
  constructor(message = "Could not reach Sonarr. Check the URL and your network connection.") {
    super(message);
    this.name = "SonarrUnreachableError";
  }
}

export class SonarrUnauthorizedError extends Error {
  constructor(message = "Sonarr rejected the API key.") {
    super(message);
    this.name = "SonarrUnauthorizedError";
  }
}

export class SonarrNotFoundError extends Error {
  constructor(message = "Not found in Sonarr.") {
    super(message);
    this.name = "SonarrNotFoundError";
  }
}

/**
 * Rust's SonarrApiError serializes as either a plain string (Tauri's
 * default command-error path, used by e.g. a missing-field validation
 * error before any HTTP call happens) or, for actual API-call failures,
 * `invoke` rejects with the {kind, message} JSON `sonarr.rs` produces.
 * Tauri passes whatever the command returned as the rejection value
 * (already parsed if it was JSON-shaped), so we normalize both here.
 */
function toSonarrError(err: unknown): Error {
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
      return new SonarrUnreachableError(message);
    case "Unauthorized":
      return new SonarrUnauthorizedError(message);
    case "NotFound":
      return new SonarrNotFoundError(message);
    default:
      return new Error(message || "Sonarr request failed.");
  }
}

async function call<T>(command: string, args: Record<string, unknown>): Promise<T> {
  try {
    return await invoke<T>(command, args);
  } catch (err) {
    throw toSonarrError(err);
  }
}

// --- Types (subset of Sonarr v3's fields actually used by the UI; these
// objects are passed back to Rust mostly as opaque JSON blobs — e.g.
// updateSeries sends the whole SonarrSeries back — so fields this app
// doesn't read are still typed `unknown` passthroughs via index access
// rather than enumerated exhaustively.) ---

export interface SonarrImage {
  coverType: string;
  remoteUrl?: string;
  url?: string;
}

export interface SonarrSeasonStatistics {
  episodeFileCount: number;
  episodeCount: number;
  totalEpisodeCount: number;
  percentOfEpisodes: number;
}

export interface SonarrSeason {
  seasonNumber: number;
  monitored: boolean;
  statistics?: SonarrSeasonStatistics;
}

export interface SonarrSeriesStatistics {
  seasonCount: number;
  episodeFileCount: number;
  episodeCount: number;
  totalEpisodeCount: number;
  sizeOnDisk: number;
  percentOfEpisodes: number;
}

export type SonarrSeriesStatus = "continuing" | "ended" | "upcoming" | "deleted";

/** Mirrors Sonarr's own Series Type options on the Edit Series dialog. */
export type SonarrSeriesType = "standard" | "daily" | "anime";

export interface SonarrSeries {
  id: number;
  title: string;
  sortTitle?: string;
  status: SonarrSeriesStatus;
  overview?: string;
  network?: string;
  year?: number;
  path?: string;
  qualityProfileId: number;
  languageProfileId?: number;
  seasonFolder: boolean;
  seriesType?: SonarrSeriesType;
  monitored: boolean;
  monitorNewItems?: "all" | "none";
  rootFolderPath?: string;
  tags?: number[];
  tvdbId: number;
  tvMazeId?: number;
  imdbId?: string;
  titleSlug?: string;
  images: SonarrImage[];
  seasons: SonarrSeason[];
  statistics?: SonarrSeriesStatistics;
  added?: string;
  nextAiring?: string;
  previousAiring?: string;
  ended?: boolean;
  [key: string]: unknown;
}

export interface SonarrQualityProfile {
  id: number;
  name: string;
}

export interface SonarrRootFolder {
  id: number;
  path: string;
}

export interface SonarrTag {
  id: number;
  label: string;
}

export interface SonarrEpisode {
  id: number;
  seriesId: number;
  episodeFileId: number;
  seasonNumber: number;
  episodeNumber: number;
  title: string;
  airDate?: string;
  airDateUtc?: string;
  overview?: string;
  hasFile: boolean;
  monitored: boolean;
  unverifiedSceneNumbering?: boolean;
  [key: string]: unknown;
}

export interface SonarrEpisodeFile {
  id: number;
  seriesId: number;
  seasonNumber: number;
  size: number;
  quality?: { quality: { name: string } };
  [key: string]: unknown;
}

export interface SonarrQueueItem {
  id: number;
  seriesId?: number;
  episodeId?: number;
  series?: { title: string };
  episode?: { seasonNumber: number; episodeNumber: number; title: string };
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

export interface SonarrHistoryRecord {
  id: number;
  seriesId?: number;
  episodeId?: number;
  sourceTitle: string;
  eventType: string;
  date: string;
  series?: { title: string };
  episode?: { seasonNumber: number; episodeNumber: number; title: string };
  data?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface SonarrHistoryPage {
  records: SonarrHistoryRecord[];
  totalRecords: number;
}

/** One candidate file from `GET /manualimport` for a given queue item's download. */
export interface SonarrManualImportItem {
  id: number;
  path: string;
  relativePath?: string;
  folderName?: string;
  name?: string;
  size: number;
  series?: { id: number; title: string };
  seasonNumber?: number;
  episodes?: { id: number; seasonNumber: number; episodeNumber: number; title: string }[];
  episodeFileId?: number;
  quality?: { quality: { name: string } };
  languages?: { id: number; name: string }[];
  releaseGroup?: string;
  downloadId?: string;
  indexerFlags?: number;
  releaseType?: string;
  rejections?: { reason: string }[];
  [key: string]: unknown;
}

export interface SonarrCalendarEntry {
  id: number;
  seriesId: number;
  seasonNumber: number;
  episodeNumber: number;
  title: string;
  airDate?: string;
  airDateUtc?: string;
  hasFile: boolean;
  monitored: boolean;
  series?: { title: string; network?: string };
  [key: string]: unknown;
}

export interface SonarrReleaseLanguage {
  id: number;
  name: string;
}

/**
 * The "Scene Info" tooltip's content — present only when Sonarr actually
 * applied (or flagged doubt about) a scene/TheXEM numbering mapping for
 * this release. Mirrors Sonarr's own ReleaseSceneIndicator: most releases
 * have no scene mapping at all and show nothing in that column.
 */
export interface SonarrSceneMapping {
  title?: string;
  seasonNumber?: number;
  episodeNumbers?: number[];
  /** "mixed" | "unknown" | "unknown:tvdb" | undefined — undefined/normal means a clean, unambiguous mapping. */
  sceneOrigin?: string;
  comment?: string;
}

export interface SonarrRelease {
  guid: string;
  indexerId: number;
  /** Indexer display name — what Sonarr's own UI shows in the "Indexer" column (indexerId alone isn't human-readable). */
  indexer: string;
  title: string;
  size: number;
  seeders?: number;
  leechers?: number;
  /** Age in whole days — Sonarr's own "Age" column unit; ageHours/ageMinutes refine it for very recent releases. */
  age: number;
  ageHours?: number;
  ageMinutes?: number;
  rejected: boolean;
  rejections?: string[];
  quality: { quality: { name: string } };
  languages?: SonarrReleaseLanguage[];
  protocol: string;
  sceneMapping?: SonarrSceneMapping;
  /** False when Sonarr's parsed/mapped episode doesn't actually match the episode this search was for — the real signal behind the Scene Info warning, not just "a mapping exists". */
  episodeRequested?: boolean;
  [key: string]: unknown;
}

export interface SonarrSystemStatus {
  version: string;
  app_data: string | null;
}

/** One entry from `GET /health` — Sonarr's own self-diagnostics (bad indexer, missing root folder, update available, etc). */
export interface SonarrHealthCheck {
  source: string;
  type: "ok" | "notice" | "warning" | "error";
  message: string;
  wikiUrl?: string;
}

// --- Commands ---

export function testConnection(baseUrl: string, apiKey: string): Promise<SonarrSystemStatus> {
  return call("sonarr_test_connection", { baseUrl, apiKey });
}

export function getHealth(baseUrl: string, apiKey: string): Promise<SonarrHealthCheck[]> {
  return call("sonarr_get_health", { baseUrl, apiKey });
}

export function getSeries(baseUrl: string, apiKey: string): Promise<SonarrSeries[]> {
  return call("sonarr_get_series", { baseUrl, apiKey });
}

/** The library series with this TVDB id, if any — filtered server-side, so it doesn't download the whole library. */
export async function findSeriesByTvdbId(baseUrl: string, apiKey: string, tvdbId: number): Promise<SonarrSeries | undefined> {
  const matches: SonarrSeries[] = await call("sonarr_get_series", { baseUrl, apiKey, tvdbId });
  return matches.find((s) => s.tvdbId === tvdbId);
}

export function getSeriesDetail(baseUrl: string, apiKey: string, seriesId: number): Promise<SonarrSeries> {
  return call("sonarr_get_series_detail", { baseUrl, apiKey, seriesId });
}

export function updateSeries(baseUrl: string, apiKey: string, series: SonarrSeries): Promise<SonarrSeries> {
  return call("sonarr_update_series", { baseUrl, apiKey, series });
}

export function deleteSeries(
  baseUrl: string,
  apiKey: string,
  seriesId: number,
  deleteFiles: boolean,
): Promise<void> {
  return call("sonarr_delete_series", { baseUrl, apiKey, seriesId, deleteFiles });
}

export function getEpisodes(baseUrl: string, apiKey: string, seriesId: number): Promise<SonarrEpisode[]> {
  return call("sonarr_get_episodes", { baseUrl, apiKey, seriesId });
}

export function getEpisodeFiles(baseUrl: string, apiKey: string, seriesId: number): Promise<SonarrEpisodeFile[]> {
  return call("sonarr_get_episode_files", { baseUrl, apiKey, seriesId });
}

export function updateEpisodeMonitored(
  baseUrl: string,
  apiKey: string,
  episodeIds: number[],
  monitored: boolean,
): Promise<void> {
  return call("sonarr_update_episode_monitored", { baseUrl, apiKey, episodeIds, monitored });
}

export function searchSeries(baseUrl: string, apiKey: string, seriesId: number): Promise<unknown> {
  return call("sonarr_command_series_search", { baseUrl, apiKey, seriesId });
}

export function searchSeason(
  baseUrl: string,
  apiKey: string,
  seriesId: number,
  seasonNumber: number,
): Promise<unknown> {
  return call("sonarr_command_season_search", { baseUrl, apiKey, seriesId, seasonNumber });
}

export function searchEpisodes(baseUrl: string, apiKey: string, episodeIds: number[]): Promise<unknown> {
  return call("sonarr_command_episode_search", { baseUrl, apiKey, episodeIds });
}

export function getReleasesForEpisode(
  baseUrl: string,
  apiKey: string,
  episodeId: number,
): Promise<SonarrRelease[]> {
  return call("sonarr_get_releases_for_episode", { baseUrl, apiKey, episodeId });
}

export function grabRelease(baseUrl: string, apiKey: string, release: SonarrRelease): Promise<unknown> {
  return call("sonarr_grab_release", { baseUrl, apiKey, release });
}

export function getManualImportItems(
  baseUrl: string,
  apiKey: string,
  downloadId: string,
): Promise<SonarrManualImportItem[]> {
  return call("sonarr_get_manual_import_items", { baseUrl, apiKey, downloadId });
}

/**
 * `files` must already be in the `/command` ManualImport executor's shape
 * (flat `seriesId`/`episodeIds`, not the nested `series`/`episodes` objects
 * `getManualImportItems` returns) — see ManualImportModal's `toCommandFile`.
 */
export function executeManualImport(
  baseUrl: string,
  apiKey: string,
  files: Record<string, unknown>[],
  importMode: "move" | "copy" = "move",
): Promise<unknown> {
  return call("sonarr_execute_manual_import", { baseUrl, apiKey, files, importMode });
}

export function getQueue(baseUrl: string, apiKey: string): Promise<{ records: SonarrQueueItem[] }> {
  return call("sonarr_get_queue", { baseUrl, apiKey });
}

export function removeQueueItem(
  baseUrl: string,
  apiKey: string,
  queueId: number,
  removeFromClient: boolean,
): Promise<void> {
  return call("sonarr_remove_queue_item", { baseUrl, apiKey, queueId, removeFromClient });
}

export function getHistory(baseUrl: string, apiKey: string, seriesId?: number): Promise<SonarrHistoryPage> {
  return call("sonarr_get_history", { baseUrl, apiKey, seriesId: seriesId ?? null });
}

export function getCalendar(
  baseUrl: string,
  apiKey: string,
  start: string,
  end: string,
): Promise<SonarrCalendarEntry[]> {
  return call("sonarr_get_calendar", { baseUrl, apiKey, start, end });
}

export function getQualityProfiles(baseUrl: string, apiKey: string): Promise<SonarrQualityProfile[]> {
  return call("sonarr_get_quality_profiles", { baseUrl, apiKey });
}

export function getRootFolders(baseUrl: string, apiKey: string): Promise<SonarrRootFolder[]> {
  return call("sonarr_get_root_folders", { baseUrl, apiKey });
}

export function getTags(baseUrl: string, apiKey: string): Promise<SonarrTag[]> {
  return call("sonarr_get_tags", { baseUrl, apiKey });
}

export function createTag(baseUrl: string, apiKey: string, label: string): Promise<SonarrTag> {
  return call("sonarr_create_tag", { baseUrl, apiKey, label });
}

/** Finds a poster-type image URL from a series' `images` array, if any. */
export function getSeriesPosterUrl(series: SonarrSeries): string | undefined {
  return series.images.find((img) => img.coverType === "poster")?.remoteUrl;
}

export function getSeriesFanartUrl(series: SonarrSeries): string | undefined {
  return series.images.find((img) => img.coverType === "fanart")?.remoteUrl;
}
