import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import SonarrNotConfigured from "../components/sonarr/SonarrNotConfigured";
import InteractiveSearchModal from "../components/sonarr/InteractiveSearchModal";
import EditSeriesModal from "../components/sonarr/EditSeriesModal";
import DeleteSeriesModal from "../components/sonarr/DeleteSeriesModal";
import Button from "../components/ui/Button";
import { useArrConnection } from "../lib/useArrConnection";
import {
  getSeriesDetail,
  updateSeries,
  updateEpisodeMonitored,
  searchSeries,
  searchSeason,
  searchEpisodes,
  getSeriesFanartUrl,
  type SonarrSeries,
  type SonarrEpisode,
} from "../lib/sonarr";
import {
  formatSonarrSize,
  getSeriesSeasons,
  isSeasonCurrentlyAiring,
  type SonarrEpisodeWithStatus,
  type SonarrSeasonGroup,
} from "../lib/sonarrLibrary";
import { useFullBleed } from "../lib/useFullBleed";
import FadeImage from "../components/ui/FadeImage";
import PageReveal from "../components/ui/PageReveal";

/** "Jan 5, 2026" — matches Sonarr's webUI episode-row date format. */
function formatEpisodeAirDate(episode: SonarrEpisodeWithStatus): string | null {
  const raw = episode.airDateUtc ?? episode.airDate;
  if (!raw) return null;
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

/** Round icon-only action button for the series header (edit/delete). */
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

/**
 * Pill toggle shared by the series header and each season/episode row.
 * `iconOnly` drops the text label down to just the star glyph — used for
 * the series header and each episode row, which both sit alongside other
 * icon-only actions and don't need the label repeated in a tooltip since
 * "Monitored"/"Not monitored" already shows there.
 */
function MonitorToggle({
  monitored,
  busy,
  onToggle,
  size = "md",
  iconOnly = false,
}: {
  monitored: boolean;
  busy: boolean;
  onToggle: () => void;
  size?: "sm" | "md";
  iconOnly?: boolean;
}) {
  const dims = size === "sm" ? "h-7 px-2.5 text-xs" : "h-[3.125rem] px-5 text-sm";
  const iconDims = size === "sm" ? "h-7 w-7" : "h-[3.125rem] w-[3.125rem]";
  const idle =
    size === "sm"
      ? "border-white/15 bg-white/[0.04] text-text-muted hover:border-white/30 hover:text-text"
      : "border-white/15 bg-white/[0.04] text-text hover:border-white/30 hover:bg-white/10";
  return (
    <button
      onClick={onToggle}
      disabled={busy}
      title={monitored ? "Monitored" : "Not monitored"}
      aria-pressed={monitored}
      className={`flex flex-shrink-0 items-center gap-1.5 rounded-full border font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
        iconOnly ? `${iconDims} justify-center` : dims
      } ${
        monitored
          ? "border-accent/50 bg-accent/15 text-accent"
          : idle
      }`}
    >
      <svg width={size === "sm" ? 13 : 16} height={size === "sm" ? 13 : 16} viewBox="0 0 24 24" fill={monitored ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.8">
        <path d="M12 17.3 6.2 20.5l1.1-6.6L2.5 9.2l6.7-1L12 2l2.8 6.2 6.7 1-4.8 4.7 1.1 6.6z" />
      </svg>
      {!iconOnly && (monitored ? "Monitored" : "Unmonitored")}
    </button>
  );
}

/**
 * The webUI's per-episode status cell: a progress bar + percentage while the
 * episode is actively downloading (from the `/queue` record), otherwise the
 * resolved file's quality profile name when downloaded, or a plain "Missing"
 * badge when neither applies.
 */
function EpisodeStatus({ episode }: { episode: SonarrEpisodeWithStatus }) {
  const queueItem = episode.queueItem;
  if (queueItem) {
    const percent =
      queueItem.size > 0 ? Math.round(((queueItem.size - queueItem.sizeleft) / queueItem.size) * 100) : 0;
    return (
      <div className="flex w-28 flex-shrink-0 flex-col gap-0.5" title={queueItem.trackedDownloadStatus ?? queueItem.status}>
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
          <div className="h-full bg-accent" style={{ width: `${percent}%` }} />
        </div>
        <span className="text-[10px] text-text-faint">{percent}% · downloading</span>
      </div>
    );
  }
  if (episode.hasFile) {
    return (
      <div className="flex w-28 flex-shrink-0 justify-center">
        <span className="max-w-full truncate rounded-full bg-accent/15 px-2 py-0.5 text-[10px] font-semibold text-accent">
          {episode.quality ?? "Downloaded"}
        </span>
      </div>
    );
  }
  return (
    <div className="flex w-28 flex-shrink-0 justify-center">
      <span className="rounded-full bg-white/[0.06] px-2 py-0.5 text-[10px] font-semibold text-text-faint">
        Missing
      </span>
    </div>
  );
}

function EpisodeRow({
  episode,
  onToggleMonitored,
  onAutoSearch,
  onInteractiveSearch,
  busy,
}: {
  episode: SonarrEpisodeWithStatus;
  onToggleMonitored: () => void;
  onAutoSearch: () => void;
  onInteractiveSearch: () => void;
  busy: boolean;
}) {
  const airDate = formatEpisodeAirDate(episode);
  return (
    <div className="flex items-center gap-3 rounded-lg px-3 py-2.5 transition-colors hover:bg-white/[0.03]">
      <span className="w-10 flex-shrink-0 text-sm text-text-faint">E{episode.episodeNumber}</span>
      <p className="min-w-0 flex-1 truncate text-sm text-text">{episode.title}</p>
      <span className="w-24 flex-shrink-0 text-xs text-text-faint">{airDate ?? "—"}</span>
      <EpisodeStatus episode={episode} />
      <button
        onClick={onAutoSearch}
        disabled={busy}
        title="Automatic search"
        aria-label={`Automatic search for ${episode.title}`}
        className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full text-text-muted transition-colors hover:bg-white/10 hover:text-text disabled:cursor-not-allowed disabled:opacity-50"
      >
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <circle cx="10" cy="10" r="6.5" />
          <path d="M20 20l-4.8-4.8" />
          <path d="M10 7v3l2 1.5" />
        </svg>
      </button>
      <button
        onClick={onInteractiveSearch}
        title="Interactive search"
        aria-label={`Interactive search for ${episode.title}`}
        className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full text-text-muted transition-colors hover:bg-white/10 hover:text-text"
      >
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <circle cx="11" cy="11" r="7" />
          <path d="M21 21l-4.3-4.3" />
        </svg>
      </button>
      <MonitorToggle monitored={episode.monitored} busy={busy} onToggle={onToggleMonitored} size="sm" iconOnly />
    </div>
  );
}

function SeasonSection({
  group,
  busySeason,
  onToggleSeasonMonitored,
  onSearchSeason,
  onToggleEpisodeMonitored,
  onAutoSearchEpisode,
  onInteractiveSearchEpisode,
  busyEpisodeIds,
}: {
  group: SonarrSeasonGroup;
  busySeason: boolean;
  onToggleSeasonMonitored: () => void;
  onSearchSeason: () => void;
  onToggleEpisodeMonitored: (episode: SonarrEpisode) => void;
  onAutoSearchEpisode: (episode: SonarrEpisode) => void;
  onInteractiveSearchEpisode: (episode: SonarrEpisode) => void;
  busyEpisodeIds: Set<number>;
}) {
  const [expanded, setExpanded] = useState(isSeasonCurrentlyAiring(group));
  const label = group.seasonNumber === 0 ? "Specials" : `Season ${group.seasonNumber}`;
  const downloaded = group.episodes.filter((e) => e.hasFile).length;

  return (
    <div className="rounded-xl border border-border bg-surface">
      <div className="flex items-center gap-3 px-4 py-3">
        <button
          onClick={() => setExpanded((e) => !e)}
          className="flex flex-1 items-center gap-2.5 text-left"
        >
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            className={`flex-shrink-0 text-text-faint transition-transform ${expanded ? "rotate-90" : ""}`}
          >
            <path d="M9 6l6 6-6 6" />
          </svg>
          <span className="font-serif text-base font-medium text-text">{label}</span>
          <span className="text-xs text-text-faint">
            {downloaded}/{group.episodes.length} downloaded
            {group.sizeOnDisk > 0 && ` · ${formatSonarrSize(group.sizeOnDisk)}`}
          </span>
        </button>
        <Button variant="ghost" className="px-2.5 py-1 text-xs" onClick={onSearchSeason}>
          Search season
        </Button>
        <MonitorToggle monitored={group.monitored} busy={busySeason} onToggle={onToggleSeasonMonitored} size="sm" />
      </div>
      {expanded && (
        <div className="flex flex-col gap-0.5 border-t border-border px-2 py-2">
          {group.episodes.map((ep) => (
            <EpisodeRow
              key={ep.id}
              episode={ep}
              busy={busyEpisodeIds.has(ep.id)}
              onToggleMonitored={() => onToggleEpisodeMonitored(ep)}
              onAutoSearch={() => onAutoSearchEpisode(ep)}
              onInteractiveSearch={() => onInteractiveSearchEpisode(ep)}
            />
          ))}
        </div>
      )}
    </div>
  );
}

export default function SonarrSeriesDetailScreen() {
  const { seriesId } = useParams<{ seriesId: string }>();
  const navigate = useNavigate();
  const { connection, loading: connectionLoading } = useArrConnection("sonarr");
  const [series, setSeries] = useState<SonarrSeries | null>(null);
  const [seasons, setSeasons] = useState<SonarrSeasonGroup[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [seriesBusy, setSeriesBusy] = useState(false);
  const [busySeasons, setBusySeasons] = useState<Set<number>>(new Set());
  const [busyEpisodeIds, setBusyEpisodeIds] = useState<Set<number>>(new Set());
  const [searchState, setSearchState] = useState<"idle" | "searching" | "done">("idle");
  const [interactiveSearchEpisode, setInteractiveSearchEpisode] = useState<SonarrEpisode | null>(null);
  const [editingSeries, setEditingSeries] = useState(false);
  const [deletingSeries, setDeletingSeries] = useState(false);

  const id = Number(seriesId);

  async function reloadSeasons(baseUrl: string, apiKey: string, s: SonarrSeries) {
    const data = await getSeriesSeasons(baseUrl, apiKey, s);
    setSeasons(data);
  }

  /**
   * Grabbing a release just tells Sonarr to send it to the download client —
   * the `/queue` record (what flips an episode row off "Missing") only shows
   * up once Sonarr's finished adding it, and how long that takes varies with
   * the download client/indexer, so a single fixed delay before reloading
   * either fires too early (still "Missing") or makes every grab feel slow.
   * Instead, poll `getSeriesSeasons` every couple seconds until the episode
   * actually has a queue entry (or a file), up to ~30s, then give up —
   * leaving the episode on "Missing" rather than spinning forever if Sonarr
   * rejected the grab without surfacing an error here.
   */
  async function reloadSeasonsAfterGrab(baseUrl: string, apiKey: string, s: SonarrSeries, episodeId: number) {
    const maxAttempts = 15;
    const intervalMs = 2000;
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      await new Promise((resolve) => setTimeout(resolve, intervalMs));
      let data: SonarrSeasonGroup[];
      try {
        data = await getSeriesSeasons(baseUrl, apiKey, s);
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
        return;
      }
      setSeasons(data);
      const episode = data.flatMap((group) => group.episodes).find((ep) => ep.id === episodeId);
      if (episode && (episode.queueItem || episode.hasFile)) return;
    }
  }

  useEffect(() => {
    if (!connection || !id) return;
    let cancelled = false;
    getSeriesDetail(connection.baseUrl, connection.apiKey, id)
      .then(async (s) => {
        if (cancelled) return;
        setSeries(s);
        await reloadSeasons(connection.baseUrl, connection.apiKey, s);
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
    return <SonarrNotConfigured />;
  }
  if (error) {
    return <p className="px-8 pt-20 text-sm text-danger">{error}</p>;
  }
  if (!series || !seasons) {
    return <PageReveal ready={false}>{null}</PageReveal>;
  }

  const fanartUrl = getSeriesFanartUrl(series);

  async function handleToggleSeriesMonitored() {
    setSeriesBusy(true);
    try {
      const next = await updateSeries(connection!.baseUrl, connection!.apiKey, {
        ...series!,
        monitored: !series!.monitored,
      });
      setSeries(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSeriesBusy(false);
    }
  }

  async function handleToggleSeasonMonitored(seasonNumber: number) {
    setBusySeasons((prev) => new Set(prev).add(seasonNumber));
    try {
      const nextSeasons = series!.seasons.map((s) =>
        s.seasonNumber === seasonNumber ? { ...s, monitored: !s.monitored } : s,
      );
      const next = await updateSeries(connection!.baseUrl, connection!.apiKey, {
        ...series!,
        seasons: nextSeasons,
      });
      setSeries(next);
      await reloadSeasons(connection!.baseUrl, connection!.apiKey, next);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusySeasons((prev) => {
        const next = new Set(prev);
        next.delete(seasonNumber);
        return next;
      });
    }
  }

  async function handleToggleEpisodeMonitored(episode: SonarrEpisode) {
    setBusyEpisodeIds((prev) => new Set(prev).add(episode.id));
    try {
      await updateEpisodeMonitored(connection!.baseUrl, connection!.apiKey, [episode.id], !episode.monitored);
      await reloadSeasons(connection!.baseUrl, connection!.apiKey, series!);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyEpisodeIds((prev) => {
        const next = new Set(prev);
        next.delete(episode.id);
        return next;
      });
    }
  }

  async function handleAutoSearchEpisode(episode: SonarrEpisode) {
    setBusyEpisodeIds((prev) => new Set(prev).add(episode.id));
    try {
      await searchEpisodes(connection!.baseUrl, connection!.apiKey, [episode.id]);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyEpisodeIds((prev) => {
        const next = new Set(prev);
        next.delete(episode.id);
        return next;
      });
    }
  }

  async function handleSearchSeries() {
    setSearchState("searching");
    try {
      await searchSeries(connection!.baseUrl, connection!.apiKey, series!.id);
      setSearchState("done");
      setTimeout(() => setSearchState((s) => (s === "done" ? "idle" : s)), 2500);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setSearchState("idle");
    }
  }

  async function handleSearchSeason(seasonNumber: number) {
    setBusySeasons((prev) => new Set(prev).add(seasonNumber));
    try {
      await searchSeason(connection!.baseUrl, connection!.apiKey, series!.id, seasonNumber);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusySeasons((prev) => {
        const next = new Set(prev);
        next.delete(seasonNumber);
        return next;
      });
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
            {series.network ?? "Series"} · {series.status}
          </span>
          <h1 className="font-serif text-[2.75rem] font-semibold leading-[1.05] tracking-tight text-text">
            {series.title}
          </h1>
          {series.path && (
            <p className="flex items-center gap-1.5 text-xs text-text-faint">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="flex-shrink-0">
                <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z" />
              </svg>
              <span className="truncate">{series.path}</span>
              {series.statistics && series.statistics.sizeOnDisk > 0 && (
                <>
                  <span>·</span>
                  <span className="flex-shrink-0">{formatSonarrSize(series.statistics.sizeOnDisk)}</span>
                </>
              )}
            </p>
          )}
          <p className="max-w-lg text-[15px] leading-relaxed text-text-muted/90 line-clamp-2">{series.overview}</p>
          <div className="mt-1.5 flex items-center gap-3.5">
            <IconButton
              title={
                searchState === "searching" ? "Searching…" : searchState === "done" ? "Search started" : "Search all"
              }
              onClick={handleSearchSeries}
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
            <MonitorToggle
              monitored={series.monitored}
              busy={seriesBusy}
              onToggle={handleToggleSeriesMonitored}
              iconOnly
            />
            <IconButton title="Edit series" onClick={() => setEditingSeries(true)}>
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M12 20h9" />
                <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
              </svg>
            </IconButton>
            <IconButton title="Delete series" variant="danger" onClick={() => setDeletingSeries(true)}>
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
        {seasons.map((group) => (
          <SeasonSection
            key={group.seasonNumber}
            group={group}
            busySeason={busySeasons.has(group.seasonNumber)}
            onToggleSeasonMonitored={() => handleToggleSeasonMonitored(group.seasonNumber)}
            onSearchSeason={() => handleSearchSeason(group.seasonNumber)}
            onToggleEpisodeMonitored={handleToggleEpisodeMonitored}
            onAutoSearchEpisode={handleAutoSearchEpisode}
            onInteractiveSearchEpisode={setInteractiveSearchEpisode}
            busyEpisodeIds={busyEpisodeIds}
          />
        ))}
      </div>

      {interactiveSearchEpisode && (
        <InteractiveSearchModal
          baseUrl={connection.baseUrl}
          apiKey={connection.apiKey}
          episodeId={interactiveSearchEpisode.id}
          episodeTitle={`S${interactiveSearchEpisode.seasonNumber}E${interactiveSearchEpisode.episodeNumber} · ${interactiveSearchEpisode.title}`}
          onClose={() => setInteractiveSearchEpisode(null)}
          onGrabbed={() =>
            reloadSeasonsAfterGrab(connection.baseUrl, connection.apiKey, series, interactiveSearchEpisode.id)
          }
        />
      )}

      {editingSeries && (
        <EditSeriesModal
          baseUrl={connection.baseUrl}
          apiKey={connection.apiKey}
          series={series}
          onClose={() => setEditingSeries(false)}
          onSaved={(next) => {
            setSeries(next);
            setEditingSeries(false);
          }}
        />
      )}

      {deletingSeries && (
        <DeleteSeriesModal
          baseUrl={connection.baseUrl}
          apiKey={connection.apiKey}
          series={series}
          onClose={() => setDeletingSeries(false)}
          onDeleted={() => navigate("/sonarr")}
        />
      )}
    </PageReveal>
  );
}
