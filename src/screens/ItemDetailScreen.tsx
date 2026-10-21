import { useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import type { BaseItemDto } from "@jellyfin/sdk/lib/generated-client/models";
import { BaseItemKind } from "@jellyfin/sdk/lib/generated-client/models/base-item-kind";
import { ItemSortBy } from "@jellyfin/sdk/lib/generated-client/models/item-sort-by";
import { PersonKind } from "@jellyfin/sdk/lib/generated-client/models/person-kind";
import CastRail from "../components/CastRail";
import EpisodeRow from "../components/EpisodeRow";
import MediaCard from "../components/MediaCard";
import MediaInfoSection from "../components/MediaInfoSection";
import EditSubtitlesModal from "../components/subtitles/EditSubtitlesModal";
import SeerrRequestModal from "../components/search/SeerrRequestModal";
import SonarrIcon from "../components/sonarr/SonarrIcon";
import RadarrIcon from "../components/radarr/RadarrIcon";
import SonarrInteractiveSearchModal from "../components/sonarr/InteractiveSearchModal";
import RadarrInteractiveSearchModal from "../components/radarr/InteractiveSearchModal";
import { useAuth } from "../lib/AuthContext";
import { useWatchlist } from "../lib/WatchlistContext";
import { entryKey, watchlistKindOf, type WatchlistEntry, type WatchlistKind } from "../lib/watchlist";
import { getSettings, DEFAULT_SETTINGS } from "../lib/settingsStore";
import { formatEndTime, formatRuntime, joinMeta } from "../lib/format";
import { getBackdropUrl as getJellyfinBackdropUrl, getImageUrl, heroImageWidth } from "../lib/images";
import { getChildItems, getItemDetail, markFavorite, markPlayed, markUnplayed } from "../lib/library";
import { getMediaInfoSummary } from "../lib/mediaInfo";
import { findSonarrEpisode, providerId, useRadarrMatch, useSonarrMatch } from "../lib/useArrItemMatch";
import { searchSeries } from "../lib/sonarr";
import { searchMovie } from "../lib/radarr";
import {
  getBackdropUrl as getSeerrBackdropUrl,
  getMovieDetails,
  getPosterUrl,
  getProfileUrl,
  getRatings,
  getStillUrl,
  getTvDetails,
  getTvSeasonDetails,
  SeerrMediaStatus,
  type SeerrEpisode,
  type SeerrMediaType,
  type SeerrMovieDetail,
  type SeerrRatings,
  type SeerrSeasonDetail,
  type SeerrTvDetail,
} from "../lib/seerr";

/** Formats an ISO "YYYY-MM-DD" date (TMDB's own format for release/air dates) the same way the Jellyfin branch formats PremiereDate for its facts rail. */
function formatIsoDate(iso: string | undefined): string | undefined {
  if (!iso) return undefined;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return undefined;
  return date.toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" });
}

/** Shorter form of formatIsoDate ("Oct 6, 2026") for the episode list, where the long form would crowd the runtime on the same line. */
function formatIsoDateShort(iso: string | undefined): string | undefined {
  if (!iso) return undefined;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return undefined;
  return date.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
}
import { getArrConfig } from "../lib/arrConfigStore";
import { useArrConnection } from "../lib/useArrConnection";
import { useFullBleed } from "../lib/useFullBleed";
import FadeImage from "../components/ui/FadeImage";
import PageReveal from "../components/ui/PageReveal";
import rtFreshIcon from "../assets/ratings/rt_fresh.svg";
import rtRottenIcon from "../assets/ratings/rt_rotten.svg";
import rtAudFreshIcon from "../assets/ratings/rt_aud_fresh.svg";
import rtAudRottenIcon from "../assets/ratings/rt_aud_rotten.svg";
import imdbIcon from "../assets/ratings/imdb.svg";

/** CSS width of the hero poster (w-[12.5rem] in DetailHero). */
const HERO_POSTER_WIDTH = 200;

/** Physical-pixel width to request the hero poster at, so it stays sharp on a HiDPI display. */
function heroPosterImageWidth(): number {
  return Math.round(HERO_POSTER_WIDTH * (window.devicePixelRatio || 1));
}

/** How long after a click a toggle's state flip still counts as that click's result (the flip waits on a server round trip). */
const TOGGLE_CONFIRM_WINDOW_MS = 5000;

/**
 * Rounded icon button for the hero's secondary actions (watchlist/favorite/watched toggle).
 *
 * A toggle (one passed `active`) confirms the change once its state has
 * actually flipped: turning on gives the button a small overshooting pop
 * and draws any `data-draw` path in its icon (the watched check); turning
 * off gives a quieter dip. Only a flip that follows a click on this button
 * plays it — not the state arriving or changing for any other reason
 * (e.g. the watchlist finishing loading). The icon's own fill fades via
 * TOGGLE_FILL_CLASS.
 */
function IconButton({
  active,
  onClick,
  disabled,
  title,
  children,
}: {
  active?: boolean;
  onClick: () => void;
  disabled?: boolean;
  title: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLButtonElement>(null);
  const clickedAtRef = useRef(0);
  const prevActiveRef = useRef(active);

  useEffect(() => {
    if (prevActiveRef.current === active) return;
    prevActiveRef.current = active;
    const el = ref.current;
    const clicked = performance.now() - clickedAtRef.current < TOGGLE_CONFIRM_WINDOW_MS;
    if (!el || active === undefined || !clicked) return;
    clickedAtRef.current = 0;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    if (active) {
      el.animate([{ scale: 1 }, { scale: 1.15, offset: 0.4 }, { scale: 1 }], {
        duration: 340,
        easing: "cubic-bezier(0.2, 0, 0, 1)",
      });
      for (const path of el.querySelectorAll("[data-draw]")) {
        // Paths opt in with pathLength="1", so the dash covers the whole stroke.
        path.animate([{ strokeDasharray: 1, strokeDashoffset: 1 }, { strokeDasharray: 1, strokeDashoffset: 0 }], {
          duration: 300,
          delay: 60,
          easing: "cubic-bezier(0.2, 0, 0, 1)",
          fill: "backwards",
        });
      }
    } else {
      el.animate([{ scale: 1 }, { scale: 0.9, offset: 0.4 }, { scale: 1 }], {
        duration: 220,
        easing: "ease-out",
      });
    }
  }, [active]);

  return (
    <button
      ref={ref}
      onClick={() => {
        if (active !== undefined) clickedAtRef.current = performance.now();
        onClick();
      }}
      disabled={disabled}
      title={title}
      aria-label={title}
      aria-pressed={active}
      className={`flex h-[3.125rem] w-[3.125rem] flex-shrink-0 items-center justify-center rounded-full border transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
        active
          ? "border-accent/50 bg-accent/15 text-accent"
          : "border-white/15 bg-white/[0.04] text-text hover:border-white/30 hover:bg-white/10"
      }`}
    >
      {children}
    </button>
  );
}

/** For a toggle icon's filled shape: fades the fill in/out (via fill-opacity) instead of snapping between fill="none" and a solid fill. */
const TOGGLE_FILL_CLASS = "transition-[fill-opacity] duration-200 ease-out";

/**
 * What the hero's primary action area shows — either a real Play/Resume
 * button (Jellyfin items that exist in the library), a Request button
 * (Seerr titles Seerr doesn't yet know about), or a plain status pill
 * (Seerr titles already requested/processing/available). Favorite/watched
 * icons are Jellyfin-only (no UserData for a Seerr-only title), so they're
 * carried by the view model's `showUserDataActions` flag rather than by
 * action kind.
 */
type DetailAction =
  | { kind: "play"; resumable: boolean; remainingLabel?: string; onPlay: () => void }
  | { kind: "request"; onRequest: () => void }
  | { kind: "status"; label: string }
  | { kind: "none" };

/**
 * One Seerr/TMDB season entry for the Seasons section. Jellyfin seasons
 * render straight off the `seasons` state array as MediaCard posters
 * instead (see the Jellyfin branch below) — a real library season is a
 * rich enough widget (poster art, episode counts from UserData, click
 * through to its own detail page) that routing it through this flat model
 * would just relocate the duplication rather than remove it. This type
 * only needs to cover the simpler "status row" Seerr renders.
 */
interface DetailSeason {
  id: string;
  name: string;
  episodeCount?: number;
  statusLabel?: string;
}

interface DetailCastMember {
  id: string;
  name: string;
  subtitle?: string;
  photoUrl?: string;
}

/**
 * Sonarr/Radarr integration actions shown in the hero when this Jellyfin
 * item is matched to a Sonarr series or Radarr movie (see useArrItemMatch) —
 * a link to that title's own page on this app's *own* Sonarr/Radarr screens
 * (`/sonarr/series/:id`, `/radarr/movie/:id` — not Sonarr/Radarr's external
 * web UI), an automatic search, and an interactive search (manual release
 * picker). Jellyfin-only: Seerr titles have no view model field for this
 * (they aren't in the library yet, so there's nothing in Sonarr/Radarr to
 * link to — Seerr itself is how you'd request one).
 *
 * An episode page gets its own narrower variant: there's no per-episode
 * Sonarr page to link to and no series-wide auto-search button to repeat
 * here (that already lives on the series' own hero/SonarrSeriesDetailScreen)
 * — just the one interactive-search action for this specific episode, same
 * as EpisodeRow's.
 */
type DetailArrLink =
  | {
      kind: "sonarr" | "radarr";
      /** In-app route to this title's Sonarr/Radarr detail screen. */
      to: string;
      onAutoSearch: () => void;
      /** Omitted for a series (Sonarr has no single "whole series" interactive search — see the call site). Always present for a movie. */
      onInteractiveSearch?: () => void;
      searching: boolean;
    }
  | {
      kind: "episode";
      onInteractiveSearch: () => void;
    };

interface DetailWatchlistToggle {
  onList: boolean;
  /** True until the watchlist has loaded for this session. */
  disabled: boolean;
  onToggle: () => void;
}

/** Normalized shape both Jellyfin items and Seerr (TMDB) titles get adapted into, so the rest of this screen renders from one model regardless of source. */
interface DetailViewModel {
  title: string;
  eyebrow?: string;
  breadcrumb?: ReactNode;
  metaLine?: string;
  /** Rotten Tomatoes/IMDb scores from Seerr — set by the caller once its separate (slower, best-effort) fetch lands. */
  ratings?: SeerrRatings;
  overview?: string;
  genres: string[];
  backdropUrl?: string;
  /** Portrait poster shown beside the title — movies and series only (season and episode pages leave it unset). */
  posterUrl?: string;
  facts: Array<[string, string]>;
  action: DetailAction;
  arrLink?: DetailArrLink;
  /** Watchlist bookmark toggle — movies and series only (Jellyfin or Seerr), set by the caller. */
  watchlist?: DetailWatchlistToggle;
  showUserDataActions: boolean;
  isFavorite?: boolean;
  isPlayed?: boolean;
  progressPercent?: number;
  seasons: DetailSeason[];
  seasonsHeading?: string;
  cast: DetailCastMember[];
}

/** Formats a TMDB runtime in minutes as "1h 52m" — mirrors lib/format.ts's formatRuntime, which instead expects Jellyfin ticks. */
function formatMinutes(minutes: number | undefined): string | undefined {
  if (!minutes) return undefined;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m}m`;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

function seerrStatusLabel(status: SeerrMediaStatus | undefined): string | null {
  switch (status) {
    case SeerrMediaStatus.Pending:
      return "Requested";
    case SeerrMediaStatus.Processing:
      return "Processing";
    case SeerrMediaStatus.PartiallyAvailable:
      return "Partially available";
    case SeerrMediaStatus.Available:
      return "Available";
    default:
      return null;
  }
}

/** Builds the view model for a real Jellyfin library item. */
function fromJellyfinItem(
  item: BaseItemDto,
  opts: {
    isPlayable: boolean;
    onPlay: () => void;
    arrLink?: DetailArrLink;
  },
): DetailViewModel {
  const isSeries = item.Type === BaseItemKind.Series;
  const isSeason = item.Type === BaseItemKind.Season;
  const isEpisode = item.Type === BaseItemKind.Episode;

  let title = item.Name ?? "";
  let eyebrow: string | undefined;
  let breadcrumb: ReactNode | undefined;

  if (isSeries) {
    eyebrow = (item.Status ?? "Series").toUpperCase();
  } else if (isSeason) {
    title = item.SeriesName ? `${item.SeriesName}` : item.Name ?? "";
    eyebrow = item.Name ?? undefined;
  } else if (isEpisode) {
    const seasonTag = item.ParentIndexNumber != null ? `Season ${item.ParentIndexNumber}` : undefined;
    const episodeTag = item.IndexNumber != null ? `Episode ${item.IndexNumber}` : undefined;
    breadcrumb = (
      <div className="flex items-center gap-2 text-sm font-semibold">
        {item.SeriesName && item.SeriesId && (
          <Link to={`/item/${item.SeriesId}`} className="text-text-muted no-underline hover:text-text hover:underline">
            {item.SeriesName}
          </Link>
        )}
        {item.SeriesName && !item.SeriesId && <span className="text-text-muted">{item.SeriesName}</span>}
        {item.SeriesName && seasonTag && <span className="text-text-faint">/</span>}
        {seasonTag && <span className="text-text-muted">{seasonTag}</span>}
        {seasonTag && episodeTag && <span className="text-text-faint">/</span>}
        {episodeTag && <span className="text-accent">{episodeTag}</span>}
      </div>
    );
  } else {
    eyebrow = "Movie";
  }

  const resumable = opts.isPlayable && Boolean(item.UserData?.PlaybackPositionTicks);
  const runtimeTicks = item.RunTimeTicks;
  const positionTicks = item.UserData?.PlaybackPositionTicks;
  const remainingTicks = runtimeTicks ? runtimeTicks - (positionTicks ?? 0) : undefined;
  const remainingLabel = resumable && remainingTicks ? formatRuntime(remainingTicks) : undefined;
  const endTimeLabel = opts.isPlayable
    ? formatEndTime(resumable ? remainingTicks : runtimeTicks)
    : undefined;

  const people = item.People ?? [];
  const directors = people.filter((p) => p.Type === PersonKind.Director).map((p) => p.Name);
  const writers = people.filter((p) => p.Type === PersonKind.Writer).map((p) => p.Name);
  const studios = item.Studios?.map((s) => s.Name) ?? [];

  const facts: Array<[string, string]> = [];
  if (!isEpisode) {
    if (directors.length > 0) facts.push(["Director" + (directors.length > 1 ? "s" : ""), directors.join(", ")]);
    if (writers.length > 0) facts.push(["Writer" + (writers.length > 1 ? "s" : ""), writers.join(", ")]);
    if (studios.length > 0) facts.push(["Studio", studios.join(", ")]);
    if (item.PremiereDate) {
      facts.push([
        "Release",
        new Date(item.PremiereDate).toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" }),
      ]);
    }
  } else {
    if (directors.length > 0) facts.push(["Director", directors.join(", ")]);
    if (writers.length > 0) facts.push(["Writer", writers.join(", ")]);
  }

  return {
    title,
    eyebrow,
    breadcrumb,
    metaLine: joinMeta(
      item.ProductionYear,
      formatRuntime(item.RunTimeTicks),
      item.OfficialRating,
      item.CommunityRating ? `★ ${item.CommunityRating.toFixed(1)}` : undefined,
      endTimeLabel ? `Ends at ${endTimeLabel}` : undefined,
    ),
    overview: isEpisode ? undefined : item.Overview ?? undefined,
    genres: item.Genres ?? [],
    backdropUrl: undefined, // set by caller (needs session.api)
    facts,
    action: opts.isPlayable
      ? { kind: "play", resumable, remainingLabel, onPlay: opts.onPlay }
      : { kind: "none" },
    arrLink: opts.arrLink,
    showUserDataActions: true,
    isFavorite: item.UserData?.IsFavorite,
    isPlayed: item.UserData?.Played,
    progressPercent: resumable ? item.UserData?.PlayedPercentage ?? undefined : undefined,
    // Not used: the Jellyfin branch renders seasons directly from the
    // `seasons` state array as MediaCard posters instead (see DetailSeason's
    // doc comment).
    seasons: [],
    seasonsHeading: undefined,
    cast: [],
  };
}

/** Builds the view model for a Seerr/TMDB title not (yet) in the Jellyfin library. */
function fromSeerrDetail(
  detail: SeerrMovieDetail | SeerrTvDetail,
  type: SeerrMediaType,
  opts: { justRequested: boolean; onRequest: () => void },
): DetailViewModel {
  const isTv = type === "tv";
  const movie = isTv ? undefined : (detail as SeerrMovieDetail);
  const tv = isTv ? (detail as SeerrTvDetail) : undefined;

  const title = movie?.title ?? tv?.name ?? "Untitled";
  const date = movie?.releaseDate ?? tv?.firstAirDate;
  const year = date ? date.slice(0, 4) : undefined;
  const runtime = formatMinutes(movie?.runtime ?? tv?.episodeRunTime?.[0]);
  const rating = detail.voteAverage ? `★ ${detail.voteAverage.toFixed(1)}` : undefined;

  const existingStatus = detail.mediaInfo?.status;
  const existingSeasonStatus = new Map((detail.mediaInfo?.seasons ?? []).map((s) => [s.seasonNumber, s.status]));
  const statusLabelText = opts.justRequested ? "Requested" : seerrStatusLabel(existingStatus);

  const action: DetailAction = statusLabelText
    ? { kind: "status", label: statusLabelText }
    : { kind: "request", onRequest: opts.onRequest };

  const seasons: DetailSeason[] =
    tv?.seasons.filter((s) => s.seasonNumber > 0).map((s) => ({
      id: String(s.seasonNumber),
      name: s.name || `Season ${s.seasonNumber}`,
      episodeCount: s.episodeCount,
      statusLabel: seerrStatusLabel(existingSeasonStatus.get(s.seasonNumber)) ?? undefined,
    })) ?? [];

  const cast: DetailCastMember[] = (detail.credits?.cast ?? []).slice(0, 12).map((person) => ({
    id: String(person.id),
    name: person.name,
    subtitle: person.character,
    photoUrl: getProfileUrl(person.profilePath, 185),
  }));

  // Studio/Network + full release/air date — the Seerr-side equivalent of
  // fromJellyfinItem's Studio/Release facts, from fields TMDB's detail
  // response already carries but weren't being read yet (networks for TV,
  // productionCompanies for movies; the bare year was already in the meta
  // line, but not the full date).
  const companies = (isTv ? tv?.networks : movie?.productionCompanies)?.map((c) => c.name) ?? [];
  const facts: Array<[string, string]> = [];
  if (companies.length > 0) facts.push([isTv ? "Network" : "Studio", companies.join(", ")]);
  const fullDate = formatIsoDate(date);
  if (fullDate) facts.push([isTv ? "First aired" : "Release", fullDate]);

  return {
    title,
    eyebrow: `${isTv ? "Series" : "Movie"} · Not in your library`,
    metaLine: [year, runtime, rating].filter((p): p is string => Boolean(p)).join(" · ") || undefined,
    overview: detail.overview,
    genres: detail.genres?.map((g) => g.name) ?? [],
    backdropUrl: getSeerrBackdropUrl(detail.backdropPath),
    posterUrl: getPosterUrl(detail.posterPath, heroPosterImageWidth()),
    facts,
    action,
    showUserDataActions: false,
    seasons,
    seasonsHeading: seasons.length > 0 ? "Seasons" : undefined,
    cast,
  };
}

/** Large editorial hero shared by every item kind/source: backdrop, breadcrumb/eyebrow, title, meta line, actions. */
function DetailHero({
  vm,
  busy,
  onTogglePlayed,
  onToggleFavorite,
  favoriteButtonEnabled,
  posterEnabled,
  backdropHeightRem,
}: {
  vm: DetailViewModel;
  busy: boolean;
  onTogglePlayed: () => void;
  onToggleFavorite: () => void;
  favoriteButtonEnabled: boolean;
  posterEnabled: boolean;
  /** Backdrop image height in rem (the detail_hero_backdrop_height setting). */
  backdropHeightRem: number;
}) {
  return (
    <div className="relative h-[32rem] flex-shrink-0">
      {/* Can be taller than the hero itself (user setting, 32rem = flush
          with it): the art then runs on behind the content below and fades
          out there, so less of it is cropped away without pushing that
          content down. Callers mark that content `relative` so it paints
          above this layer. */}
      <div
        className="absolute inset-x-0 top-0 overflow-clip rounded-t-[11px]"
        style={{ height: `${backdropHeightRem}rem` }}
      >
        <div className="hero-backdrop absolute inset-0">
          {vm.backdropUrl ? (
            <FadeImage src={vm.backdropUrl} alt="" className="absolute inset-0 h-full w-full object-cover object-top" />
          ) : (
            <div className="absolute inset-0 bg-surface-raised" />
          )}
          {/* Inside the backdrop so it shares the image's clip (see HeroBanner). */}
          <div className="absolute inset-0 bg-gradient-to-r from-bg/95 via-bg/30 to-transparent" />
        </div>
        <div className="absolute inset-0 bg-gradient-to-t from-bg via-bg/40 to-bg/15" />
      </div>

      <div className="hero-content absolute bottom-14 left-14 right-14 flex items-end gap-9">
        {posterEnabled && vm.posterUrl && (
          <div className="relative aspect-[2/3] w-[12.5rem] flex-shrink-0 overflow-hidden rounded-[10px] bg-surface-raised shadow-[0_0_0_1px_rgba(255,255,255,0.1),0_24px_48px_-12px_rgba(0,0,0,0.7)]">
            <FadeImage src={vm.posterUrl} alt="" className="absolute inset-0 h-full w-full object-cover" />
          </div>
        )}
        <div className="flex min-w-0 max-w-2xl flex-col gap-4">
          {vm.breadcrumb ? (
            vm.breadcrumb
          ) : vm.eyebrow ? (
            <span className="text-xs font-semibold uppercase tracking-[0.16em] text-accent">{vm.eyebrow}</span>
          ) : null}

          <h1 className="font-serif text-[2.75rem] font-semibold leading-[1.05] tracking-tight text-text">{vm.title}</h1>

          {vm.metaLine && <p className="text-[15px] text-text-muted">{vm.metaLine}</p>}

          {vm.overview && (
            <p className="max-w-lg text-[15px] leading-relaxed text-text-muted/90 line-clamp-2">{vm.overview}</p>
          )}

          <div className="mt-1.5 flex items-center gap-3.5">
            {vm.action.kind === "play" && (
              <button
                onClick={vm.action.onPlay}
                className="flex items-center gap-2.5 rounded-full bg-text px-6 py-3 text-sm font-semibold text-bg transition duration-200 hover:bg-accent active:scale-[.97] active:bg-accent-hover motion-reduce:transition-none"
              >
                <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor">
                  <path d="M3 2.5v11l10-5.5-10-5.5z" />
                </svg>
                {vm.action.resumable ? `Resume${vm.action.remainingLabel ? ` — ${vm.action.remainingLabel} left` : ""}` : "Play"}
              </button>
            )}
            {vm.action.kind === "request" && (
              <button
                onClick={vm.action.onRequest}
                className="flex items-center gap-2.5 rounded-full bg-text px-6 py-3 text-sm font-semibold text-bg transition duration-200 hover:bg-accent active:scale-[.97] active:bg-accent-hover motion-reduce:transition-none"
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M12 5v14M5 12h14" />
                </svg>
                Request
              </button>
            )}
            {vm.action.kind === "status" && (
              <span className="flex items-center gap-2.5 rounded-full bg-white/10 px-6 py-3 text-sm font-semibold text-text">
                {vm.action.label}
              </span>
            )}

            {vm.arrLink && vm.arrLink.kind === "episode" && (
              <IconButton onClick={vm.arrLink.onInteractiveSearch} title="Interactive search (Sonarr)">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <circle cx="11" cy="11" r="7" />
                  <path d="M21 21l-4.3-4.3" />
                </svg>
              </IconButton>
            )}

            {vm.arrLink && vm.arrLink.kind !== "episode" && (
              <>
                <Link
                  to={vm.arrLink.to}
                  title={`Open in ${vm.arrLink.kind === "sonarr" ? "Sonarr" : "Radarr"}`}
                  className="flex h-[3.125rem] w-[3.125rem] flex-shrink-0 items-center justify-center rounded-full border border-white/15 bg-white/[0.04] text-text transition-colors hover:border-white/30 hover:bg-white/10"
                >
                  {vm.arrLink.kind === "sonarr" ? <SonarrIcon size={18} /> : <RadarrIcon size={18} />}
                </Link>
                <IconButton
                  onClick={vm.arrLink.onAutoSearch}
                  disabled={vm.arrLink.searching}
                  title={vm.arrLink.searching ? "Searching…" : "Automatic search"}
                >
                  {vm.arrLink.searching ? (
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="animate-spin">
                      <path d="M21 12a9 9 0 1 1-2.6-6.4" />
                    </svg>
                  ) : (
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                      <circle cx="10" cy="10" r="6.5" />
                      <path d="M20 20l-4.8-4.8" />
                      <path d="M10 7v3l2 1.5" />
                    </svg>
                  )}
                </IconButton>
                {vm.arrLink.onInteractiveSearch && (
                  <IconButton onClick={vm.arrLink.onInteractiveSearch} title="Interactive search">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                      <circle cx="11" cy="11" r="7" />
                      <path d="M21 21l-4.3-4.3" />
                    </svg>
                  </IconButton>
                )}
              </>
            )}

            {vm.watchlist && (
              <IconButton
                active={vm.watchlist.onList}
                onClick={vm.watchlist.onToggle}
                disabled={vm.watchlist.disabled}
                title={vm.watchlist.onList ? "Remove from watchlist" : "Add to watchlist"}
              >
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="currentColor"
                  fillOpacity={vm.watchlist.onList ? 1 : 0}
                  stroke="currentColor"
                  strokeWidth="1.8"
                  className={TOGGLE_FILL_CLASS}
                >
                  <path d="M6 3.5h12a1 1 0 0 1 1 1V21l-7-4.5L5 21V4.5a1 1 0 0 1 1-1z" />
                </svg>
              </IconButton>
            )}

            {vm.showUserDataActions && (
              <>
                {favoriteButtonEnabled && (
                  <IconButton
                    active={vm.isFavorite}
                    onClick={onToggleFavorite}
                    disabled={busy}
                    title={vm.isFavorite ? "Remove from favorites" : "Add to favorites"}
                  >
                    <svg
                      width="18"
                      height="18"
                      viewBox="0 0 24 24"
                      fill="currentColor"
                      fillOpacity={vm.isFavorite ? 1 : 0}
                      stroke="currentColor"
                      strokeWidth="1.8"
                      className={TOGGLE_FILL_CLASS}
                    >
                      <path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.6l-1-1a5.5 5.5 0 0 0-7.8 7.8l1 1L12 21l7.8-7.8 1-1a5.5 5.5 0 0 0 0-7.6z" />
                    </svg>
                  </IconButton>
                )}
                <IconButton
                  active={vm.isPlayed}
                  onClick={onTogglePlayed}
                  disabled={busy}
                  title={vm.isPlayed ? "Mark unwatched" : "Mark watched"}
                >
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
                    <path data-draw pathLength={1} d="M20 6L9 17l-5-5" />
                  </svg>
                </IconButton>
              </>
            )}

            {typeof vm.progressPercent === "number" && (
              <div className="ml-1.5 h-[3px] w-40 overflow-hidden rounded-full bg-white/15">
                <div className="h-full bg-accent" style={{ width: `${vm.progressPercent}%` }} />
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

/** Director/writers/studio facts rail shown beside the synopsis — Jellyfin items only (Seerr's view model carries an empty facts array, so this renders nothing there). */
/** One linked score in the facts rail's ratings row — opens the source page in the system browser (the opener plugin handles `_blank`). */
function RatingLink({ href, title, icon, children }: { href: string; title: string; icon: string; children: ReactNode }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      title={title}
      className="flex items-center gap-1.5 text-[15px] font-medium text-text transition-opacity hover:opacity-75"
    >
      <img src={icon} alt="" className="h-5 w-auto" />
      {children}
    </a>
  );
}

/** Rotten Tomatoes critics/audience + IMDb scores, with the same icons Seerr's own detail page uses (src/assets/ratings, copied from Seerr). */
function RatingsFact({ ratings }: { ratings: SeerrRatings }) {
  const { rt, imdb } = ratings;
  if (!rt && !imdb) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
      {rt && (
        <RatingLink
          href={rt.url}
          title={`Rotten Tomatoes critics: ${rt.criticsRating}`}
          icon={rt.criticsRating === "Rotten" ? rtRottenIcon : rtFreshIcon}
        >
          {rt.criticsScore}%
        </RatingLink>
      )}
      {rt?.audienceScore != null && (
        <RatingLink
          href={rt.url}
          title={`Rotten Tomatoes audience${rt.audienceRating ? `: ${rt.audienceRating}` : ""}`}
          icon={rt.audienceRating === "Spilled" ? rtAudRottenIcon : rtAudFreshIcon}
        >
          {rt.audienceScore}%
        </RatingLink>
      )}
      {imdb && (
        <RatingLink
          href={imdb.url}
          title={`IMDb rating (${imdb.criticsScoreCount.toLocaleString()} votes)`}
          icon={imdbIcon}
        >
          {imdb.criticsScore.toFixed(1)}
        </RatingLink>
      )}
    </div>
  );
}

function FactsRail({ facts, ratings }: { facts: Array<[string, string]>; ratings?: SeerrRatings }) {
  const hasRatings = Boolean(ratings?.rt || ratings?.imdb);
  if (facts.length === 0 && !hasRatings) return null;

  return (
    <div className="flex min-w-[16rem] flex-1 flex-col gap-5 border-l border-border pl-10">
      {ratings && <RatingsFact ratings={ratings} />}
      {facts.map(([label, value]) => (
        <div key={label}>
          <p className="mb-1 text-xs font-semibold uppercase tracking-[0.1em] text-text-faint">{label}</p>
          <p className="text-[15px] font-medium text-text">{value}</p>
        </div>
      ))}
    </div>
  );
}

/** Synopsis + genre chips + facts rail, shared verbatim by both sources — renders nothing when the view model has no overview (e.g. an episode, which keeps its overview in the hero instead). */
function SynopsisSection({ vm }: { vm: DetailViewModel }) {
  if (!vm.overview) return null;
  return (
    <div className="flex flex-wrap gap-16">
      <div className="min-w-0 flex-[2_1_35rem]">
        <h2 className="mb-4 font-serif text-xl font-medium tracking-tight text-text">Synopsis</h2>
        <p className="max-w-2xl text-[15.5px] leading-relaxed text-text-muted">{vm.overview}</p>
        {vm.genres.length > 0 && (
          <div className="mt-4 flex flex-wrap gap-2">
            {vm.genres.map((genre) => (
              <span
                key={genre}
                className="rounded-full border border-border bg-white/[0.03] px-3 py-1 text-xs font-medium text-text-muted"
              >
                {genre}
              </span>
            ))}
          </div>
        )}
      </div>
      <FactsRail facts={vm.facts} ratings={vm.ratings} />
    </div>
  );
}

/** Cast rail for Seerr (TMDB) titles — Jellyfin items instead use the existing CastRail component, which needs an `Api` instance for image URLs. */
function SeerrCastRail({ cast }: { cast: DetailCastMember[] }) {
  if (cast.length === 0) return null;
  return (
    <section className="flex flex-col gap-4">
      <h2 className="font-serif text-xl font-medium tracking-tight text-text">Cast</h2>
      <div className="-mx-4 -my-4 flex gap-5 overflow-x-auto px-4 py-4">
        {cast.map((person) => (
          <div key={person.id} className="flex w-[8.25rem] flex-shrink-0 flex-col gap-2.5 text-center">
            <div className="h-[8.25rem] w-[8.25rem] overflow-hidden rounded-full bg-surface-raised ring-1 ring-border">
              {person.photoUrl ? (
                <FadeImage src={person.photoUrl} alt="" loading="lazy" className="h-full w-full object-cover" />
              ) : (
                <div className="flex h-full w-full items-center justify-center text-xs text-text-faint">{person.name}</div>
              )}
            </div>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-text">{person.name}</p>
              {person.subtitle && <p className="truncate text-xs text-text-muted">{person.subtitle}</p>}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

/** Formats a Seerr/TMDB episode's runtime in minutes as "1h 52m" — same as formatMinutes, just named for its call site. */
function formatEpisodeRuntime(minutes: number | undefined): string | undefined {
  return formatMinutes(minutes);
}

/**
 * One row in a Seerr season's episode list — same look as EpisodeRow
 * (thumbnail, index number, title, runtime, overview) so a title's episode
 * list reads the same whether or not it's in the library yet. No
 * play/watched/progress affordances: there's nothing to play and no
 * UserData to track for a title Seerr only knows about via TMDB. Not
 * clickable either — a Jellyfin episode's row opens its own detail page,
 * but a Seerr episode has no such page of its own.
 */
function SeerrEpisodeRow({ episode }: { episode: SeerrEpisode }) {
  const imageUrl = getStillUrl(episode.stillPath, 440);
  const runtimeLabel = formatEpisodeRuntime(episode.runtime);
  const airDateLabel = formatIsoDateShort(episode.airDate);

  return (
    <div className="flex gap-5 rounded-xl border-b border-border/60 p-3 text-left last:border-b-0">
      <div className="w-7 flex-shrink-0 pt-2.5 text-center font-serif text-lg text-text-faint">
        {episode.episodeNumber}
      </div>

      <div className="relative aspect-video w-56 flex-shrink-0 overflow-hidden rounded-lg bg-surface-raised ring-1 ring-border">
        {imageUrl ? (
          <FadeImage src={imageUrl} alt="" loading="lazy" className="h-full w-full object-cover" />
        ) : (
          <div className="flex h-full w-full items-center justify-center text-xs text-text-faint">{episode.name}</div>
        )}
      </div>

      <div className="min-w-0 flex-1 pt-1">
        <div className="flex items-baseline justify-between gap-3">
          <p className="truncate text-base font-semibold text-text">{episode.name}</p>
          {(airDateLabel || runtimeLabel) && (
            <span className="flex-shrink-0 text-xs text-text-faint">
              {[airDateLabel, runtimeLabel].filter(Boolean).join(" · ")}
            </span>
          )}
        </div>
        {episode.overview && (
          <p className="mt-2 line-clamp-2 max-w-xl text-sm leading-relaxed text-text-muted">{episode.overview}</p>
        )}
      </div>
    </div>
  );
}

/**
 * Detail page for a movie, series, season, or episode — covers both real
 * Jellyfin library items (/item/:itemId) and Seerr/TMDB titles that aren't
 * (yet) in the library (/seerr/:mediaType/:tmdbId). The two sources are
 * normalized into one DetailViewModel (see fromJellyfinItem/
 * fromSeerrDetail above) so the hero/synopsis/seasons/cast layout below is
 * written once — the pages differ only in available data (no UserData,
 * runtime ticks, etc. for a Seerr-only title) and primary action
 * (Play/Resume vs. Request vs. a status pill), not in structure. This is
 * deliberate: the goal is for a title's page to feel the same whether or
 * not it's in the library yet, rather than like two different apps bolted
 * together.
 */
export default function ItemDetailScreen() {
  const { itemId, mediaType: mediaTypeParam, tmdbId: tmdbIdParam } = useParams<{
    itemId?: string;
    mediaType?: string;
    tmdbId?: string;
  }>();
  const navigate = useNavigate();
  const location = useLocation();
  const { session } = useAuth();
  const isSeerrRoute = tmdbIdParam != null;

  // --- Jellyfin item state ---
  const [item, setItem] = useState<BaseItemDto | null>(null);
  const [seasons, setSeasons] = useState<BaseItemDto[]>([]);
  const [selectedSeasonId, setSelectedSeasonId] = useState<string | undefined>(undefined);
  const [episodes, setEpisodes] = useState<BaseItemDto[]>([]);
  const [siblingEpisodes, setSiblingEpisodes] = useState<BaseItemDto[]>([]);
  const [jellyfinError, setJellyfinError] = useState<string | null>(null);
  // True once the whole fetch chain below has finished (item, plus its
  // seasons/episodes/series where applicable), not just the item itself —
  // PageReveal waits on this so the episode list doesn't pop in after the hero.
  const [detailComplete, setDetailComplete] = useState(false);
  const [busy, setBusy] = useState(false);
  const [editSubtitlesOpen, setEditSubtitlesOpen] = useState(false);
  // The Series item itself, for Sonarr matching (see useArrItemMatch) —
  // when `item` IS the series this is just `item`; when `item` is a Season
  // (ProviderIds aren't reliably inherited onto season/episode DTOs across
  // Jellyfin versions/plugins) it's fetched separately via SeriesId so the
  // match always reads the series' own TVDB id.
  const [seriesForMatch, setSeriesForMatch] = useState<BaseItemDto | null>(null);
  // Bumped per season-episodes request (and on item change) so a slow
  // response for a season the user already clicked away from — or for the
  // previous item — can't overwrite the current episode list.
  const seasonRequestRef = useRef(0);

  // --- Watchlist ---
  const watchlist = useWatchlist();
  const { refresh: refreshWatchlist } = watchlist;
  const [watchlistEnabled, setWatchlistEnabled] = useState(DEFAULT_SETTINGS.watchlist_enabled);
  const [favoriteButtonEnabled, setFavoriteButtonEnabled] = useState(DEFAULT_SETTINGS.favorite_button_enabled);
  const [posterEnabled, setPosterEnabled] = useState(DEFAULT_SETTINGS.detail_poster_enabled);
  const [heroBackdropHeight, setHeroBackdropHeight] = useState(DEFAULT_SETTINGS.detail_hero_backdrop_height);
  useEffect(() => {
    getSettings()
      .then((s) => {
        setWatchlistEnabled(s.watchlist_enabled);
        setFavoriteButtonEnabled(s.favorite_button_enabled);
        setPosterEnabled(s.detail_poster_enabled);
        setHeroBackdropHeight(s.detail_hero_backdrop_height ?? DEFAULT_SETTINGS.detail_hero_backdrop_height);
      })
      .catch(() => {
        setWatchlistEnabled(DEFAULT_SETTINGS.watchlist_enabled);
        setFavoriteButtonEnabled(DEFAULT_SETTINGS.favorite_button_enabled);
        setPosterEnabled(DEFAULT_SETTINGS.detail_poster_enabled);
        setHeroBackdropHeight(DEFAULT_SETTINGS.detail_hero_backdrop_height);
      });
  }, []);
  // Re-checked per page, so returning here from the player reflects an
  // auto-removal straight away.
  useEffect(() => {
    if (!watchlistEnabled) return;
    void refreshWatchlist();
  }, [refreshWatchlist, itemId, tmdbIdParam, watchlistEnabled]);

  /** Builds the bookmark toggle for a title, or undefined when the feature is off in Settings; `entry` is what gets added when it isn't on the list yet. */
  function watchlistToggle(kind: WatchlistKind, entry: Omit<WatchlistEntry, "addedAt">): DetailWatchlistToggle | undefined {
    if (!watchlistEnabled) return undefined;
    const existing = watchlist.find(kind, entry);
    return {
      onList: existing != null,
      disabled: watchlist.watchlist === null,
      onToggle: () => (existing ? watchlist.remove(kind, entryKey(existing)) : watchlist.add(kind, entry)),
    };
  }

  // --- Seerr title state ---
  const { connection, loading: connectionLoading } = useArrConnection("seerr");
  const [seerrDetail, setSeerrDetail] = useState<SeerrMovieDetail | SeerrTvDetail | null>(null);
  const [seerrError, setSeerrError] = useState<string | null>(null);
  const [requestModalOpen, setRequestModalOpen] = useState(false);
  const [justRequested, setJustRequested] = useState(false);
  const [selectedSeerrSeason, setSelectedSeerrSeason] = useState<number | undefined>(undefined);
  const [seerrEpisodes, setSeerrEpisodes] = useState<SeerrEpisode[]>([]);
  const [seerrEpisodesLoading, setSeerrEpisodesLoading] = useState(false);
  const [seerrEpisodesError, setSeerrEpisodesError] = useState<string | null>(null);

  const seerrType: SeerrMediaType = mediaTypeParam === "tv" ? "tv" : "movie";
  const seerrTmdbId = Number(tmdbIdParam);

  useEffect(() => {
    if (isSeerrRoute || !session || !itemId) return;
    let cancelled = false;
    setItem(null);
    setSeasons([]);
    setSelectedSeasonId(undefined);
    setEpisodes([]);
    setSiblingEpisodes([]);
    setSeriesForMatch(null);
    setJellyfinError(null);
    setDetailComplete(false);
    const seasonRequest = ++seasonRequestRef.current;
    (async () => {
      try {
        const { api, userId } = session;
        const detail = await getItemDetail(api, userId, itemId);
        if (cancelled) return;
        setItem(detail);

        if (detail.Type === BaseItemKind.Series) {
          setSeriesForMatch(detail);
          const seasonList = await getChildItems(api, userId, itemId, [ItemSortBy.IndexNumber]);
          if (cancelled) return;
          setSeasons(seasonList);
          const firstUnwatched = seasonList.find((s) => (s.UserData?.UnplayedItemCount ?? 0) > 0);
          const defaultSeason = firstUnwatched ?? seasonList[0];
          if (defaultSeason?.Id) {
            setSelectedSeasonId(defaultSeason.Id);
            const eps = await getChildItems(api, userId, defaultSeason.Id, [ItemSortBy.IndexNumber]);
            if (cancelled) return;
            // The user may have picked another season while this loaded.
            if (seasonRequest === seasonRequestRef.current) setEpisodes(eps);
          }
        } else if (detail.Type === BaseItemKind.Season) {
          // Episodes and the parent series are independent — fetch together.
          const [eps, series] = await Promise.all([
            getChildItems(api, userId, itemId, [ItemSortBy.IndexNumber]),
            detail.SeriesId ? getItemDetail(api, userId, detail.SeriesId) : null,
          ]);
          if (cancelled) return;
          setEpisodes(eps);
          if (series) setSeriesForMatch(series);
        } else if (detail.Type === BaseItemKind.Episode) {
          const [siblings, series] = await Promise.all([
            detail.SeasonId ? getChildItems(api, userId, detail.SeasonId, [ItemSortBy.IndexNumber]) : null,
            detail.SeriesId ? getItemDetail(api, userId, detail.SeriesId) : null,
          ]);
          if (cancelled) return;
          if (siblings) setSiblingEpisodes(siblings);
          if (series) setSeriesForMatch(series);
        }
        if (!cancelled) setDetailComplete(true);
      } catch (err) {
        if (!cancelled) setJellyfinError(err instanceof Error ? err.message : String(err));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isSeerrRoute, session, itemId]);

  useEffect(() => {
    if (!isSeerrRoute || !connection || !seerrTmdbId) return;
    let cancelled = false;
    setSeerrDetail(null);
    setSeerrError(null);
    setSelectedSeerrSeason(undefined);
    setSeerrEpisodes([]);
    const fetch =
      seerrType === "tv" ? getTvDetails(connection.baseUrl, connection.apiKey, seerrTmdbId) : getMovieDetails(connection.baseUrl, connection.apiKey, seerrTmdbId);
    fetch
      .then((d) => {
        if (cancelled) return;
        setSeerrDetail(d);
        // Default to the first real season (season 0 is almost always
        // "Specials") — mirrors the Jellyfin branch defaulting to a
        // series' first season, minus the "first unwatched" preference
        // there's no UserData here to support.
        if (seerrType === "tv") {
          const tv = d as SeerrTvDetail;
          const firstSeason = tv.seasons.find((s) => s.seasonNumber > 0) ?? tv.seasons[0];
          if (firstSeason) setSelectedSeerrSeason(firstSeason.seasonNumber);
        }
      })
      .catch((err) => {
        if (!cancelled) setSeerrError(err instanceof Error ? err.message : String(err));
      });
    return () => {
      cancelled = true;
    };
  }, [isSeerrRoute, connection, seerrType, seerrTmdbId]);

  useEffect(() => {
    if (!isSeerrRoute || !connection || selectedSeerrSeason == null) return;
    let cancelled = false;
    setSeerrEpisodes([]);
    setSeerrEpisodesError(null);
    setSeerrEpisodesLoading(true);
    getTvSeasonDetails(connection.baseUrl, connection.apiKey, seerrTmdbId, selectedSeerrSeason)
      .then((d) => {
        if (!cancelled) setSeerrEpisodes(d.episodes);
      })
      .catch((err) => {
        if (!cancelled) setSeerrEpisodesError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (!cancelled) setSeerrEpisodesLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isSeerrRoute, connection, seerrTmdbId, selectedSeerrSeason]);

  // --- Rotten Tomatoes/IMDb ratings (via Seerr, when configured and its ratings option is on) ---
  // Fetched separately from the page's own data and never gating
  // PageReveal: Seerr scrapes RT/IMDb on demand, so this can be slow or
  // fail outright, and the scores just pop into the facts rail when (if) it
  // lands. Jellyfin side: only a movie's/series' own page — the scores are
  // per title, so showing a series' scores on a season/episode page would
  // misrepresent them.
  let ratingsTarget: { type: SeerrMediaType; tmdbId: number } | undefined;
  if (isSeerrRoute) {
    if (seerrTmdbId) ratingsTarget = { type: seerrType, tmdbId: seerrTmdbId };
  } else if (item?.Id === itemId && (item?.Type === BaseItemKind.Movie || item?.Type === BaseItemKind.Series)) {
    const tmdbId = providerId(item, "Tmdb");
    if (tmdbId) ratingsTarget = { type: item.Type === BaseItemKind.Movie ? "movie" : "tv", tmdbId };
  }
  const ratingsType = ratingsTarget?.type;
  const ratingsTmdbId = ratingsTarget?.tmdbId;
  const [ratings, setRatings] = useState<SeerrRatings | undefined>(undefined);

  useEffect(() => {
    setRatings(undefined);
    if (!connection || !ratingsType || !ratingsTmdbId) return;
    let cancelled = false;
    // Seerr's "Show ratings" setting (Settings → Server connections) —
    // getArrConfig is cached, so this costs nothing beyond the first read.
    getArrConfig()
      .then((config) =>
        config.seerr?.show_ratings === false
          ? undefined
          : getRatings(connection.baseUrl, connection.apiKey, ratingsType, ratingsTmdbId),
      )
      .then((r) => {
        if (!cancelled) setRatings(r);
      })
      .catch((err) => {
        // Best-effort — no ratings is the same as Seerr finding none.
        console.warn("[itemDetail] loading ratings failed", ratingsType, ratingsTmdbId, err);
      });
    return () => {
      cancelled = true;
    };
  }, [connection, ratingsType, ratingsTmdbId]);

  async function handleSelectSeason(seasonId: string) {
    if (!session || seasonId === selectedSeasonId) return;
    const request = ++seasonRequestRef.current;
    setSelectedSeasonId(seasonId);
    try {
      const eps = await getChildItems(session.api, session.userId, seasonId, [ItemSortBy.IndexNumber]);
      if (request === seasonRequestRef.current) setEpisodes(eps);
    } catch (err) {
      console.error("[itemDetail] loading season episodes failed", seasonId, err);
    }
  }

  async function togglePlayed() {
    if (!session || !item?.Id) return;
    setBusy(true);
    try {
      const played = item.UserData?.Played;
      if (played) {
        await markUnplayed(session.api, session.userId, item.Id);
      } else {
        await markPlayed(session.api, session.userId, item.Id);
      }
      const refreshed = await getItemDetail(session.api, session.userId, item.Id);
      setItem(refreshed);
    } finally {
      setBusy(false);
    }
  }

  async function toggleFavorite() {
    if (!session || !item?.Id) return;
    setBusy(true);
    try {
      await markFavorite(session.api, session.userId, item.Id, !item.UserData?.IsFavorite);
      const refreshed = await getItemDetail(session.api, session.userId, item.Id);
      setItem(refreshed);
    } finally {
      setBusy(false);
    }
  }

  /** Re-fetches the item after a subtitle download/delete, so MediaInfoSection and the dialog's own "current subtitles" list pick up the change. */
  async function refreshAfterSubtitleChange() {
    if (!session || !item?.Id) return;
    const refreshed = await getItemDetail(session.api, session.userId, item.Id);
    setItem(refreshed);
  }

  const nextEpisode = useMemo(() => {
    if (!item || item.Type !== BaseItemKind.Episode || item.IndexNumber == null) return undefined;
    return siblingEpisodes.find((e) => (e.IndexNumber ?? -1) === item.IndexNumber! + 1);
  }, [item, siblingEpisodes]);

  const moreFromSeason = useMemo(() => {
    if (!item) return [];
    return siblingEpisodes.filter((e) => e.Id !== item.Id);
  }, [item, siblingEpisodes]);

  // --- Sonarr/Radarr match (see useArrItemMatch) — looked up unconditionally
  // (both hooks internally no-op when there's nothing to match), so this
  // page's hook order stays stable across routes/item types per the rules
  // of hooks. `seriesForMatch` covers both the Series page itself and a
  // Season page (resolved via SeriesId, see the load effect above); `item`
  // covers the Movie page directly.
  const { match: sonarrMatch } = useSonarrMatch(seriesForMatch);
  const { match: radarrMatch } = useRadarrMatch(item);
  const [arrSearchState, setArrSearchState] = useState<"idle" | "searching" | "done">("idle");
  // Which interactive-search modal (if any) is open — a specific Sonarr
  // episode's release list, or the Radarr movie's. Sonarr has no "whole
  // series" interactive search of its own (its webUI only offers it per
  // episode or per season, never fanning every episode's releases out at
  // once), so the hero's Sonarr interactive-search action isn't offered for
  // a series — only automatic search is (see DetailArrLink/arrLink below).
  const [interactiveSearchEpisodeId, setInteractiveSearchEpisodeId] = useState<number | null>(null);
  const [movieInteractiveSearchOpen, setMovieInteractiveSearchOpen] = useState(false);

  async function handleArrAutoSearch() {
    if (!sonarrMatch && !radarrMatch) return;
    setArrSearchState("searching");
    try {
      if (sonarrMatch) {
        await searchSeries(sonarrMatch.connection.baseUrl, sonarrMatch.connection.apiKey, sonarrMatch.series.id);
      } else if (radarrMatch) {
        await searchMovie(radarrMatch.connection.baseUrl, radarrMatch.connection.apiKey, radarrMatch.movie.id);
      }
      setArrSearchState("done");
      setTimeout(() => setArrSearchState((s) => (s === "done" ? "idle" : s)), 2500);
    } catch {
      // Best-effort — same as the dedicated Sonarr/Radarr detail screens,
      // which also swallow this into just resetting the button rather than
      // surfacing a banner for a background search kickoff.
      setArrSearchState("idle");
    }
  }

  // This screen is always fullBleed (DetailHero runs flush to the top),
  // including the loading/error states below — called unconditionally,
  // before any early return, per the rules of hooks.
  useFullBleed(true);

  if (!session) return null;

  // --- Seerr route ---
  if (isSeerrRoute) {
    if (connectionLoading) return <PageReveal ready={false}>{null}</PageReveal>;
    if (!connection) {
      return (
        <p className="px-8 pt-20 text-text-muted">
          Seerr isn't configured. Set it up in Settings to request titles.
        </p>
      );
    }
    if (seerrError) return <p className="px-8 pt-20 text-sm text-danger">{seerrError}</p>;
    if (!seerrDetail) return <PageReveal ready={false}>{null}</PageReveal>;

    const tv = seerrType === "tv" ? (seerrDetail as SeerrTvDetail) : undefined;
    const existingSeasonStatus = new Map((seerrDetail.mediaInfo?.seasons ?? []).map((s) => [s.seasonNumber, s.status]));
    const vm = fromSeerrDetail(seerrDetail, seerrType, {
      justRequested,
      onRequest: () => setRequestModalOpen(true),
    });
    vm.ratings = ratings;
    const seerrTitle = tv ? tv.name : (seerrDetail as SeerrMovieDetail).title;
    const seerrDate = tv ? tv.firstAirDate : (seerrDetail as SeerrMovieDetail).releaseDate;
    // Seerr records the Jellyfin item id once it has matched the title to the library.
    const seerrJellyfinId = seerrDetail.mediaInfo?.jellyfinMediaId;
    vm.watchlist = watchlistToggle(tv ? "series" : "movie", {
      jellyfinId: typeof seerrJellyfinId === "string" && seerrJellyfinId ? seerrJellyfinId : undefined,
      tmdbId: seerrTmdbId,
      title: seerrTitle || "Untitled",
      year: seerrDate ? Number(seerrDate.slice(0, 4)) || undefined : undefined,
      posterPath: (tv ?? (seerrDetail as SeerrMovieDetail)).posterPath,
      backdropPath: seerrDetail.backdropPath,
    });

    return (
      <PageReveal ready heroImage={vm.backdropUrl}>
        <div className="flex flex-col gap-12 pb-16">
          <DetailHero
            vm={vm}
            busy={false}
            onTogglePlayed={() => {}}
            onToggleFavorite={() => {}}
            favoriteButtonEnabled={favoriteButtonEnabled}
            posterEnabled={posterEnabled}
            backdropHeightRem={heroBackdropHeight}
          />

          <div className="relative flex flex-col gap-12 px-14">
            <SynopsisSection vm={vm} />

            {/* Episode list (TV only) — season tabs above a single episode list, same layout as the Jellyfin series page's Episodes section. */}
            {seerrType === "tv" && vm.seasons.length > 0 && (
              <section className="flex flex-col gap-4">
                <div className="flex flex-wrap items-baseline justify-between gap-4">
                  <h2 className="font-serif text-xl font-medium tracking-tight text-text">Episodes</h2>
                  {vm.seasons.length > 1 && (
                    <div className="flex flex-wrap gap-2">
                      {vm.seasons.map((s) => (
                        <button
                          key={s.id}
                          onClick={() => setSelectedSeerrSeason(Number(s.id))}
                          className={`rounded-full px-4 py-1.5 text-[13px] font-semibold transition-colors ${
                            Number(s.id) === selectedSeerrSeason
                              ? "bg-accent text-white"
                              : "border border-border text-text-muted hover:border-text-faint hover:text-text"
                          }`}
                        >
                          {s.name}
                          {s.statusLabel && <span className="ml-1.5 text-text-faint">· {s.statusLabel}</span>}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                {seerrEpisodesError && <p className="text-sm text-danger">{seerrEpisodesError}</p>}
                {seerrEpisodesLoading && <p className="text-sm text-text-muted">Loading episodes…</p>}
                {!seerrEpisodesLoading && !seerrEpisodesError && (
                  <div className="flex flex-col">
                    {seerrEpisodes.map((ep) => (
                      <SeerrEpisodeRow key={ep.id} episode={ep} />
                    ))}
                  </div>
                )}
              </section>
            )}

            <SeerrCastRail cast={vm.cast} />
          </div>
        </div>

        {requestModalOpen && (
          <SeerrRequestModal
            baseUrl={connection.baseUrl}
            apiKey={connection.apiKey}
            tmdbId={seerrTmdbId}
            mediaType={seerrType}
            title={vm.title}
            seasons={tv?.seasons as SeerrSeasonDetail[] | undefined}
            existingSeasonStatus={existingSeasonStatus}
            onClose={() => setRequestModalOpen(false)}
            onRequested={() => {
              setRequestModalOpen(false);
              setJustRequested(true);
            }}
          />
        )}
      </PageReveal>
    );
  }

  // --- Jellyfin route ---
  if (jellyfinError) {
    return <p className="px-8 pt-20 text-sm text-danger">{jellyfinError}</p>;
  }

  if (!item) {
    return <PageReveal ready={false}>{null}</PageReveal>;
  }

  const backdropUrl = getJellyfinBackdropUrl(session.api, item, heroImageWidth());
  const isPlayable = item.Type === BaseItemKind.Movie || item.Type === BaseItemKind.Episode;
  const isSeries = item.Type === BaseItemKind.Series;
  const isSeason = item.Type === BaseItemKind.Season;
  const isEpisode = item.Type === BaseItemKind.Episode;

  // Hero-level Sonarr/Radarr link + search actions — only on the series'
  // own page (not a season/episode page) and the movie's own page, per the
  // feature request: a link to that title's page on this app's own
  // Sonarr/Radarr screens (/sonarr/series/:id, /radarr/movie/:id — not
  // Sonarr/Radarr's external web UI), plus automatic and interactive search
  // for the whole series/movie.
  function sonarrEpisodeIdFor(ep: BaseItemDto): number | undefined {
    return findSonarrEpisode(sonarrMatch, ep)?.id;
  }

  let arrLink: DetailArrLink | undefined;
  if (isSeries && sonarrMatch) {
    arrLink = {
      kind: "sonarr",
      to: `/sonarr/series/${sonarrMatch.series.id}`,
      onAutoSearch: handleArrAutoSearch,
      searching: arrSearchState === "searching",
    };
  } else if (item.Type === BaseItemKind.Movie && radarrMatch) {
    arrLink = {
      kind: "radarr",
      to: `/radarr/movie/${radarrMatch.movie.id}`,
      onAutoSearch: handleArrAutoSearch,
      onInteractiveSearch: () => setMovieInteractiveSearchOpen(true),
      searching: arrSearchState === "searching",
    };
  } else {
    const episodeSonarrId = isEpisode ? sonarrEpisodeIdFor(item) : undefined;
    if (episodeSonarrId != null) {
      arrLink = {
        kind: "episode",
        onInteractiveSearch: () => setInteractiveSearchEpisodeId(episodeSonarrId),
      };
    }
  }

  const vm = fromJellyfinItem(item, {
    isPlayable,
    onPlay: () => navigate(`/play/${item.Id}?returnTo=${encodeURIComponent(location.pathname + location.search)}`),
    arrLink,
  });
  vm.backdropUrl = backdropUrl;
  vm.posterUrl =
    isEpisode || isSeason ? undefined : getImageUrl(session.api, item, { maxWidth: heroPosterImageWidth() });
  vm.ratings = ratings;
  const kind = watchlistKindOf(item);
  if (kind && item.Id) {
    vm.watchlist = watchlistToggle(kind, {
      jellyfinId: item.Id,
      tmdbId: providerId(item, "Tmdb"),
      title: item.Name ?? "Untitled",
      year: item.ProductionYear ?? undefined,
    });
  }
  const mediaInfo = isPlayable ? getMediaInfoSummary(item) : undefined;

  return (
    <PageReveal ready={detailComplete} heroImage={backdropUrl} className="flex flex-col gap-12 pb-16">
      <DetailHero
        vm={vm}
        busy={busy}
        onTogglePlayed={togglePlayed}
        onToggleFavorite={toggleFavorite}
        favoriteButtonEnabled={favoriteButtonEnabled}
        posterEnabled={posterEnabled}
        backdropHeightRem={heroBackdropHeight}
      />

      <div className="relative flex flex-col gap-12 px-14">
        {/* Media Info (movies + episodes only — the file-backed, playable item types) */}
        {isPlayable && mediaInfo && (
          <MediaInfoSection info={mediaInfo} onEditSubtitles={() => setEditSubtitlesOpen(true)} />
        )}

        {/* Synopsis + facts rail (movies, series, seasons — episodes keep their overview in the hero, so vm.overview is unset there) */}
        <SynopsisSection vm={vm} />

        {/* Episode-only facts rail (director/writer/series) */}
        {isEpisode && (item.People?.length || item.SeriesName) ? (
          <div className="flex flex-wrap gap-16 border-b border-border pb-10">
            <div className="flex min-w-[10rem] flex-1 flex-wrap gap-16">
              {item.People?.filter((p) => p.Type === PersonKind.Director).length ? (
                <div>
                  <p className="mb-1 text-xs font-semibold uppercase tracking-[0.1em] text-text-faint">Director</p>
                  <p className="text-[15px] font-medium text-text">
                    {item.People!.filter((p) => p.Type === PersonKind.Director).map((p) => p.Name).join(", ")}
                  </p>
                </div>
              ) : null}
              {item.People?.filter((p) => p.Type === PersonKind.Writer).length ? (
                <div>
                  <p className="mb-1 text-xs font-semibold uppercase tracking-[0.1em] text-text-faint">Writer</p>
                  <p className="text-[15px] font-medium text-text">
                    {item.People!.filter((p) => p.Type === PersonKind.Writer).map((p) => p.Name).join(", ")}
                  </p>
                </div>
              ) : null}
            </div>
          </div>
        ) : null}

        {/* Up Next (episode only) */}
        {isEpisode && nextEpisode && (
          <section className="flex flex-col gap-4">
            <h2 className="font-serif text-xl font-medium tracking-tight text-text">Up Next</h2>
            <div className="max-w-2xl">
              <EpisodeRow api={session.api} episode={nextEpisode} />
            </div>
          </section>
        )}

        {/* Seasons (series only) */}
        {isSeries && seasons.length > 0 && (
          <section className="flex flex-col gap-4">
            <h2 className="font-serif text-xl font-medium tracking-tight text-text">Seasons</h2>
            <div className="-mx-4 -my-4 flex gap-4 overflow-x-auto px-4 py-4">
              {seasons.map((season) => (
                <MediaCard key={season.Id} api={session.api} item={season} aspect="portrait" />
              ))}
            </div>
          </section>
        )}

        {/* Episode list (series + season) */}
        {(isSeries || isSeason) && episodes.length > 0 && (
          <section className="flex flex-col gap-4">
            <div className="flex flex-wrap items-baseline justify-between gap-4">
              <h2 className="font-serif text-xl font-medium tracking-tight text-text">Episodes</h2>
              {isSeries && seasons.length > 1 && (
                <div className="flex flex-wrap gap-2">
                  {seasons.map((season) => (
                    <button
                      key={season.Id}
                      onClick={() => season.Id && handleSelectSeason(season.Id)}
                      className={`rounded-full px-4 py-1.5 text-[13px] font-semibold transition-colors ${
                        season.Id === selectedSeasonId
                          ? "bg-accent text-white"
                          : "border border-border text-text-muted hover:border-text-faint hover:text-text"
                      }`}
                    >
                      {season.Name}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div className="flex flex-col">
              {episodes.map((ep) => (
                <EpisodeRow
                  key={ep.Id}
                  api={session.api}
                  episode={ep}
                  sonarrEpisodeId={sonarrEpisodeIdFor(ep)}
                  onInteractiveSearch={setInteractiveSearchEpisodeId}
                />
              ))}
            </div>
          </section>
        )}

        {/* More from this season (episode only) */}
        {isEpisode && moreFromSeason.length > 0 && (
          <section className="flex flex-col gap-4">
            <h2 className="font-serif text-xl font-medium tracking-tight text-text">More from this season</h2>
            <div className="-mx-4 -my-4 flex gap-4 overflow-x-auto px-4 py-4">
              {moreFromSeason.map((ep) => (
                <MediaCard key={ep.Id} api={session.api} item={ep} aspect="wide" />
              ))}
            </div>
          </section>
        )}

        {/* Cast */}
        {item.People && item.People.length > 0 && <CastRail api={session.api} people={item.People} />}
      </div>

      {sonarrMatch && interactiveSearchEpisodeId != null && (
        <SonarrInteractiveSearchModal
          baseUrl={sonarrMatch.connection.baseUrl}
          apiKey={sonarrMatch.connection.apiKey}
          episodeId={interactiveSearchEpisodeId}
          episodeTitle={
            sonarrMatch.episodes.find((e) => e.id === interactiveSearchEpisodeId)?.title ?? "Episode"
          }
          onClose={() => setInteractiveSearchEpisodeId(null)}
        />
      )}

      {radarrMatch && movieInteractiveSearchOpen && (
        <RadarrInteractiveSearchModal
          baseUrl={radarrMatch.connection.baseUrl}
          apiKey={radarrMatch.connection.apiKey}
          movieId={radarrMatch.movie.id}
          movieTitle={radarrMatch.movie.title}
          onClose={() => setMovieInteractiveSearchOpen(false)}
        />
      )}

      {editSubtitlesOpen && item?.Id && (
        <EditSubtitlesModal
          api={session.api}
          itemId={item.Id}
          itemTitle={vm.title}
          mediaStreams={item.MediaSources?.[0]?.MediaStreams ?? item.MediaStreams ?? []}
          runtimeTicks={item.RunTimeTicks}
          onClose={() => setEditSubtitlesOpen(false)}
          onChanged={refreshAfterSubtitleChange}
        />
      )}
    </PageReveal>
  );
}
