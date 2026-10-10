// The user's ranked watchlist (shows and movies they intend to start),
// stored server-side on their Jellyfin account as a DisplayPreferences
// CustomPrefs entry — a per-user, per-client key/value store the official
// web client uses for its own settings. Lives on the server so it follows
// the account to any machine, but is keyed to this app's own client name so
// other Jellyfin clients never see or touch it. Each kind (movies, series) is
// its own ordered array: array order IS the rank.
//
// Entries can also be Seerr/TMDB titles that aren't in the library yet
// (added from a /seerr detail page); reconcileWatchlist links those to their
// Jellyfin item once one with the same TMDB id shows up.
import type { Api } from "@jellyfin/sdk";
import { getDisplayPreferenceApi } from "@jellyfin/sdk/lib/utils/api/display-preference-api";
import { getLibraryApi } from "@jellyfin/sdk/lib/utils/api/library-api";
import type { BaseItemDto, UserItemDataDto } from "@jellyfin/sdk/lib/generated-client/models";
import { BaseItemKind } from "@jellyfin/sdk/lib/generated-client/models/base-item-kind";
import { ItemFields } from "@jellyfin/sdk/lib/generated-client/models/item-fields";
import { ItemSortBy } from "@jellyfin/sdk/lib/generated-client/models/item-sort-by";
import { SortOrder } from "@jellyfin/sdk/lib/generated-client/models/sort-order";
import { searchLibraryItems } from "./library";
import { providerId } from "./useArrItemMatch";

export type WatchlistKind = "movie" | "series";

export interface WatchlistEntry {
  /** Jellyfin item id — absent for a Seerr-only title that isn't in the library yet. */
  jellyfinId?: string;
  tmdbId?: number;
  title: string;
  year?: number;
  /** TMDB art paths — only kept for Seerr-only entries; library entries pull their art from Jellyfin. */
  posterPath?: string;
  backdropPath?: string;
  /** ISO timestamp. Only plays after this count toward auto-removal (see hasStartedSince). */
  addedAt: string;
}

export interface Watchlist {
  movie: WatchlistEntry[];
  series: WatchlistEntry[];
}

export const EMPTY_WATCHLIST: Watchlist = { movie: [], series: [] };

// Client must stay ≤ 32 chars (CustomItemDisplayPreferences.Client's column
// limit). The id isn't a GUID, so the server hashes it into one — any stable
// string works.
const PREFS_ID = "watchlist";
const PREFS_CLIENT = "jellyplayerr";
const PREFS_KEY = "watchlist";

/** Stable identity for an entry within its kind's list. */
export function entryKey(entry: WatchlistEntry): string {
  return entry.jellyfinId ?? `tmdb:${entry.tmdbId}`;
}

/** The watchlist kind a Jellyfin item belongs on, or undefined for types that can't be watchlisted (seasons, episodes, ...). */
export function watchlistKindOf(item: BaseItemDto): WatchlistKind | undefined {
  if (item.Type === BaseItemKind.Movie) return "movie";
  if (item.Type === BaseItemKind.Series) return "series";
  return undefined;
}

function parseEntries(raw: unknown): WatchlistEntry[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (e): e is WatchlistEntry =>
      typeof e === "object" &&
      e !== null &&
      typeof e.title === "string" &&
      typeof e.addedAt === "string" &&
      (typeof e.jellyfinId === "string" || typeof e.tmdbId === "number"),
  );
}

export async function loadWatchlist(api: Api, userId: string): Promise<Watchlist> {
  const res = await getDisplayPreferenceApi(api).getDisplayPreferences({
    displayPreferencesId: PREFS_ID,
    client: PREFS_CLIENT,
    userId,
  });
  const raw = res.data.CustomPrefs?.[PREFS_KEY];
  if (!raw) return EMPTY_WATCHLIST;
  try {
    const parsed = JSON.parse(raw);
    return { movie: parseEntries(parsed?.movie), series: parseEntries(parsed?.series) };
  } catch {
    console.warn("[watchlist] stored watchlist is not valid JSON, starting empty");
    return EMPTY_WATCHLIST;
  }
}

/**
 * Writes the whole watchlist back. Read-modify-write of the full
 * DisplayPreferencesDto, same as the official web client: the update
 * endpoint replaces every field, so posting a bare CustomPrefs would reset
 * the rest to defaults.
 */
export async function saveWatchlist(api: Api, userId: string, watchlist: Watchlist): Promise<void> {
  const prefsApi = getDisplayPreferenceApi(api);
  const current = await prefsApi.getDisplayPreferences({ displayPreferencesId: PREFS_ID, client: PREFS_CLIENT, userId });
  await prefsApi.updateDisplayPreferences({
    displayPreferencesId: PREFS_ID,
    client: PREFS_CLIENT,
    userId,
    displayPreferencesDto: {
      ...current.data,
      CustomPrefs: { ...current.data.CustomPrefs, [PREFS_KEY]: JSON.stringify(watchlist) },
    },
  });
}

/**
 * Deletes the stored watchlist entirely from the user's Jellyfin
 * preferences (distinct from disabling the feature in this app's own
 * settings, which just hides the UI and leaves the server copy intact).
 */
export async function clearWatchlist(api: Api, userId: string): Promise<void> {
  const prefsApi = getDisplayPreferenceApi(api);
  const current = await prefsApi.getDisplayPreferences({ displayPreferencesId: PREFS_ID, client: PREFS_CLIENT, userId });
  const customPrefs = { ...current.data.CustomPrefs };
  delete customPrefs[PREFS_KEY];
  await prefsApi.updateDisplayPreferences({
    displayPreferencesId: PREFS_ID,
    client: PREFS_CLIENT,
    userId,
    displayPreferencesDto: { ...current.data, CustomPrefs: customPrefs },
  });
}

/**
 * Whether this play state means the user started the item after `since`.
 * Jellyfin's own resume threshold supplies the leniency: a play that stops
 * below the server's minimum resume percentage (5% by default) gets its
 * position reset to 0 and doesn't refresh LastPlayedDate — the same reason
 * it never shows up in Continue Watching — so an accidental click or a
 * one-minute sample doesn't count. Watching past it leaves a resume
 * position; finishing (or "Mark watched") sets Played. Either one, dated
 * after the entry was added, counts as started.
 */
function hasStartedSince(userData: UserItemDataDto | null | undefined, since: string): boolean {
  if (!userData?.LastPlayedDate) return false;
  if (Date.parse(userData.LastPlayedDate) <= Date.parse(since)) return false;
  return Boolean(userData.Played) || (userData.PlaybackPositionTicks ?? 0) > 0;
}

/** A series counts as started once any of its episodes has been (see hasStartedSince). */
async function hasSeriesStartedSince(api: Api, userId: string, seriesId: string, since: string): Promise<boolean> {
  const res = await getLibraryApi(api).getItems({
    userId,
    parentId: seriesId,
    recursive: true,
    includeItemTypes: [BaseItemKind.Episode],
    sortBy: [ItemSortBy.DatePlayed],
    sortOrder: [SortOrder.Descending],
    // The most recently played few are enough: an accidental sample sorts
    // first but won't hide a real episode watched just before it.
    limit: 10,
    enableImages: false,
  });
  return (res.data.Items ?? []).some((ep) => hasStartedSince(ep.UserData, since));
}

/** Finds the library item for a Seerr-only entry by title search, matched on TMDB id. */
async function findInLibrary(api: Api, userId: string, kind: WatchlistKind, entry: WatchlistEntry): Promise<BaseItemDto | undefined> {
  const type = kind === "movie" ? BaseItemKind.Movie : BaseItemKind.Series;
  const hits = await searchLibraryItems(api, userId, entry.title);
  return hits.find((hit) => hit.Type === type && providerId(hit, "Tmdb") === entry.tmdbId);
}

export interface ReconcileResult {
  watchlist: Watchlist;
  /** Library items for every entry with a jellyfinId, for rendering their art. */
  items: Map<string, BaseItemDto>;
  /** True if the watchlist itself changed and should be saved back. */
  changed: boolean;
}

/**
 * Brings the stored watchlist up to date with the library: links Seerr-only
 * entries that have since been added, unlinks library entries whose item
 * was deleted (falls back to the TMDB id, or drops the entry if it has none),
 * and removes everything the user has started since adding it. Checking
 * play state on load, rather than hooking this app's own player, also
 * catches titles watched on a TV or another client.
 */
export async function reconcileWatchlist(api: Api, userId: string, watchlist: Watchlist): Promise<ReconcileResult> {
  let changed = false;

  // 1. Link Seerr-only entries now in the library.
  const linked: Watchlist = { movie: [], series: [] };
  for (const kind of ["movie", "series"] as const) {
    linked[kind] = await Promise.all(
      watchlist[kind].map(async (entry) => {
        if (entry.jellyfinId || entry.tmdbId == null) return entry;
        try {
          const hit = await findInLibrary(api, userId, kind, entry);
          if (!hit?.Id) return entry;
          changed = true;
          return { jellyfinId: hit.Id, tmdbId: entry.tmdbId, title: hit.Name ?? entry.title, year: hit.ProductionYear ?? entry.year, addedAt: entry.addedAt };
        } catch (err) {
          console.warn("[watchlist] library lookup failed", entry.title, err);
          return entry;
        }
      }),
    );
  }

  // 2. Fetch every linked item in one call (UserData included).
  const ids = [...linked.movie, ...linked.series].flatMap((e) => (e.jellyfinId ? [e.jellyfinId] : []));
  const items = new Map<string, BaseItemDto>();
  if (ids.length > 0) {
    const res = await getLibraryApi(api).getItems({
      userId,
      ids,
      recursive: true,
      fields: [ItemFields.PrimaryImageAspectRatio, ItemFields.ProviderIds],
      enableImages: true,
    });
    for (const item of res.data.Items ?? []) if (item.Id) items.set(item.Id, item);
  }

  // 3. Unlink deleted items, drop started ones.
  const result: Watchlist = { movie: [], series: [] };
  for (const kind of ["movie", "series"] as const) {
    const kept = await Promise.all(
      linked[kind].map(async (entry): Promise<WatchlistEntry | null> => {
        if (!entry.jellyfinId) return entry;
        const item = items.get(entry.jellyfinId);
        if (!item) {
          changed = true;
          if (entry.tmdbId == null) return null;
          return { ...entry, jellyfinId: undefined };
        }
        const started =
          kind === "movie"
            ? hasStartedSince(item.UserData, entry.addedAt)
            : await hasSeriesStartedSince(api, userId, entry.jellyfinId, entry.addedAt).catch((err) => {
                console.warn("[watchlist] episode play-state lookup failed", entry.title, err);
                return false;
              });
        if (started) {
          changed = true;
          return null;
        }
        return entry;
      }),
    );
    result[kind] = kept.filter((e): e is WatchlistEntry => e !== null);
  }

  return { watchlist: changed ? result : watchlist, items, changed };
}
