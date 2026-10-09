import { useNavigate } from "react-router-dom";
import { getMoviePosterUrl, type RadarrMovie } from "../../lib/radarr";
import { getMovieDownloadStatus } from "../../lib/radarrLibrary";
import FadeImage from "../ui/FadeImage";
import { arrPosterThumbnailUrl } from "../../lib/arrImages";

/**
 * Same 4-state status color key concept as SonarrSeriesCard's, adapted for
 * movies: Downloaded / Missing+monitored / Missing+unmonitored /
 * Downloading, shown as the same thin bottom-edge bar rather than a text
 * badge.
 */
const STATUS_COLOR: Record<ReturnType<typeof getMovieDownloadStatus>, { bar: string; label: string }> = {
  downloaded: { bar: "bg-[#27c24c]", label: "Downloaded" },
  missingMonitored: { bar: "bg-[#f05050]", label: "Missing (movie monitored)" },
  missingUnmonitored: { bar: "bg-[#ff9800]", label: "Missing (movie not monitored)" },
  downloading: { bar: "bg-[#8e44ad]", label: "Downloading" },
};

/**
 * A poster card for the Radarr movie grid — same shape as SonarrSeriesCard
 * (and MediaCard before it), just pointed at Radarr's own poster art and
 * detail route.
 */
export default function RadarrMovieCard({
  movie,
  downloading = false,
}: {
  movie: RadarrMovie;
  /** Whether this movie currently has an active download — takes priority over its downloaded/missing color. */
  downloading?: boolean;
}) {
  const navigate = useNavigate();
  const posterUrl = getMoviePosterUrl(movie);
  const status = getMovieDownloadStatus(movie, downloading);
  const { bar, label: statusLabel } = STATUS_COLOR[status];

  return (
    <div className="group flex w-36 flex-shrink-0 flex-col gap-2 text-left transition-transform duration-150 ease-out hover:scale-[1.05] sm:w-40">
      <div className="relative aspect-[2/3] overflow-hidden rounded-lg bg-surface-raised ring-1 ring-border transition-shadow duration-150 hover:shadow-xl hover:shadow-black/40 hover:ring-accent">
        <button
          onClick={() => navigate(`/radarr/movie/${movie.id}`)}
          aria-label={movie.title}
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
              {movie.title}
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
          onClick={() => navigate(`/radarr/movie/${movie.id}`)}
          className="block w-full truncate text-left text-sm font-medium text-text no-underline hover:underline"
        >
          {movie.title}
        </button>
        <p className="truncate text-xs text-text-muted">
          {movie.year ?? ""}
          {movie.sizeOnDisk ? ` · ${(movie.sizeOnDisk / (1024 * 1024 * 1024)).toFixed(1)} GB` : ""}
        </p>
      </div>
    </div>
  );
}
