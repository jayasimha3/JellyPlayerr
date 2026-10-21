import type { MouseEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import type { Api } from "@jellyfin/sdk";
import type { BaseItemDto } from "@jellyfin/sdk/lib/generated-client/models";
import { BaseItemKind } from "@jellyfin/sdk/lib/generated-client/models/base-item-kind";
import { getImageUrl } from "../lib/images";
import FadeImage from "./ui/FadeImage";

interface MediaCardProps {
  api: Api;
  item: BaseItemDto;
  /** Episodes/resume items read better as a wide thumbnail than a portrait poster. */
  aspect?: "portrait" | "wide";
}

/** Episode subtitle split into its series-name and season/episode parts, so the series name can be its own link. */
function episodeSubtitleParts(item: BaseItemDto): { seriesName?: string; tag?: string } {
  const season = item.ParentIndexNumber;
  const episode = item.IndexNumber;
  const tag = season != null && episode != null ? `S${season}:E${episode}` : undefined;
  return { seriesName: item.SeriesName ?? undefined, tag };
}

/** Subtitle for non-episode cards (episodes build their subtitle inline so the series name can link separately). */
function subtitleFor(item: BaseItemDto): string | undefined {
  return item.ProductionYear ? String(item.ProductionYear) : undefined;
}

/** A poster/thumbnail card used in shelves and library grids, with a resume bar if partially watched. */
export default function MediaCard({ api, item, aspect = "portrait" }: MediaCardProps) {
  const navigate = useNavigate();
  const location = useLocation();
  const wide = aspect === "wide" || item.Type === BaseItemKind.Episode;
  const imageUrl = getImageUrl(api, item, { maxWidth: wide ? 440 : 300 });
  const played = item.UserData?.Played;
  const progress = item.UserData?.PlayedPercentage;
  // Series/seasons/collections carry an unwatched-episode count, badged like Jellyfin web (99+ cap).
  const unplayed = item.IsFolder ? item.UserData?.UnplayedItemCount ?? 0 : 0;
  const isEpisode = item.Type === BaseItemKind.Episode;
  const { seriesName, tag: episodeTag } = isEpisode ? episodeSubtitleParts(item) : {};

  function handlePlay(e: MouseEvent) {
    e.stopPropagation();
    // Sends the player back to wherever this card was clicked from (Home,
    // a library grid, a detail page's "More from this season" row, ...)
    // rather than always landing on the item's own detail page.
    navigate(`/play/${item.Id}?returnTo=${encodeURIComponent(location.pathname + location.search)}`);
  }

  return (
    <div
      className="media-card flex w-36 flex-shrink-0 flex-col gap-2 text-left sm:w-40"
      style={wide ? { width: "15rem" } : undefined}
    >
      {/* A div, not a button: it hosts two independent controls (view
          details, play) and buttons cannot nest inside one another. */}
      <div
        className={`media-card-art relative overflow-hidden rounded-lg bg-surface-raised ${
          wide ? "aspect-video" : "aspect-[2/3]"
        }`}
      >
        <button
          onClick={() => navigate(`/item/${item.Id}`)}
          aria-label={item.Name ?? "View details"}
          className="absolute inset-0 h-full w-full"
        >
          {imageUrl ? (
            <FadeImage src={imageUrl} alt="" loading="lazy" className="h-full w-full object-cover" />
          ) : (
            <div className="flex h-full w-full items-center justify-center p-2 text-center text-xs text-text-faint">
              {item.Name}
            </div>
          )}
        </button>
        {played ? (
          <span className="pointer-events-none absolute right-1.5 top-1.5 rounded-full bg-accent px-1.5 py-0.5 text-[10px] font-semibold text-white">
            ✓
          </span>
        ) : (
          unplayed > 0 && (
            <span
              className="pointer-events-none absolute right-1.5 top-1.5 min-w-[1.25rem] rounded-full bg-accent px-1.5 py-0.5 text-center text-[10px] font-semibold text-white"
              title={`${unplayed} unwatched`}
            >
              {unplayed >= 100 ? "99+" : unplayed}
            </span>
          )
        )}
        {typeof progress === "number" && progress > 0 && progress < 100 && (
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-1 bg-black/50">
            <div className="h-full bg-accent" style={{ width: `${progress}%` }} />
          </div>
        )}
        {/* Play affordance, shown on hover; a sibling of the detail button
            (not nested in it) so both stay independently clickable. */}
        <div className="media-card-overlay pointer-events-none absolute inset-0 flex items-center justify-center bg-black/25">
          <button
            onClick={handlePlay}
            aria-label={`Play ${item.Name}`}
            className="media-card-play pointer-events-auto flex h-10 w-10 items-center justify-center rounded-full bg-text/95 text-bg shadow-lg"
          >
            <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor">
              <path d="M3 2.5v11l10-5.5-10-5.5z" />
            </svg>
          </button>
        </div>
      </div>
      <div className="min-w-0">
        <Link
          to={`/item/${item.Id}`}
          className="block truncate text-sm font-medium text-text no-underline hover:underline"
        >
          {item.Name}
        </Link>
        {isEpisode ? (
          (seriesName || episodeTag) && (
            <p className="truncate text-xs text-text-muted">
              {seriesName && item.SeriesId ? (
                <Link to={`/item/${item.SeriesId}`} className="no-underline hover:text-text hover:underline">
                  {seriesName}
                </Link>
              ) : (
                seriesName
              )}
              {seriesName && episodeTag && " · "}
              {episodeTag}
            </p>
          )
        ) : (
          subtitleFor(item) && <p className="truncate text-xs text-text-muted">{subtitleFor(item)}</p>
        )}
      </div>
    </div>
  );
}
