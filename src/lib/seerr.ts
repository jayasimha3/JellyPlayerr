// Seerr API v1 client wrapper. "Seerr" is Jellyseerr's successor project
// (Jellyseerr was deprecated in favor of this unified fork) — same
// request/response contract, so this client talks to either one. Mirrors
// lib/radarr.ts / lib/sonarr.ts — all requests happen in Rust
// (src-tauri/src/seerr.rs) for the same CORS/secret-key reasons, so this
// module is just typed `invoke()` calls plus the same error-class split.
import { invoke } from "@tauri-apps/api/core";

export class SeerrUnreachableError extends Error {
  constructor(message = "Could not reach Seerr. Check the URL and your network connection.") {
    super(message);
    this.name = "SeerrUnreachableError";
  }
}

export class SeerrUnauthorizedError extends Error {
  constructor(message = "Seerr rejected the API key.") {
    super(message);
    this.name = "SeerrUnauthorizedError";
  }
}

export class SeerrNotFoundError extends Error {
  constructor(message = "Not found in Seerr.") {
    super(message);
    this.name = "SeerrNotFoundError";
  }
}

/** Same {kind, message} normalization as lib/radarr.ts's toRadarrError. */
function toSeerrError(err: unknown): Error {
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
      return new SeerrUnreachableError(message);
    case "Unauthorized":
      return new SeerrUnauthorizedError(message);
    case "NotFound":
      return new SeerrNotFoundError(message);
    default:
      return new Error(message || "Seerr request failed.");
  }
}

async function call<T>(command: string, args: Record<string, unknown>): Promise<T> {
  try {
    return await invoke<T>(command, args);
  } catch (err) {
    throw toSeerrError(err);
  }
}

// --- Types (subset of Seerr's fields actually used by the UI) ---

export type SeerrMediaType = "movie" | "tv";

/**
 * Seerr's own numeric media status: 1 unknown, 2 pending, 3 processing
 * (approved/requested, not yet available), 4 partially available (some but
 * not all seasons/episodes), 5 available. Mirrors
 * server/constants/media.ts's MediaStatus enum in Seerr/Jellyseerr itself.
 */
export enum SeerrMediaStatus {
  Unknown = 1,
  Pending = 2,
  Processing = 3,
  PartiallyAvailable = 4,
  Available = 5,
}

export interface SeerrSeasonInfo {
  seasonNumber: number;
  status: SeerrMediaStatus;
}

/** Present only once Seerr already knows about a title (i.e. it's been searched/requested before). */
export interface SeerrMediaInfo {
  status: SeerrMediaStatus;
  seasons?: SeerrSeasonInfo[];
  [key: string]: unknown;
}

export interface SeerrSearchResult {
  id: number;
  mediaType: SeerrMediaType | "person";
  title?: string;
  name?: string;
  releaseDate?: string;
  firstAirDate?: string;
  posterPath?: string;
  overview?: string;
  mediaInfo?: SeerrMediaInfo;
  [key: string]: unknown;
}

export interface SeerrSearchResponse {
  page: number;
  totalPages: number;
  totalResults: number;
  results: SeerrSearchResult[];
}

export interface SeerrSeasonDetail {
  seasonNumber: number;
  name: string;
  episodeCount: number;
}

/** One episode from a season's detail fetch (TMDB's own shape, proxied by Seerr) — the per-episode data the TV detail/season-list fetches don't carry. */
export interface SeerrEpisode {
  id: number;
  episodeNumber: number;
  name: string;
  overview?: string;
  stillPath?: string;
  airDate?: string;
  /** Minutes, same unit as SeerrMovieDetail.runtime/SeerrTvDetail.episodeRunTime — not always present for unaired/newly-added episodes. */
  runtime?: number;
}

/** `/tv/{id}/season/{number}` response — only the episode list is used by the detail page; season-level name/episodeCount already come from the TV detail fetch's `seasons` array. */
export interface SeerrSeasonWithEpisodes {
  episodes: SeerrEpisode[];
}

/** Subset of TMDB's credits object (cast only — the detail page's cast rail doesn't need crew). */
export interface SeerrCastMember {
  id: number;
  name: string;
  character?: string;
  profilePath?: string;
}

export interface SeerrGenre {
  id: number;
  name: string;
}

/** Fields common to movie and TV detail responses, beyond the search result shape. */
interface SeerrDetailCommon {
  backdropPath?: string;
  genres?: SeerrGenre[];
  credits?: { cast?: SeerrCastMember[] };
  voteAverage?: number;
  runtime?: number; // movies only
  episodeRunTime?: number[]; // tv only
  mediaInfo?: SeerrMediaInfo;
  [key: string]: unknown;
}

/** A TMDB network (TV) or production company (movie) — same {id, name} shape for both, used as the Seerr facts rail's Studio/Network entry. */
export interface SeerrCompany {
  id: number;
  name: string;
}

export interface SeerrTvDetail extends SeerrDetailCommon {
  id: number;
  name: string;
  posterPath?: string;
  overview?: string;
  firstAirDate?: string;
  seasons: SeerrSeasonDetail[];
  networks?: SeerrCompany[];
}

export interface SeerrMovieDetail extends SeerrDetailCommon {
  id: number;
  title: string;
  posterPath?: string;
  overview?: string;
  releaseDate?: string;
  productionCompanies?: SeerrCompany[];
}

export interface SeerrStatus {
  version: string;
}

/**
 * One Radarr/Sonarr server instance as Seerr's bare `/service/radarr` (or
 * `/sonarr`) list endpoint returns it — id, name, and its own configured
 * defaults only. Notably this does NOT include the server's available
 * quality profiles/root folders/tags, despite earlier (wrong) assumptions
 * in this codebase — those only come back from the per-server detail
 * endpoint (SeerrServiceDetail, below), which is why selecting a server in
 * the request modal has to trigger a second fetch.
 */
export interface SeerrService {
  id: number;
  name: string;
  isDefault: boolean;
  is4k: boolean;
  activeProfileId: number;
  activeDirectory: string;
  /** Tag ids already applied to this server's new requests by default (Seerr's own "Tags" setting per service). */
  activeTags: number[];
  [key: string]: unknown;
}

export interface SeerrServiceProfile {
  id: number;
  name: string;
}

export interface SeerrServiceRootFolder {
  id: number;
  path: string;
}

/** Seerr's Tag type uses `label`, not `name` (matches Radarr/Sonarr's own tag field naming). */
export interface SeerrServiceTag {
  id: number;
  label: string;
}

/** `/service/{radarr,sonarr}/:id` — the actual source of the request modal's quality-profile/root-folder/tags dropdown options (see SeerrService's own doc comment). */
export interface SeerrServiceDetail {
  server: SeerrService;
  profiles: SeerrServiceProfile[];
  rootFolders: SeerrServiceRootFolder[];
  tags: SeerrServiceTag[];
}

/** Options the request modal collects beyond the bare tmdbId/seasons — all optional, letting Seerr fall back to the target server's own defaults for anything left unset. */
export interface SeerrRequestOptions {
  serverId?: number;
  profileId?: number;
  rootFolder?: string;
  tags?: number[];
}

// --- Commands ---

export function testConnection(baseUrl: string, apiKey: string): Promise<SeerrStatus> {
  return call("seerr_test_connection", { baseUrl, apiKey });
}

export function search(baseUrl: string, apiKey: string, query: string): Promise<SeerrSearchResponse> {
  return call("seerr_search", { baseUrl, apiKey, query });
}

/** Seerr's "Trending" discover feed (TMDB weekly trending) — mixed movies/TV/people, same shape as search. */
export function getTrending(baseUrl: string, apiKey: string, page = 1): Promise<SeerrSearchResponse> {
  return call("seerr_get_trending", { baseUrl, apiKey, page });
}

export function getMovieDetails(baseUrl: string, apiKey: string, tmdbId: number): Promise<SeerrMovieDetail> {
  return call("seerr_get_movie_details", { baseUrl, apiKey, tmdbId });
}

export function getTvDetails(baseUrl: string, apiKey: string, tmdbId: number): Promise<SeerrTvDetail> {
  return call("seerr_get_tv_details", { baseUrl, apiKey, tmdbId });
}

/** Fetched lazily per season (see SeerrSeasonWithEpisodes's doc comment) rather than up front for every season, since a series can have many. */
export function getTvSeasonDetails(
  baseUrl: string,
  apiKey: string,
  tmdbId: number,
  seasonNumber: number,
): Promise<SeerrSeasonWithEpisodes> {
  return call("seerr_get_tv_season_details", { baseUrl, apiKey, tmdbId, seasonNumber });
}

/** Seerr's RTRating (server/api/rating/rottentomatoes.ts) — scores are 0-100 percentages. */
export interface SeerrRtRating {
  title: string;
  year: number;
  criticsRating: "Certified Fresh" | "Fresh" | "Rotten";
  criticsScore: number;
  audienceRating?: "Upright" | "Spilled";
  audienceScore?: number;
  url: string;
}

/** Seerr's IMDBRating (server/api/rating/imdbRadarrProxy.ts) — criticsScore is IMDb's 0-10 user rating, despite the name. */
export interface SeerrImdbRating {
  title: string;
  url: string;
  criticsScore: number;
  criticsScoreCount: number;
}

/** Either side may be missing; both missing (`{}`) means Seerr found no ratings. TV never has `imdb` — Seerr only looks IMDb up for movies. */
export interface SeerrRatings {
  rt?: SeerrRtRating;
  imdb?: SeerrImdbRating;
}

/** See seerr_get_ratings in seerr.rs — normalizes the movie/TV endpoints into one shape. */
export function getRatings(
  baseUrl: string,
  apiKey: string,
  mediaType: SeerrMediaType,
  tmdbId: number,
): Promise<SeerrRatings> {
  return call("seerr_get_ratings", { baseUrl, apiKey, mediaType, tmdbId });
}

/**
 * Coerces a /service/* response into something SeerrRequestModal can
 * safely .map/.find/.length over no matter what Seerr actually sent back.
 * These commands return raw, untyped JSON from the Rust side (see
 * seerr.rs) — the typed return signatures below are only a compile-time
 * assertion, not a runtime guarantee, and a response that's missing a
 * field (or isn't even an array/object — e.g. an unexpected error-shaped
 * response) would otherwise throw deep inside the modal's render with no
 * error boundary anywhere in the app to catch it, blanking the whole
 * screen instead of showing a message. Unknown-shaped input degrades to
 * empty arrays/defaults rather than throwing.
 */
function asRecord(v: unknown): Record<string, unknown> | undefined {
  return typeof v === "object" && v !== null ? (v as Record<string, unknown>) : undefined;
}

function normalizeService(raw: unknown): SeerrService | undefined {
  const s = asRecord(raw);
  if (!s) return undefined;
  const id = Number(s.id);
  if (!Number.isFinite(id)) return undefined;
  return {
    id,
    name: typeof s.name === "string" ? s.name : "Default",
    isDefault: Boolean(s.isDefault),
    is4k: Boolean(s.is4k),
    activeProfileId: Number(s.activeProfileId),
    activeDirectory: typeof s.activeDirectory === "string" ? s.activeDirectory : "",
    activeTags: Array.isArray(s.activeTags) ? s.activeTags.filter((t): t is number => typeof t === "number") : [],
  };
}

function normalizeServices(raw: unknown): SeerrService[] {
  if (!Array.isArray(raw)) return [];
  return raw.map(normalizeService).filter((s): s is SeerrService => s !== undefined);
}

export async function getRadarrServices(baseUrl: string, apiKey: string): Promise<SeerrService[]> {
  const raw = await call<unknown>("seerr_get_radarr_services", { baseUrl, apiKey });
  return normalizeServices(raw);
}

export async function getSonarrServices(baseUrl: string, apiKey: string): Promise<SeerrService[]> {
  const raw = await call<unknown>("seerr_get_sonarr_services", { baseUrl, apiKey });
  return normalizeServices(raw);
}

function normalizeServiceDetail(raw: unknown, fallbackServerId: number): SeerrServiceDetail {
  const root = asRecord(raw) ?? {};
  const server = normalizeService(root.server) ?? {
    id: fallbackServerId,
    name: "Default",
    isDefault: false,
    is4k: false,
    activeProfileId: 0,
    activeDirectory: "",
    activeTags: [],
  };
  const profiles = Array.isArray(root.profiles)
    ? root.profiles
        .map(asRecord)
        .filter((p): p is Record<string, unknown> => p !== undefined)
        .map((p) => ({ id: Number(p.id), name: typeof p.name === "string" ? p.name : String(p.id) }))
        .filter((p) => Number.isFinite(p.id))
    : [];
  const rootFolders = Array.isArray(root.rootFolders)
    ? root.rootFolders
        .map(asRecord)
        .filter((f): f is Record<string, unknown> => f !== undefined)
        .map((f) => ({ id: Number(f.id), path: typeof f.path === "string" ? f.path : "" }))
        .filter((f) => Number.isFinite(f.id))
    : [];
  const tags = Array.isArray(root.tags)
    ? root.tags
        .map(asRecord)
        .filter((t): t is Record<string, unknown> => t !== undefined)
        .map((t) => ({ id: Number(t.id), label: typeof t.label === "string" ? t.label : String(t.id) }))
        .filter((t) => Number.isFinite(t.id))
    : [];
  return { server, profiles, rootFolders, tags };
}

/** Quality profiles/root folders/tags for one Radarr server — see SeerrServiceDetail's doc comment for why this is a separate call from getRadarrServices. */
export async function getRadarrServiceDetail(
  baseUrl: string,
  apiKey: string,
  radarrId: number,
): Promise<SeerrServiceDetail> {
  const raw = await call<unknown>("seerr_get_radarr_service_detail", { baseUrl, apiKey, radarrId });
  return normalizeServiceDetail(raw, radarrId);
}

/** Same as getRadarrServiceDetail, for Sonarr. */
export async function getSonarrServiceDetail(
  baseUrl: string,
  apiKey: string,
  sonarrId: number,
): Promise<SeerrServiceDetail> {
  const raw = await call<unknown>("seerr_get_sonarr_service_detail", { baseUrl, apiKey, sonarrId });
  return normalizeServiceDetail(raw, sonarrId);
}

export function requestMovie(
  baseUrl: string,
  apiKey: string,
  tmdbId: number,
  options: SeerrRequestOptions = {},
): Promise<unknown> {
  return call("seerr_request_movie", {
    baseUrl,
    apiKey,
    tmdbId,
    serverId: options.serverId,
    profileId: options.profileId,
    rootFolder: options.rootFolder,
    tags: options.tags,
  });
}

export function requestTv(
  baseUrl: string,
  apiKey: string,
  tmdbId: number,
  /** Either explicit season numbers, or "all" — Seerr's own request body accepts both; see seerr_request_tv's doc comment. */
  seasons: number[] | "all",
  options: SeerrRequestOptions = {},
): Promise<unknown> {
  return call("seerr_request_tv", {
    baseUrl,
    apiKey,
    tmdbId,
    seasons,
    serverId: options.serverId,
    profileId: options.profileId,
    rootFolder: options.rootFolder,
    tags: options.tags,
  });
}

/**
 * TMDB's image CDN only serves posters at these fixed widths — anything
 * else (e.g. "w150") 404s with "Image size not supported". We snap the
 * requested width up to the nearest available bucket.
 */
const TMDB_POSTER_WIDTHS = [92, 154, 185, 342, 500, 780] as const;

function nearestTmdbPosterWidth(width: number): number {
  return TMDB_POSTER_WIDTHS.find((w) => w >= width) ?? TMDB_POSTER_WIDTHS[TMDB_POSTER_WIDTHS.length - 1];
}

/** Builds a full TMDB poster URL from the `posterPath` search results carry (TMDB's own image CDN, no auth needed). */
export function getPosterUrl(posterPath: string | undefined, width = 342): string | undefined {
  if (!posterPath) return undefined;
  return `https://image.tmdb.org/t/p/w${nearestTmdbPosterWidth(width)}${posterPath}`;
}

/**
 * TMDB's backdrop CDN buckets are wider than the poster ones (used for the
 * detail page's hero image, same role as getBackdropUrl plays for Jellyfin
 * items in lib/images.ts).
 */
const TMDB_BACKDROP_WIDTHS = [300, 780, 1280] as const;

function nearestTmdbBackdropWidth(width: number): number {
  return TMDB_BACKDROP_WIDTHS.find((w) => w >= width) ?? TMDB_BACKDROP_WIDTHS[TMDB_BACKDROP_WIDTHS.length - 1];
}

export function getBackdropUrl(backdropPath: string | undefined, width = 1280): string | undefined {
  if (!backdropPath) return undefined;
  return `https://image.tmdb.org/t/p/w${nearestTmdbBackdropWidth(width)}${backdropPath}`;
}

/** TMDB's profile photo CDN, for the detail page's cast rail. */
export function getProfileUrl(profilePath: string | undefined, width = 185): string | undefined {
  if (!profilePath) return undefined;
  return `https://image.tmdb.org/t/p/w${width}${profilePath}`;
}

// --- Requests (list/approve/decline/retry/delete) ---

/**
 * Seerr's own request-level status (distinct from SeerrMediaStatus, which
 * is the underlying title's availability). Mirrors
 * server/constants/media.ts's MediaRequestStatus enum.
 */
export enum SeerrRequestStatus {
  Pending = 1,
  Approved = 2,
  Declined = 3,
  Failed = 4,
  Completed = 5,
}

/** Status filter Seerr's own `/request` list endpoint accepts. */
export type SeerrRequestFilter =
  | "all"
  | "approved"
  | "pending"
  | "unavailable"
  | "failed"
  | "completed"
  | "available"
  | "deleted";

export type SeerrRequestSort = "added" | "modified";

/**
 * One row from `/request`'s `results` array. Deliberately does NOT carry
 * title/poster — Seerr's own request entity only stores `media.tmdbId`, not
 * any display fields (confirmed against the actual route/entity source).
 * Seerr's own webui (RequestItem) fetches `/movie/{tmdbId}` or
 * `/tv/{tmdbId}` per row for that, which is what RequestsScreen does here
 * too via the existing getMovieDetails/getTvDetails below, rather than this
 * type pretending to have fields the API never sends.
 */
export interface SeerrRequest {
  id: number;
  type: SeerrMediaType;
  status: SeerrRequestStatus;
  is4k: boolean;
  createdAt: string;
  updatedAt: string;
  media: {
    /**
     * Seerr's own Media entity's primary key — NOT the same id space as
     * tmdbId. Required by seerr_delete_media's `/media/:id/file` route,
     * which is keyed by this id (confirmed against server/entity/Media.ts
     * and server/routes/media.ts).
     */
    id: number;
    tmdbId: number;
    status: SeerrMediaStatus;
    status4k?: SeerrMediaStatus;
    [key: string]: unknown;
  };
  /** Present for TV requests only. */
  seasons?: SeerrSeasonInfo[];
  /**
   * User entity has no plain `name` field — confirmed against
   * server/entity/User.ts, which computes `displayName` via an
   * `@AfterLoad()` cascade (username || plexUsername || jellyfinUsername ||
   * email). `username` is also serialized directly, kept here as a
   * secondary fallback in case a future Seerr version stops computing
   * displayName server-side.
   */
  requestedBy: { id: number; displayName?: string; username?: string; [key: string]: unknown };
  modifiedBy?: { id: number; displayName?: string; username?: string; [key: string]: unknown } | null;
  [key: string]: unknown;
}

export interface SeerrRequestsResponse {
  pageInfo: { pages: number; pageSize: number; results: number; page: number };
  results: SeerrRequest[];
}

/**
 * `/request/count` — populates the filter pills' badges without paging
 * through the full list just to count it. Confirmed against the actual
 * route source (server/routes/request.ts's GET /count handler): `pending`/
 * `approved`/`declined`/`completed` count by request status; `processing`
 * is APPROVED-but-not-yet-available and `available` is
 * APPROVED-and-available (both split on the request's own `is4k` flag
 * server-side, already resolved by the time it reaches this shape). No
 * index signature here (unlike this file's other normalized types) since
 * every field consumers read is one of these, always present after
 * getRequestCount's normalization below.
 */
export interface SeerrRequestCount {
  total: number;
  movie: number;
  tv: number;
  pending: number;
  approved: number;
  declined: number;
  processing: number;
  available: number;
  completed: number;
}

function normalizeRequest(raw: unknown): SeerrRequest | undefined {
  const r = asRecord(raw);
  if (!r) return undefined;
  const id = Number(r.id);
  const media = asRecord(r.media);
  const tmdbId = Number(media?.tmdbId);
  const mediaId = Number(media?.id);
  if (!Number.isFinite(id) || !media || !Number.isFinite(tmdbId) || !Number.isFinite(mediaId)) return undefined;
  const requestedBy = asRecord(r.requestedBy) ?? {};
  const seasons = Array.isArray(r.seasons)
    ? r.seasons
        .map(asRecord)
        .filter((s): s is Record<string, unknown> => s !== undefined)
        .map((s) => ({ seasonNumber: Number(s.seasonNumber), status: Number(s.status) as SeerrMediaStatus }))
        .filter((s) => Number.isFinite(s.seasonNumber))
    : undefined;
  return {
    id,
    type: r.type === "tv" ? "tv" : "movie",
    status: Number(r.status) as SeerrRequestStatus,
    is4k: Boolean(r.is4k),
    createdAt: typeof r.createdAt === "string" ? r.createdAt : "",
    updatedAt: typeof r.updatedAt === "string" ? r.updatedAt : "",
    media: { ...media, id: mediaId, tmdbId, status: Number(media.status) as SeerrMediaStatus },
    seasons,
    requestedBy: { ...requestedBy, id: Number(requestedBy.id) },
    modifiedBy: r.modifiedBy ? { ...asRecord(r.modifiedBy), id: Number(asRecord(r.modifiedBy)?.id) } : undefined,
  };
}

export async function getRequests(
  baseUrl: string,
  apiKey: string,
  options: { filter?: SeerrRequestFilter; take?: number; skip?: number; sort?: SeerrRequestSort } = {},
): Promise<SeerrRequestsResponse> {
  const raw = await call<unknown>("seerr_get_requests", {
    baseUrl,
    apiKey,
    filter: options.filter,
    take: options.take,
    skip: options.skip,
    sort: options.sort,
  });
  const root = asRecord(raw) ?? {};
  const pageInfoRaw = asRecord(root.pageInfo) ?? {};
  const results = Array.isArray(root.results)
    ? root.results.map(normalizeRequest).filter((r): r is SeerrRequest => r !== undefined)
    : [];
  return {
    pageInfo: {
      pages: Number(pageInfoRaw.pages) || 0,
      pageSize: Number(pageInfoRaw.pageSize) || results.length,
      results: Number(pageInfoRaw.results) || results.length,
      page: Number(pageInfoRaw.page) || 1,
    },
    results,
  };
}

export async function getRequestCount(baseUrl: string, apiKey: string): Promise<SeerrRequestCount> {
  const raw = await call<unknown>("seerr_get_request_count", { baseUrl, apiKey });
  const r = asRecord(raw) ?? {};
  return {
    total: Number(r.total) || 0,
    movie: Number(r.movie) || 0,
    tv: Number(r.tv) || 0,
    pending: Number(r.pending) || 0,
    approved: Number(r.approved) || 0,
    declined: Number(r.declined) || 0,
    processing: Number(r.processing) || 0,
    available: Number(r.available) || 0,
    completed: Number(r.completed) || 0,
  };
}

export function approveRequest(baseUrl: string, apiKey: string, requestId: number): Promise<unknown> {
  return call("seerr_approve_request", { baseUrl, apiKey, requestId });
}

export function declineRequest(baseUrl: string, apiKey: string, requestId: number): Promise<unknown> {
  return call("seerr_decline_request", { baseUrl, apiKey, requestId });
}

export function retryRequest(baseUrl: string, apiKey: string, requestId: number): Promise<unknown> {
  return call("seerr_retry_request", { baseUrl, apiKey, requestId });
}

export function deleteRequest(baseUrl: string, apiKey: string, requestId: number): Promise<void> {
  return call("seerr_delete_request", { baseUrl, apiKey, requestId });
}

/**
 * Removes the media from Radarr/Sonarr, deleting its downloaded files on
 * disk (Seerr's own "Delete Media" — see seerr_delete_media's doc comment
 * on the Rust side). Distinct from deleteRequest, which only removes
 * Seerr's own request record. `mediaId` is `request.media.id` (the Media
 * entity's own id), NOT a tmdbId.
 */
export function deleteMedia(baseUrl: string, apiKey: string, mediaId: number, is4k: boolean): Promise<void> {
  return call("seerr_delete_media", { baseUrl, apiKey, mediaId, is4k });
}

/** TMDB's episode "still" CDN bucket widths — same backdrop-style bucket set, used for the episode list's thumbnails (the Seerr equivalent of a Jellyfin episode's own image). */
const TMDB_STILL_WIDTHS = [92, 185, 300] as const;

function nearestTmdbStillWidth(width: number): number {
  return TMDB_STILL_WIDTHS.find((w) => w >= width) ?? TMDB_STILL_WIDTHS[TMDB_STILL_WIDTHS.length - 1];
}

export function getStillUrl(stillPath: string | undefined, width = 300): string | undefined {
  if (!stillPath) return undefined;
  return `https://image.tmdb.org/t/p/w${nearestTmdbStillWidth(width)}${stillPath}`;
}
