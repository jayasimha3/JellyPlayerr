import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import Modal, { useModalExit } from "../ui/Modal";

export interface CalendarItem {
  key: string;
  title: string;
  subtitle?: string;
  to: string;
}

const MONTH_FORMAT = new Intl.DateTimeFormat(undefined, { month: "long", year: "numeric" });
const WEEKDAY_FORMAT = new Intl.DateTimeFormat(undefined, { weekday: "short" });
const MAX_VISIBLE = 3;

/** Local date key (YYYY-MM-DD) used to bucket entries into grid cells. */
function dateKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function startOfMonth(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), 1);
}

function monthId(d: Date): string {
  return `${d.getFullYear()}-${d.getMonth()}`;
}

/**
 * Six weeks (Sunday first) from the week containing the 1st, each as 7
 * local-midnight Dates. Always six, even when the month needs five, so the
 * popup keeps one height while paging through months.
 */
function getMonthWeeks(month: Date): Date[][] {
  const first = startOfMonth(month);
  return Array.from({ length: 6 }, (_, r) =>
    Array.from({ length: 7 }, (_, c) => new Date(first.getFullYear(), first.getMonth(), 1 - first.getDay() + r * 7 + c)),
  );
}

interface CalendarModalProps<TEntry> {
  /** Fetches the entries between two ISO timestamps (the visible grid's first and last instant). */
  fetchRange: (start: string, end: string) => Promise<TEntry[]>;
  /** The date this entry belongs on (air date / release date), or undefined to skip it. */
  dateOf: (entry: TEntry) => string | undefined;
  /** One day's entries, already sorted by time, turned into rows (the caller decides how to collapse them). */
  toItems: (dayEntries: TEntry[]) => CalendarItem[];
  titleOf: (entry: TEntry) => string;
  /** "episodes" / "releases" and "series" / "titles" for the footer totals. */
  countNoun: string;
  groupNoun: string;
  onClose: () => void;
}

/**
 * Full month calendar opened from the "Coming up" strip. Visually an
 * extension of that strip: borderless columns split by hairline dividers,
 * text-only entries, and today marked in the accent colour. Shared by the
 * Sonarr and Radarr screens, which supply the fetch and row mapping.
 */
export default function CalendarModal<TEntry>({
  fetchRange,
  dateOf,
  toItems,
  titleOf,
  countNoun,
  groupNoun,
  onClose: onCloseProp,
}: CalendarModalProps<TEntry>) {
  const { close, modalProps } = useModalExit(onCloseProp);
  const navigate = useNavigate();
  // `month` is where the user is heading (drives the header); `view` is what
  // the grid actually shows. The grid only swaps once the new month's data is
  // in, so old entries never sit on new dates mid-load, and the swap is the
  // one thing that animates.
  const [month, setMonth] = useState(() => startOfMonth(new Date()));
  const [view, setView] = useState<{ month: Date; entries: TEntry[]; dir: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const cache = useRef(new Map<string, TEntry[]>());
  const fetchRangeRef = useRef(fetchRange);
  fetchRangeRef.current = fetchRange;

  const weeks = useMemo(() => getMonthWeeks(view?.month ?? month), [view, month]);
  const entries = view?.entries;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [close]);

  useEffect(() => {
    let cancelled = false;

    function load(target: Date): Promise<TEntry[]> {
      const id = monthId(target);
      const hit = cache.current.get(id);
      if (hit) return Promise.resolve(hit);
      const w = getMonthWeeks(target);
      const last = w[5][6];
      const end = new Date(last.getFullYear(), last.getMonth(), last.getDate(), 23, 59, 59, 999);
      return fetchRangeRef.current(w[0][0].toISOString(), end.toISOString()).then((data) => {
        cache.current.set(id, data);
        return data;
      });
    }

    setError(null);
    load(month)
      .then((data) => {
        if (cancelled) return;
        setView((prev) => ({
          month,
          entries: data,
          dir: prev ? Math.sign(month.getTime() - prev.month.getTime()) : 0,
        }));
        // Warm the neighbours so the next click is instant.
        for (const delta of [1, -1]) {
          load(new Date(month.getFullYear(), month.getMonth() + delta, 1)).catch(() => {});
        }
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      });
    return () => {
      cancelled = true;
    };
  }, [month]);

  const { itemsByDay, total, groups } = useMemo(() => {
    const byDay = new Map<string, TEntry[]>();
    const titles = new Set<string>();
    let count = 0;
    const shownMonth = view?.month ?? month;
    for (const entry of entries ?? []) {
      const raw = dateOf(entry);
      if (!raw) continue;
      const date = new Date(raw);
      const key = dateKey(date);
      const list = byDay.get(key);
      if (list) list.push(entry);
      else byDay.set(key, [entry]);
      if (date.getMonth() === shownMonth.getMonth() && date.getFullYear() === shownMonth.getFullYear()) {
        count++;
        titles.add(titleOf(entry));
      }
    }
    const result = new Map<string, CalendarItem[]>();
    for (const [key, list] of byDay) {
      list.sort((a, b) => (dateOf(a) ?? "").localeCompare(dateOf(b) ?? ""));
      result.set(key, toItems(list));
    }
    return { itemsByDay: result, total: count, groups: titles.size };
    // dateOf/toItems/titleOf are stable per caller; the shown view drives the result.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view]);

  const todayKey = dateKey(new Date());
  const thisMonth = startOfMonth(new Date());

  function shift(delta: number) {
    setMonth(new Date(month.getFullYear(), month.getMonth() + delta, 1));
  }

  return (
    <Modal {...modalProps}>
      <div className="flex max-h-[90vh] w-[92vw] max-w-6xl flex-col gap-5 overflow-y-auto rounded-2xl border border-border bg-surface-raised px-7 pb-6 pt-6 shadow-2xl">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <h2 className="font-serif text-xl font-medium tracking-tight text-text">
            Calendar
            <span className="ml-2 font-sans text-sm font-normal text-text-faint">{MONTH_FORMAT.format(month)}</span>
          </h2>
          <div className="flex items-baseline gap-4 text-xs font-medium">
            <button onClick={() => shift(-1)} className="text-text-muted hover:text-text" aria-label="Previous month">
              ‹ Prev
            </button>
            <button
              onClick={() => setMonth(thisMonth)}
              disabled={month.getTime() === thisMonth.getTime()}
              className="text-accent hover:underline disabled:text-text-faint disabled:no-underline"
            >
              Today
            </button>
            <button onClick={() => shift(1)} className="text-text-muted hover:text-text" aria-label="Next month">
              Next ›
            </button>
            <button
              onClick={close}
              aria-label="Close"
              className="ml-1 flex h-6 w-6 items-center justify-center self-center rounded-full text-text-muted hover:bg-white/10 hover:text-text"
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M6 6l12 12M18 6L6 18" />
              </svg>
            </button>
          </div>
        </div>

        {error && <p className="text-sm text-danger">{error}</p>}

        <div className="min-h-[640px]">
          <div className="grid grid-cols-7">
            {weeks[0].map((d, c) => (
              <span
                key={c}
                className={`pb-2 text-[11px] font-semibold uppercase tracking-wide text-text-faint ${
                  c === 0 ? "" : "pl-3.5"
                }`}
              >
                {WEEKDAY_FORMAT.format(d)}
              </span>
            ))}
          </div>
          {view && (
          <div
            key={monthId(view.month)}
            className={view.dir === 0 ? "cal-fade" : view.dir > 0 ? "cal-slide-next" : "cal-slide-prev"}
          >
          {weeks.map((week) => (
            <div key={dateKey(week[0])} className="grid grid-cols-7 border-t border-border">
              {week.map((d, c) => {
                const key = dateKey(d);
                const items = itemsByDay.get(key) ?? [];
                const shown = items.slice(0, MAX_VISIBLE);
                const isToday = key === todayKey;
                const past = key < todayKey;
                const outside = d.getMonth() !== (view?.month ?? month).getMonth();
                return (
                  <div
                    key={key}
                    className={`flex min-h-[104px] min-w-0 flex-col gap-1.5 pb-3 pt-2.5 ${c === 0 ? "pl-0" : "pl-3.5"} ${
                      c === 6 ? "pr-0" : "border-r border-border pr-3.5"
                    } ${isToday ? "shadow-[inset_0_2px_0_var(--color-accent)]" : ""}`}
                  >
                    <span
                      className={`flex h-[22px] w-fit min-w-[22px] items-center justify-center rounded-full text-xs font-semibold ${
                        isToday
                          ? "bg-accent px-1 text-bg"
                          : outside
                            ? "text-text-faint/50"
                            : "text-text-faint"
                      }`}
                    >
                      {d.getDate()}
                    </span>
                    <div className={`flex min-w-0 flex-col gap-1.5 ${past || outside ? "opacity-55" : ""}`}>
                      {shown.map((item) => (
                        <button
                          key={item.key}
                          onClick={() => navigate(item.to)}
                          className="flex min-w-0 flex-col text-left"
                        >
                          <span className="truncate text-[13px] font-semibold text-text hover:underline">
                            {item.title}
                          </span>
                          {item.subtitle && (
                            <span className="truncate text-[11px] text-text-faint">{item.subtitle}</span>
                          )}
                        </button>
                      ))}
                      {items.length > MAX_VISIBLE && (
                        <span className="text-[11px] font-medium text-accent">+{items.length - MAX_VISIBLE} more</span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          ))}
          </div>
          )}
        </div>

        <div className="flex gap-6 border-t border-border pt-3 text-xs text-text-faint">
          <span>
            <b className="font-semibold text-text">{total}</b> {countNoun}
          </span>
          <span>
            <b className="font-semibold text-text">{groups}</b> {groupNoun}
          </span>
        </div>
      </div>
    </Modal>
  );
}
