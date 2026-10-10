import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import type { BaseItemDto } from "@jellyfin/sdk/lib/generated-client/models";
import { useAuth } from "./AuthContext";
import {
  clearWatchlist,
  EMPTY_WATCHLIST,
  entryKey,
  loadWatchlist,
  reconcileWatchlist,
  saveWatchlist,
  type Watchlist,
  type WatchlistEntry,
  type WatchlistKind,
} from "./watchlist";

interface WatchlistContextValue {
  /** Null until the first load for this session has finished. */
  watchlist: Watchlist | null;
  /** Library items for linked entries (art, UserData), keyed by Jellyfin id. */
  items: ReadonlyMap<string, BaseItemDto>;
  error: string | null;
  /**
   * Re-reads the server copy and auto-removes anything started since.
   * Concurrent calls share one run, and a call within REFRESH_THROTTLE_MS of
   * the last finished run is skipped — screens call this on every mount.
   */
  refresh: () => Promise<void>;
  /** The entry matching a Jellyfin id and/or TMDB id, if it's on the list. */
  find: (kind: WatchlistKind, ref: { jellyfinId?: string; tmdbId?: number }) => WatchlistEntry | undefined;
  /** Appends to the bottom of its kind's list (lowest rank). */
  add: (kind: WatchlistKind, entry: Omit<WatchlistEntry, "addedAt">) => void;
  remove: (kind: WatchlistKind, key: string) => void;
  /** Moves the entry at `from` to index `to` within its kind's list. */
  move: (kind: WatchlistKind, from: number, to: number) => void;
  /** Replaces the whole list (restore from a backup file) and saves it. */
  replaceAll: (next: Watchlist) => void;
  /** Deletes the server-side copy entirely (Settings' "Clear watchlist cache") and resets local state to empty. */
  clear: () => Promise<void>;
}

// Short enough that coming back from the player always re-checks (any play
// that could count is longer than this), long enough that hopping between
// detail pages doesn't re-run a request per watchlisted series each time.
const REFRESH_THROTTLE_MS = 10_000;

const WatchlistContext = createContext<WatchlistContextValue | null>(null);

/**
 * Holds the signed-in user's watchlist for every screen (Home panel,
 * Library page section, detail page toggle). Edits apply locally first and
 * are saved in the background, one save at a time, in order — each save
 * writes the whole list, so the last queued one always carries the latest state.
 */
export function WatchlistProvider({ children }: { children: ReactNode }) {
  const { session } = useAuth();
  const [watchlist, setWatchlist] = useState<Watchlist | null>(null);
  const [items, setItems] = useState<ReadonlyMap<string, BaseItemDto>>(new Map());
  const [error, setError] = useState<string | null>(null);
  const watchlistRef = useRef<Watchlist | null>(null);
  const saveChainRef = useRef<Promise<void>>(Promise.resolve());
  const refreshRef = useRef<Promise<void> | null>(null);
  const lastRefreshRef = useRef(0);
  // Bumped by every local edit, so a refresh that was in flight while the
  // user edited doesn't overwrite their edit with the older server copy.
  const editVersionRef = useRef(0);
  // Bumped per session, so a load for a previous session can't land in this one.
  const sessionVersionRef = useRef(0);

  useEffect(() => {
    sessionVersionRef.current++;
    watchlistRef.current = null;
    refreshRef.current = null;
    lastRefreshRef.current = 0;
    setWatchlist(null);
    setItems(new Map());
    setError(null);
  }, [session]);

  const persist = useCallback(
    (next: Watchlist) => {
      if (!session) return;
      watchlistRef.current = next;
      setWatchlist(next);
      const { api, userId } = session;
      saveChainRef.current = saveChainRef.current
        .then(() => saveWatchlist(api, userId, next))
        .catch((err) => {
          console.error("[watchlist] save failed", err);
          setError("Couldn't save your watchlist to the server.");
        });
    },
    [session],
  );

  const refresh = useCallback(() => {
    if (!session) return Promise.resolve();
    if (refreshRef.current) return refreshRef.current;
    if (Date.now() - lastRefreshRef.current < REFRESH_THROTTLE_MS) return Promise.resolve();
    const { api, userId } = session;
    const sessionVersion = sessionVersionRef.current;
    const editVersion = editVersionRef.current;
    const run = (async () => {
      try {
        // Let any queued local save land first, so the reload reads it back.
        await saveChainRef.current;
        const stored = await loadWatchlist(api, userId);
        const result = await reconcileWatchlist(api, userId, stored);
        if (sessionVersion !== sessionVersionRef.current) return;
        lastRefreshRef.current = Date.now();
        setItems(result.items);
        setError(null);
        if (editVersion !== editVersionRef.current) return;
        if (result.changed) {
          persist(result.watchlist);
        } else {
          watchlistRef.current = result.watchlist;
          setWatchlist(result.watchlist);
        }
      } catch (err) {
        if (sessionVersion !== sessionVersionRef.current) return;
        console.error("[watchlist] load failed", err);
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        if (sessionVersion === sessionVersionRef.current) refreshRef.current = null;
      }
    })();
    refreshRef.current = run;
    return run;
  }, [session, persist]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const edit = useCallback(
    (kind: WatchlistKind, update: (list: WatchlistEntry[]) => WatchlistEntry[]) => {
      const current = watchlistRef.current;
      if (!current) return;
      editVersionRef.current++;
      persist({ ...current, [kind]: update(current[kind]) });
    },
    [persist],
  );

  const find = useCallback(
    (kind: WatchlistKind, ref: { jellyfinId?: string; tmdbId?: number }) =>
      watchlist?.[kind].find(
        (e) => (ref.jellyfinId != null && e.jellyfinId === ref.jellyfinId) || (ref.tmdbId != null && e.tmdbId === ref.tmdbId),
      ),
    [watchlist],
  );

  const add = useCallback(
    (kind: WatchlistKind, entry: Omit<WatchlistEntry, "addedAt">) => {
      // The new entry's library item (art) isn't in `items` yet — let the
      // next screen's refresh run instead of being throttled.
      lastRefreshRef.current = 0;
      edit(kind, (list) => {
        const key = entryKey({ ...entry, addedAt: "" });
        if (list.some((e) => entryKey(e) === key)) return list;
        return [...list, { ...entry, addedAt: new Date().toISOString() }];
      });
    },
    [edit],
  );

  const remove = useCallback(
    (kind: WatchlistKind, key: string) => edit(kind, (list) => list.filter((e) => entryKey(e) !== key)),
    [edit],
  );

  const move = useCallback(
    (kind: WatchlistKind, from: number, to: number) =>
      edit(kind, (list) => {
        if (from === to || from < 0 || from >= list.length) return list;
        const next = [...list];
        const [moved] = next.splice(from, 1);
        next.splice(Math.max(0, Math.min(to, next.length)), 0, moved);
        return next;
      }),
    [edit],
  );

  const replaceAll = useCallback(
    (next: Watchlist) => {
      editVersionRef.current++;
      persist(next);
    },
    [persist],
  );

  const clear = useCallback(async () => {
    if (!session) return;
    editVersionRef.current++;
    const { api, userId } = session;
    watchlistRef.current = EMPTY_WATCHLIST;
    setWatchlist(EMPTY_WATCHLIST);
    setItems(new Map());
    // Bypass the save chain/persist: this deletes the CustomPrefs key
    // outright rather than writing back an empty watchlist object, so a
    // reconcile running concurrently can't resurrect it by saving over this.
    await clearWatchlist(api, userId);
  }, [session]);

  const value = useMemo(
    () => ({ watchlist, items, error, refresh, find, add, remove, move, replaceAll, clear }),
    [watchlist, items, error, refresh, find, add, remove, move, replaceAll, clear],
  );

  return <WatchlistContext.Provider value={value}>{children}</WatchlistContext.Provider>;
}

export function useWatchlist(): WatchlistContextValue {
  const ctx = useContext(WatchlistContext);
  if (!ctx) throw new Error("useWatchlist must be used within a WatchlistProvider");
  return ctx;
}
