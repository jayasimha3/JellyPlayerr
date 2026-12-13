import { useState } from "react";
import { Link } from "react-router-dom";
import type { Api } from "@jellyfin/sdk";
import { Shelf } from "../ShelfRow";
import ShelfTabs from "../ShelfTabs";
import FadeImage from "../ui/FadeImage";
import { useWatchlist } from "../../lib/WatchlistContext";
import type { WatchlistLayout } from "../../lib/settingsStore";
import { entryKey, type Watchlist, type WatchlistKind } from "../../lib/watchlist";
import { defaultWatchlistTab, entryImageUrl, entryRoute, WATCHLIST_TABS } from "./shared";

const PER_KIND = 3;

/**
 * Home's watchlist preview, sharing a row with Next Up (HomeScreen gives it a
 * fixed slot, so a shorter list doesn't make Next Up jump). The full ranked
 * list (and editing) lives on the Library page, which "See all" links to.
 */
export default function WatchlistHomePanel({
  api,
  watchlist,
  layout,
}: {
  api: Api;
  watchlist: Watchlist;
  layout: WatchlistLayout;
}) {
  return layout === "columns" ? (
    <ColumnsPanel api={api} watchlist={watchlist} />
  ) : (
    <TabsPanel api={api} watchlist={watchlist} />
  );
}

/**
 * The top 3 entries of the active Shows/Movies tab, as the same 15rem wide
 * card as Next Up's MediaCards, so the two halves read as one strip of
 * "what to watch".
 */
function TabsPanel({ api, watchlist }: { api: Api; watchlist: Watchlist }) {
  const { items } = useWatchlist();
  const [tab, setTab] = useState<WatchlistKind | null>(null);
  const active = tab ?? defaultWatchlistTab({ movie: watchlist.movie.length, series: watchlist.series.length });
  const top = watchlist[active].slice(0, PER_KIND);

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
            className="media-card group flex w-60 flex-shrink-0 flex-col gap-2 text-left no-underline"
          >
            <div className="media-card-art relative aspect-video overflow-hidden rounded-lg bg-surface-raised">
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

/** The top 3 Shows and top 3 Movies at once, as two columns of compact rows. */
function ColumnsPanel({ api, watchlist }: { api: Api; watchlist: Watchlist }) {
  const { items } = useWatchlist();

  return (
    <Shelf
      title="Watchlist"
      trailing={
        <Link to="/libraries" className="text-[13px] text-text-muted no-underline hover:text-text hover:underline">
          See all
        </Link>
      }
    >
      <div className="grid w-full flex-shrink-0 grid-cols-2">
        {WATCHLIST_TABS.map(({ key, label }, col) => {
          const entries = watchlist[key];
          return (
            <section
              key={key}
              className={`flex min-w-0 flex-col gap-2 ${col === 0 ? "border-r border-border pr-4" : "pl-4"}`}
            >
              <h3 className="flex justify-between text-[11px] font-semibold uppercase tracking-[0.14em] text-accent">
                <span>{label}</span>
                <span className="font-medium text-text-muted">{entries.length}</span>
              </h3>
              {entries.length === 0 && (
                <p className="text-sm text-text-muted">
                  No {key === "movie" ? "movies" : "shows"} yet — add one from its page.
                </p>
              )}
              {entries.slice(0, PER_KIND).map((entry, i) => {
                const item = entry.jellyfinId ? items.get(entry.jellyfinId) : undefined;
                const imageUrl = entryImageUrl(api, entry, item, "backdrop", 200);
                return (
                  <Link
                    key={entryKey(entry)}
                    to={entryRoute(key, entry)}
                    className="group flex items-center gap-3 no-underline"
                  >
                    <span className="w-3.5 flex-shrink-0 text-center text-xs font-semibold text-text-muted">
                      {i + 1}
                    </span>
                    <div className="aspect-video w-20 flex-shrink-0 overflow-hidden rounded-md bg-surface-raised">
                      {imageUrl && (
                        <FadeImage src={imageUrl} alt="" loading="lazy" className="h-full w-full object-cover" />
                      )}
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
            </section>
          );
        })}
      </div>
    </Shelf>
  );
}
