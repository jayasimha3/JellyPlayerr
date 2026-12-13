import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import type { Api } from "@jellyfin/sdk";
import type { BaseItemDto } from "@jellyfin/sdk/lib/generated-client/models";
import { CollectionType } from "@jellyfin/sdk/lib/generated-client/models/collection-type";
import { OutboundWebSocketMessageType } from "@jellyfin/sdk/lib/websocket";
import HeroBanner, { getHeroBackdropUrl } from "../components/HeroBanner";
import PageReveal from "../components/ui/PageReveal";
import ShelfRow, { Shelf } from "../components/ShelfRow";
import ShelfTabs from "../components/ShelfTabs";
import SeerrResultCard from "../components/search/SeerrResultCard";
import ComingUpStrip from "../components/home/ComingUpStrip";
import RecentActivityPanel from "../components/home/RecentActivityPanel";
import WatchlistHomePanel from "../components/watchlist/WatchlistHomePanel";
import { useAuth } from "../lib/AuthContext";
import { useWatchlist } from "../lib/WatchlistContext";
import { useArrHomeActivity } from "../lib/useArrHomeActivity";
import { useSeerrTrending } from "../lib/useSeerrTrending";
import { getLatestMedia, getNextUp, getResumeItems, getUserViews } from "../lib/library";
import { useFullBleed } from "../lib/useFullBleed";
import { getSettings, DEFAULT_SETTINGS, type AppSettings } from "../lib/settingsStore";
import { hideSplash } from "../lib/splash";

/** Collapses a burst of LibraryChanged/UserDataChanged messages (e.g. a season import, or scrubbing playback) into one refetch. */
const SOCKET_REFRESH_DEBOUNCE_MS = 1500;

/** One library's Recently Added feed — a tab on the Recently Added shelf. */
interface LibraryLatest {
  id: string;
  name: string;
  collectionType: string;
  items: BaseItemDto[];
}

/** Merges libraries' feeds into one newest-first list (ISO DateCreated strings sort lexically). */
function mergeLatest(libs: LibraryLatest[], limit = 24): BaseItemDto[] {
  return libs
    .flatMap((l) => l.items)
    .sort((a, b) => (b.DateCreated ?? "").localeCompare(a.DateCreated ?? ""))
    .slice(0, limit);
}

interface Shelves {
  resume: BaseItemDto[];
  nextUp: BaseItemDto[];
  /** Across all libraries — only the hero's last-resort pick uses this. */
  latest: BaseItemDto[];
  libraries: LibraryLatest[];
}

/** Libraries that get a Recently Added tab, like Jellyfin web's per-library "Recently Added in X" rows. */
const LATEST_COLLECTION_TYPES: ReadonlySet<string> = new Set([CollectionType.Tvshows, CollectionType.Movies]);

async function getLibraryLatest(api: Api, userId: string): Promise<LibraryLatest[]> {
  const views = (await getUserViews(api, userId)).filter(
    (v) => v.Id && v.CollectionType && LATEST_COLLECTION_TYPES.has(v.CollectionType),
  );
  const libraries = await Promise.all(
    views.map(async (v) => ({
      id: v.Id!,
      name: v.Name ?? "Library",
      collectionType: v.CollectionType!,
      items: await getLatestMedia(api, userId, v.Id!),
    })),
  );
  return libraries.filter((l) => l.items.length > 0);
}

/** Recently Added's merged-libraries tab key — can't collide with a library id (those are GUIDs). */
const ALL_LIBRARIES_TAB = "all";

type TrendingFilter = "all" | "movie" | "tv";

const TRENDING_TABS: { key: TrendingFilter; label: string }[] = [
  { key: "all", label: "All" },
  { key: "movie", label: "Movies" },
  { key: "tv", label: "Series" },
];

/**
 * Home: an editorial hero (Continue Watching → Next Up → Recently Added
 * fallback), Next Up beside the watchlist's top 3, the Sonarr/Radarr
 * activity row, then two tabbed shelves — Recently Added (one tab per
 * library) and Seerr's Trending — so adding feeds doesn't push everything
 * further below the fold.
 */
export default function HomeScreen() {
  const { session } = useAuth();
  const [shelves, setShelves] = useState<Shelves | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [libraryTab, setLibraryTab] = useState<string | null>(null);
  const [trendingTab, setTrendingTab] = useState<TrendingFilter>("all");
  const arrActivity = useArrHomeActivity();
  const { items: trending, settled: trendingSettled } = useSeerrTrending();
  const { watchlist, error: watchlistError, refresh: refreshWatchlist } = useWatchlist();
  const [homeSettings, setHomeSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [settingsLoaded, setSettingsLoaded] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const onShown = useCallback(() => setRevealed(true), []);
  useFullBleed(true);

  // Re-read on every mount (not just app startup) so toggling a row in
  // Settings and navigating back to Home picks it up immediately.
  useEffect(() => {
    getSettings()
      .then(setHomeSettings)
      .catch(() => setHomeSettings(DEFAULT_SETTINGS))
      .finally(() => setSettingsLoaded(true));
  }, []);

  // Home is where the player usually returns to — re-check so anything just started drops off.
  useEffect(() => {
    if (!homeSettings.watchlist_enabled) return;
    void refreshWatchlist();
  }, [refreshWatchlist, homeSettings.watchlist_enabled]);

  useEffect(() => {
    if (!session) return;
    const { api, userId } = session;
    let cancelled = false;

    async function load() {
      try {
        const [resume, nextUp, latest, libraries] = await Promise.all([
          getResumeItems(api, userId),
          getNextUp(api, userId),
          getLatestMedia(api, userId),
          getLibraryLatest(api, userId),
        ]);
        if (!cancelled) setShelves({ resume, nextUp, latest, libraries });
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      }
    }

    load();

    // LibraryChanged covers Recently Added/libraries picking up new media;
    // UserDataChanged covers watched/progress state, which feeds Resume and Next Up.
    // Both can fire in bursts (a season import, scrubbing playback), so debounce to one refetch.
    let debounceTimer: ReturnType<typeof setTimeout> | undefined;
    const scheduleReload = () => {
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(load, SOCKET_REFRESH_DEBOUNCE_MS);
    };
    const unsubscribe = api.subscribe(
      [OutboundWebSocketMessageType.LibraryChanged, OutboundWebSocketMessageType.UserDataChanged],
      scheduleReload,
    );

    return () => {
      cancelled = true;
      clearTimeout(debounceTimer);
      unsubscribe();
    };
  }, [session]);

  // The launch splash stays up until every section has its first data, not
  // just the main shelves — see lib/splash.ts. Later visits to Home are
  // unaffected (hideSplash is a no-op once released).
  const arrSettled = !homeSettings.home_show_arr_activity || arrActivity.days !== null || arrActivity.error !== null;
  const trendingDone = !homeSettings.home_show_trending || trendingSettled;
  const watchlistSettled =
    !homeSettings.watchlist_enabled || !homeSettings.home_show_watchlist || watchlist !== null || watchlistError !== null;
  const homeLoaded = revealed && settingsLoaded && arrSettled && trendingDone && watchlistSettled;
  useEffect(() => {
    if (homeLoaded || error) hideSplash();
  }, [homeLoaded, error]);

  if (!session) return null;

  if (error) return <p className="px-8 pt-20 text-sm text-danger">{error}</p>;

  const recentLayout = homeSettings.home_recent_layout ?? "tabs";
  const libs = shelves?.libraries ?? [];
  // The tabs layout leads with an "All" tab (the default, like Trending's)
  // whenever there's more than one library to merge.
  const showAllTab = libs.length > 1;
  const activeLibrary =
    libs.find((l) => l.id === libraryTab) ?? (showAllTab ? undefined : libs[0]);
  const recentTabItems = activeLibrary ? activeLibrary.items : mergeLatest(libs, 30);
  const movieLibs = libs.filter((l) => l.collectionType === CollectionType.Movies);
  const showLibs = libs.filter((l) => l.collectionType === CollectionType.Tvshows);
  const combinedItems = recentLayout === "combined" ? mergeLatest(libs, 30) : [];
  const trendingItems =trending?.filter((t) => trendingTab === "all" || t.mediaType === trendingTab) ?? [];
  const showWatchlist =
    homeSettings.watchlist_enabled &&
    homeSettings.home_show_watchlist &&
    watchlist !== null &&
    watchlist.movie.length + watchlist.series.length > 0;

  return (
    <PageReveal
      ready={shelves !== null}
      onShown={onShown}
      heroImage={shelves ? getHeroBackdropUrl(session.api, shelves.resume, shelves.nextUp, shelves.latest) : undefined}
    >
      {shelves && (
        <div className="flex min-w-0 flex-col gap-10 pb-8">
          <HeroBanner
            api={session.api}
            resume={shelves.resume}
            nextUp={shelves.nextUp}
            latest={shelves.latest}
            backdropHeightRem={homeSettings.home_hero_backdrop_height ?? DEFAULT_SETTINGS.home_hero_backdrop_height}
          />
          <div className="relative flex min-w-0 flex-col gap-10 px-8">
            {/* Next Up and the watchlist's top 3 share one row. The watchlist
                is sized to exactly three 15rem cards plus their two 1rem gaps
                (fixed, so switching to a tab with fewer entries doesn't make
                Next Up jump); Next Up takes whatever's left. An empty
                watchlist hands Next Up the full width. */}
            {(shelves.nextUp.length > 0 || showWatchlist) && (
              <div className="flex flex-col gap-10 lg:flex-row lg:items-start">
                {shelves.nextUp.length > 0 && (
                  <div className="min-w-0 flex-1">
                    <ShelfRow title="Next Up" api={session.api} items={shelves.nextUp} aspect="wide" />
                  </div>
                )}
                {shelves.nextUp.length === 0 && <div className="hidden min-w-0 flex-1 lg:block" aria-hidden />}
                {showWatchlist && (
                  <div className="page-reveal min-w-0 lg:w-[47rem] lg:flex-shrink-0">
                    <WatchlistHomePanel
                      api={session.api}
                      watchlist={watchlist}
                      layout={homeSettings.home_watchlist_layout ?? "tabs"}
                    />
                  </div>
                )}
              </div>
            )}
            {homeSettings.home_show_arr_activity &&
              arrActivity.days &&
              arrActivity.recent &&
              arrActivity.downloading &&
              (arrActivity.days.some((d) => d.entries.length > 0) ||
                arrActivity.recent.length > 0 ||
                arrActivity.downloading.length > 0) && (
                <div className="page-reveal flex flex-col gap-8 lg:flex-row lg:items-start lg:gap-10">
                  <div className="min-w-0 flex-[1.7]">
                    <ComingUpStrip days={arrActivity.days} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <RecentActivityPanel downloading={arrActivity.downloading} entries={arrActivity.recent} />
                  </div>
                </div>
              )}
            {recentLayout === "combined" && combinedItems.length > 0 && (
              <ShelfRow title="Recently Added" api={session.api} items={combinedItems} />
            )}
            {recentLayout === "split" && (movieLibs.length > 0 || showLibs.length > 0) && (
              <div className="flex flex-col gap-10 lg:flex-row lg:items-start">
                {[
                  { title: "Recently Added Movies", libs: movieLibs },
                  { title: "Recently Added Shows", libs: showLibs },
                ]
                  .filter((g) => g.libs.length > 0)
                  .map((g) => (
                    <div key={g.title} className="min-w-0 flex-1">
                      <ShelfRow
                        title={g.title}
                        api={session.api}
                        items={mergeLatest(g.libs)}
                        trailing={
                          g.libs.length === 1 && (
                            <Link
                              to={`/library/${g.libs[0].id}`}
                              className="text-[13px] text-text-muted no-underline hover:text-text hover:underline"
                            >
                              See all
                            </Link>
                          )
                        }
                      />
                    </div>
                  ))}
              </div>
            )}
            {recentLayout === "tabs" && libs.length > 0 && (
              <ShelfRow
                title="Recently Added"
                api={session.api}
                items={recentTabItems}
                contentKey={activeLibrary?.id ?? ALL_LIBRARIES_TAB}
                tabs={
                  showAllTab && (
                    <ShelfTabs
                      label="Library"
                      tabs={[
                        { key: ALL_LIBRARIES_TAB, label: "All" },
                        ...libs.map((l) => ({ key: l.id, label: l.name })),
                      ]}
                      active={activeLibrary?.id ?? ALL_LIBRARIES_TAB}
                      onChange={setLibraryTab}
                    />
                  )
                }
                trailing={
                  // "All" spans several libraries, so there's no single page to see all of.
                  activeLibrary && (
                    <Link
                      to={`/library/${activeLibrary.id}`}
                      className="text-[13px] text-text-muted no-underline hover:text-text hover:underline"
                    >
                      See all
                    </Link>
                  )
                }
              />
            )}
            {homeSettings.home_show_trending && trending && trending.length > 0 && (
              <div className="page-reveal">
                <Shelf
                  title="Trending"
                  contentKey={trendingTab}
                  tabs={<ShelfTabs label="Media type" tabs={TRENDING_TABS} active={trendingTab} onChange={setTrendingTab} />}
                  trailing={<span className="text-xs text-text-faint">via Seerr</span>}
                >
                  {trendingItems.map((result) => (
                    <SeerrResultCard key={`${result.mediaType}-${result.id}`} result={result} />
                  ))}
                </Shelf>
              </div>
            )}
            {shelves.resume.length === 0 && shelves.nextUp.length === 0 && shelves.latest.length === 0 && (
              <p className="text-text-muted">Nothing here yet — browse a library from the rail to get started.</p>
            )}
          </div>
        </div>
      )}
    </PageReveal>
  );
}
