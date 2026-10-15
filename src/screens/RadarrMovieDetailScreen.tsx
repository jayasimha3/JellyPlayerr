import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import RadarrNotConfigured from "../components/radarr/RadarrNotConfigured";
import InteractiveSearchModal from "../components/radarr/InteractiveSearchModal";
import EditMovieModal from "../components/radarr/EditMovieModal";
import DeleteMovieModal from "../components/radarr/DeleteMovieModal";
import { useArrConnection } from "../lib/useArrConnection";
import {
  getMovieDetail,
  updateMovie,
  searchMovie,
  getMovieFanartUrl,
  type RadarrMovie,
} from "../lib/radarr";
import { formatRadarrSize, formatRuntime } from "../lib/radarrLibrary";
import { useFullBleed } from "../lib/useFullBleed";
import FadeImage from "../components/ui/FadeImage";
import PageReveal from "../components/ui/PageReveal";

/** Round icon-only action button for the movie header (edit/delete). Mirrors Sonarr detail screen's IconButton. */
function IconButton({
  onClick,
  title,
  variant = "default",
  disabled = false,
  children,
}: {
  onClick: () => void;
  title: string;
  variant?: "default" | "danger";
  disabled?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      title={title}
      aria-label={title}
      className={`flex h-[3.125rem] w-[3.125rem] flex-shrink-0 items-center justify-center rounded-full border transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
        variant === "danger"
          ? "border-danger/40 text-danger hover:bg-danger/10"
          : "border-white/15 bg-white/[0.04] text-text hover:border-white/30 hover:bg-white/10"
      }`}
    >
      {children}
    </button>
  );
}

/** Pill toggle for the movie header — same shape as Sonarr's MonitorToggle, without the per-episode size variant (not needed here). */
function MonitorToggle({
  monitored,
  busy,
  onToggle,
  iconOnly = false,
}: {
  monitored: boolean;
  busy: boolean;
  onToggle: () => void;
  iconOnly?: boolean;
}) {
  return (
    <button
      onClick={onToggle}
      disabled={busy}
      title={monitored ? "Monitored" : "Not monitored"}
      aria-pressed={monitored}
      className={`flex h-[3.125rem] flex-shrink-0 items-center gap-1.5 rounded-full border font-medium text-sm transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
        iconOnly ? "w-[3.125rem] justify-center" : "px-5"
      } ${
        monitored
          ? "border-accent/50 bg-accent/15 text-accent"
          : "border-white/15 bg-white/[0.04] text-text hover:border-white/30 hover:bg-white/10"
      }`}
    >
      <svg width="16" height="16" viewBox="0 0 24 24" fill={monitored ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.8">
        <path d="M12 17.3 6.2 20.5l1.1-6.6L2.5 9.2l6.7-1L12 2l2.8 6.2 6.7 1-4.8 4.7 1.1 6.6z" />
      </svg>
      {!iconOnly && (monitored ? "Monitored" : "Unmonitored")}
    </button>
  );
}

/**
 * The movie's file status panel — Radarr has no season/episode breakdown,
 * so this is the flat equivalent of Sonarr's SeasonSection list: one row
 * for the single file (or lack of one).
 */
function FileStatusPanel({ movie }: { movie: RadarrMovie }) {
  const file = movie.movieFile;
  return (
    <div className="rounded-xl border border-border bg-surface px-5 py-4">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="font-serif text-base font-medium text-text">Movie file</p>
          {file ? (
            <p className="mt-0.5 text-xs text-text-faint">
              {file.quality?.quality.name ?? "Unknown quality"} · {formatRadarrSize(file.size)}
            </p>
          ) : (
            <p className="mt-0.5 text-xs text-text-faint">No file downloaded yet.</p>
          )}
        </div>
        <span
          className={`flex-shrink-0 rounded-full px-2.5 py-1 text-[11px] font-semibold ${
            file ? "bg-accent/15 text-accent" : "bg-white/[0.06] text-text-faint"
          }`}
        >
          {file ? "Downloaded" : "Missing"}
        </span>
      </div>
    </div>
  );
}

export default function RadarrMovieDetailScreen() {
  const { movieId } = useParams<{ movieId: string }>();
  const navigate = useNavigate();
  const { connection, loading: connectionLoading } = useArrConnection("radarr");
  const [movie, setMovie] = useState<RadarrMovie | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [movieBusy, setMovieBusy] = useState(false);
  const [searchState, setSearchState] = useState<"idle" | "searching" | "done">("idle");
  const [interactiveSearchOpen, setInteractiveSearchOpen] = useState(false);
  const [editingMovie, setEditingMovie] = useState(false);
  const [deletingMovie, setDeletingMovie] = useState(false);

  const id = Number(movieId);

  useEffect(() => {
    if (!connection || !id) return;
    let cancelled = false;
    getMovieDetail(connection.baseUrl, connection.apiKey, id)
      .then((m) => {
        if (!cancelled) setMovie(m);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      });
    return () => {
      cancelled = true;
    };
  }, [connection, id]);

  // This screen is always fullBleed (the fanart hero runs flush to the
  // top), including the loading/error states below — called
  // unconditionally, before any early return, per the rules of hooks.
  useFullBleed(true);

  if (connectionLoading) {
    return <PageReveal ready={false}>{null}</PageReveal>;
  }
  if (!connection) {
    return <RadarrNotConfigured />;
  }
  if (error) {
    return <p className="px-8 pt-20 text-sm text-danger">{error}</p>;
  }
  if (!movie) {
    return <PageReveal ready={false}>{null}</PageReveal>;
  }

  const fanartUrl = getMovieFanartUrl(movie);
  const runtime = formatRuntime(movie.runtime);

  async function handleToggleMonitored() {
    setMovieBusy(true);
    try {
      const next = await updateMovie(connection!.baseUrl, connection!.apiKey, {
        ...movie!,
        monitored: !movie!.monitored,
      });
      setMovie(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setMovieBusy(false);
    }
  }

  async function handleSearch() {
    setSearchState("searching");
    try {
      await searchMovie(connection!.baseUrl, connection!.apiKey, movie!.id);
      setSearchState("done");
      setTimeout(() => setSearchState((s) => (s === "done" ? "idle" : s)), 2500);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setSearchState("idle");
    }
  }

  return (
    <PageReveal ready heroImage={fanartUrl}>
      <div className="relative h-[32rem] flex-shrink-0 overflow-clip rounded-t-[11px]">
        <div className="hero-backdrop absolute inset-0">
          {fanartUrl ? (
            <FadeImage src={fanartUrl} alt="" className="absolute inset-0 h-full w-full object-cover object-top" />
          ) : (
            <div className="absolute inset-0 bg-surface-raised" />
          )}
          {/* Inside the backdrop so it shares the image's clip (see HeroBanner). */}
          <div className="absolute inset-0 bg-gradient-to-r from-bg/95 via-bg/30 to-transparent" />
        </div>
        <div className="absolute inset-0 bg-gradient-to-t from-bg via-bg/40 to-bg/15" />

        <div className="hero-content absolute bottom-14 left-14 flex max-w-2xl flex-col gap-4">
          <span className="text-xs font-semibold uppercase tracking-[0.16em] text-accent">
            {movie.year ?? ""} · {movie.status}
            {runtime ? ` · ${runtime}` : ""}
          </span>
          <h1 className="font-serif text-[2.75rem] font-semibold leading-[1.05] tracking-tight text-text">
            {movie.title}
          </h1>
          {movie.path && (
            <p className="flex items-center gap-1.5 text-xs text-text-faint">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="flex-shrink-0">
                <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z" />
              </svg>
              <span className="truncate">{movie.path}</span>
              {movie.sizeOnDisk ? (
                <>
                  <span>·</span>
                  <span className="flex-shrink-0">{formatRadarrSize(movie.sizeOnDisk)}</span>
                </>
              ) : null}
            </p>
          )}
          <p className="max-w-lg text-[15px] leading-relaxed text-text-muted/90 line-clamp-2">{movie.overview}</p>
          <div className="mt-1.5 flex items-center gap-3.5">
            <IconButton
              title={
                searchState === "searching" ? "Searching…" : searchState === "done" ? "Search started" : "Search"
              }
              onClick={handleSearch}
              disabled={searchState === "searching"}
            >
              {searchState === "searching" ? (
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="animate-spin">
                  <path d="M21 12a9 9 0 1 1-2.6-6.4" />
                </svg>
              ) : searchState === "done" ? (
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M20 6 9 17l-5-5" />
                </svg>
              ) : (
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <circle cx="11" cy="11" r="7" />
                  <path d="M21 21l-4.3-4.3" />
                </svg>
              )}
            </IconButton>
            <button
              onClick={() => setInteractiveSearchOpen(true)}
              title="Interactive search"
              aria-label="Interactive search"
              className="flex h-[3.125rem] w-[3.125rem] flex-shrink-0 items-center justify-center rounded-full border border-white/15 bg-white/[0.04] text-text transition-colors hover:border-white/30 hover:bg-white/10"
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M11 11h.01M8 11a3 3 0 1 1 6 0c0 1.5-1.5 2-1.5 3.5" />
                <circle cx="11" cy="11" r="7.5" />
                <path d="M21 21l-4.3-4.3" />
              </svg>
            </button>
            <MonitorToggle monitored={movie.monitored} busy={movieBusy} onToggle={handleToggleMonitored} iconOnly />
            <IconButton title="Edit movie" onClick={() => setEditingMovie(true)}>
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M12 20h9" />
                <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
              </svg>
            </IconButton>
            <IconButton title="Delete movie" variant="danger" onClick={() => setDeletingMovie(true)}>
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M3 6h18" />
                <path d="M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2" />
                <path d="M19 6l-.8 13.2a2 2 0 0 1-2 1.8H7.8a2 2 0 0 1-2-1.8L5 6" />
                <path d="M10 11v6M14 11v6" />
              </svg>
            </IconButton>
          </div>
        </div>
      </div>

      <div className="flex flex-col gap-4 px-8 pb-10 pt-8">
        {error && <p className="text-sm text-danger">{error}</p>}
        <FileStatusPanel movie={movie} />
      </div>

      {interactiveSearchOpen && (
        <InteractiveSearchModal
          baseUrl={connection.baseUrl}
          apiKey={connection.apiKey}
          movieId={movie.id}
          movieTitle={movie.title}
          onClose={() => setInteractiveSearchOpen(false)}
        />
      )}

      {editingMovie && (
        <EditMovieModal
          baseUrl={connection.baseUrl}
          apiKey={connection.apiKey}
          movie={movie}
          onClose={() => setEditingMovie(false)}
          onSaved={(next) => {
            setMovie(next);
            setEditingMovie(false);
          }}
        />
      )}

      {deletingMovie && (
        <DeleteMovieModal
          baseUrl={connection.baseUrl}
          apiKey={connection.apiKey}
          movie={movie}
          onClose={() => setDeletingMovie(false)}
          onDeleted={() => navigate("/radarr")}
        />
      )}
    </PageReveal>
  );
}
