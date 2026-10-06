import { useNavigate } from "react-router-dom";
import type { Api } from "@jellyfin/sdk";
import { getImageUrl } from "../../lib/images";
import { useMediaSearch } from "../../lib/useMediaSearch";
import JellyseerrResultRow from "./JellyseerrResultRow";

interface SearchDropdownProps {
  api: Api;
  userId: string;
  query: string;
  jellyseerrConnection: { baseUrl: string; apiKey: string } | null;
  /** Any click that should resolve the dropdown back to a plain closed state — a result click, Escape, or a submit. */
  onNavigate: () => void;
}

const MAX_JELLYFIN_ROWS = 6;
const MAX_JELLYSEERR_ROWS = 5;

/**
 * Live "as you type" results floating under AppShell's search input.
 * Two sections: Jellyfin matches (fast, local, the primary content) and,
 * when Jellyseerr is configured, a "Not in your library" section for
 * TMDB hits useMediaSearch has already filtered down to things the user
 * doesn't already have. Pressing Enter on the input still submits to the
 * full /search page as before — this is purely an quick-glance layer on
 * top of that, not a replacement for it.
 */
export default function SearchDropdown({ api, userId, query, jellyseerrConnection, onNavigate }: SearchDropdownProps) {
  const navigate = useNavigate();
  const { jellyfin, jellyseerr, loading, jellyseerrReady } = useMediaSearch(api, userId, query);

  const hasAnyResults = jellyfin.length > 0 || jellyseerr.length > 0;

  return (
    <div
      // Stops a click anywhere in the dropdown from bubbling to the
      // document-level "click outside closes the dropdown" listener in
      // AppShell before a row's own onClick gets to run `onNavigate`.
      onMouseDown={(e) => e.stopPropagation()}
      className="absolute left-0 top-full z-20 mt-1.5 w-full overflow-hidden rounded-[10px] border border-border bg-surface shadow-2xl shadow-black/40"
    >
      <div className="max-h-[32rem] overflow-y-auto p-2">
        {loading && !hasAnyResults && <p className="px-2 py-3 text-sm text-text-muted">Searching…</p>}

        {!loading && !hasAnyResults && (!jellyseerrConnection || jellyseerrReady) && (
          <p className="px-2 py-3 text-sm text-text-muted">No matches found.</p>
        )}

        {jellyfin.length > 0 && (
          <div className="flex flex-col gap-0.5">
            {jellyfin.slice(0, MAX_JELLYFIN_ROWS).map((item) => {
              const imageUrl = getImageUrl(api, item, { maxWidth: 80 });
              return (
                <button
                  key={item.Id}
                  onClick={() => {
                    navigate(`/item/${item.Id}`);
                    onNavigate();
                  }}
                  className="flex items-center gap-3 rounded-lg px-2 py-2 text-left hover:bg-white/5"
                >
                  <div className="h-14 w-10 flex-shrink-0 overflow-hidden rounded bg-surface-raised">
                    {imageUrl && <img src={imageUrl} alt="" loading="lazy" className="h-full w-full object-cover" />}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-text">{item.Name}</p>
                    <p className="truncate text-xs text-text-muted">
                      {item.ProductionYear ?? "—"} · {item.Type}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        )}

        {jellyseerrConnection && jellyseerr.length > 0 && (
          <div className="mt-1 flex flex-col gap-0.5 border-t border-border pt-2">
            <p className="px-2 py-1 text-[11px] font-medium uppercase tracking-wide text-text-faint">
              Not in your library
            </p>
            {jellyseerr.slice(0, MAX_JELLYSEERR_ROWS).map((result) => (
              <JellyseerrResultRow
                key={`${result.mediaType}-${result.id}`}
                baseUrl={jellyseerrConnection.baseUrl}
                apiKey={jellyseerrConnection.apiKey}
                result={result}
              />
            ))}
          </div>
        )}
      </div>

      <button
        onClick={() => {
          navigate(`/search?q=${encodeURIComponent(query.trim())}`);
          onNavigate();
        }}
        className="block w-full border-t border-border px-3 py-2.5 text-left text-xs font-medium text-text-muted hover:bg-white/5 hover:text-text"
      >
        See all results for "{query.trim()}"
      </button>
    </div>
  );
}
