import { useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import type { BaseItemDto } from "@jellyfin/sdk/lib/generated-client/models";
import { BaseItemKind } from "@jellyfin/sdk/lib/generated-client/models/base-item-kind";
import { ItemSortBy } from "@jellyfin/sdk/lib/generated-client/models/item-sort-by";
import { PersonKind } from "@jellyfin/sdk/lib/generated-client/models/person-kind";
import AppShell from "../components/AppShell";
import CastRail from "../components/CastRail";
import EpisodeRow from "../components/EpisodeRow";
import MediaCard from "../components/MediaCard";
import { useAuth } from "../lib/AuthContext";
import { formatRuntime, joinMeta } from "../lib/format";
import { getBackdropUrl } from "../lib/images";
import { getChildItems, getItemDetail, markFavorite, markPlayed, markUnplayed } from "../lib/library";

/** Rounded icon button for the hero's secondary actions (watchlist/favorite/watched toggle). */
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
  return (
    <button
      onClick={onClick}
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

/** Large editorial hero shared by every item kind: backdrop, breadcrumb/eyebrow, title, meta line, actions. */
function DetailHero({
  item,
  backdropUrl,
  eyebrow,
  breadcrumb,
  title,
  isPlayable,
  busy,
  onPlay,
  onTogglePlayed,
  onToggleFavorite,
}: {
  item: BaseItemDto;
  backdropUrl: string | undefined;
  eyebrow?: string;
  breadcrumb?: ReactNode;
  title: string;
  isPlayable: boolean;
  busy: boolean;
  onPlay: () => void;
  onTogglePlayed: () => void;
  onToggleFavorite: () => void;
}) {
  const resumable = isPlayable && Boolean(item.UserData?.PlaybackPositionTicks);
  const progress = item.UserData?.PlayedPercentage;
  const runtimeTicks = item.RunTimeTicks;
  const positionTicks = item.UserData?.PlaybackPositionTicks;
  const remainingLabel =
    resumable && runtimeTicks ? formatRuntime(runtimeTicks - (positionTicks ?? 0)) : undefined;

  return (
    <div className="relative h-[32rem] flex-shrink-0 overflow-hidden">
      {backdropUrl ? (
        <img src={backdropUrl} alt="" className="absolute inset-0 h-full w-full object-cover object-top" />
      ) : (
        <div className="absolute inset-0 bg-surface-raised" />
      )}
      <div className="absolute inset-0 bg-gradient-to-t from-bg via-bg/40 to-bg/15" />
      <div className="absolute inset-0 bg-gradient-to-r from-bg/95 via-bg/30 to-transparent" />

      <div className="absolute bottom-14 left-14 flex max-w-2xl flex-col gap-4">
        {breadcrumb ? (
          breadcrumb
        ) : eyebrow ? (
          <span className="text-xs font-semibold uppercase tracking-[0.16em] text-accent">{eyebrow}</span>
        ) : null}

        <h1 className="font-serif text-[2.75rem] font-semibold leading-[1.05] tracking-tight text-text">{title}</h1>

        <p className="text-[15px] text-text-muted">
          {joinMeta(
            item.ProductionYear,
            formatRuntime(item.RunTimeTicks),
            item.OfficialRating,
            item.CommunityRating ? `★ ${item.CommunityRating.toFixed(1)}` : undefined,
          )}
        </p>

        {item.Overview && (
          <p className="max-w-lg text-[15px] leading-relaxed text-text-muted/90 line-clamp-2">{item.Overview}</p>
        )}

        <div className="mt-1.5 flex items-center gap-3.5">
          {isPlayable && (
            <button
              onClick={onPlay}
              className="flex items-center gap-2.5 rounded-full bg-text px-6 py-3 text-sm font-semibold text-bg transition-opacity hover:opacity-90"
            >
              <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor">
                <path d="M3 2.5v11l10-5.5-10-5.5z" />
              </svg>
              {resumable ? `Resume${remainingLabel ? ` — ${remainingLabel} left` : ""}` : "Play"}
            </button>
          )}
          <IconButton
            active={item.UserData?.IsFavorite}
            onClick={onToggleFavorite}
            disabled={busy}
            title={item.UserData?.IsFavorite ? "Remove from favorites" : "Add to favorites"}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill={item.UserData?.IsFavorite ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.8">
              <path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.6l-1-1a5.5 5.5 0 0 0-7.8 7.8l1 1L12 21l7.8-7.8 1-1a5.5 5.5 0 0 0 0-7.6z" />
            </svg>
          </IconButton>
          <IconButton
            active={item.UserData?.Played}
            onClick={onTogglePlayed}
            disabled={busy}
            title={item.UserData?.Played ? "Mark unwatched" : "Mark watched"}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
              <path d="M20 6L9 17l-5-5" />
            </svg>
          </IconButton>

          {resumable && typeof progress === "number" && (
            <div className="ml-1.5 h-[3px] w-40 overflow-hidden rounded-full bg-white/15">
              <div className="h-full bg-accent" style={{ width: `${progress}%` }} />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/** Director/writers/studio facts rail shown beside the synopsis. */
function FactsRail({ item }: { item: BaseItemDto }) {
  const people = item.People ?? [];
  const directors = people.filter((p) => p.Type === PersonKind.Director).map((p) => p.Name);
  const writers = people.filter((p) => p.Type === PersonKind.Writer).map((p) => p.Name);
  const studios = item.Studios?.map((s) => s.Name) ?? [];

  const facts: Array<[string, string]> = [];
  if (directors.length > 0) facts.push(["Director" + (directors.length > 1 ? "s" : ""), directors.join(", ")]);
  if (writers.length > 0) facts.push(["Writer" + (writers.length > 1 ? "s" : ""), writers.join(", ")]);
  if (studios.length > 0) facts.push(["Studio", studios.join(", ")]);
  if (item.PremiereDate) {
    facts.push(["Release", new Date(item.PremiereDate).toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" })]);
  }

  if (facts.length === 0) return null;

  return (
    <div className="flex min-w-[16rem] flex-1 flex-col gap-5 border-l border-border pl-10">
      {facts.map(([label, value]) => (
        <div key={label}>
          <p className="mb-1 text-xs font-semibold uppercase tracking-[0.1em] text-text-faint">{label}</p>
          <p className="text-[15px] font-medium text-text">{value}</p>
        </div>
      ))}
    </div>
  );
}

/** Detail page for a movie, series, season, or episode, with seasons/episodes browsing. */
export default function ItemDetailScreen() {
  const { itemId } = useParams<{ itemId: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const { session } = useAuth();
  const [item, setItem] = useState<BaseItemDto | null>(null);
  const [seasons, setSeasons] = useState<BaseItemDto[]>([]);
  const [selectedSeasonId, setSelectedSeasonId] = useState<string | undefined>(undefined);
  const [episodes, setEpisodes] = useState<BaseItemDto[]>([]);
  const [siblingEpisodes, setSiblingEpisodes] = useState<BaseItemDto[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!session || !itemId) return;
    let cancelled = false;
    setItem(null);
    setSeasons([]);
    setSelectedSeasonId(undefined);
    setEpisodes([]);
    setSiblingEpisodes([]);
    setError(null);
    (async () => {
      try {
        const { api, userId } = session;
        const detail = await getItemDetail(api, userId, itemId);
        if (cancelled) return;
        setItem(detail);

        if (detail.Type === BaseItemKind.Series) {
          const seasonList = await getChildItems(api, userId, itemId, [ItemSortBy.IndexNumber]);
          if (cancelled) return;
          setSeasons(seasonList);
          const firstUnwatched = seasonList.find((s) => (s.UserData?.UnplayedItemCount ?? 0) > 0);
          const defaultSeason = firstUnwatched ?? seasonList[0];
          if (defaultSeason?.Id) {
            setSelectedSeasonId(defaultSeason.Id);
            const eps = await getChildItems(api, userId, defaultSeason.Id, [ItemSortBy.IndexNumber]);
            if (!cancelled) setEpisodes(eps);
          }
        } else if (detail.Type === BaseItemKind.Season) {
          const eps = await getChildItems(api, userId, itemId, [ItemSortBy.IndexNumber]);
          if (!cancelled) setEpisodes(eps);
        } else if (detail.Type === BaseItemKind.Episode && detail.SeasonId) {
          const siblings = await getChildItems(api, userId, detail.SeasonId, [ItemSortBy.IndexNumber]);
          if (!cancelled) setSiblingEpisodes(siblings);
        }
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [session, itemId]);

  async function handleSelectSeason(seasonId: string) {
    if (!session || seasonId === selectedSeasonId) return;
    setSelectedSeasonId(seasonId);
    const eps = await getChildItems(session.api, session.userId, seasonId, [ItemSortBy.IndexNumber]);
    setEpisodes(eps);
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

  const nextEpisode = useMemo(() => {
    if (!item || item.Type !== BaseItemKind.Episode || item.IndexNumber == null) return undefined;
    return siblingEpisodes.find((e) => (e.IndexNumber ?? -1) === item.IndexNumber! + 1);
  }, [item, siblingEpisodes]);

  const moreFromSeason = useMemo(() => {
    if (!item) return [];
    return siblingEpisodes.filter((e) => e.Id !== item.Id);
  }, [item, siblingEpisodes]);

  if (!session) return null;

  if (error) {
    return (
      <AppShell>
        <p className="text-sm text-danger">{error}</p>
      </AppShell>
    );
  }

  if (!item) {
    return (
      <AppShell>
        <p className="text-text-muted">Loading…</p>
      </AppShell>
    );
  }

  const backdropUrl = getBackdropUrl(session.api, item);
  const isPlayable = item.Type === BaseItemKind.Movie || item.Type === BaseItemKind.Episode;
  const isSeries = item.Type === BaseItemKind.Series;
  const isSeason = item.Type === BaseItemKind.Season;
  const isEpisode = item.Type === BaseItemKind.Episode;

  // --- Hero content varies by kind ---
  let heroTitle = item.Name ?? "";
  let heroEyebrow: string | undefined;
  let heroBreadcrumb: ReactNode | undefined;

  if (isSeries) {
    heroEyebrow = (item.Status ?? "Series").toUpperCase();
  } else if (isSeason) {
    heroTitle = item.SeriesName ? `${item.SeriesName}` : item.Name ?? "";
    heroEyebrow = item.Name ?? undefined;
  } else if (isEpisode) {
    const seasonTag =
      item.ParentIndexNumber != null ? `Season ${item.ParentIndexNumber}` : undefined;
    const episodeTag = item.IndexNumber != null ? `Episode ${item.IndexNumber}` : undefined;
    heroBreadcrumb = (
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
    heroEyebrow = "Movie";
  }

  return (
    <AppShell fullBleed>
      <div className="flex flex-col gap-12 pb-16">
        <DetailHero
          item={item}
          backdropUrl={backdropUrl}
          eyebrow={heroEyebrow}
          breadcrumb={heroBreadcrumb}
          title={heroTitle}
          isPlayable={isPlayable}
          busy={busy}
          onPlay={() =>
            navigate(`/play/${item.Id}?returnTo=${encodeURIComponent(location.pathname + location.search)}`)
          }
          onTogglePlayed={togglePlayed}
          onToggleFavorite={toggleFavorite}
        />

        <div className="flex flex-col gap-12 px-14">
          {/* Synopsis + facts rail (movies, series, seasons — episodes keep their overview in the hero) */}
          {!isEpisode && item.Overview && (
            <div className="flex flex-wrap gap-16">
              <div className="min-w-0 flex-[2_1_35rem]">
                <h2 className="mb-4 font-serif text-xl font-medium tracking-tight text-text">Synopsis</h2>
                <p className="max-w-2xl text-[15.5px] leading-relaxed text-text-muted">{item.Overview}</p>
                {item.Genres && item.Genres.length > 0 && (
                  <div className="mt-4 flex flex-wrap gap-2">
                    {item.Genres.map((genre) => (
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
              <FactsRail item={item} />
            </div>
          )}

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
                  <EpisodeRow key={ep.Id} api={session.api} episode={ep} />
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
      </div>
    </AppShell>
  );
}
