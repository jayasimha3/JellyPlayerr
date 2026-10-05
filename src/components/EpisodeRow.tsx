import type { MouseEvent } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import type { Api } from "@jellyfin/sdk";
import type { BaseItemDto } from "@jellyfin/sdk/lib/generated-client/models";
import { getImageUrl } from "../lib/images";
import { formatRuntime } from "../lib/format";

interface EpisodeRowProps {
  api: Api;
  episode: BaseItemDto;
}

/** One row in a season's episode list: thumbnail (with resume/watched state), title, runtime, overview. */
export default function EpisodeRow({ api, episode }: EpisodeRowProps) {
  const navigate = useNavigate();
  const location = useLocation();
  const imageUrl = getImageUrl(api, episode, { maxWidth: 440 });
  const played = episode.UserData?.Played;
  const progress = episode.UserData?.PlayedPercentage;
  const inProgress = typeof progress === "number" && progress > 0 && progress < 100;

  function handlePlay(e: MouseEvent) {
    e.stopPropagation();
    // Sends the player back to wherever this row was clicked from (a
    // series/season's episode list, an "Up Next" row, ...) rather than
    // always landing on the episode's own detail page.
    navigate(`/play/${episode.Id}?returnTo=${encodeURIComponent(location.pathname + location.search)}`);
  }

  return (
    <button
      onClick={() => navigate(`/item/${episode.Id}`)}
      className={`group flex gap-5 rounded-xl border-b border-border/60 p-3 text-left transition-colors last:border-b-0 hover:bg-white/[0.03] ${
        inProgress ? "bg-accent/5" : ""
      }`}
    >
      <div className="w-7 flex-shrink-0 pt-2.5 text-center font-serif text-lg text-text-faint">
        {episode.IndexNumber ?? "—"}
      </div>

      <div className="relative aspect-video w-56 flex-shrink-0 overflow-hidden rounded-lg bg-surface-raised ring-1 ring-border">
        {imageUrl ? (
          <img
            src={imageUrl}
            alt=""
            loading="lazy"
            className={`h-full w-full object-cover ${played ? "opacity-60" : ""}`}
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center text-xs text-text-faint">
            {episode.Name}
          </div>
        )}
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/0 opacity-0 transition-opacity duration-150 group-hover:bg-black/25 group-hover:opacity-100">
          <button
            onClick={handlePlay}
            aria-label={`Play ${episode.Name}`}
            className="pointer-events-auto flex h-10 w-10 items-center justify-center rounded-full bg-text/95 text-bg shadow-lg transition-transform hover:scale-110"
          >
            <svg width="13" height="13" viewBox="0 0 16 16" fill="currentColor">
              <path d="M3 2.5v11l10-5.5-10-5.5z" />
            </svg>
          </button>
        </div>
        {played && (
          <span className="pointer-events-none absolute right-1.5 top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-accent text-white">
            <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3">
              <path d="M20 6L9 17l-5-5" />
            </svg>
          </span>
        )}
        {inProgress && (
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-1 bg-black/50">
            <div className="h-full bg-accent" style={{ width: `${progress}%` }} />
          </div>
        )}
      </div>

      <div className="min-w-0 flex-1 pt-1">
        <div className="flex items-baseline justify-between gap-3">
          <p className={`truncate text-base font-semibold ${played ? "text-text-muted" : "text-text"}`}>
            {episode.Name}
          </p>
          {formatRuntime(episode.RunTimeTicks) && (
            <span className="flex-shrink-0 text-xs text-text-faint">{formatRuntime(episode.RunTimeTicks)}</span>
          )}
        </div>
        {episode.Overview && (
          <p className={`mt-2 line-clamp-2 max-w-xl text-sm leading-relaxed ${played ? "text-text-faint" : "text-text-muted"}`}>
            {episode.Overview}
          </p>
        )}
      </div>
    </button>
  );
}
