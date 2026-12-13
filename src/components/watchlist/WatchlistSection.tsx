import { useState } from "react";
import type { CSSProperties, PointerEvent as ReactPointerEvent, ReactNode } from "react";
import { Link } from "react-router-dom";
import type { Api } from "@jellyfin/sdk";
import FadeImage from "../ui/FadeImage";
import { useWatchlist } from "../../lib/WatchlistContext";
import { entryKey, type WatchlistEntry, type WatchlistKind } from "../../lib/watchlist";
import { entryImageUrl, entryRoute, WATCHLIST_TABS } from "./shared";

/** How long a dropped row takes to glide into its slot, and the other rows to slide aside. */
const SLIDE_MS = 160;

interface DragState {
  kind: WatchlistKind;
  from: number;
  /** Slot the dragged row would land in if dropped now. */
  over: number;
  /** Pointer travel since pickup, clamped to the list — the dragged row follows this. */
  delta: number;
  /** Distance between consecutive rows (height + gap). Rows are equal height. */
  pitch: number;
  /** Released: the row is gliding into `over` before the move is committed. */
  settling: boolean;
}

function RowButton({ onClick, disabled, title, children }: { onClick: () => void; disabled?: boolean; title: string; children: ReactNode }) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      title={title}
      aria-label={title}
      className="flex h-8 w-8 items-center justify-center rounded-full text-text-muted transition-colors hover:bg-white/10 hover:text-text disabled:pointer-events-none disabled:opacity-30"
    >
      {children}
    </button>
  );
}

/**
 * Where a row draws during a drag. The list itself keeps its stored order
 * until the drop; the dragged row follows the pointer and the rows it
 * passes slide one slot the other way to open a gap, so the reorder
 * commits with every row already sitting where the new order puts it — no
 * jump. Outside a drag, rows have no transform and no transition, so the
 * commit's re-render lands without animating back from those offsets.
 */
function rowStyle(drag: DragState | null, kind: WatchlistKind, index: number): CSSProperties | undefined {
  if (!drag || drag.kind !== kind) return undefined;
  const { from, over, pitch } = drag;
  if (index === from) {
    return {
      transform: `translateY(${drag.settling ? (over - from) * pitch : drag.delta}px) scale(${drag.settling ? 1 : 1.02})`,
      transition: drag.settling ? `transform ${SLIDE_MS}ms ease-out` : "none",
      zIndex: 10,
      position: "relative",
    };
  }
  let shift = 0;
  if (from < over && index > from && index <= over) shift = -pitch;
  else if (from > over && index >= over && index < from) shift = pitch;
  return { transform: `translateY(${shift}px)`, transition: `transform ${SLIDE_MS}ms ease-out` };
}

/**
 * The full ranked watchlist, on the Library page below the library cards —
 * Shows and Movies side by side, each its own ranking. Reorder by dragging
 * a row's handle or with its up/down buttons. Dragging is pointer-event
 * based rather than HTML5 drag-and-drop: Tauri's window-level file-drop
 * handling (dragDropEnabled, on by default) swallows HTML5 drag events in
 * the WebView on Windows.
 */
export default function WatchlistSection({ api }: { api: Api }) {
  const { watchlist, items, error, move, remove } = useWatchlist();
  const [drag, setDrag] = useState<DragState | null>(null);

  if (!watchlist) {
    return error ? (
      <section className="flex flex-col gap-4">
        <h2 className="font-serif text-xl font-medium tracking-tight text-text">Watchlist</h2>
        <p className="text-sm text-danger">{error}</p>
      </section>
    ) : null;
  }

  // Tracked on window rather than via pointer capture on the handle, so the
  // drag survives the pointer leaving the handle (or the row) entirely.
  function handlePointerDown(e: ReactPointerEvent<HTMLButtonElement>, kind: WatchlistKind, index: number, count: number) {
    if (e.button !== 0 || drag) return;
    e.preventDefault();
    const row = e.currentTarget.closest("li");
    const list = row?.parentElement;
    if (!row || !list) return;
    const gap = parseFloat(getComputedStyle(list).rowGap) || 0;
    const pitch = row.getBoundingClientRect().height + gap;
    const startY = e.clientY;
    let current: DragState = { kind, from: index, over: index, delta: 0, pitch, settling: false };
    setDrag(current);

    const bodyStyle = document.body.style;
    const prevCursor = bodyStyle.cursor;
    const prevUserSelect = bodyStyle.userSelect;
    bodyStyle.cursor = "grabbing";
    bodyStyle.userSelect = "none";

    const onMove = (ev: PointerEvent) => {
      const delta = Math.max(-index * pitch, Math.min((count - 1 - index) * pitch, ev.clientY - startY));
      const over = index + Math.round(delta / pitch);
      current = { ...current, delta, over };
      setDrag(current);
    };
    const finish = (commit: boolean) => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
      bodyStyle.cursor = prevCursor;
      bodyStyle.userSelect = prevUserSelect;
      const target = commit ? current.over : current.from;
      setDrag({ ...current, over: target, settling: true });
      // Commit once the row has glided into place; both updates land in
      // one render, swapping the transformed layout for the real order.
      window.setTimeout(() => {
        if (target !== current.from) move(kind, current.from, target);
        setDrag(null);
      }, SLIDE_MS);
    };
    const onUp = () => finish(true);
    const onCancel = () => finish(false);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
  }

  function renderRow(kind: WatchlistKind, entries: WatchlistEntry[], entry: WatchlistEntry, index: number) {
    const item = entry.jellyfinId ? items.get(entry.jellyfinId) : undefined;
    const posterUrl = entryImageUrl(api, entry, item, "poster", 120);
    const lifted = drag?.kind === kind && drag.from === index;
    const added = new Date(entry.addedAt).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });

    return (
      <li
        key={entryKey(entry)}
        style={rowStyle(drag, kind, index)}
        className={`flex items-center gap-4 rounded-xl px-3 py-2.5 ${
          lifted ? "bg-surface-raised shadow-2xl shadow-black/50 ring-1 ring-accent/60" : "bg-surface hover:bg-surface-raised"
        }`}
      >
        <button
          onPointerDown={(e) => handlePointerDown(e, kind, index, entries.length)}
          title="Drag to reorder"
          aria-label={`Reorder ${entry.title}`}
          className={`flex h-8 w-6 flex-shrink-0 touch-none items-center justify-center hover:text-text-muted ${
            lifted ? "cursor-grabbing text-text-muted" : "cursor-grab text-text-faint"
          }`}
        >
          <svg width="12" height="16" viewBox="0 0 12 16" fill="currentColor">
            <circle cx="3" cy="3" r="1.4" />
            <circle cx="9" cy="3" r="1.4" />
            <circle cx="3" cy="8" r="1.4" />
            <circle cx="9" cy="8" r="1.4" />
            <circle cx="3" cy="13" r="1.4" />
            <circle cx="9" cy="13" r="1.4" />
          </svg>
        </button>
        <span className="w-6 flex-shrink-0 text-right font-serif text-lg font-medium text-text-muted">{index + 1}</span>
        <Link to={entryRoute(kind, entry)} className="h-[4.5rem] w-12 flex-shrink-0 overflow-hidden rounded-md bg-surface-raised ring-1 ring-border">
          {posterUrl && <FadeImage src={posterUrl} alt="" loading="lazy" className="h-full w-full object-cover" />}
        </Link>
        <div className="min-w-0 flex-1">
          <Link to={entryRoute(kind, entry)} className="block truncate text-sm font-medium text-text no-underline hover:underline">
            {entry.title}
          </Link>
          <p className="truncate text-xs text-text-muted">
            {entry.year ?? "—"}
            {!entry.jellyfinId && " · Not in your library"}
            <span className="text-text-faint"> · Added {added}</span>
          </p>
        </div>
        <div className="flex flex-shrink-0 items-center gap-1">
          <RowButton onClick={() => move(kind, index, index - 1)} disabled={drag != null || index === 0} title="Move up">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M6 15l6-6 6 6" />
            </svg>
          </RowButton>
          <RowButton onClick={() => move(kind, index, index + 1)} disabled={drag != null || index === entries.length - 1} title="Move down">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M6 9l6 6 6-6" />
            </svg>
          </RowButton>
          <RowButton onClick={() => remove(kind, entryKey(entry))} disabled={drag != null} title="Remove from watchlist">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </RowButton>
        </div>
      </li>
    );
  }

  return (
    <section className="flex flex-col gap-4">
      <h2 className="font-serif text-xl font-medium tracking-tight text-text">Watchlist</h2>
      {error && <p className="text-sm text-danger">{error}</p>}
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-2">
        {WATCHLIST_TABS.map(({ key: kind, label }) => {
          const entries = watchlist[kind];
          return (
            <div key={kind} className="flex min-w-0 flex-col gap-3">
              <h3 className="text-[13px] font-semibold text-text-muted">
                {label} <span className="font-normal text-text-faint">({entries.length})</span>
              </h3>
              {entries.length === 0 ? (
                <p className="text-sm text-text-faint">
                  No {kind === "movie" ? "movies" : "shows"} yet. Add one with the bookmark button on its page — it's removed
                  automatically once you start watching.
                </p>
              ) : (
                <ol className="flex flex-col gap-2">{entries.map((entry, i) => renderRow(kind, entries, entry, i))}</ol>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
