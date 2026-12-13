import { useEffect, useState } from "react";
import { getTrending, type SeerrSearchResult } from "./seerr";
import { useArrConnection } from "./useArrConnection";

/**
 * Seerr's Trending feed for Home, movies/TV only (people dropped, same as
 * search). null while loading and also when Seerr isn't configured or the
 * fetch fails — Home just leaves the shelf out in every one of those cases,
 * so there's nothing to tell them apart for. `settled` flips once the
 * outcome is known either way (the launch splash waits on it).
 */
export function useSeerrTrending(): { items: SeerrSearchResult[] | null; settled: boolean } {
  const { connection, loading } = useArrConnection("seerr");
  const [items, setItems] = useState<SeerrSearchResult[] | null>(null);
  const [fetched, setFetched] = useState(false);

  useEffect(() => {
    if (!connection) return;
    let cancelled = false;
    getTrending(connection.baseUrl, connection.apiKey)
      .then((res) => {
        if (!cancelled) setItems(res.results.filter((r) => r.mediaType === "movie" || r.mediaType === "tv"));
      })
      .catch(() => {
        if (!cancelled) setItems(null);
      })
      .finally(() => {
        if (!cancelled) setFetched(true);
      });
    return () => {
      cancelled = true;
    };
  }, [connection]);

  return { items, settled: !loading && (!connection || fetched) };
}
