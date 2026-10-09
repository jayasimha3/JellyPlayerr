import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import DeleteMediaModal from "../components/search/DeleteMediaModal";
import Button from "../components/ui/Button";
import { useArrConnection } from "../lib/useArrConnection";
import {
  approveRequest,
  declineRequest,
  deleteRequest,
  getMovieDetails,
  getPosterUrl,
  getRequestCount,
  getRequests,
  getTvDetails,
  retryRequest,
  SeerrMediaStatus,
  SeerrRequestStatus,
  type SeerrMovieDetail,
  type SeerrRequest,
  type SeerrRequestCount,
  type SeerrRequestFilter,
  type SeerrTvDetail,
} from "../lib/seerr";
import FadeImage from "../components/ui/FadeImage";

type TypeFilter = "all" | "movie" | "tv";

/**
 * "declined" is NOT one of Seerr's own `/request` *list* filter values —
 * its server-side list filter has no dedicated declined bucket at all
 * ('unavailable' actually means "approved but not yet available", i.e.
 * PENDING/APPROVED request status + an in-progress media status —
 * confirmed against the route source). Declined requests only ever come
 * back under the 'all' filter, so this pill fetches 'all' and filters to
 * SeerrRequestStatus.Declined client-side (see the fetch effect below).
 * The `/request/count` endpoint is more complete and does have a real
 * `declined` field, which is what badges this pill (see SeerrRequestCount).
 */
type UiFilter = SeerrRequestFilter | "declined";

/**
 * countKey: null for "available" — Seerr's own `/request/count` endpoint
 * computes `available` as "request.status === APPROVED AND media is
 * available", which silently EXCLUDES requests whose status has since
 * moved to COMPLETED (confirmed against the actual route source). The list
 * endpoint's `filter=available` has no such restriction — it matches any
 * request (APPROVED or COMPLETED) whose media is available. So the two
 * numbers can legitimately disagree (count can read lower, even 0, while
 * the list still shows rows) — this is an upstream Seerr inconsistency, not
 * a bug in this client. Rather than show a badge that can silently
 * contradict the list underneath it, this pill just doesn't get one.
 */
const FILTERS: Array<{ id: UiFilter; label: string; countKey: keyof SeerrRequestCount | null }> = [
  { id: "all", label: "All", countKey: "total" },
  { id: "pending", label: "Pending", countKey: "pending" },
  { id: "approved", label: "Approved", countKey: "approved" },
  { id: "available", label: "Available", countKey: null },
  { id: "declined", label: "Declined", countKey: "declined" },
];

const PAGE_SIZE = 20;

/** Per-title display info — fetched lazily per tmdbId since the `/request` list itself doesn't carry title/poster (see SeerrRequest's own doc comment). Resolved once per tmdbId+type in the parent screen (not per row) so the title text is available up there too, for the search box. */
interface RowTitle {
  title: string;
  posterUrl?: string;
  year?: string;
}

function titleCacheKey(type: "movie" | "tv", tmdbId: number): string {
  return `${type}:${tmdbId}`;
}

function requestStatusLabel(status: SeerrRequestStatus): string {
  switch (status) {
    case SeerrRequestStatus.Pending:
      return "Pending";
    case SeerrRequestStatus.Approved:
      return "Approved";
    case SeerrRequestStatus.Declined:
      return "Declined";
    case SeerrRequestStatus.Failed:
      return "Failed";
    case SeerrRequestStatus.Completed:
      return "Completed";
    default:
      return "Unknown";
  }
}

/** Favors the underlying title's own availability once a request is approved — "Available"/"Partially available" is more informative at that point than a static "Approved". */
function displayStatus(request: SeerrRequest): { label: string; tone: "pending" | "muted" | "success" | "danger" } {
  if (request.status === SeerrRequestStatus.Pending) return { label: "Pending", tone: "pending" };
  if (request.status === SeerrRequestStatus.Declined) return { label: "Declined", tone: "danger" };
  if (request.status === SeerrRequestStatus.Failed) return { label: "Failed", tone: "danger" };
  if (request.media.status === SeerrMediaStatus.Available) return { label: "Available", tone: "success" };
  if (request.media.status === SeerrMediaStatus.PartiallyAvailable) {
    return { label: "Partially available", tone: "success" };
  }
  return { label: requestStatusLabel(request.status), tone: "muted" };
}

const TONE_CLASSES: Record<string, string> = {
  pending: "bg-accent/12 text-accent",
  muted: "bg-white/[0.06] text-text-muted",
  success: "bg-success/10 text-success",
  danger: "bg-danger/10 text-danger",
};

const TONE_DOT_CLASSES: Record<string, string> = {
  pending: "bg-accent",
  muted: "bg-text-muted",
  success: "bg-success",
  danger: "bg-danger",
};

function formatDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

/** One request row — title/poster come from the parent's title cache (see RowTitle's doc comment) rather than fetching their own, so the parent can also filter by title text for the search box. */
function RequestRow({
  request,
  title,
  onApprove,
  onDecline,
  onRetry,
  onDelete,
  onRemoveMedia,
  busy,
}: {
  request: SeerrRequest;
  title: RowTitle | undefined;
  onApprove: (id: number) => void;
  onDecline: (id: number) => void;
  onRetry: (id: number) => void;
  onDelete: (id: number) => void;
  onRemoveMedia: (request: SeerrRequest) => void;
  busy: boolean;
}) {
  const status = displayStatus(request);
  const seasonsLabel =
    request.type === "tv" && request.seasons && request.seasons.length > 0
      ? `Season${request.seasons.length > 1 ? "s" : ""} ${request.seasons.map((s) => s.seasonNumber).join(", ")}`
      : undefined;
  // displayName is Seerr's own computed fallback chain (username ||
  // plexUsername || jellyfinUsername || email) — username here is only a
  // backstop in case a future Seerr version ever stops sending it.
  const requesterName = request.requestedBy.displayName ?? request.requestedBy.username;
  // "Remove from Radarr/Sonarr" only makes sense once Seerr has actually
  // pushed this to Radarr/Sonarr and there's something downloaded (or
  // downloading) to remove — a still-Pending/Unknown request has no media
  // there yet, so the action is hidden rather than shown disabled.
  const mediaStatus = request.is4k ? request.media.status4k ?? request.media.status : request.media.status;
  const hasRemovableMedia =
    mediaStatus === SeerrMediaStatus.Processing ||
    mediaStatus === SeerrMediaStatus.PartiallyAvailable ||
    mediaStatus === SeerrMediaStatus.Available;

  const detailHref = `/seerr/${request.type}/${request.media.tmdbId}`;

  return (
    <div className="flex items-center gap-3.5 border-t border-border px-4 py-3 first:border-t-0">
      <Link to={detailHref} className="flex-shrink-0">
        {title?.posterUrl ? (
          <FadeImage src={title.posterUrl} alt="" className="h-[54px] w-9 rounded-md bg-surface-raised object-cover" />
        ) : (
          <div className="flex h-[54px] w-9 items-center justify-center rounded-md bg-surface-raised text-[9px] text-text-faint">
            {request.type === "tv" ? "TV" : "MOV"}
          </div>
        )}
      </Link>

      <div className="min-w-0 flex-[1.4]">
        <Link to={detailHref} className="truncate text-sm font-medium text-text hover:text-accent">
          {title?.title ?? "Loading…"}
        </Link>
        <div className="flex items-center gap-1.5 text-xs text-text-faint">
          <span className="rounded border border-border px-1 text-[10px] uppercase tracking-wide">
            {request.type === "tv" ? "Series" : "Movie"}
          </span>
          {request.is4k && <span className="rounded border border-border px-1 text-[10px] uppercase tracking-wide">4K</span>}
          {title?.year && <span>{title.year}</span>}
        </div>
      </div>

      <div className="hidden min-w-0 flex-1 text-sm text-text-muted lg:block">{seasonsLabel ?? "—"}</div>

      <div className="flex min-w-0 flex-[0.9] items-center gap-2">
        <div className="flex h-5.5 w-5.5 flex-shrink-0 items-center justify-center rounded-full bg-surface-raised text-[10px] text-text-muted">
          {(requesterName ?? "?").slice(0, 1).toUpperCase()}
        </div>
        <span className="truncate text-sm text-text-muted">{requesterName ?? "Unknown"}</span>
      </div>

      <div className="flex-[0.7] whitespace-nowrap text-xs text-text-faint">{formatDate(request.createdAt)}</div>

      <div className="flex-[0.8]">
        <span
          className={`inline-flex w-fit items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ${TONE_CLASSES[status.tone]}`}
        >
          <span className={`h-1.5 w-1.5 flex-shrink-0 rounded-full ${TONE_DOT_CLASSES[status.tone]}`} />
          {status.label}
        </span>
      </div>

      <div className="flex flex-shrink-0 items-center justify-end gap-1.5">
        {request.status === SeerrRequestStatus.Pending ? (
          <>
            <button
              onClick={() => onApprove(request.id)}
              disabled={busy}
              title="Approve"
              aria-label="Approve request"
              className="flex h-7 w-7 items-center justify-center rounded-md text-success transition-colors hover:bg-success/15 disabled:opacity-50"
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4">
                <path d="M5 12l4 4 10-10" />
              </svg>
            </button>
            <button
              onClick={() => onDecline(request.id)}
              disabled={busy}
              title="Decline"
              aria-label="Decline request"
              className="flex h-7 w-7 items-center justify-center rounded-md text-danger transition-colors hover:bg-danger/15 disabled:opacity-50"
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4">
                <path d="M6 6l12 12M18 6L6 18" />
              </svg>
            </button>
          </>
        ) : (
          <>
            {request.status === SeerrRequestStatus.Failed && (
              <button
                onClick={() => onRetry(request.id)}
                disabled={busy}
                title="Retry"
                aria-label="Retry request"
                className="flex h-7 w-7 items-center justify-center rounded-md text-text-muted transition-colors hover:bg-white/10 hover:text-text disabled:opacity-50"
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                  <path d="M3 12a9 9 0 1 0 2.6-6.4L3 8" />
                  <path d="M3 3v5h5" />
                </svg>
              </button>
            )}
            {hasRemovableMedia && (
              <button
                onClick={() => onRemoveMedia(request)}
                disabled={busy}
                title={`Remove from ${request.type === "tv" ? "Sonarr" : "Radarr"}`}
                aria-label={`Remove from ${request.type === "tv" ? "Sonarr" : "Radarr"}`}
                className="flex h-7 w-7 items-center justify-center rounded-md text-danger transition-colors hover:bg-danger/15 disabled:opacity-50"
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M4 7h16" />
                  <path d="M10 11v6M14 11v6" />
                  <path d="M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12" />
                  <path d="M9 7V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v3" />
                </svg>
              </button>
            )}
            <button
              onClick={() => onDelete(request.id)}
              disabled={busy}
              title="Delete request"
              aria-label="Delete request"
              className="flex h-7 w-7 items-center justify-center rounded-md text-text-faint transition-colors hover:bg-white/10 hover:text-danger disabled:opacity-50"
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M6 6l12 12M18 6L6 18" />
              </svg>
            </button>
          </>
        )}
      </div>
    </div>
  );
}

/** Seerr's "what has been requested, and what's its status" view — a flat, filterable list of every request, mirroring Seerr's own webui's Requests page. Reachable from its own rail tab, gated on Seerr being configured (see AppShell). */
export default function RequestsScreen() {
  const { connection, loading: connectionLoading } = useArrConnection("seerr");
  const [filter, setFilter] = useState<UiFilter>("all");
  const [typeFilter, setTypeFilter] = useState<TypeFilter>("all");
  const [searchTerm, setSearchTerm] = useState("");
  const [page, setPage] = useState(0);
  const [requests, setRequests] = useState<SeerrRequest[] | null>(null);
  const [pageCount, setPageCount] = useState(1);
  const [counts, setCounts] = useState<SeerrRequestCount | null>(null);
  const [titles, setTitles] = useState<Map<string, RowTitle>>(new Map());
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [refreshToken, setRefreshToken] = useState(0);
  // Request whose "Remove from Radarr/Sonarr" confirmation is open — holds
  // the whole SeerrRequest (not just an id) since DeleteMediaModal needs
  // media.id/is4k/the resolved title, all of which live outside the
  // request's own fields.
  const [removeMediaTarget, setRemoveMediaTarget] = useState<SeerrRequest | null>(null);

  useEffect(() => {
    setPage(0);
  }, [filter, typeFilter]);

  useEffect(() => {
    if (!connection) return;
    let cancelled = false;
    // "declined" has no server-side filter of its own (see UiFilter's doc
    // comment) — fall back to Seerr's "all" and filter the page's results
    // to SeerrRequestStatus.Declined ourselves.
    getRequests(connection.baseUrl, connection.apiKey, {
      filter: filter === "declined" ? "all" : filter,
      take: PAGE_SIZE,
      skip: page * PAGE_SIZE,
      sort: "added",
    })
      .then((data) => {
        if (cancelled) return;
        let results = data.results;
        if (filter === "declined") results = results.filter((r) => r.status === SeerrRequestStatus.Declined);
        if (typeFilter !== "all") results = results.filter((r) => r.type === typeFilter);
        setRequests(results);
        setPageCount(Math.max(1, data.pageInfo.pages));
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      });
    return () => {
      cancelled = true;
    };
  }, [connection, filter, typeFilter, page, refreshToken]);

  useEffect(() => {
    if (!connection) return;
    let cancelled = false;
    getRequestCount(connection.baseUrl, connection.apiKey)
      .then((data) => {
        if (!cancelled) setCounts(data);
      })
      .catch(() => {
        // Badge counts are a nice-to-have — a failed fetch just leaves the pills unbadged.
      });
    return () => {
      cancelled = true;
    };
  }, [connection, refreshToken]);

  // Resolves title/poster/year for every request on the current page, one
  // fetch per not-yet-cached tmdbId+type (same per-row enrichment Seerr's
  // own webui does — see RowTitle's doc comment), but lifted up here
  // instead of inside each row so the search box below can filter by the
  // resolved title text. Cached across pages/filters/refreshes for the
  // life of the screen — a title/poster never changes underneath a fixed
  // tmdbId, so there's no reason to ever refetch one.
  useEffect(() => {
    if (!connection || !requests) return;
    const missing = requests.filter((r) => !titles.has(titleCacheKey(r.type, r.media.tmdbId)));
    if (missing.length === 0) return;
    let cancelled = false;
    Promise.all(
      missing.map((r) => {
        const promise =
          r.type === "tv"
            ? getTvDetails(connection.baseUrl, connection.apiKey, r.media.tmdbId)
            : getMovieDetails(connection.baseUrl, connection.apiKey, r.media.tmdbId);
        return promise
          .then((detail) => {
            const name = r.type === "tv" ? (detail as SeerrTvDetail).name : (detail as SeerrMovieDetail).title;
            const date = r.type === "tv" ? (detail as SeerrTvDetail).firstAirDate : (detail as SeerrMovieDetail).releaseDate;
            const resolved: RowTitle = {
              title: name || "Untitled",
              posterUrl: getPosterUrl(detail.posterPath, 92),
              year: date ? date.slice(0, 4) : undefined,
            };
            return { key: titleCacheKey(r.type, r.media.tmdbId), title: resolved };
          })
          .catch(() => ({
            key: titleCacheKey(r.type, r.media.tmdbId),
            title: { title: `TMDB #${r.media.tmdbId}` } as RowTitle,
          }));
      }),
    ).then((resolved) => {
      if (cancelled) return;
      setTitles((prev) => {
        const next = new Map(prev);
        for (const { key, title } of resolved) next.set(key, title);
        return next;
      });
    });
    return () => {
      cancelled = true;
    };
  }, [connection, requests, titles]);

  // Client-side only — titles aren't known to Seerr's own /request list
  // (see RowTitle's doc comment), so there's no server-side search param
  // to send. A row whose title hasn't resolved yet is kept rather than
  // hidden, so a fast typist doesn't see rows vanish and reappear as
  // titles stream in.
  const visibleRequests = useMemo(() => {
    if (!requests) return requests;
    const term = searchTerm.trim().toLowerCase();
    if (!term) return requests;
    return requests.filter((r) => {
      const title = titles.get(titleCacheKey(r.type, r.media.tmdbId));
      return !title || title.title.toLowerCase().includes(term);
    });
  }, [requests, titles, searchTerm]);

  function refresh() {
    setRefreshToken((t) => t + 1);
  }

  async function withBusy(id: number, action: () => Promise<unknown>) {
    setBusyId(id);
    setError(null);
    try {
      await action();
      refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyId(null);
    }
  }

  function handleApprove(id: number) {
    if (!connection) return;
    void withBusy(id, () => approveRequest(connection.baseUrl, connection.apiKey, id));
  }
  function handleDecline(id: number) {
    if (!connection) return;
    void withBusy(id, () => declineRequest(connection.baseUrl, connection.apiKey, id));
  }
  function handleRetry(id: number) {
    if (!connection) return;
    void withBusy(id, () => retryRequest(connection.baseUrl, connection.apiKey, id));
  }
  function handleDelete(id: number) {
    if (!connection) return;
    void withBusy(id, () => deleteRequest(connection.baseUrl, connection.apiKey, id));
  }
  // Opens the confirmation modal rather than acting immediately — removing
  // media deletes real files via Radarr/Sonarr (see DeleteMediaModal's own
  // doc comment), so unlike the other row actions this one isn't a single
  // click.
  function handleRemoveMedia(request: SeerrRequest) {
    setRemoveMediaTarget(request);
  }

  if (connectionLoading) {
    return <p className="text-text-muted">Loading…</p>;
  }

  if (!connection) {
    return (
      <div className="flex flex-col gap-2">
        <h1 className="font-serif text-2xl font-medium tracking-tight">Requests</h1>
        <p className="text-text-muted">
          Connect Seerr in Settings to view and manage media requests.
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="font-serif text-2xl font-medium tracking-tight">Requests</h1>
        <p className="text-sm text-text-muted">Everything requested through Seerr — approve, decline, or track status.</p>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {FILTERS.map((f) => (
            <button
              key={f.id}
              onClick={() => setFilter(f.id)}
              className={`flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-sm font-medium transition-colors ${
                filter === f.id ? "bg-accent/15 text-accent" : "text-text-muted hover:bg-white/5 hover:text-text"
              }`}
            >
              {f.label}
              {f.countKey && counts && (
                <span
                  className={`rounded-full px-1.5 text-[11px] ${
                    filter === f.id ? "bg-accent/20 text-accent" : "bg-white/[0.08] text-text-faint"
                  }`}
                >
                  {counts[f.countKey]}
                </span>
              )}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-3">
          <div className="relative">
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-text-faint"
            >
              <circle cx="11" cy="11" r="7" />
              <path d="M21 21l-4.3-4.3" />
            </svg>
            <input
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.currentTarget.value)}
              placeholder="Search requests…"
              aria-label="Search requests by title"
              className="w-56 rounded-lg border border-border bg-surface py-1.5 pl-8 pr-3 text-sm text-text outline-none transition-colors placeholder:text-text-faint focus:border-accent"
            />
          </div>
          <div className="flex items-center gap-1 rounded-lg border border-border p-0.5">
            {(["all", "movie", "tv"] as const).map((t) => (
              <button
                key={t}
                onClick={() => setTypeFilter(t)}
                className={`rounded-md px-3 py-1 text-xs font-medium transition-colors ${
                  typeFilter === t ? "bg-surface-raised text-text" : "text-text-muted hover:text-text"
                }`}
              >
                {t === "all" ? "All" : t === "movie" ? "Movies" : "Series"}
              </button>
            ))}
          </div>
        </div>
      </div>

      {error && <p className="text-sm text-danger">{error}</p>}

      <div className="rounded-xl border border-border bg-surface">
        {visibleRequests === null && !error && <p className="p-5 text-sm text-text-muted">Loading…</p>}
        {visibleRequests && visibleRequests.length === 0 && (
          <p className="p-5 text-sm text-text-muted">
            {searchTerm.trim() ? "No requests match your search." : "No requests match this filter."}
          </p>
        )}
        {visibleRequests &&
          visibleRequests.map((r) => (
            <RequestRow
              key={r.id}
              request={r}
              title={titles.get(titleCacheKey(r.type, r.media.tmdbId))}
              onApprove={handleApprove}
              onDecline={handleDecline}
              onRetry={handleRetry}
              onDelete={handleDelete}
              onRemoveMedia={handleRemoveMedia}
              busy={busyId === r.id}
            />
          ))}
      </div>

      {pageCount > 1 && (
        <div className="flex items-center justify-center gap-3">
          <Button variant="ghost" disabled={page === 0} onClick={() => setPage((p) => Math.max(0, p - 1))}>
            Previous
          </Button>
          <span className="text-sm text-text-muted">
            Page {page + 1} of {pageCount}
          </span>
          <Button
            variant="ghost"
            disabled={page + 1 >= pageCount}
            onClick={() => setPage((p) => Math.min(pageCount - 1, p + 1))}
          >
            Next
          </Button>
        </div>
      )}

      {removeMediaTarget && connection && (
        <DeleteMediaModal
          baseUrl={connection.baseUrl}
          apiKey={connection.apiKey}
          mediaId={removeMediaTarget.media.id}
          is4k={removeMediaTarget.is4k}
          title={
            titles.get(titleCacheKey(removeMediaTarget.type, removeMediaTarget.media.tmdbId))?.title ??
            `TMDB #${removeMediaTarget.media.tmdbId}`
          }
          targetLabel={removeMediaTarget.type === "tv" ? "Sonarr" : "Radarr"}
          onClose={() => setRemoveMediaTarget(null)}
          onDeleted={() => {
            setRemoveMediaTarget(null);
            refresh();
          }}
        />
      )}
    </div>
  );
}
