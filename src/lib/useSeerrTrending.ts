import { useEffect, useState } from "react";
import { getTrending, type SeerrSearchResult } from "./seerr";
import { useArrConnection } from "./useArrConnection";

/**
 * Seerr's Trending feed for Home, movies/TV only (people dropped, same as
 * search). null while loading and also when Seerr isn't configured or the
 * fetch fails — Home just leaves the shelf out in every one of those cases,
 * so there's nothing to tell them apart for.
 */
export function useSeerrTrending(): SeerrSearchResult[] | null {
  const { connection } = useArrConnection("seerr");
  const [items, setItems] = useState<SeerrSearchResult[] | null>(null);

  useEffect(() => {
    if (!connection) return;
    let cancelled = false;
    getTrending(connection.baseUrl, connection.apiKey)
      .then((res) => {
        if (!cancelled) setItems(res.results.filter((r) => r.mediaType === "movie" || r.mediaType === "tv"));
      })
      .catch(() => {
        if (!cancelled) setItems(null);
      });
    return () => {
      cancelled = true;
    };
  }, [connection]);

  return items;
}
