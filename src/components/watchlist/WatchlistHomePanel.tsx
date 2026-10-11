import { useState } from "react";
import { Link } from "react-router-dom";
import type { Api } from "@jellyfin/sdk";
import { Shelf } from "../ShelfRow";
import ShelfTabs from "../ShelfTabs";
import FadeImage from "../ui/FadeImage";
import { useWatchlist } from "../../lib/WatchlistContext";
import { entryKey, type Watchlist, type WatchlistKind } from "../../lib/watchlist";
import { defaultWatchlistTab, entryImageUrl, entryRoute, WATCHLIST_TABS } from "./shared";

/**
 * Home's watchlist preview — the top 3 entries of the active tab, sharing a
 * row with Next Up. Same Shelf header/scroll treatment and the same 15rem
 * wide card as Next Up's MediaCards, so the two halves read as one strip of
 * "what to watch". The full ranked list (and editing) lives on the Library
 * page, which "See all" links to.
 */
export default function WatchlistHomePanel({ api, watchlist }: { api: Api; watchlist: Watchlist }) {
  const { items } = useWatchlist();
  const [tab, setTab] = useState<WatchlistKind | null>(null);
  const active = tab ?? defaultWatchlistTab({ movie: watchlist.movie.length, series: watchlist.series.length });
  const top = watchlist[active].slice(0, 3);

  return (
    <Shelf
      title="Watchlist"
      contentKey={active}
      tabs={<ShelfTabs label="Watchlist type" tabs={WATCHLIST_TABS} active={active} onChange={setTab} />}
      trailing={
        <Link to="/libraries" className="text-[13px] text-text-muted no-underline hover:text-text hover:underline">
          See all
        </Link>
      }
    >
      {top.length === 0 && (
        <p className="text-sm text-text-faint">
          No {active === "movie" ? "movies" : "shows"} on your watchlist — add one from its page.
        </p>
      )}
      {top.map((entry, i) => {
        const item = entry.jellyfinId ? items.get(entry.jellyfinId) : undefined;
        const imageUrl = entryImageUrl(api, entry, item, "backdrop", 440);
        return (
          <Link
            key={entryKey(entry)}
            to={entryRoute(active, entry)}
            className="group flex w-60 flex-shrink-0 flex-col gap-2 text-left no-underline transition-transform duration-150 ease-out hover:scale-[1.05]"
          >
            <div className="relative aspect-video overflow-hidden rounded-lg bg-surface-raised ring-1 ring-border transition-shadow duration-150 group-hover:shadow-xl group-hover:shadow-black/40 group-hover:ring-accent">
              {imageUrl ? (
                <FadeImage src={imageUrl} alt="" loading="lazy" className="h-full w-full object-cover" />
              ) : (
                <div className="flex h-full w-full items-center justify-center p-2 text-center text-xs text-text-faint">
                  {entry.title}
                </div>
              )}
              <span className="pointer-events-none absolute left-1.5 top-1.5 flex h-6 min-w-6 items-center justify-center rounded-full bg-bg/80 px-1.5 text-[11px] font-semibold text-text">
                {i + 1}
              </span>
            </div>
            <div className="min-w-0">
              <p className="truncate text-sm font-medium text-text group-hover:underline">{entry.title}</p>
              <p className="truncate text-xs text-text-muted">
                {entry.year ?? "—"}
                {!entry.jellyfinId && " · Not in your library"}
              </p>
            </div>
          </Link>
        );
      })}
    </Shelf>
  );
}
