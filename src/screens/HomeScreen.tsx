import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import type { Api } from "@jellyfin/sdk";
import type { BaseItemDto } from "@jellyfin/sdk/lib/generated-client/models";
import { CollectionType } from "@jellyfin/sdk/lib/generated-client/models/collection-type";
import HeroBanner, { getHeroBackdropUrl } from "../components/HeroBanner";
import PageReveal from "../components/ui/PageReveal";
import ShelfRow, { Shelf } from "../components/ShelfRow";
import ShelfTabs from "../components/ShelfTabs";
import SeerrResultCard from "../components/search/SeerrResultCard";
import ComingUpStrip from "../components/home/ComingUpStrip";
import RecentActivityPanel from "../components/home/RecentActivityPanel";
import { useAuth } from "../lib/AuthContext";
import { useArrHomeActivity } from "../lib/useArrHomeActivity";
import { useSeerrTrending } from "../lib/useSeerrTrending";
import { getLatestMedia, getNextUp, getResumeItems, getUserViews } from "../lib/library";
import { useFullBleed } from "../lib/useFullBleed";

/** One library's Recently Added feed — a tab on the Recently Added shelf. */
interface LibraryLatest {
  id: string;
  name: string;
  items: BaseItemDto[];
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
    views.map(async (v) => ({ id: v.Id!, name: v.Name ?? "Library", items: await getLatestMedia(api, userId, v.Id!) })),
  );
  return libraries.filter((l) => l.items.length > 0);
}

type TrendingFilter = "all" | "movie" | "tv";

const TRENDING_TABS: { key: TrendingFilter; label: string }[] = [
  { key: "all", label: "All" },
  { key: "movie", label: "Movies" },
  { key: "tv", label: "Series" },
];

/**
 * Home: an editorial hero (Continue Watching → Next Up → Recently Added
 * fallback), Next Up, the Sonarr/Radarr activity row, then two tabbed
 * shelves — Recently Added (one tab per library) and Seerr's Trending —
 * so adding feeds doesn't push everything further below the fold.
 */
export default function HomeScreen() {
  const { session } = useAuth();
  const [shelves, setShelves] = useState<Shelves | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [libraryTab, setLibraryTab] = useState<string | null>(null);
  const [trendingTab, setTrendingTab] = useState<TrendingFilter>("all");
  const arrActivity = useArrHomeActivity();
  const trending = useSeerrTrending();
  useFullBleed(true);

  useEffect(() => {
    if (!session) return;
    let cancelled = false;
    (async () => {
      try {
        const { api, userId } = session;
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
    })();
    return () => {
      cancelled = true;
    };
  }, [session]);

  if (!session) return null;

  if (error) return <p className="px-8 pt-20 text-sm text-danger">{error}</p>;

  const activeLibrary = shelves?.libraries.find((l) => l.id === libraryTab) ?? shelves?.libraries[0];
  const trendingItems = trending?.filter((t) => trendingTab === "all" || t.mediaType === trendingTab) ?? [];

  return (
    <PageReveal
      ready={shelves !== null}
      heroImage={shelves ? getHeroBackdropUrl(session.api, shelves.resume, shelves.nextUp, shelves.latest) : undefined}
    >
      {shelves && (
        <div className="flex min-w-0 flex-col gap-10 pb-8">
          <HeroBanner api={session.api} resume={shelves.resume} nextUp={shelves.nextUp} latest={shelves.latest} />
          <div className="flex min-w-0 flex-col gap-10 px-8">
            <ShelfRow title="Next Up" api={session.api} items={shelves.nextUp} aspect="wide" />
            {arrActivity.days && arrActivity.recent && (arrActivity.days.some((d) => d.entries.length > 0) || arrActivity.recent.length > 0) && (
              <div className="page-reveal flex flex-col gap-8 lg:flex-row lg:items-start lg:gap-10">
                <div className="min-w-0 flex-[1.7]">
                  <ComingUpStrip days={arrActivity.days} />
                </div>
                <div className="min-w-0 flex-1">
                  <RecentActivityPanel entries={arrActivity.recent} />
                </div>
              </div>
            )}
            {activeLibrary && (
              <ShelfRow
                title="Recently Added"
                api={session.api}
                items={activeLibrary.items}
                tabs={
                  shelves.libraries.length > 1 && (
                    <ShelfTabs
                      label="Library"
                      tabs={shelves.libraries.map((l) => ({ key: l.id, label: l.name }))}
                      active={activeLibrary.id}
                      onChange={setLibraryTab}
                    />
                  )
                }
                trailing={
                  <Link
                    to={`/library/${activeLibrary.id}`}
                    className="text-[13px] text-text-muted no-underline hover:text-text hover:underline"
                  >
                    See all
                  </Link>
                }
              />
            )}
            {trending && trending.length > 0 && (
              <div className="page-reveal">
                <Shelf
                  title="Trending"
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
