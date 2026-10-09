import { useNavigate } from "react-router-dom";
import { getSeriesPosterUrl, type SonarrSeries } from "../../lib/sonarr";
import { getSeriesDownloadStatus } from "../../lib/sonarrLibrary";
import FadeImage from "../ui/FadeImage";
import { arrPosterThumbnailUrl } from "../../lib/arrImages";

/**
 * Same 5-state status color key Sonarr's own webUI shows (Continuing /
 * Ended / Missing+monitored / Missing+unmonitored / Downloading), applied
 * here as a thin indicator rather than a text badge — a quieter echo of
 * MediaCard's bottom-edge progress bar rather than a label stamped over
 * the poster art.
 */
const STATUS_COLOR: Record<ReturnType<typeof getSeriesDownloadStatus>, { bar: string; label: string }> = {
  continuing: { bar: "bg-[#2593dc]", label: "Continuing (all episodes downloaded)" },
  ended: { bar: "bg-[#27c24c]", label: "Ended (all episodes downloaded)" },
  missingMonitored: { bar: "bg-[#f05050]", label: "Missing episodes (series monitored)" },
  missingUnmonitored: { bar: "bg-[#ff9800]", label: "Missing episodes (series not monitored)" },
  downloading: { bar: "bg-[#8e44ad]", label: "Downloading (one or more episodes)" },
};

/**
 * A poster card for the Sonarr series grid, styled identically to
 * MediaCard (poster, hover affordances, truncated title/subtitle below)
 * so the tab feels native rather than bolted on — but Sonarr-specific:
 * the poster comes from Sonarr's own TVDB-backed `images` array rather
 * than Jellyfin's getImageUrl, and the hover action is "search" rather
 * than "play".
 */
export default function SonarrSeriesCard({
  series,
  downloading = false,
}: {
  series: SonarrSeries;
  /** Whether this series currently has an episode in the download queue — takes priority over its complete/missing color. */
  downloading?: boolean;
}) {
  const navigate = useNavigate();
  const posterUrl = getSeriesPosterUrl(series);
  const status = getSeriesDownloadStatus(series, downloading);
  const { bar, label: statusLabel } = STATUS_COLOR[status];

  return (
    <div className="group flex w-36 flex-shrink-0 flex-col gap-2 text-left transition-transform duration-150 ease-out hover:scale-[1.05] sm:w-40">
      <div className="relative aspect-[2/3] overflow-hidden rounded-lg bg-surface-raised ring-1 ring-border transition-shadow duration-150 hover:shadow-xl hover:shadow-black/40 hover:ring-accent">
        <button
          onClick={() => navigate(`/sonarr/series/${series.id}`)}
          aria-label={series.title}
          className="absolute inset-0 h-full w-full"
        >
          {posterUrl ? (
            <FadeImage
              src={arrPosterThumbnailUrl(posterUrl)}
              fallbackSrc={posterUrl}
              alt=""
              loading="lazy"
              className="h-full w-full object-cover"
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center p-2 text-center text-xs text-text-faint">
              {series.title}
            </div>
          )}
        </button>
        <div
          className={`pointer-events-none absolute inset-x-0 bottom-0 h-[3px] ${bar}`}
          role="img"
          aria-label={statusLabel}
          title={statusLabel}
        />
      </div>
      <div className="min-w-0">
        <button
          onClick={() => navigate(`/sonarr/series/${series.id}`)}
          className="block w-full truncate text-left text-sm font-medium text-text no-underline hover:underline"
        >
          {series.title}
        </button>
        <p className="truncate text-xs text-text-muted">
          {series.year ?? ""}
          {series.statistics ? ` · ${series.statistics.episodeFileCount}/${series.statistics.totalEpisodeCount} episodes` : ""}
        </p>
      </div>
    </div>
  );
}
