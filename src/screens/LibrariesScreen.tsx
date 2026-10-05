import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import type { BaseItemDto } from "@jellyfin/sdk/lib/generated-client/models";
import AppShell from "../components/AppShell";
import { useAuth } from "../lib/AuthContext";
import { getUserViews } from "../lib/library";
import { getImageUrl } from "../lib/images";

/** Overview of the user's libraries (Movies, TV Shows, Music, ...); each card opens its grid. */
export default function LibrariesScreen() {
  const { session } = useAuth();
  const [views, setViews] = useState<BaseItemDto[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!session) return;
    let cancelled = false;
    getUserViews(session.api, session.userId)
      .then((v) => {
        if (!cancelled) setViews(v);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      });
    return () => {
      cancelled = true;
    };
  }, [session]);

  if (!session) return null;

  return (
    <AppShell>
      <div className="flex flex-col gap-6">
        <h1 className="font-serif text-2xl font-medium tracking-tight">Library</h1>

        {error && <p className="text-sm text-danger">{error}</p>}
        {!views && !error && <p className="text-text-muted">Loading your libraries…</p>}
        {views && views.length === 0 && (
          <p className="text-text-muted">No libraries are available on this server yet.</p>
        )}

        {views && views.length > 0 && (
          <div className="grid grid-cols-2 gap-5 sm:grid-cols-3 lg:grid-cols-4">
            {views.map((view) => {
              const imageUrl = getImageUrl(session.api, view, { maxWidth: 600 });
              return (
                <Link
                  key={view.Id}
                  to={`/library/${view.Id}`}
                  className="group flex flex-col gap-3 text-left"
                >
                  <div className="relative aspect-video overflow-hidden rounded-xl bg-surface-raised ring-1 ring-border transition-all duration-150 group-hover:-translate-y-1 group-hover:ring-accent/60">
                    {imageUrl ? (
                      <img src={imageUrl} alt="" loading="lazy" className="h-full w-full object-cover" />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center text-text-faint">
                        <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
                          <rect x="3" y="4" width="6" height="16" rx="1" />
                          <rect x="10.5" y="4" width="6" height="16" rx="1" />
                          <rect x="18" y="4" width="3" height="16" rx="1" />
                        </svg>
                      </div>
                    )}
                    <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent" />
                    <p className="absolute bottom-3 left-4 right-4 truncate font-serif text-lg font-medium text-text">
                      {view.Name}
                    </p>
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </div>
    </AppShell>
  );
}
