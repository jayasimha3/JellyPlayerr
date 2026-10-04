import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import type { BaseItemDto } from "@jellyfin/sdk/lib/generated-client/models";
import AppShell from "../components/AppShell";
import MediaCard from "../components/MediaCard";
import { useAuth } from "../lib/AuthContext";
import { getLibraryItems } from "../lib/library";

/** Search results across the whole server for the "q" query param. */
export default function SearchScreen() {
  const [params] = useSearchParams();
  const query = params.get("q") ?? "";
  const { session } = useAuth();
  const [items, setItems] = useState<BaseItemDto[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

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
    </AppShell>
  );
}
