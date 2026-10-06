import { useEffect, useState } from "react";
import Button from "../ui/Button";
import {
  getTvDetails,
  requestTv,
  JellyseerrMediaStatus,
  type JellyseerrSeasonDetail,
} from "../../lib/jellyseerr";

interface JellyseerrSeasonPickerProps {
  baseUrl: string;
  apiKey: string;
  tmdbId: number;
  onClose: () => void;
  onRequested: () => void;
}

/**
 * Small anchored popover (not a full-screen modal — it has to sit inside
 * the search dropdown, itself already an overlay) for picking which
 * seasons of a show to request. Opens from JellyseerrResultRow's Request
 * button on a TV result; defaults every not-yet-available season to
 * checked, since that matches Jellyseerr's own "Request" button default
 * and covers the common "just get me the whole show" case in one click
 * while still letting the user narrow it down.
 */
export default function JellyseerrSeasonPicker({
  baseUrl,
  apiKey,
  tmdbId,
  onClose,
  onRequested,
}: JellyseerrSeasonPickerProps) {
  const [seasons, setSeasons] = useState<JellyseerrSeasonDetail[] | null>(null);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    getTvDetails(baseUrl, apiKey, tmdbId)
      .then((detail) => {
        if (cancelled) return;
        // Season 0 is "Specials" in TMDB's numbering — excluded from the
        // default selection (most people requesting a show don't mean
        // specials), but still listed so it can be checked manually.
        const statusBySeason = new Map(
          (detail.mediaInfo?.seasons ?? []).map((s) => [s.seasonNumber, s.status]),
        );
        const defaultSelected = detail.seasons
          .filter((s) => s.seasonNumber > 0)
          .filter((s) => {
            const status = statusBySeason.get(s.seasonNumber);
            return status !== JellyseerrMediaStatus.Available && status !== JellyseerrMediaStatus.Processing;
          })
          .map((s) => s.seasonNumber);
        setSeasons(detail.seasons);
        setSelected(new Set(defaultSelected));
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
  }, [baseUrl, apiKey, tmdbId]);

  function toggleSeason(seasonNumber: number) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(seasonNumber)) next.delete(seasonNumber);
      else next.add(seasonNumber);
      return next;
    });
  }

  async function handleRequest() {
    if (selected.size === 0) return;
    setSubmitting(true);
    setError(null);
    try {
      await requestTv(baseUrl, apiKey, tmdbId, Array.from(selected));
      onRequested();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setSubmitting(false);
    }
  }

  return (
    <div
      onClick={(e) => e.stopPropagation()}
      className="absolute right-0 top-full z-20 mt-1.5 w-64 rounded-lg border border-border bg-surface-raised p-3 shadow-2xl shadow-black/40"
    >
      <p className="mb-2 text-xs font-medium text-text-muted">Request which seasons?</p>

      {loading && <p className="py-2 text-xs text-text-faint">Loading seasons…</p>}
      {error && <p className="py-1 text-xs text-danger">{error}</p>}

      {seasons && (
        <div className="flex max-h-48 flex-col gap-1 overflow-y-auto">
          {seasons
            .filter((s) => s.seasonNumber > 0)
            .map((s) => (
              <label key={s.seasonNumber} className="flex items-center gap-2 rounded px-1.5 py-1 text-sm text-text hover:bg-white/5">
                <input
                  type="checkbox"
                  checked={selected.has(s.seasonNumber)}
                  onChange={() => toggleSeason(s.seasonNumber)}
                  className="h-3.5 w-3.5 flex-shrink-0 accent-accent"
                />
                <span className="truncate">{s.name || `Season ${s.seasonNumber}`}</span>
              </label>
            ))}
        </div>
      )}

      <div className="mt-3 flex items-center justify-end gap-2 border-t border-border pt-2.5">
        <Button variant="ghost" onClick={onClose} className="px-2.5 py-1.5 text-xs">
          Cancel
        </Button>
        <Button
          variant="primary"
          onClick={handleRequest}
          disabled={loading || submitting || selected.size === 0}
          className="px-2.5 py-1.5 text-xs"
        >
          {submitting ? "Requesting…" : "Request"}
        </Button>
      </div>
    </div>
  );
}
