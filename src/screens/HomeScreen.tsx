import { useEffect, useState } from "react";
import type { BaseItemDto } from "@jellyfin/sdk/lib/generated-client/models";
import HeroBanner, { getHeroBackdropUrl } from "../components/HeroBanner";
import PageReveal from "../components/ui/PageReveal";
import ShelfRow from "../components/ShelfRow";
import ComingUpStrip from "../components/home/ComingUpStrip";
import RecentActivityPanel from "../components/home/RecentActivityPanel";
import { useAuth } from "../lib/AuthContext";
import { useArrHomeActivity } from "../lib/useArrHomeActivity";
import { getLatestMedia, getNextUp, getResumeItems } from "../lib/library";
import { useFullBleed } from "../lib/useFullBleed";

interface Shelves {
  resume: BaseItemDto[];
  nextUp: BaseItemDto[];
  latest: BaseItemDto[];
}

/** Home: an editorial hero (Continue Watching → Next Up → Recently Added fallback) plus shelves. */
export default function HomeScreen() {
  const { session } = useAuth();
  const [shelves, setShelves] = useState<Shelves | null>(null);
  const [error, setError] = useState<string | null>(null);
  const arrActivity = useArrHomeActivity();
  useFullBleed(true);

  useEffect(() => {
    if (!session) return;
    let cancelled = false;
    (async () => {
      try {
        const { api, userId } = session;
        const [resume, nextUp, latest] = await Promise.all([
          getResumeItems(api, userId),
          getNextUp(api, userId),
          getLatestMedia(api, userId),
        ]);
        if (!cancelled) setShelves({ resume, nextUp, latest });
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
            <ShelfRow title="Recently Added" api={session.api} items={shelves.latest} />
            {shelves.resume.length === 0 && shelves.nextUp.length === 0 && shelves.latest.length === 0 && (
              <p className="text-text-muted">Nothing here yet — browse a library from the rail to get started.</p>
            )}
          </div>
        </div>
      )}
    </PageReveal>
  );
}
