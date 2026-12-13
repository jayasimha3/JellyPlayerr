import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import {
  AniListUnauthorizedError,
  getActivity,
  getViewer,
  getWatching,
  saveEntry,
  subscribeAniListChanged,
  type ActivityScope,
  type AniListActivity,
  type AniListEntry,
  type AniListViewer,
  type EntryUpdate,
  type ListStatus,
} from "./anilist";
import { getSettings } from "./settingsStore";

export type AniListPanel = "closed" | "popover" | "drawer";

/**
 * off: disabled in Settings. loading: first check in flight. disconnected: no
 * valid token (never logged in, or it expired). ready: viewer + list loaded.
 * error: couldn't reach AniList and there is nothing cached to show.
 */
export type AniListStatus = "off" | "loading" | "disconnected" | "ready" | "error";

interface ActivityState {
  scope: ActivityScope;
  items: AniListActivity[] | null;
  loading: boolean;
  error: string | null;
}

interface AniListContextValue {
  status: AniListStatus;
  viewer: AniListViewer | null;
  /** The currently-watching list, most recently updated first. */
  entries: AniListEntry[];
  /** Last failure from a list load or a save; cleared by the next success or dismissAlert. */
  alert: string | null;
  dismissAlert: () => void;
  /** Series just marked completed, kept around so it can be rated before it disappears from the panel. */
  justCompleted: AniListEntry | null;
  dismissJustCompleted: () => void;
  panel: AniListPanel;
  setPanel: (panel: AniListPanel) => void;
  /** Drawer's selected series. */
  selectedId: number | null;
  select: (mediaId: number | null) => void;
  /** Re-reads the list; skipped when it was read in the last minute unless forced. */
  refresh: (force?: boolean) => Promise<void>;
  /** Sets the watched count to an absolute episode number. Reaching the last episode completes the series. */
  setProgress: (mediaId: number, progress: number) => void;
  complete: (mediaId: number) => void;
  /** Score in the viewer's ScoreFormat; 0 clears it. */
  setScore: (mediaId: number, score: number) => void;
  /** Moves any series (on the list or not) to a list status, adding it if needed, then reloads the watching list. */
  setListStatus: (mediaId: number, status: ListStatus) => void;
  activity: ActivityState;
  /** Fetches the feed for a scope, keeping the current items on screen until the new ones arrive. */
  loadActivity: (scope: ActivityScope) => Promise<void>;
}

const REFRESH_THROTTLE_MS = 60_000;

const AniListContext = createContext<AniListContextValue | null>(null);

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/**
 * Holds the AniList session for the whole app: whether it's enabled, who's
 * logged in, and their watching list. Edits apply to local state first and are
 * written to AniList one at a time, in order, because each write carries an
 * absolute value — two overlapping saves could otherwise land out of order and
 * leave the older one on the server. A failed save reloads the list, which
 * both resyncs the UI and surfaces the error.
 */
export function AniListProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AniListStatus>("loading");
  const [viewer, setViewer] = useState<AniListViewer | null>(null);
  const [entries, setEntries] = useState<AniListEntry[]>([]);
  const [alert, setAlert] = useState<string | null>(null);
  const [justCompleted, setJustCompleted] = useState<AniListEntry | null>(null);
  const [panel, setPanel] = useState<AniListPanel>("closed");
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [activity, setActivity] = useState<ActivityState>({ scope: "following", items: null, loading: false, error: null });

  const viewerRef = useRef<AniListViewer | null>(null);
  const entriesRef = useRef<AniListEntry[]>([]);
  const justCompletedRef = useRef<AniListEntry | null>(null);
  const lastLoadedRef = useRef(0);
  const inFlightRef = useRef<Promise<void> | null>(null);
  const saveQueueRef = useRef<Promise<void>>(Promise.resolve());
  // Bumped on every init so a slow response from before a settings change can't overwrite newer state.
  const generationRef = useRef(0);

  const applyEntries = useCallback((next: AniListEntry[]) => {
    entriesRef.current = next;
    setEntries(next);
  }, []);

  const applyJustCompleted = useCallback((next: AniListEntry | null) => {
    justCompletedRef.current = next;
    setJustCompleted(next);
  }, []);

  const loadList = useCallback(
    async (generation: number) => {
      const v = viewerRef.current;
      if (!v) return;
      try {
        const list = await getWatching(v.id);
        if (generation !== generationRef.current) return;
        applyEntries(list);
        lastLoadedRef.current = Date.now();
        setAlert(null);
        setStatus("ready");
      } catch (err) {
        if (generation !== generationRef.current) return;
        if (err instanceof AniListUnauthorizedError) {
          viewerRef.current = null;
          setViewer(null);
          setStatus("disconnected");
        } else if (entriesRef.current.length === 0 && lastLoadedRef.current === 0) {
          setStatus("error");
        }
        setAlert(errorText(err));
      }
    },
    [applyEntries],
  );

  const init = useCallback(async () => {
    const generation = ++generationRef.current;
    lastLoadedRef.current = 0;
    inFlightRef.current = null;
    const settings = await getSettings().catch(() => null);
    if (generation !== generationRef.current) return;
    if (!settings?.anilist_enabled) {
      viewerRef.current = null;
      setViewer(null);
      applyEntries([]);
      applyJustCompleted(null);
      setPanel("closed");
      setStatus("off");
      return;
    }
    setStatus("loading");
    try {
      const v = await getViewer();
      if (generation !== generationRef.current) return;
      viewerRef.current = v;
      setViewer(v);
      if (!v) {
        applyEntries([]);
        setStatus("disconnected");
        return;
      }
      setAlert(null);
      await loadList(generation);
    } catch (err) {
      if (generation !== generationRef.current) return;
      viewerRef.current = null;
      setViewer(null);
      setStatus(err instanceof AniListUnauthorizedError ? "disconnected" : "error");
      setAlert(errorText(err));
    }
  }, [applyEntries, applyJustCompleted, loadList]);

  useEffect(() => {
    void init();
    return subscribeAniListChanged(() => void init());
  }, [init]);

  const refresh = useCallback(
    (force = false) => {
      if (!viewerRef.current) return Promise.resolve();
      if (inFlightRef.current) return inFlightRef.current;
      if (!force && Date.now() - lastLoadedRef.current < REFRESH_THROTTLE_MS) return Promise.resolve();
      const run = loadList(generationRef.current).finally(() => {
        if (inFlightRef.current === run) inFlightRef.current = null;
      });
      inFlightRef.current = run;
      return run;
    },
    [loadList],
  );

  const loadActivity = useCallback(async (scope: ActivityScope) => {
    const v = viewerRef.current;
    if (!v) return;
    // Keep what's shown while a refetch runs; only a scope change blanks the list.
    setActivity((prev) => ({ scope, items: prev.scope === scope ? prev.items : null, loading: true, error: null }));
    try {
      const items = await getActivity(scope, v.id);
      setActivity((prev) => (prev.scope === scope ? { scope, items, loading: false, error: null } : prev));
    } catch (err) {
      setActivity((prev) => (prev.scope === scope ? { ...prev, loading: false, error: errorText(err) } : prev));
    }
  }, []);

  /** Runs `write` after every earlier save; on failure, resyncs from AniList and shows the error. */
  const enqueueSave = useCallback(
    (write: () => Promise<unknown>) => {
      saveQueueRef.current = saveQueueRef.current
        .then(write)
        .then(() => setAlert(null))
        .catch(async (err) => {
          setAlert(errorText(err));
          applyJustCompleted(null);
          await refresh(true);
        });
    },
    [applyJustCompleted, refresh],
  );

  const patchEntry = useCallback(
    (mediaId: number, patch: Partial<AniListEntry>) => {
      applyEntries(entriesRef.current.map((e) => (e.mediaId === mediaId ? { ...e, ...patch } : e)));
    },
    [applyEntries],
  );

  const complete = useCallback(
    (mediaId: number) => {
      const entry = entriesRef.current.find((e) => e.mediaId === mediaId);
      if (!entry) return;
      const progress = entry.episodes ?? entry.progress;
      // Leaves the watching list now; the panel keeps it as a "rate it" card.
      applyEntries(entriesRef.current.filter((e) => e.mediaId !== mediaId));
      applyJustCompleted({ ...entry, status: "COMPLETED", progress });
      setSelectedId((cur) => (cur === mediaId ? null : cur));
      enqueueSave(() => saveEntry(mediaId, { status: "COMPLETED", progress }));
    },
    [applyEntries, applyJustCompleted, enqueueSave],
  );

  const setProgress = useCallback(
    (mediaId: number, progress: number) => {
      const entry = entriesRef.current.find((e) => e.mediaId === mediaId);
      if (!entry) return;
      const max = entry.aired ?? entry.episodes ?? Infinity;
      const next = Math.max(0, Math.min(max, Math.floor(progress)));
      if (entry.episodes !== null && next >= entry.episodes) {
        complete(mediaId);
        return;
      }
      if (next === entry.progress) return;
      patchEntry(mediaId, { progress: next });
      enqueueSave(() => saveEntry(mediaId, { progress: next }));
    },
    [complete, enqueueSave, patchEntry],
  );

  const setScore = useCallback(
    (mediaId: number, score: number) => {
      const done = justCompletedRef.current;
      if (done && done.mediaId === mediaId) applyJustCompleted({ ...done, score });
      else patchEntry(mediaId, { score });
      const update: EntryUpdate = { score };
      enqueueSave(() => saveEntry(mediaId, update));
    },
    [applyJustCompleted, enqueueSave, patchEntry],
  );

  const setListStatus = useCallback(
    (mediaId: number, status: ListStatus) => {
      // Anything but Watching leaves the watching list right away; adding to it needs the reload below for the media data.
      if (status !== "CURRENT" && status !== "REPEATING") {
        applyEntries(entriesRef.current.filter((e) => e.mediaId !== mediaId));
        setSelectedId((cur) => (cur === mediaId ? null : cur));
      }
      enqueueSave(async () => {
        await saveEntry(mediaId, { status });
        await loadList(generationRef.current);
      });
    },
    [applyEntries, enqueueSave, loadList],
  );

  const value = useMemo<AniListContextValue>(
    () => ({
      status,
      viewer,
      entries,
      alert,
      dismissAlert: () => setAlert(null),
      justCompleted,
      dismissJustCompleted: () => applyJustCompleted(null),
      panel,
      setPanel,
      selectedId,
      select: setSelectedId,
      refresh,
      setProgress,
      complete,
      setScore,
      setListStatus,
      activity,
      loadActivity,
    }),
    [status, viewer, entries, alert, justCompleted, panel, selectedId, activity, refresh, setProgress, complete, setScore, setListStatus, loadActivity, applyJustCompleted],
  );

  return <AniListContext.Provider value={value}>{children}</AniListContext.Provider>;
}

export function useAniList(): AniListContextValue {
  const ctx = useContext(AniListContext);
  if (!ctx) throw new Error("useAniList must be used within AniListProvider");
  return ctx;
}
