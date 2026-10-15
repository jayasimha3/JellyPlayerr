import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import type { BaseItemDto } from "@jellyfin/sdk/lib/generated-client/models";
import MediaCard from "../components/MediaCard";
import PageReveal from "../components/ui/PageReveal";
import { useAuth } from "../lib/AuthContext";
import { BaseItemKind, getLibraryItems, ItemSortBy, SortOrder } from "../lib/library";

const PAGE_SIZE = 60;

const SORT_OPTIONS: { label: string; sortBy: ItemSortBy; sortOrder: SortOrder }[] = [
  { label: "Name (A–Z)", sortBy: ItemSortBy.SortName, sortOrder: SortOrder.Ascending },
  { label: "Recently added", sortBy: ItemSortBy.DateCreated, sortOrder: SortOrder.Descending },
  { label: "Release date", sortBy: ItemSortBy.PremiereDate, sortOrder: SortOrder.Descending },
  { label: "Rating", sortBy: ItemSortBy.CommunityRating, sortOrder: SortOrder.Descending },
  { label: "Random", sortBy: ItemSortBy.Random, sortOrder: SortOrder.Ascending },
];

/** Paginated poster grid for one library (view) or folder. */
export default function LibraryScreen() {
  const { libraryId } = useParams<{ libraryId: string }>();
  const { session } = useAuth();
  const [items, setItems] = useState<BaseItemDto[]>([]);
  const [total, setTotal] = useState(0);
  const [startIndex, setStartIndex] = useState(0);
  const [sortIndex, setSortIndex] = useState(0);
  const [loading, setLoading] = useState(true);
  // Which library the current items belong to — the page is revealed once
  // this matches libraryId, and stays shown (dimmed, see below) through
  // later re-sorts/page turns of that same library.
  const [loadedLibraryId, setLoadedLibraryId] = useState<string | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);

  // Reset pagination whenever the library or sort changes.
  useEffect(() => {
    setStartIndex(0);
  }, [libraryId, sortIndex]);

  useEffect(() => {
    if (!session || !libraryId) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    const sort = SORT_OPTIONS[sortIndex];
    getLibraryItems(session.api, session.userId, {
      parentId: libraryId,
      // The query is recursive, so without a type filter TV libraries also
      // return every season (and episode) as its own grid entry.
      includeItemTypes: [BaseItemKind.Movie, BaseItemKind.Series, BaseItemKind.BoxSet, BaseItemKind.Video],
      startIndex,
      limit: PAGE_SIZE,
      sortBy: [sort.sortBy],
      sortOrder: [sort.sortOrder],
    })
      .then(({ items, totalRecordCount }) => {
        if (cancelled) return;
        setItems(items);
        setTotal(totalRecordCount);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      })
      .then(() => {
        if (!cancelled) setLoadedLibraryId(libraryId);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [session, libraryId, startIndex, sortIndex]);

  if (!session) return null;

  const page = Math.floor(startIndex / PAGE_SIZE) + 1;
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <PageReveal ready={loadedLibraryId === libraryId} busy={loading} className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-semibold">{total} items</h1>
        <select
          value={sortIndex}
          onChange={(e) => setSortIndex(Number(e.currentTarget.value))}
          className="rounded-lg border border-border bg-surface px-3 py-1.5 text-sm text-text outline-none focus:border-accent"
        >
          {SORT_OPTIONS.map((opt, i) => (
            <option key={opt.label} value={i}>
              {opt.label}
            </option>
          ))}
        </select>
      </div>

      {error && <p className="text-sm text-danger">{error}</p>}
      {items.length === 0 ? (
        !loading && <p className="text-text-muted">No items in this library.</p>
      ) : (
        // Previous page/sort stays in place, dimmed, while the next one
        // loads — instead of collapsing to a "Loading…" line and back.
        <div
          className={`grid grid-cols-[repeat(auto-fill,9rem)] justify-between gap-x-5 gap-y-8 transition-opacity duration-200 sm:grid-cols-[repeat(auto-fill,10rem)] ${
            loading ? "opacity-50" : ""
          }`}
        >
          {items.map((item) => (
            <MediaCard key={item.Id} api={session.api} item={item} />
          ))}
        </div>
      )}

      {pageCount > 1 && (
        <div className="flex items-center justify-center gap-3 pt-2">
          <button
            className="rounded-lg border border-border px-3 py-1.5 text-sm text-text-muted hover:text-text disabled:opacity-40"
            disabled={startIndex === 0}
            onClick={() => setStartIndex(Math.max(0, startIndex - PAGE_SIZE))}
          >
            Previous
          </button>
          <span className="text-sm text-text-muted">
            Page {page} of {pageCount}
          </span>
          <button
            className="rounded-lg border border-border px-3 py-1.5 text-sm text-text-muted hover:text-text disabled:opacity-40"
            disabled={startIndex + PAGE_SIZE >= total}
            onClick={() => setStartIndex(startIndex + PAGE_SIZE)}
          >
            Next
          </button>
        </div>
      )}
    </PageReveal>
  );
}
