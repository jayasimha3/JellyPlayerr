import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import type { BaseItemDto } from "@jellyfin/sdk/lib/generated-client/models";
import AppShell from "../components/AppShell";
import MediaCard from "../components/MediaCard";
import JellyseerrResultRow from "../components/search/JellyseerrResultRow";
import { useAuth } from "../lib/AuthContext";
import { getLibraryItems } from "../lib/library";
import { useMediaSearch } from "../lib/useMediaSearch";
import { useJellyseerrConnection } from "../lib/useJellyseerrConnection";

/**
 * Search results across the whole server for the "q" query param, plus —
 * when Jellyseerr is configured — a "Not in your library" section below
 * it for TMDB hits the user doesn't already have (see useMediaSearch).
 * This is the Enter-to-submit destination the search dropdown's "See all
 * results" row and the bar's plain Enter key both land on; the dropdown
 * only ever shows a handful of rows per section, this page shows all of
 * them.
 */
export default function SearchScreen() {
  const [params] = useSearchParams();
  const query = params.get("q") ?? "";
  const { session } = useAuth();
  const { connection: jellyseerrConnection } = useJellyseerrConnection();
  // Full-page Jellyfin grid stays on its own existing getLibraryItems call
  // (paged, fields tuned for MediaCard) rather than useMediaSearch's
  // smaller/debounced query — only the Jellyseerr section below reuses
  // that hook, since cross-referencing TMDB ids is the one part of this
  // page shared with the dropdown.
  const [items, setItems] = useState<BaseItemDto[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { jellyseerr } = useMediaSearch(session?.api, session?.userId, query);

  useEffect(() => {
    if (!session || !query.trim()) {
      setItems([]);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    getLibraryItems(session.api, session.userId, { searchTerm: query, limit: 100 })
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
    <AppShell>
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

        {jellyseerrConnection && jellyseerr.length > 0 && (
          <div className="flex flex-col gap-3 border-t border-border pt-6">
            <h2 className="text-sm font-medium uppercase tracking-wide text-text-faint">Not in your library</h2>
            <div className="flex flex-col divide-y divide-border/60">
              {jellyseerr.map((result) => (
                <JellyseerrResultRow
                  key={`${result.mediaType}-${result.id}`}
                  baseUrl={jellyseerrConnection.baseUrl}
                  apiKey={jellyseerrConnection.apiKey}
                  result={result}
                />
              ))}
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
