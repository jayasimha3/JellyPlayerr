import { useEffect, useMemo, useState } from "react";
import ActivityPanel from "../components/sonarr/ActivityPanel";
import CalendarStrip from "../components/sonarr/CalendarStrip";
import CalendarModal, { type CalendarItem } from "../components/arr/CalendarModal";
import SonarrNotConfigured from "../components/sonarr/SonarrNotConfigured";
import SonarrSeriesCard from "../components/sonarr/SonarrSeriesCard";
import { useArrConnection } from "../lib/useArrConnection";
import {
  getCalendar,
  getHistory,
  getQueue,
  getSeries,
  type SonarrCalendarEntry,
  type SonarrHistoryRecord,
  type SonarrQueueItem,
  type SonarrSeries,
} from "../lib/sonarr";
import {
  SONARR_SORTERS,
  collapseCalendarEntries,
  getCalendarWeekRange,
  getSeriesDownloadStatus,
} from "../lib/sonarrLibrary";

const calendarDateOf = (e: SonarrCalendarEntry) => e.airDateUtc ?? e.airDate;
const calendarTitleOf = (e: SonarrCalendarEntry) => e.series?.title ?? "Unknown series";
const calendarItems = (day: SonarrCalendarEntry[]): CalendarItem[] =>
  collapseCalendarEntries(day).map(({ key, entry, label }) => ({
    key,
    title: calendarTitleOf(entry),
    subtitle: label,
    to: `/sonarr/series/${entry.seriesId}`,
  }));
import PageReveal from "../components/ui/PageReveal";

type FilterId = "all" | "monitored" | "missing";
type SortId = "title" | "added" | "year";

const FILTERS: Array<{ id: FilterId; label: string }> = [
  { id: "all", label: "All" },
  { id: "monitored", label: "Monitored" },
  { id: "missing", label: "Missing episodes" },
];

const SORTS: Array<{ id: SortId; label: string }> = [
  { id: "title", label: "Title" },
  { id: "added", label: "Recently added" },
  { id: "year", label: "Year" },
];

/** Series grid — the Sonarr tab's landing screen. */
export default function SonarrScreen() {
  const { connection, loading: connectionLoading } = useArrConnection("sonarr");
  const [series, setSeries] = useState<SonarrSeries[] | null>(null);
  const [calendar, setCalendar] = useState<SonarrCalendarEntry[] | null>(null);
  const [queue, setQueue] = useState<SonarrQueueItem[] | null>(null);
  const [history, setHistory] = useState<SonarrHistoryRecord[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [filter, setFilter] = useState<FilterId>("all");
  const [sort, setSort] = useState<SortId>("added");
  const [searchTerm, setSearchTerm] = useState("");

  useEffect(() => {
    if (!connection) return;
    let cancelled = false;
    const { baseUrl, apiKey } = connection;
    const { start, end } = getCalendarWeekRange();

    getSeries(baseUrl, apiKey)
      .then((data) => {
        if (!cancelled) setSeries(data);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      });
    getCalendar(baseUrl, apiKey, start.toISOString(), end.toISOString())
      .then((data) => {
        if (!cancelled) setCalendar(data);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      });
    getQueue(baseUrl, apiKey)
      .then((data) => {
        if (!cancelled) setQueue(data.records);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      });
    getHistory(baseUrl, apiKey)
      .then((data) => {
        if (!cancelled) setHistory(data.records);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      });

    return () => {
      cancelled = true;
    };
  }, [connection]);

  const visibleSeries = useMemo(() => {
    if (!series) return null;
    let list = series;
    if (filter === "monitored") list = list.filter((s) => s.monitored);
    if (filter === "missing") {
      list = list.filter((s) => {
        const status = getSeriesDownloadStatus(s);
        return status === "missingMonitored" || status === "missingUnmonitored";
      });
    }
    const term = searchTerm.trim().toLowerCase();
    if (term) list = list.filter((s) => s.title.toLowerCase().includes(term));
    return [...list].sort(SONARR_SORTERS[sort]);
  }, [series, filter, sort, searchTerm]);

  // Series IDs with at least one episode actively downloading — the series
  // grid's "Downloading" status takes priority over complete/missing.
  const downloadingSeriesIds = useMemo(() => {
    const ids = new Set<number>();
    for (const item of queue ?? []) {
      if (item.seriesId != null) ids.add(item.seriesId);
    }
    return ids;
  }, [queue]);

  if (connectionLoading) {
    return <PageReveal ready={false}>{null}</PageReveal>;
  }

  if (!connection) {
    return <SonarrNotConfigured />;
  }

  // All four fetches run in parallel; reveal once they've all landed (or
  // any one failed) so the calendar/activity panels and the grid appear
  // together rather than each popping in on its own.
  const ready = error !== null || (series !== null && calendar !== null && queue !== null && history !== null);

  return (
    <PageReveal ready={ready} className="flex flex-col gap-6">
      <h1 className="font-serif text-2xl font-medium tracking-tight">Sonarr</h1>

      {calendarOpen && (
        <CalendarModal
          fetchRange={(start, end) => getCalendar(connection.baseUrl, connection.apiKey, start, end)}
          dateOf={calendarDateOf}
          toItems={calendarItems}
          titleOf={calendarTitleOf}
          countNoun="episodes"
          groupNoun="series"
          onClose={() => setCalendarOpen(false)}
        />
      )}

      <div className="flex flex-col gap-8 lg:flex-row lg:items-start lg:gap-10">
        <div className="min-w-0 flex-[1.7]">
          <CalendarStrip entries={calendar ?? []} onOpenFull={() => setCalendarOpen(true)} />
        </div>
        <div className="min-w-0 flex-1">
          <ActivityPanel queue={queue} history={history} />
        </div>
      </div>

      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-4">
            <h2 className="font-serif text-xl font-medium tracking-tight text-text">Series</h2>
            <div className="relative">
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-text-faint"
              >
                <circle cx="11" cy="11" r="7" />
                <path d="M21 21l-4.3-4.3" />
              </svg>
              <input
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.currentTarget.value)}
                placeholder="Search series…"
                aria-label="Search series"
                className="w-72 rounded-lg border border-border bg-surface py-1.5 pl-8 pr-3 text-sm text-text outline-none transition-colors placeholder:text-text-faint focus:border-accent"
              />
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2">
              {FILTERS.map((f) => (
                <button
                  key={f.id}
                  onClick={() => setFilter(f.id)}
                  className={`rounded-full px-3.5 py-1.5 text-sm font-medium transition-colors ${
                    filter === f.id
                      ? "bg-accent/15 text-accent"
                      : "text-text-muted hover:bg-white/5 hover:text-text"
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
            <select
              aria-label="Sort series"
              value={sort}
              onChange={(e) => setSort(e.currentTarget.value as SortId)}
              className="rounded-lg border border-border bg-surface px-3 py-1.5 text-sm text-text outline-none transition-colors focus:border-accent"
            >
              {SORTS.map((s) => (
                <option key={s.id} value={s.id}>
                  Sort: {s.label}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {error && <p className="text-sm text-danger">{error}</p>}
      {visibleSeries && visibleSeries.length === 0 && (
        <p className="text-text-muted">
          {searchTerm.trim() ? "No series match your search." : "No series match this filter."}
        </p>
      )}

      {visibleSeries && visibleSeries.length > 0 && (
        <div className="grid grid-cols-[repeat(auto-fill,9rem)] justify-between gap-x-5 gap-y-8 sm:grid-cols-[repeat(auto-fill,10rem)]">
          {visibleSeries.map((s) => (
            <div key={s.id} className="arr-grid-cell">
              <SonarrSeriesCard series={s} downloading={downloadingSeriesIds.has(s.id)} />
            </div>
          ))}
        </div>
      )}
    </PageReveal>
  );
}
