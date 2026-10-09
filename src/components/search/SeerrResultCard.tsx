import { useNavigate } from "react-router-dom";
import { getPosterUrl, SeerrMediaStatus, type SeerrSearchResult } from "../../lib/seerr";
import FadeImage from "../ui/FadeImage";

interface SeerrResultCardProps {
  result: SeerrSearchResult;
}

function statusLabel(status: SeerrMediaStatus | undefined): string | null {
  switch (status) {
    case SeerrMediaStatus.Pending:
      return "Requested";
    case SeerrMediaStatus.Processing:
      return "Processing";
    case SeerrMediaStatus.PartiallyAvailable:
      return "Partially available";
    // Search filters these out, but Home's Trending shelf shows them.
    case SeerrMediaStatus.Available:
      return "Available";
    default:
      return null;
  }
}

/**
 * Poster card for a "not in your library" search result — mirrors
 * MediaCard's grid-card look (portrait poster, title + year underneath)
 * so the "Not in your library" section reads as one continuous poster
 * grid with the Jellyfin results above it, not a visually distinct list.
 * Replaces the former row layout (SeerrResultRow, deleted).
 */
export default function SeerrResultCard({ result }: SeerrResultCardProps) {
  const navigate = useNavigate();
  const title = result.title ?? result.name ?? "Untitled";
  const date = result.releaseDate ?? result.firstAirDate;
  const year = date ? date.slice(0, 4) : undefined;
  const posterUrl = getPosterUrl(result.posterPath, 342);
  const label = statusLabel(result.mediaInfo?.status);
  // Seerr records the Jellyfin item id once it has matched a title to the
  // library — open that (playable) detail page instead of the TMDB one.
  const jellyfinId = result.mediaInfo?.jellyfinMediaId;
  const target = typeof jellyfinId === "string" && jellyfinId
    ? `/item/${jellyfinId}`
    : `/seerr/${result.mediaType}/${result.id}`;

  return (
    <button
      onClick={() => navigate(target)}
      className="group flex w-36 flex-shrink-0 flex-col gap-2 text-left transition-transform duration-150 ease-out hover:scale-[1.05] sm:w-40"
    >
      <div className="relative aspect-[2/3] overflow-hidden rounded-lg bg-surface-raised ring-1 ring-border transition-shadow duration-150 hover:shadow-xl hover:shadow-black/40 hover:ring-accent">
        {posterUrl ? (
          <FadeImage src={posterUrl} alt="" loading="lazy" className="h-full w-full object-cover" />
        ) : (
          <div className="flex h-full w-full items-center justify-center p-2 text-center text-xs text-text-faint">
            {title}
          </div>
        )}
        {label && (
          <span className="pointer-events-none absolute left-1.5 top-1.5 rounded-full bg-surface/90 px-2 py-0.5 text-[10px] font-medium text-text-muted">
            {label}
          </span>
        )}
      </div>
      <div className="min-w-0">
        <p className="truncate text-sm font-medium text-text">{title}</p>
        <p className="truncate text-xs text-text-muted">
          {year ?? "—"} · {result.mediaType === "tv" ? "Series" : "Movie"}
        </p>
      </div>
    </button>
  );
}
