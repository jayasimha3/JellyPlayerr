import { useEffect, useState } from "react";
import type { BaseItemDto } from "@jellyfin/sdk/lib/generated-client/models";
import AppShell from "../components/AppShell";
import ShelfRow from "../components/ShelfRow";
import { useAuth } from "../lib/AuthContext";
import { getLatestMedia, getNextUp, getResumeItems } from "../lib/library";

interface Shelves {
  resume: BaseItemDto[];
  nextUp: BaseItemDto[];
  latest: BaseItemDto[];
}

/** Home: Continue Watching / Next Up / Recently Added shelves. */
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
    <AppShell>
      <div className="flex flex-col gap-8">
        {error && <p className="text-sm text-danger">{error}</p>}
        {!shelves && !error && <p className="text-text-muted">Loading your library…</p>}
        {shelves && (
          <>
            <ShelfRow title="Continue Watching" api={session.api} items={shelves.resume} aspect="wide" />
            <ShelfRow title="Next Up" api={session.api} items={shelves.nextUp} aspect="wide" />
            <ShelfRow title="Recently Added" api={session.api} items={shelves.latest} />
            {shelves.resume.length === 0 && shelves.nextUp.length === 0 && shelves.latest.length === 0 && (
              <p className="text-text-muted">
                Nothing here yet — browse a library from the top nav to get started.
              </p>
            )}
          </>
        )}
      </div>
    </AppShell>
  );
}
