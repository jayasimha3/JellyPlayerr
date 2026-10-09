import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import type { BaseItemDto } from "@jellyfin/sdk/lib/generated-client/models";
import MediaCard from "../components/MediaCard";
import SeerrResultCard from "../components/search/SeerrResultCard";
import { useAuth } from "../lib/AuthContext";
import { BaseItemKind, getLibraryItems } from "../lib/library";
import { useMediaSearch } from "../lib/useMediaSearch";
import { useArrConnection } from "../lib/useArrConnection";

/**
 * Search results across the whole server for the "q" query param, plus —
 * when Seerr is configured — a "Not in your library" section below
 * it for TMDB hits the user doesn't already have (see useMediaSearch).
 * AppShell's search field navigates here live as the user types (and
 * back to wherever they were once the box is cleared again), so this is
 * the only results surface in the app — there's no separate dropdown.
 */
export default function SearchScreen() {
  const [params] = useSearchParams();
  const query = params.get("q") ?? "";
  const { session } = useAuth();
  const { connection: seerrConnection } = useArrConnection("seerr");
  // Full-page Jellyfin grid stays on its own existing getLibraryItems call
  // (paged, fields tuned for MediaCard) rather than useMediaSearch's
  // smaller/debounced query — only the Seerr section below reuses
  // that hook, since cross-referencing TMDB ids is the one part of this
  // page shared with it.
  const [items, setItems] = useState<BaseItemDto[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { seerr } = useMediaSearch(session?.api, session?.userId, query);

  useEffect(() => {
    if (!session || !query.trim()) {
      setItems([]);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    getLibraryItems(session.api, session.userId, {
      searchTerm: query,
      // Movies/series only — without this, Jellyfin's search also matches
      // individual episode titles (and seasons), which cluttered results
      // with entries that aren't really their own "thing" to land on from
      // a search; episodes are still reachable via their series' page.
      includeItemTypes: [BaseItemKind.Movie, BaseItemKind.Series],
      limit: 100,
    })
      .then(({ items }) => {
        if (!cancelled) setItems(items);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [session, query]);

  if (!session) return null;

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-col gap-5">
        <h1 className="text-xl font-semibold">
          {query ? `Results for "${query}"` : "Search"}
        </h1>
        {error && <p className="text-sm text-danger">{error}</p>}
        {loading && <p className="text-text-muted">Searching…</p>}
        {!loading && query && items.length === 0 && !error && (
          <p className="text-text-muted">No matches found.</p>
        )}
        <div className="flex flex-wrap gap-4">
          {items.map((item) => (
            <MediaCard key={item.Id} api={session.api} item={item} />
          ))}
        </div>
      </div>

      {seerrConnection && seerr.length > 0 && (
        <div className="flex flex-col gap-3 border-t border-border pt-6">
          <h2 className="text-sm font-medium uppercase tracking-wide text-text-faint">Not in your library</h2>
          <div className="flex flex-wrap gap-4">
            {seerr.map((result) => (
              <SeerrResultCard key={`${result.mediaType}-${result.id}`} result={result} />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
