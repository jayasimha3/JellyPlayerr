import { useState } from "react";
import Button from "../ui/Button";
import JellyseerrSeasonPicker from "./JellyseerrSeasonPicker";
import {
  requestMovie,
  getPosterUrl,
  JellyseerrMediaStatus,
  type JellyseerrSearchResult,
} from "../../lib/jellyseerr";

interface JellyseerrResultRowProps {
  baseUrl: string;
  apiKey: string;
  result: JellyseerrSearchResult;
}

type LocalRequestState = "idle" | "requesting" | "requested" | "error";

function statusLabel(status: JellyseerrMediaStatus | undefined): string | null {
  switch (status) {
    case JellyseerrMediaStatus.Pending:
      return "Requested";
    case JellyseerrMediaStatus.Processing:
      return "Processing";
    case JellyseerrMediaStatus.PartiallyAvailable:
      return "Partially available";
    default:
      return null;
  }
}

/**
 * One "not in your library" search row: poster, title, year, a status
 * pill when Jellyseerr already knows about the title, and a Request
 * button otherwise. Movies request directly on click; TV shows open
 * JellyseerrSeasonPicker instead, since "request everything" isn't always
 * right for a show the user only wants part of.
 *
 * Deliberately not a Link/navigate-away row (unlike MediaCard) — nothing
 * in this app can show a detail page for a title it doesn't have yet, so
 * the whole point of this row is the inline action, not a destination.
 */
export default function JellyseerrResultRow({ baseUrl, apiKey, result }: JellyseerrResultRowProps) {
  const [requestState, setRequestState] = useState<LocalRequestState>("idle");
  const [requestError, setRequestError] = useState<string | null>(null);
  const [seasonPickerOpen, setSeasonPickerOpen] = useState(false);

  const title = result.title ?? result.name ?? "Untitled";
  const date = result.releaseDate ?? result.firstAirDate;
  const year = date ? date.slice(0, 4) : undefined;
  const posterUrl = getPosterUrl(result.posterPath, 150);
  const existingStatus = result.mediaInfo?.status;
  const label = requestState === "requested" ? "Requested" : statusLabel(existingStatus);

  async function handleRequestMovie() {
    setRequestState("requesting");
    setRequestError(null);
    try {
      await requestMovie(baseUrl, apiKey, result.id);
      setRequestState("requested");
    } catch (err) {
      setRequestError(err instanceof Error ? err.message : String(err));
      setRequestState("error");
    }
  }

  function handleRequestClick() {
    if (result.mediaType === "tv") {
      setSeasonPickerOpen(true);
    } else {
      handleRequestMovie();
    }
  }

  const canRequest = requestState !== "requesting" && requestState !== "requested" && !label;

  return (
    <div className="relative flex items-center gap-3 rounded-lg px-2 py-2 hover:bg-white/5">
      <div className="h-14 w-10 flex-shrink-0 overflow-hidden rounded bg-surface-raised">
        {posterUrl ? (
          <img src={posterUrl} alt="" loading="lazy" className="h-full w-full object-cover" />
        ) : (
          <div className="flex h-full w-full items-center justify-center text-[9px] text-text-faint">No art</div>
        )}
      </div>

      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium text-text">{title}</p>
        <p className="truncate text-xs text-text-muted">
          {year ?? "—"} · {result.mediaType === "tv" ? "Series" : "Movie"}
        </p>
        {requestState === "error" && <p className="truncate text-xs text-danger">{requestError}</p>}
      </div>

      {label ? (
        <span className="flex-shrink-0 rounded-full bg-surface-raised px-2.5 py-1 text-[11px] font-medium text-text-muted">
          {label}
        </span>
      ) : (
        <Button
          variant="secondary"
          onClick={handleRequestClick}
          disabled={!canRequest}
          className="flex-shrink-0 px-2.5 py-1.5 text-xs"
        >
          {requestState === "requesting" ? "Requesting…" : "Request"}
        </Button>
      )}

      {seasonPickerOpen && (
        <JellyseerrSeasonPicker
          baseUrl={baseUrl}
          apiKey={apiKey}
          tmdbId={result.id}
          onClose={() => setSeasonPickerOpen(false)}
          onRequested={() => {
            setSeasonPickerOpen(false);
            setRequestState("requested");
          }}
        />
      )}
    </div>
  );
}
