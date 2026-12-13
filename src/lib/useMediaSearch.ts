// Debounced "as you type" media search combining the local Jellyfin
// library with Seerr's TMDB-backed discovery, used by the full /search
// results page that AppShell's search field navigates to live.
//
// Jellyfin results are the primary, fast, local match. Seerr results
// are filtered to "things not already in your library" — Seerr's own
// mediaInfo.status tells us when IT already knows a title is available,
// but that status is driven by Seerr's own Sonarr/Radarr scan and can
// lag behind what's actually in Jellyfin; cross-referencing TMDB provider
// ids against the Jellyfin hits catches that gap and avoids showing a
// redundant "Request" row for something the user can already play.
import { useEffect, useRef, useState } from "react";
import type { Api } from "@jellyfin/sdk";
import type { BaseItemDto } from "@jellyfin/sdk/lib/generated-client/models";
import { searchLibraryItems } from "./library";
import { useArrConnection } from "./useArrConnection";
import {
  search as seerrSearch,
  SeerrMediaStatus,
  type SeerrSearchResult,
} from "./seerr";

const DEBOUNCE_MS = 300;

export interface MediaSearchResult {
  jellyfin: BaseItemDto[];
  /** Movies/TV only (people are dropped — this app has no "browse by person" surface), already filtered to exclude anything matched against a Jellyfin hit above. */
  seerr: SeerrSearchResult[];
  /** True once Seerr's own config load has resolved, regardless of whether it's actually configured — lets callers avoid a layout flash while that one extra check is pending. */
  seerrReady: boolean;
  loading: boolean;
  error: string | null;
}

const EMPTY_RESULT: MediaSearchResult = {
  jellyfin: [],
  seerr: [],
  seerrReady: false,
  loading: false,
  error: null,
};

function tmdbIdsOf(items: BaseItemDto[]): Set<string> {
  const ids = new Set<string>();
  for (const item of items) {
    const tmdb = item.ProviderIds?.Tmdb;
    if (tmdb) ids.add(tmdb);
  }
  return ids;
}

/**
 * Runs both searches in parallel for `query`, debounced, and keeps only
 * the latest request's results (stale responses from a fast-changing
 * query are dropped rather than racing onto the screen).
 */
export function useMediaSearch(api: Api | undefined, userId: string | undefined, query: string): MediaSearchResult {
  const { connection: seerr, loading: seerrLoading } = useArrConnection("seerr");
  const [result, setResult] = useState<MediaSearchResult>(EMPTY_RESULT);
  const requestIdRef = useRef(0);

  useEffect(() => {
    const trimmed = query.trim();
    if (!api || !userId || !trimmed) {
      setResult(EMPTY_RESULT);
      return;
    }
    if (seerrLoading) return; // wait for the one-time config check before firing the first search

    const requestId = ++requestIdRef.current;
    const timer = setTimeout(() => {
      setResult((prev) => ({ ...prev, loading: true, error: null }));

      const jellyfinPromise = searchLibraryItems(api, userId, trimmed);
      const seerrPromise = seerr
        ? seerrSearch(seerr.baseUrl, seerr.apiKey, trimmed)
        : Promise.resolve(null);

      Promise.allSettled([jellyfinPromise, seerrPromise]).then(([jfResult, jsResult]) => {
        if (requestIdRef.current !== requestId) return; // superseded by a newer keystroke

        const jellyfinItems = jfResult.status === "fulfilled" ? jfResult.value : [];
        const ownedTmdbIds = tmdbIdsOf(jellyfinItems);

        let seerrItems: SeerrSearchResult[] = [];
        if (jsResult.status === "fulfilled" && jsResult.value) {
          seerrItems = jsResult.value.results.filter((item) => {
            if (item.mediaType !== "movie" && item.mediaType !== "tv") return false;
            if (ownedTmdbIds.has(String(item.id))) return false;
            if (item.mediaInfo?.status === SeerrMediaStatus.Available) return false;
            return true;
          });
        }

        const jellyfinFailed = jfResult.status === "rejected";
        const seerrFailed = jsResult.status === "rejected";
        setResult({
          jellyfin: jellyfinItems,
          seerr: seerrItems,
          seerrReady: true,
          loading: false,
          error: jellyfinFailed
            ? jfResult.reason instanceof Error
              ? jfResult.reason.message
              : String(jfResult.reason)
            : seerrFailed
              ? null // Seerr failing isn't fatal to the search — the Jellyfin section still renders; the dropdown/page can show a small inline notice from this if desired, but it shouldn't block results.
              : null,
        });
      });
    }, DEBOUNCE_MS);

    return () => clearTimeout(timer);
  }, [api, userId, query, seerr, seerrLoading]);

  return result;
}
