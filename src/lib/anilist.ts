// AniList GraphQL client wrapper. Mirrors lib/seerr.ts: every request happens
// in Rust (src-tauri/src/anilist.rs), which also attaches the OAuth token from
// the OS keychain, so this module is the GraphQL documents, their response
// types, and the same {kind, message} error-class split. The token is only
// ever written from here (saveAniListToken), never read back.
import { invoke } from "@tauri-apps/api/core";

export class AniListUnreachableError extends Error {
  constructor(message = "Could not reach AniList. Check your network connection.") {
    super(message);
    this.name = "AniListUnreachableError";
  }
}

export class AniListUnauthorizedError extends Error {
  constructor(message = "AniList rejected the saved token. Log in again.") {
    super(message);
    this.name = "AniListUnauthorizedError";
  }
}

/** Same {kind, message} normalization as lib/seerr.ts's toSeerrError. */
function toAniListError(err: unknown): Error {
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
      return new AniListUnreachableError(message);
    case "Unauthorized":
      return new AniListUnauthorizedError(message);
    default:
      return new Error(message || "AniList request failed.");
  }
}

async function query<T>(document: string, variables?: Record<string, unknown>): Promise<T> {
  try {
    return await invoke<T>("anilist_query", { query: document, variables: variables ?? null });
  } catch (err) {
    throw toAniListError(err);
  }
}

// --- Token (keychain slot shared with the arr-stack API keys, see credentials.rs) ---

export function saveAniListToken(token: string): Promise<void> {
  return invoke("save_arr_api_key", { integration: "anilist", apiKey: token.trim() });
}

export function deleteAniListToken(): Promise<void> {
  return invoke("delete_arr_api_key", { integration: "anilist" });
}

/** Where the user logs in and is shown the token to paste back (the "pin" redirect). */
export function aniListLoginUrl(clientId: string): string {
  return `https://anilist.co/api/v2/oauth/authorize?client_id=${encodeURIComponent(clientId.trim())}&response_type=token`;
}

/** Settings → AniList changes (enable, login, logout) so the app shell can re-check without a reload. */
const changeListeners = new Set<() => void>();

export function notifyAniListChanged(): void {
  changeListeners.forEach((listener) => listener());
}

export function subscribeAniListChanged(listener: () => void): () => void {
  changeListeners.add(listener);
  return () => {
    changeListeners.delete(listener);
  };
}

// --- Types (subset of AniList's fields actually used by the UI) ---

/** AniList's per-user scoring systems; `score` values are in whichever one the user picked. */
export type ScoreFormat = "POINT_100" | "POINT_10_DECIMAL" | "POINT_10" | "POINT_5" | "POINT_3";

export type ListStatus = "CURRENT" | "PLANNING" | "COMPLETED" | "DROPPED" | "PAUSED" | "REPEATING";

export interface AniListViewer {
  id: number;
  name: string;
  avatar: string | null;
  siteUrl: string;
  scoreFormat: ScoreFormat;
}

export interface AniListEntry {
  mediaId: number;
  title: string;
  cover: string | null;
  /** AniList's average cover color ("#rrggbb"), for a placeholder behind the art. */
  color: string | null;
  /** Wide promotional art, when the series has any. */
  banner: string | null;
  siteUrl: string | null;
  status: ListStatus;
  /** Episodes watched. */
  progress: number;
  /** In the viewer's ScoreFormat; 0 means unrated. */
  score: number;
  /** Total episodes, when AniList knows it (null for long-running or unannounced counts). */
  episodes: number | null;
  /** Episodes that have already aired, when it can be derived. */
  aired: number | null;
  nextAiring: { episode: number; airingAt: number } | null;
}

export interface AniListActivity {
  id: number;
  userName: string;
  userAvatar: string | null;
  userUrl: string | null;
  /** AniList's own verb phrase, e.g. "watched episode", "completed", "plans to watch". */
  status: string;
  /** e.g. "10" or "4 - 6"; null for statuses with no episode (completed, plans to watch). */
  progress: string | null;
  createdAt: number;
  mediaTitle: string;
  mediaCover: string | null;
  siteUrl: string | null;
}

// --- Queries ---

const VIEWER = `query { Viewer { id name siteUrl avatar { medium } mediaListOptions { scoreFormat } } }`;

interface ViewerResponse {
  Viewer: {
    id: number;
    name: string;
    siteUrl: string;
    avatar: { medium: string | null } | null;
    mediaListOptions: { scoreFormat: ScoreFormat } | null;
  } | null;
}

/** The logged-in user, or null when there is no (valid) token saved. */
export async function getViewer(): Promise<AniListViewer | null> {
  const { Viewer: v } = await query<ViewerResponse>(VIEWER);
  if (!v) return null;
  return {
    id: v.id,
    name: v.name,
    siteUrl: v.siteUrl,
    avatar: v.avatar?.medium ?? null,
    scoreFormat: v.mediaListOptions?.scoreFormat ?? "POINT_10",
  };
}

const WATCHING = `
query ($userId: Int) {
  MediaListCollection(userId: $userId, type: ANIME, status_in: [CURRENT, REPEATING], sort: UPDATED_TIME_DESC) {
    lists { entries {
      progress score status
      media {
        id siteUrl episodes status bannerImage
        title { userPreferred }
        coverImage { large color }
        nextAiringEpisode { episode airingAt }
      }
    } }
  }
}`;

interface WatchingResponse {
  MediaListCollection: {
    lists: Array<{
      entries: Array<{
        progress: number | null;
        score: number | null;
        status: ListStatus;
        media: {
          id: number;
          siteUrl: string | null;
          episodes: number | null;
          status: string | null;
          bannerImage: string | null;
          title: { userPreferred: string | null };
          coverImage: { large: string | null; color: string | null } | null;
          nextAiringEpisode: { episode: number; airingAt: number } | null;
        };
      }>;
    }>;
  } | null;
}

/** Episodes out so far: everything before the next airing one, else the full count once finished. */
function airedEpisodes(
  episodes: number | null,
  nextAiring: { episode: number } | null,
  mediaStatus: string | null,
): number | null {
  if (nextAiring) return Math.max(0, nextAiring.episode - 1);
  if (mediaStatus === "NOT_YET_RELEASED") return 0;
  return episodes;
}

/** The viewer's currently-watching (and rewatching) anime, most recently updated first. */
export async function getWatching(userId: number): Promise<AniListEntry[]> {
  const data = await query<WatchingResponse>(WATCHING, { userId });
  // Custom lists repeat an entry that is also in the Watching list.
  const seen = new Set<number>();
  const out: AniListEntry[] = [];
  for (const list of data.MediaListCollection?.lists ?? []) {
    for (const e of list.entries) {
      const m = e.media;
      if (seen.has(m.id)) continue;
      seen.add(m.id);
      out.push({
        mediaId: m.id,
        title: m.title.userPreferred ?? "Untitled",
        cover: m.coverImage?.large ?? null,
        color: m.coverImage?.color ?? null,
        banner: m.bannerImage,
        siteUrl: m.siteUrl,
        status: e.status,
        progress: e.progress ?? 0,
        score: e.score ?? 0,
        episodes: m.episodes,
        aired: airedEpisodes(m.episodes, m.nextAiringEpisode, m.status),
        nextAiring: m.nextAiringEpisode,
      });
    }
  }
  return out;
}

const ACTIVITY = `
query ($following: Boolean, $userId: Int) {
  Page(page: 1, perPage: 30) {
    activities(type: ANIME_LIST, isFollowing: $following, userId: $userId, sort: ID_DESC) {
      ... on ListActivity {
        id status progress createdAt siteUrl
        user { name siteUrl avatar { medium } }
        media { siteUrl title { userPreferred } coverImage { medium } }
      }
    }
  }
}`;

interface ActivityResponse {
  Page: {
    activities: Array<
      | {
          id: number;
          status: string | null;
          progress: string | null;
          createdAt: number;
          siteUrl: string | null;
          user: { name: string; siteUrl: string | null; avatar: { medium: string | null } | null } | null;
          media: {
            siteUrl: string | null;
            title: { userPreferred: string | null };
            coverImage: { medium: string | null } | null;
          } | null;
        }
      | Record<string, never>
    >;
  };
}

export type ActivityScope = "following" | "me";

/** Recent anime list activity from the people the viewer follows, or the viewer's own. */
export async function getActivity(scope: ActivityScope, userId: number): Promise<AniListActivity[]> {
  const variables = scope === "following" ? { following: true } : { userId };
  const data = await query<ActivityResponse>(ACTIVITY, variables);
  const out: AniListActivity[] = [];
  for (const a of data.Page.activities) {
    // Non-list activity types come back as empty objects through the inline fragment.
    if (!("id" in a) || !a.user || !a.media) continue;
    out.push({
      id: a.id,
      userName: a.user.name,
      userAvatar: a.user.avatar?.medium ?? null,
      userUrl: a.user.siteUrl,
      status: a.status ?? "updated",
      progress: a.progress,
      createdAt: a.createdAt,
      mediaTitle: a.media.title.userPreferred ?? "Untitled",
      mediaCover: a.media.coverImage?.medium ?? null,
      siteUrl: a.siteUrl,
    });
  }
  return out;
}

// --- Search & details ---

/** A series as shown on a details page / search result; independent of whether it's on the viewer's list. */
export interface AniListMedia {
  mediaId: number;
  title: string;
  cover: string | null;
  color: string | null;
  banner: string | null;
  siteUrl: string | null;
  /** "TV", "Movie", "OVA"… already prettified. */
  format: string | null;
  /** Airing state: "Airing", "Finished", "Not yet released", … */
  airing: string | null;
  episodes: number | null;
  /** Minutes per episode. */
  duration: number | null;
  season: string | null;
  year: number | null;
  /** 0–100, null when unrated. */
  averageScore: number | null;
  genres: string[];
  studio: string | null;
  /** Plain-text synopsis. */
  description: string | null;
  nextAiring: { episode: number; airingAt: number } | null;
  /** The viewer's list status for it, null when not on their list. */
  listStatus: ListStatus | null;
}

const MEDIA_FIELDS = `
  id siteUrl format status episodes duration season seasonYear averageScore genres description(asHtml: false) bannerImage
  title { userPreferred }
  coverImage { large color }
  studios(isMain: true) { nodes { name } }
  nextAiringEpisode { episode airingAt }
  mediaListEntry { status }`;

interface RawMedia {
  id: number;
  siteUrl: string | null;
  format: string | null;
  status: string | null;
  episodes: number | null;
  duration: number | null;
  season: string | null;
  seasonYear: number | null;
  averageScore: number | null;
  genres: string[] | null;
  description: string | null;
  bannerImage: string | null;
  title: { userPreferred: string | null };
  coverImage: { large: string | null; color: string | null } | null;
  studios: { nodes: Array<{ name: string }> } | null;
  nextAiringEpisode: { episode: number; airingAt: number } | null;
  mediaListEntry: { status: ListStatus } | null;
}

const FORMAT_LABELS: Record<string, string> = {
  TV: "TV",
  TV_SHORT: "TV Short",
  MOVIE: "Movie",
  SPECIAL: "Special",
  OVA: "OVA",
  ONA: "ONA",
  MUSIC: "Music",
};

const AIRING_LABELS: Record<string, string> = {
  RELEASING: "Airing",
  FINISHED: "Finished",
  NOT_YET_RELEASED: "Not yet released",
  CANCELLED: "Cancelled",
  HIATUS: "On hiatus",
};

function titleCase(s: string): string {
  return s.charAt(0) + s.slice(1).toLowerCase();
}

/** AniList descriptions carry <br> and a few inline tags even with asHtml: false. */
function plainText(html: string | null): string | null {
  if (!html) return null;
  const text = html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&quot;/g, '"')
    .replace(/&#039;|&apos;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return text || null;
}

function toMedia(m: RawMedia): AniListMedia {
  return {
    mediaId: m.id,
    title: m.title.userPreferred ?? "Untitled",
    cover: m.coverImage?.large ?? null,
    color: m.coverImage?.color ?? null,
    banner: m.bannerImage,
    siteUrl: m.siteUrl,
    format: m.format ? (FORMAT_LABELS[m.format] ?? titleCase(m.format)) : null,
    airing: m.status ? (AIRING_LABELS[m.status] ?? titleCase(m.status)) : null,
    episodes: m.episodes,
    duration: m.duration,
    season: m.season ? titleCase(m.season) : null,
    year: m.seasonYear,
    averageScore: m.averageScore,
    genres: m.genres ?? [],
    studio: m.studios?.nodes[0]?.name ?? null,
    description: plainText(m.description),
    nextAiring: m.nextAiringEpisode,
    listStatus: m.mediaListEntry?.status ?? null,
  };
}

const SEARCH = `
query ($search: String) {
  Page(page: 1, perPage: 20) {
    media(search: $search, type: ANIME, sort: SEARCH_MATCH, isAdult: false) { ${MEDIA_FIELDS} }
  }
}`;

const DETAILS = `query ($id: Int) { Media(id: $id, type: ANIME) { ${MEDIA_FIELDS} } }`;

const mediaCache = new Map<number, AniListMedia>();

/** Anime matching a title search, best match first. Also primes the details cache. */
export async function searchAnime(term: string): Promise<AniListMedia[]> {
  const data = await query<{ Page: { media: RawMedia[] } }>(SEARCH, { search: term });
  return data.Page.media.map((raw) => {
    const media = toMedia(raw);
    mediaCache.set(media.mediaId, media);
    return media;
  });
}

/** Full details for one series; cached for the session (list status excepted, callers overlay their own). */
export async function getMedia(mediaId: number): Promise<AniListMedia> {
  const cached = mediaCache.get(mediaId);
  if (cached) return cached;
  const data = await query<{ Media: RawMedia }>(DETAILS, { id: mediaId });
  const media = toMedia(data.Media);
  mediaCache.set(mediaId, media);
  return media;
}

// --- Mutations ---

const SAVE_ENTRY = `
mutation ($mediaId: Int, $progress: Int, $status: MediaListStatus, $score: Float) {
  SaveMediaListEntry(mediaId: $mediaId, progress: $progress, status: $status, score: $score) {
    progress status score
  }
}`;

export interface EntryUpdate {
  progress?: number;
  status?: ListStatus;
  /** In the viewer's ScoreFormat. */
  score?: number;
}

export interface SavedEntry {
  progress: number;
  status: ListStatus;
  score: number;
}

/** Writes only the fields given (omitted ones are left as AniList has them) and returns the stored values. */
export async function saveEntry(mediaId: number, update: EntryUpdate): Promise<SavedEntry> {
  const data = await query<{ SaveMediaListEntry: { progress: number | null; status: ListStatus; score: number | null } }>(
    SAVE_ENTRY,
    { mediaId, ...update },
  );
  const s = data.SaveMediaListEntry;
  return { progress: s.progress ?? 0, status: s.status, score: s.score ?? 0 };
}

// --- Score formats ---

export interface ScoreFormatInfo {
  /** Highest value the format accepts. */
  max: number;
  /** Step between values (0.1 for the decimal format). */
  step: number;
}

export const SCORE_FORMATS: Record<ScoreFormat, ScoreFormatInfo> = {
  POINT_100: { max: 100, step: 1 },
  POINT_10_DECIMAL: { max: 10, step: 0.1 },
  POINT_10: { max: 10, step: 1 },
  POINT_5: { max: 5, step: 1 },
  POINT_3: { max: 3, step: 1 },
};

/** "8", "8.5", "85", "4 / 5" style label for a stored score; empty for unrated. */
export function formatScore(score: number, format: ScoreFormat): string {
  if (score <= 0) return "";
  switch (format) {
    case "POINT_100":
      return `${Math.round(score)}/100`;
    case "POINT_10_DECIMAL":
      return `${score.toFixed(1)}/10`;
    case "POINT_10":
      return `${Math.round(score)}/10`;
    case "POINT_5":
      return `${Math.round(score)}/5`;
    case "POINT_3":
      return ["", "Disliked", "Neutral", "Liked"][Math.round(score)] ?? "";
  }
}

// --- Display helpers ---

/** "5m ago" / "3h ago" / "2d ago" for a unix-seconds timestamp. */
export function timeAgo(unixSeconds: number, now = Date.now()): string {
  const s = Math.max(0, Math.floor(now / 1000 - unixSeconds));
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  if (s < 86400 * 30) return `${Math.floor(s / 86400)}d ago`;
  return new Date(unixSeconds * 1000).toLocaleDateString();
}

/** "in 3d 4h" / "in 5h" / "in 20m" until a unix-seconds timestamp. */
export function timeUntil(unixSeconds: number, now = Date.now()): string {
  const s = Math.max(0, Math.floor(unixSeconds - now / 1000));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  if (d > 0) return `in ${d}d${h ? ` ${h}h` : ""}`;
  if (h > 0) return `in ${h}h`;
  return `in ${Math.max(1, Math.floor(s / 60))}m`;
}
