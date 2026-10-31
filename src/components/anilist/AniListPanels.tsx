import { useEffect, useRef, useState } from "react";
import type { RefObject } from "react";
import { useNavigate } from "react-router-dom";
import { useAniList } from "../../lib/AniListContext";
import ActivityFeed from "./ActivityFeed";
import AniListIcon from "./AniListIcon";
import EntryEditor from "./EntryEditor";
import { ExpandingWatchingList, SelectableWatchingList } from "./WatchingList";
import { Poster, EntrySubline, openExternal } from "./shared";
import FadeImage from "../ui/FadeImage";
import Button from "../ui/Button";

type Tab = "watching" | "activity";

/** The icon button in the top-right of Home. A badge counts series with episodes you haven't logged. */
export function AniListButton() {
  const { status, newCount, panel, setPanel } = useAniList();
  if (status === "off") return null;
  const open = panel !== "closed";
  return (
    <button
      data-anilist-toggle
      type="button"
      onClick={() => setPanel(open ? "closed" : "popover")}
      title="AniList"
      aria-label={newCount > 0 ? `AniList, ${newCount} with new episodes` : "AniList"}
      aria-expanded={open}
      className={`relative flex h-10 w-10 cursor-pointer items-center justify-center rounded-full border bg-surface/80 shadow-lg shadow-black/20 backdrop-blur-md transition-colors ${
        open ? "border-accent/60 text-accent" : "border-border text-text-muted hover:text-text"
      }`}
    >
      <AniListIcon />
      {newCount > 0 && (
        <span className="absolute -right-1 -top-1 flex h-[17px] min-w-[17px] items-center justify-center rounded-full border-2 border-bg bg-accent px-1 text-[10px] font-bold text-white">
          {newCount}
        </span>
      )}
    </button>
  );
}

function TabBar({ tab, onChange, watchingCount }: { tab: Tab; onChange: (t: Tab) => void; watchingCount: number }) {
  const items: Array<[Tab, string]> = [
    ["watching", "Watching"],
    ["activity", "Activity"],
  ];
  return (
    <div className="flex gap-0.5" role="tablist">
      {items.map(([key, label]) => (
        <button
          key={key}
          type="button"
          role="tab"
          aria-selected={tab === key}
          onClick={() => onChange(key)}
          className={`flex cursor-pointer items-center gap-1.5 rounded-md px-2.5 py-1.5 text-[13px] font-medium transition-colors ${
            tab === key ? "bg-surface-raised text-text" : "text-text-muted hover:text-text"
          }`}
        >
          {label}
          {key === "watching" && watchingCount > 0 && <span className="text-[11px] text-text-faint">{watchingCount}</span>}
        </button>
      ))}
    </div>
  );
}

/** What the panels show instead of the list while there is no usable connection. */
function ConnectionState() {
  const { status, alert, refresh, setPanel } = useAniList();
  const navigate = useNavigate();

  if (status === "loading") {
    return <p className="px-4 py-10 text-center text-sm text-text-muted">Loading your list…</p>;
  }
  if (status === "disconnected") {
    return (
      <div className="flex flex-col items-center gap-3 px-6 py-10 text-center">
        <p className="text-sm text-text-muted">
          {alert ?? "Log in to AniList to see what you're watching and log episodes from here."}
        </p>
        <Button
          variant="primary"
          onClick={() => {
            setPanel("closed");
            navigate("/settings?section=anilist");
          }}
        >
          Connect AniList
        </Button>
      </div>
    );
  }
  return (
    <div className="flex flex-col items-center gap-3 px-6 py-10 text-center">
      <p className="text-sm text-danger">{alert ?? "Could not load AniList."}</p>
      <Button onClick={() => void refresh(true)}>Retry</Button>
    </div>
  );
}

function AlertBar() {
  const { alert, dismissAlert, status } = useAniList();
  if (!alert || status !== "ready") return null;
  return (
    <div className="flex items-start gap-2 border-b border-danger/30 bg-danger/10 px-3.5 py-2 text-xs text-danger">
      <span className="flex-1">{alert}</span>
      <button type="button" onClick={dismissAlert} className="cursor-pointer text-danger/80 hover:text-danger" aria-label="Dismiss">
        ✕
      </button>
    </div>
  );
}

/** Closes the panel on Escape, and (when `outside`) on a press outside `ref` other than on the header toggle. */
function useDismiss(ref: RefObject<HTMLElement | null>, setPanel: (panel: "closed") => void, outside: boolean) {
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setPanel("closed");
    }
    function onDown(e: MouseEvent) {
      const target = e.target as Element | null;
      if (!outside || !target || ref.current?.contains(target) || target.closest("[data-anilist-toggle]")) return;
      setPanel("closed");
    }
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onDown);
    };
  }, [ref, setPanel, outside]);
}

export function AniListPopover() {
  const { status, viewer, entries, refresh, setPanel } = useAniList();
  const [tab, setTab] = useState<Tab>("watching");
  const ref = useRef<HTMLDivElement>(null);
  useDismiss(ref, setPanel, true);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const format = viewer?.scoreFormat ?? "POINT_10";
  const connected = status === "ready";

  return (
    <div
      ref={ref}
      role="dialog"
      aria-label="AniList"
      className="anilist-popover absolute right-8 top-[68px] z-30 flex max-h-[min(34rem,calc(100%-6rem))] w-[26rem] max-w-[calc(100%-4rem)] flex-col overflow-hidden rounded-xl border border-border bg-surface shadow-2xl shadow-black/60"
    >
      <div className="flex items-center justify-between border-b border-border px-3 py-2">
        <TabBar tab={tab} onChange={setTab} watchingCount={entries.length} />
        {viewer && (
          <button
            type="button"
            onClick={() => openExternal(viewer.siteUrl)}
            title="Open your AniList profile"
            className="flex cursor-pointer items-center gap-2 text-xs text-text-muted transition-colors hover:text-text"
          >
            {viewer.name}
          </button>
        )}
      </div>
      <AlertBar />
      <div className="min-h-0 flex-1 overflow-y-auto">
        {!connected ? (
          <ConnectionState />
        ) : tab === "watching" ? (
          <ExpandingWatchingList format={format} />
        ) : (
          <ActivityFeed />
        )}
      </div>
      {connected && (
        <div className="flex items-center justify-end border-t border-border px-3.5 py-2">
          <button
            type="button"
            onClick={() => setPanel("drawer")}
            className="cursor-pointer text-xs text-text-muted transition-colors hover:text-accent"
          >
            Open full view →
          </button>
        </div>
      )}
    </div>
  );
}

export function AniListDrawer() {
  const { status, viewer, entries, selectedId, setPanel } = useAniList();
  const [tab, setTab] = useState<Tab>("watching");
  const ref = useRef<HTMLDivElement>(null);
  useDismiss(ref, setPanel, false);

  const format = viewer?.scoreFormat ?? "POINT_10";
  const selected = entries.find((e) => e.mediaId === selectedId) ?? entries[0] ?? null;
  const connected = status === "ready";

  return (
    <div className="absolute inset-0 z-30">
      <div className="anilist-scrim absolute inset-0 bg-black/50" onClick={() => setPanel("closed")} aria-hidden />
      <aside
        ref={ref}
        role="dialog"
        aria-label="AniList"
        className="anilist-drawer absolute inset-y-0 right-0 flex w-[44rem] max-w-full flex-col border-l border-border bg-surface shadow-2xl shadow-black/60"
      >
        <div className="flex items-center gap-3 border-b border-border px-4 py-3">
          <h2 className="mr-auto flex items-center gap-2 font-serif text-lg font-medium tracking-tight text-text">
            <AniListIcon size={17} />
            AniList
          </h2>
          {viewer && (
            <button
              type="button"
              onClick={() => openExternal(viewer.siteUrl)}
              className="cursor-pointer text-xs text-text-muted transition-colors hover:text-text"
            >
              {viewer.name} ↗
            </button>
          )}
          <button
            type="button"
            onClick={() => setPanel("closed")}
            aria-label="Close"
            className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-full text-text-muted transition-colors hover:bg-white/10 hover:text-text"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>
        <div className="border-b border-border px-3 py-2">
          <TabBar tab={tab} onChange={setTab} watchingCount={entries.length} />
        </div>
        <AlertBar />
        {!connected ? (
          <div className="min-h-0 flex-1 overflow-y-auto">
            <ConnectionState />
          </div>
        ) : tab === "activity" ? (
          <div className="min-h-0 flex-1 overflow-y-auto">
            <ActivityFeed />
          </div>
        ) : (
          <div className="grid min-h-0 flex-1 grid-cols-[17rem_1fr]">
            <div className="min-h-0 overflow-y-auto border-r border-border">
              <SelectableWatchingList format={format} />
            </div>
            <div className="min-h-0 overflow-y-auto">
              {selected ? (
                <div key={selected.mediaId} className="flex flex-col">
                  <div className="relative h-28 overflow-hidden bg-surface-raised">
                    {selected.cover && (
                      <FadeImage
                        src={selected.cover}
                        alt=""
                        draggable={false}
                        className="h-full w-full scale-110 object-cover opacity-40 blur-md"
                      />
                    )}
                    <div className="absolute inset-0 bg-gradient-to-t from-surface to-transparent" />
                  </div>
                  <div className="-mt-12 flex items-end gap-4 px-5">
                    <Poster src={selected.cover} color={selected.color} className="h-[7.5rem] w-[5.25rem] shadow-lg shadow-black/40" />
                    <div className="flex min-w-0 flex-col gap-1.5 pb-1">
                      <h3 className="font-serif text-xl font-medium leading-tight tracking-tight text-text">{selected.title}</h3>
                      <EntrySubline entry={selected} />
                    </div>
                  </div>
                  <div className="px-5 pb-6 pt-5">
                    <EntryEditor entry={selected} format={format} />
                  </div>
                </div>
              ) : (
                <p className="px-6 py-10 text-center text-sm text-text-muted">
                  {status === "ready" ? "Pick a series to edit it." : ""}
                </p>
              )}
            </div>
          </div>
        )}
      </aside>
    </div>
  );
}

/** Mounts whichever panel is open. Rendered inside AppShell's `relative` content card so both anchor to it. */
export default function AniListPanels() {
  const { panel } = useAniList();
  if (panel === "popover") return <AniListPopover />;
  if (panel === "drawer") return <AniListDrawer />;
  return null;
}
