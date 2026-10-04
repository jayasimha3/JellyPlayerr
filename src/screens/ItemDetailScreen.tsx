import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import type { BaseItemDto } from "@jellyfin/sdk/lib/generated-client/models";
import { BaseItemKind } from "@jellyfin/sdk/lib/generated-client/models/base-item-kind";
import { ItemSortBy } from "@jellyfin/sdk/lib/generated-client/models/item-sort-by";
import AppShell from "../components/AppShell";
import MediaCard from "../components/MediaCard";
import Button from "../components/ui/Button";
import { useAuth } from "../lib/AuthContext";
import { formatRuntime, joinMeta } from "../lib/format";
import { getBackdropUrl } from "../lib/images";
import { getChildItems, getItemDetail, markFavorite, markPlayed, markUnplayed } from "../lib/library";

/** Detail page for a movie, series, season, or episode, with seasons/episodes browsing. */
export default function ItemDetailScreen() {
  const { itemId } = useParams<{ itemId: string }>();
  const navigate = useNavigate();
  const { session } = useAuth();
  const [item, setItem] = useState<BaseItemDto | null>(null);
  const [children, setChildren] = useState<BaseItemDto[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!session || !itemId) return;
    let cancelled = false;
    setItem(null);
    setChildren([]);
    setError(null);
    (async () => {
      try {
        const { api, userId } = session;
        const detail = await getItemDetail(api, userId, itemId);
        if (cancelled) return;
        setItem(detail);

        if (detail.Type === BaseItemKind.Series || detail.Type === BaseItemKind.Season) {
          const sortBy = detail.Type === BaseItemKind.Season ? [ItemSortBy.IndexNumber] : undefined;
          const kids = await getChildItems(api, userId, itemId, sortBy);
          if (!cancelled) setChildren(kids);
        }
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [session, itemId]);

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
  const isContainer = item.Type === BaseItemKind.Series || item.Type === BaseItemKind.Season;

  return (
    <AppShell>
      <div className="flex flex-col gap-6">
        <button
          onClick={() => navigate(-1)}
          className="self-start text-sm text-text-muted hover:text-text"
        >
          ← Back
        </button>

        <div className="relative overflow-hidden rounded-xl border border-border">
          {backdropUrl && (
            <div className="absolute inset-0">
              <img src={backdropUrl} alt="" className="h-full w-full object-cover opacity-30" />
              <div className="absolute inset-0 bg-gradient-to-t from-bg via-bg/80 to-transparent" />
            </div>
          )}
          <div className="relative flex flex-col gap-4 p-6">
            <div>
              <h1 className="text-3xl font-bold text-text">{item.Name}</h1>
              {item.Type === BaseItemKind.Episode && item.SeriesName && (
                <p className="mt-1 text-text-muted">
                  {item.SeriesName}
                  {item.ParentIndexNumber != null && item.IndexNumber != null
                    ? ` — S${item.ParentIndexNumber}:E${item.IndexNumber}`
                    : ""}
                </p>
              )}
            </div>

            <p className="text-sm text-text-muted">
              {joinMeta(
                item.ProductionYear,
                formatRuntime(item.RunTimeTicks),
                item.OfficialRating,
                item.CommunityRating ? `★ ${item.CommunityRating.toFixed(1)}` : undefined,
              )}
            </p>

            {item.Genres && item.Genres.length > 0 && (
              <p className="text-sm text-text-faint">{item.Genres.join(", ")}</p>
            )}

            {item.Overview && <p className="max-w-3xl leading-relaxed text-text">{item.Overview}</p>}

            <div className="flex gap-3 pt-2">
              {isPlayable && (
                <Button variant="primary" disabled>
                  ▶ Play
                </Button>
              )}
              <Button onClick={togglePlayed} disabled={busy}>
                {item.UserData?.Played ? "Mark unwatched" : "Mark watched"}
              </Button>
              <Button onClick={toggleFavorite} disabled={busy}>
                {item.UserData?.IsFavorite ? "★ Favorited" : "☆ Favorite"}
              </Button>
            </div>
            {isPlayable && (
              <p className="text-xs text-text-faint">Playback arrives in Phase 3.</p>
            )}
          </div>
        </div>

        {isContainer && children.length > 0 && (
          <section className="flex flex-col gap-3">
            <h2 className="text-lg font-semibold">
              {item.Type === BaseItemKind.Series ? "Seasons" : "Episodes"}
            </h2>
            <div className="flex flex-wrap gap-4">
              {children.map((child) => (
                <MediaCard
                  key={child.Id}
                  api={session.api}
                  item={child}
                  aspect={child.Type === BaseItemKind.Episode ? "wide" : "portrait"}
                />
              ))}
            </div>
          </section>
        )}
      </div>
    </AppShell>
  );
}
