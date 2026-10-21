// Jellyfin library browsing: user views (libraries), shelves (resume/next
// up/latest), grid queries, item detail, and search. All through
// @jellyfin/sdk's getXxxApi(api) wrappers against the authenticated Api
// instance held in AuthContext's session.
import type { Api } from "@jellyfin/sdk";
import { getLibraryApi } from "@jellyfin/sdk/lib/utils/api/library-api";
import { getUserViewApi } from "@jellyfin/sdk/lib/utils/api/user-view-api";
import { getShowApi } from "@jellyfin/sdk/lib/utils/api/show-api";
import { getUserDataApi } from "@jellyfin/sdk/lib/utils/api/user-data-api";
import type { BaseItemDto } from "@jellyfin/sdk/lib/generated-client/models";
import { BaseItemKind } from "@jellyfin/sdk/lib/generated-client/models/base-item-kind";
import { ItemFields } from "@jellyfin/sdk/lib/generated-client/models/item-fields";
import { ItemSortBy } from "@jellyfin/sdk/lib/generated-client/models/item-sort-by";
import { SortOrder } from "@jellyfin/sdk/lib/generated-client/models/sort-order";

const DEFAULT_FIELDS = [ItemFields.PrimaryImageAspectRatio, ItemFields.Overview];

/** The user's top-level libraries (Movies, Shows, Music, ...), shown as nav entries. */
export async function getUserViews(api: Api, userId: string): Promise<BaseItemDto[]> {
  const res = await getUserViewApi(api).getUserViews({ userId });
  return res.data.Items ?? [];
}

/** "Continue Watching" shelf. */
export async function getResumeItems(api: Api, userId: string, limit = 24): Promise<BaseItemDto[]> {
  const res = await getLibraryApi(api).getResumeItems({
    userId,
    limit,
    fields: DEFAULT_FIELDS,
    enableImages: true,
  });
  return res.data.Items ?? [];
}

/** "Next Up" shelf (next unwatched episode per in-progress series). */
export async function getNextUp(api: Api, userId: string, limit = 24): Promise<BaseItemDto[]> {
  const res = await getShowApi(api).getNextUp({
    userId,
    limit,
    fields: DEFAULT_FIELDS,
    enableImages: true,
  });
  return res.data.Items ?? [];
}

/**
 * "Recently Added" shelf, optionally scoped to one library. Shows appear as
 * their series (whose card carries an unwatched-episode count), never as a
 * bare episode.
 */
export async function getLatestMedia(
  api: Api,
  userId: string,
  parentId?: string,
  limit = 24,
): Promise<BaseItemDto[]> {
  const res = await getLibraryApi(api).getLatestMedia({
    userId,
    parentId,
    limit,
    // DateCreated lets Home merge several libraries' feeds newest-first.
    fields: [...DEFAULT_FIELDS, ItemFields.DateCreated],
    enableImages: true,
  });
  return promoteEpisodesToSeries(api, userId, res.data ?? []);
}

/**
 * The server's Latest grouping (GroupItems, on by default) already folds a
 * series with 2+ new episodes into the series itself, but a series with
 * exactly one new episode comes back as that episode. This swaps those
 * lone episodes for their series too, at the same position in the list.
 */
async function promoteEpisodesToSeries(api: Api, userId: string, items: BaseItemDto[]): Promise<BaseItemDto[]> {
  const seriesIds = [
    ...new Set(items.filter((i) => i.Type === BaseItemKind.Episode && i.SeriesId).map((i) => i.SeriesId!)),
  ];
  if (seriesIds.length === 0) return items;

  const res = await getLibraryApi(api).getItems({
    userId,
    ids: seriesIds,
    fields: [...DEFAULT_FIELDS, ItemFields.DateCreated],
    enableImages: true,
  });
  const seriesById = new Map((res.data.Items ?? []).map((s) => [s.Id, s]));

  const seen = new Set<string>();
  const out: BaseItemDto[] = [];
  for (const item of items) {
    const series = item.Type === BaseItemKind.Episode && item.SeriesId ? seriesById.get(item.SeriesId) : undefined;
    // Keep the episode's DateCreated: Home's cross-library merge should sort
    // on when the new episode arrived, not when the series was first added.
    const entry = series ? { ...series, DateCreated: item.DateCreated } : item;
    if (entry.Id && seen.has(entry.Id)) continue;
    if (entry.Id) seen.add(entry.Id);
    out.push(entry);
  }
  return out;
}

export interface LibraryGridQuery {
  /** Omit when searching across the whole server (searchTerm set). */
  parentId?: string;
  sortBy?: ItemSortBy[];
  sortOrder?: SortOrder[];
  includeItemTypes?: BaseItemKind[];
  startIndex?: number;
  limit?: number;
  searchTerm?: string;
}

export interface LibraryGridResult {
  items: BaseItemDto[];
  totalRecordCount: number;
}

/** Paginated grid query for a library view (or any folder) and freeform search. */
export async function getLibraryItems(
  api: Api,
  userId: string,
  query: LibraryGridQuery,
): Promise<LibraryGridResult> {
  const res = await getLibraryApi(api).getItems({
    userId,
    parentId: query.searchTerm ? undefined : query.parentId,
    searchTerm: query.searchTerm,
    recursive: true,
    sortBy: query.sortBy ?? [ItemSortBy.SortName],
    sortOrder: query.sortOrder ?? [SortOrder.Ascending],
    includeItemTypes: query.includeItemTypes,
    startIndex: query.startIndex ?? 0,
    limit: query.limit ?? 50,
    fields: DEFAULT_FIELDS,
    enableImages: true,
    enableTotalRecordCount: true,
  });
  return {
    items: res.data.Items ?? [],
    totalRecordCount: res.data.TotalRecordCount ?? 0,
  };
}

/**
 * Same as getLibraryItems with a search term, but also pulls ProviderIds
 * (TMDB/TVDB ids) — not part of DEFAULT_FIELDS since no other caller needs
 * the extra payload. The Seerr search integration (useMediaSearch)
 * uses this to tell whether a Seerr/TMDB hit is something already in
 * the Jellyfin library, by matching TMDB ids rather than titles.
 */
export async function searchLibraryItems(
  api: Api,
  userId: string,
  searchTerm: string,
  limit = 20,
): Promise<BaseItemDto[]> {
  const res = await getLibraryApi(api).getItems({
    userId,
    searchTerm,
    recursive: true,
    includeItemTypes: [BaseItemKind.Movie, BaseItemKind.Series],
    limit,
    fields: [...DEFAULT_FIELDS, ItemFields.ProviderIds],
    enableImages: true,
  });
  return res.data.Items ?? [];
}

/** Full detail for a single item (movie, series, season, episode, ...). getItem has no fields param — it always
 *  returns the complete DTO, including People/Studios/Taglines that getItems callers must opt into. */
export async function getItemDetail(api: Api, userId: string, itemId: string): Promise<BaseItemDto> {
  const res = await getLibraryApi(api).getItem({ userId, itemId });
  return res.data;
}

/** Child items of a container (a series' seasons, a season's episodes). */
export async function getChildItems(
  api: Api,
  userId: string,
  parentId: string,
  sortBy: ItemSortBy[] = [ItemSortBy.SortName],
): Promise<BaseItemDto[]> {
  const res = await getLibraryApi(api).getItems({
    userId,
    parentId,
    sortBy,
    sortOrder: [SortOrder.Ascending],
    fields: DEFAULT_FIELDS,
    enableImages: true,
  });
  return res.data.Items ?? [];
}

export async function markPlayed(api: Api, userId: string, itemId: string): Promise<void> {
  await getUserDataApi(api).markPlayedItem({ userId, itemId });
}

export async function markUnplayed(api: Api, userId: string, itemId: string): Promise<void> {
  await getUserDataApi(api).markUnplayedItem({ userId, itemId });
}

export async function markFavorite(api: Api, userId: string, itemId: string, favorite: boolean): Promise<void> {
  if (favorite) {
    await getUserDataApi(api).markFavoriteItem({ userId, itemId });
  } else {
    await getUserDataApi(api).unmarkFavoriteItem({ userId, itemId });
  }
}

export { BaseItemKind, ItemSortBy, SortOrder };
