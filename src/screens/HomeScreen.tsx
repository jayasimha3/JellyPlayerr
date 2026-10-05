import { useEffect, useState } from "react";
import type { BaseItemDto } from "@jellyfin/sdk/lib/generated-client/models";
import AppShell from "../components/AppShell";
import HeroBanner from "../components/HeroBanner";
import ShelfRow from "../components/ShelfRow";
import { useAuth } from "../lib/AuthContext";
import { getLatestMedia, getNextUp, getResumeItems } from "../lib/library";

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

  return (
    <AppShell fullBleed>
      {error && <p className="px-8 pt-6 text-sm text-danger">{error}</p>}
      {!shelves && !error && <p className="px-8 pt-6 text-text-muted">Loading your library…</p>}
      {shelves && (
        <div className="flex min-w-0 flex-col gap-10 pb-8">
          <HeroBanner api={session.api} resume={shelves.resume} nextUp={shelves.nextUp} latest={shelves.latest} />
          <div className="flex min-w-0 flex-col gap-10 px-8">
            <ShelfRow title="Next Up" api={session.api} items={shelves.nextUp} aspect="wide" />
            <ShelfRow title="Recently Added" api={session.api} items={shelves.latest} />
            {shelves.resume.length === 0 && shelves.nextUp.length === 0 && shelves.latest.length === 0 && (
              <p className="text-text-muted">Nothing here yet — browse a library from the rail to get started.</p>
            )}
          </div>
        </div>
      )}
    </AppShell>
  );
}
