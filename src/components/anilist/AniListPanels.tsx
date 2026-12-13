import { useEffect, useRef, useState } from "react";
import type { RefObject } from "react";
import { useNavigate } from "react-router-dom";
import { useAniList } from "../../lib/AniListContext";
import ActivityFeed from "./ActivityFeed";
import AniListIcon from "./AniListIcon";
import EntryEditor from "./EntryEditor";
import SearchPane from "./SearchPane";
import SeriesDetail from "./SeriesDetail";
import Shelf from "./Shelf";
import { SelectableWatchingList } from "./WatchingList";
import { EntrySubline, newEpisodes, openExternal } from "./shared";
import FadeImage from "../ui/FadeImage";
import Button from "../ui/Button";
import OverlayScrollbar from "../ui/OverlayScrollbar";

type Tab = "watching" | "activity";

/** The icon button in the top-right of Home. */
export function AniListButton() {
  const { status, panel, setPanel } = useAniList();
  if (status === "off") return null;
  const open = panel !== "closed";
  return (
    <button
      data-anilist-toggle
      type="button"
      onClick={() => setPanel(open ? "closed" : "popover")}
      title="AniList"
      aria-label="AniList"
      aria-expanded={open}
      className={`relative flex h-10 w-10 cursor-pointer items-center justify-center rounded-full border bg-surface/80 shadow-lg shadow-black/20 backdrop-blur-md transition-colors ${
        open ? "border-accent/60 text-accent" : "border-border text-text-muted hover:text-text"
      }`}
    >
      <AniListIcon />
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
            navigate("/settings?section=integrations");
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

/** Header search box. Escape clears it before it can close the drawer. */
function SearchBox({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <label className="relative flex w-56 items-center">
      <svg className="pointer-events-none absolute left-2.5 text-text-faint" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
        <circle cx="11" cy="11" r="7" />
        <path d="M20 20l-3.5-3.5" />
      </svg>
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape" && value) {
            e.stopPropagation();
            onChange("");
          }
        }}
        placeholder="Search anime to add…"
        aria-label="Search anime"
        className="w-full rounded-full border border-border bg-surface-raised py-1.5 pl-8 pr-7 text-[13px] text-text outline-none transition-colors placeholder:text-text-faint focus:border-accent"
      />
      {value && (
        <button
          type="button"
          onClick={() => onChange("")}
          aria-label="Clear search"
          className="absolute right-2 flex h-5 w-5 cursor-pointer items-center justify-center rounded-full text-text-faint hover:text-text"
        >
          <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
      )}
    </label>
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
  const waiting = entries.reduce((sum, e) => sum + newEpisodes(e), 0);

  return (
    <div
      ref={ref}
      role="dialog"
      aria-label="AniList"
      className="anilist-popover absolute right-8 top-[68px] z-30 flex max-h-[min(40rem,calc(100%-6rem))] w-[26rem] max-w-[calc(100%-4rem)] flex-col overflow-hidden rounded-2xl border border-border bg-surface shadow-2xl shadow-black/60"
    >
      <div className={`flex items-center justify-between gap-3 px-3.5 pb-2.5 pt-3 ${tab === "activity" || !connected ? "border-b border-border" : ""}`}>
        {viewer ? (
          <button
            type="button"
            onClick={() => openExternal(viewer.siteUrl)}
            title="Open your AniList profile"
            className="group flex min-w-0 cursor-pointer items-center gap-2.5 text-left"
          >
            <span className="flex h-7 w-7 flex-shrink-0 items-center justify-center overflow-hidden rounded-full bg-surface-raised text-xs font-semibold text-text-muted">
              {viewer.avatar ? (
                <FadeImage src={viewer.avatar} alt="" draggable={false} className="h-full w-full object-cover" />
              ) : (
                viewer.name[0]?.toUpperCase()
              )}
            </span>
            <span className="flex min-w-0 flex-col">
              <span className="truncate text-[13px] font-medium text-text transition-colors group-hover:text-accent">{viewer.name}</span>
              {connected && (
                <span className="text-[11px] text-text-faint">
                  {entries.length} watching
                  {waiting > 0 && ` · ${waiting} waiting`}
                </span>
              )}
            </span>
          </button>
        ) : (
          <span />
        )}
        <TabBar tab={tab} onChange={setTab} watchingCount={0} />
      </div>
      <AlertBar />
      {/* Overlay scrollbar: a native one would take width from the shelf's grid whenever an open tray makes it scroll.
          Flex column rather than h-full: the popover only has a max-height, so h-full wouldn't resolve and the
          content would grow past the footer instead of scrolling. */}
      <OverlayScrollbar wrapperClassName="flex min-h-0 min-w-0 flex-1 flex-col" className="min-h-0 flex-1">
        {!connected ? (
          <ConnectionState />
        ) : tab === "watching" ? (
          <Shelf format={format} />
        ) : (
          <ActivityFeed />
        )}
      </OverlayScrollbar>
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
  const [term, setTerm] = useState("");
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
        <div className="flex items-center justify-between gap-3 border-b border-border px-3 py-2">
          <TabBar tab={tab} onChange={setTab} watchingCount={entries.length} />
          {connected && <SearchBox value={term} onChange={setTerm} />}
        </div>
        <AlertBar />
        {!connected ? (
          <div className="min-h-0 flex-1 overflow-y-auto">
            <ConnectionState />
          </div>
        ) : term.trim() ? (
          <SearchPane term={term.trim()} format={format} />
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
                <SeriesDetail key={selected.mediaId} mediaId={selected.mediaId} seed={selected} subline={<EntrySubline entry={selected} />}>
                  <EntryEditor entry={selected} format={format} />
                </SeriesDetail>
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
