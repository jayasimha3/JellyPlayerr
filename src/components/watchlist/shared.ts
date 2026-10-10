import type { Api } from "@jellyfin/sdk";
import type { BaseItemDto } from "@jellyfin/sdk/lib/generated-client/models";
import { ImageType } from "@jellyfin/sdk/lib/generated-client/models/image-type";
import { getImageUrl } from "../../lib/images";
import { getBackdropUrl as getSeerrBackdropUrl, getPosterUrl } from "../../lib/seerr";
import type { WatchlistEntry, WatchlistKind } from "../../lib/watchlist";

export const WATCHLIST_TABS: { key: WatchlistKind; label: string }[] = [
  { key: "series", label: "Shows" },
  { key: "movie", label: "Movies" },
];

/** Detail route for an entry — the library page when linked, else the Seerr/TMDB page. */
export function entryRoute(kind: WatchlistKind, entry: WatchlistEntry): string {
  if (entry.jellyfinId) return `/item/${entry.jellyfinId}`;
  return `/seerr/${kind === "movie" ? "movie" : "tv"}/${entry.tmdbId}`;
}

/** Poster (portrait) or backdrop (wide) art for an entry, from Jellyfin when linked, else TMDB. */
export function entryImageUrl(
  api: Api,
  entry: WatchlistEntry,
  item: BaseItemDto | undefined,
  variant: "poster" | "backdrop",
  width: number,
): string | undefined {
  if (item) {
    if (variant === "poster") return getImageUrl(api, item, { maxWidth: width });
    return (
      getImageUrl(api, item, { type: ImageType.Backdrop, maxWidth: width }) ??
      getImageUrl(api, item, { type: ImageType.Thumb, maxWidth: width }) ??
      getImageUrl(api, item, { maxWidth: width })
    );
  }
  return variant === "poster" ? getPosterUrl(entry.posterPath, width) : getSeerrBackdropUrl(entry.backdropPath, width) ?? getPosterUrl(entry.posterPath, width);
}

/** The tab to open on: Shows unless it's empty and Movies isn't. */
export function defaultWatchlistTab(counts: Record<WatchlistKind, number>): WatchlistKind {
  return counts.series === 0 && counts.movie > 0 ? "movie" : "series";
}
