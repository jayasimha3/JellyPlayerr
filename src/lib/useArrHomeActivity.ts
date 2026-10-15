// Aggregates Sonarr + Radarr into the two pieces HomeScreen's "Coming Up"
// section needs: a merged 7-day calendar and a merged "recently imported"
// feed. Mirrors useArrConnection's "load once per mount" shape, but fans out to both services and tags every entry with
// its source so the UI can link back to the right detail screen.
import { useEffect, useState } from "react";
import { getArrConnection } from "./arrConfigStore";
import {
  getCalendar as getSonarrCalendar,
  getHistory as getSonarrHistory,
  getQueue as getSonarrQueue,
  type SonarrCalendarEntry,
  type SonarrQueueItem,
} from "./sonarr";
import {
  getCalendar as getRadarrCalendar,
  getHistory as getRadarrHistory,
  getQueue as getRadarrQueue,
  type RadarrCalendarEntry,
  type RadarrQueueItem,
} from "./radarr";
import { collapseCalendarEntries, collapseHistoryRecords, getCalendarWeekRange } from "./sonarrLibrary";

export type ComingUpEntry =
  | { source: "sonarr"; id: number; date: Date; title: string; subtitle: string; seriesId: number }
  | { source: "radarr"; id: number; date: Date; title: string; subtitle: string; movieId: number };

export interface ComingUpDay {
  date: Date;
  isToday: boolean;
  entries: ComingUpEntry[];
}

export type RecentEntry =
  | { source: "sonarr"; id: number; date: string; title: string; subtitle: string; seriesId: number }
  | { source: "radarr"; id: number; date: string; title: string; movieId: number };

/** A row still downloading, surfaced ahead of imported history in the same feed — percent/timeleft for the slim progress bar. */
export type DownloadingEntry =
  | { source: "sonarr"; id: number; title: string; subtitle: string; seriesId: number; percent: number; timeleft?: string }
  | { source: "radarr"; id: number; title: string; movieId: number; percent: number; timeleft?: string };

function queuePercent(item: { size: number; sizeleft: number }): number {
  return item.size > 0 ? Math.round(((item.size - item.sizeleft) / item.size) * 100) : 0;
}

function dayOffset(offsetDays: number): Date {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + offsetDays);
  return d;
}

function isSameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

/** Radarr's /calendar entries can carry cinema/physical/digital dates independently — same preference order as RadarrScreen's own CalendarStrip. */
function radarrCalendarDate(entry: RadarrCalendarEntry): string | undefined {
  return entry.digitalRelease ?? entry.physicalRelease ?? entry.inCinemas;
}

function sonarrIsImported(record: { eventType: string }): boolean {
  return record.eventType === "downloadFolderImported";
}

function radarrIsImported(record: { eventType: string }): boolean {
  return record.eventType === "movieFileImported" || record.eventType === "downloadFolderImported";
}

function groupIntoDays(entries: ComingUpEntry[]): ComingUpDay[] {
  const days: ComingUpDay[] = Array.from({ length: 7 }, (_, i) => ({
    date: dayOffset(i),
    isToday: i === 0,
    entries: [],
  }));
  for (const entry of entries) {
    const day = days.find((d) => isSameDay(d.date, entry.date));
    if (day) day.entries.push(entry);
  }
  for (const day of days) {
    day.entries.sort((a, b) => a.date.getTime() - b.date.getTime());
  }
  return days;
}

interface ArrHomeActivity {
  /** null while loading; a 7-entry array (possibly all-empty) once loaded — never null after that, so the section can render its empty state instead of disappearing on a slow connection. */
  days: ComingUpDay[] | null;
  /** Merged, date-sorted (newest first) "recently imported" feed from whichever of Sonarr/Radarr are configured. */
  recent: RecentEntry[] | null;
  /** Merged in-progress queue items from whichever of Sonarr/Radarr are configured. */
  downloading: DownloadingEntry[] | null;
  /** True once neither service is configured — lets HomeScreen skip the section entirely rather than show two empty panels. */
  unconfigured: boolean;
  error: string | null;
}

/**
 * Loads and merges Sonarr/Radarr calendar + history for the Home screen's
 * "Coming Up" section. Either service being unconfigured/disabled is fine —
 * this just contributes nothing from that side, same as the Sonarr/Radarr
 * tabs themselves degrade when only one is set up.
 */
/** Re-poll while Home is mounted so Coming Up/Recently Imported don't need a remount to catch new arr activity. */
const POLL_INTERVAL_MS = 90_000;

export function useArrHomeActivity(): ArrHomeActivity {
  const [days, setDays] = useState<ComingUpDay[] | null>(null);
  const [recent, setRecent] = useState<RecentEntry[] | null>(null);
  const [downloading, setDownloading] = useState<DownloadingEntry[] | null>(null);
  const [unconfigured, setUnconfigured] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      try {
        const [sonarrConn, radarrConn] = await Promise.all([getArrConnection("sonarr"), getArrConnection("radarr")]);
        if (cancelled) return;
        if (!sonarrConn && !radarrConn) {
          setUnconfigured(true);
          setDays([]);
          setRecent([]);
          setDownloading([]);
          return;
        }

        const { start, end } = getCalendarWeekRange();
        const [sonarrCalendar, radarrCalendar, sonarrHistory, radarrHistory, sonarrQueue, radarrQueue] = await Promise.all([
          sonarrConn ? getSonarrCalendar(sonarrConn.baseUrl, sonarrConn.apiKey, start.toISOString(), end.toISOString()) : Promise.resolve<SonarrCalendarEntry[]>([]),
          radarrConn ? getRadarrCalendar(radarrConn.baseUrl, radarrConn.apiKey, start.toISOString(), end.toISOString()) : Promise.resolve<RadarrCalendarEntry[]>([]),
          sonarrConn ? getSonarrHistory(sonarrConn.baseUrl, sonarrConn.apiKey) : Promise.resolve({ records: [], totalRecords: 0 }),
          radarrConn ? getRadarrHistory(radarrConn.baseUrl, radarrConn.apiKey) : Promise.resolve({ records: [], totalRecords: 0 }),
          sonarrConn ? getSonarrQueue(sonarrConn.baseUrl, sonarrConn.apiKey) : Promise.resolve({ records: [] as SonarrQueueItem[] }),
          radarrConn ? getRadarrQueue(radarrConn.baseUrl, radarrConn.apiKey) : Promise.resolve({ records: [] as RadarrQueueItem[] }),
        ]);
        if (cancelled) return;

        const comingUpEntries: ComingUpEntry[] = [];
        const datedSonarr = sonarrCalendar
          .filter((e) => e.airDateUtc ?? e.airDate)
          .sort((a, b) => (a.airDateUtc ?? a.airDate ?? "").localeCompare(b.airDateUtc ?? b.airDate ?? ""));
        for (const { entry, label } of collapseCalendarEntries(datedSonarr)) {
          comingUpEntries.push({
            source: "sonarr",
            id: entry.id,
            date: new Date((entry.airDateUtc ?? entry.airDate)!),
            title: entry.series?.title ?? "Unknown series",
            subtitle: label,
            seriesId: entry.seriesId,
          });
        }
        for (const entry of radarrCalendar) {
          const raw = radarrCalendarDate(entry);
          if (!raw) continue;
          comingUpEntries.push({
            source: "radarr",
            id: entry.id,
            date: new Date(raw),
            title: entry.title,
            subtitle: entry.year ? String(entry.year) : "",
            movieId: entry.id,
          });
        }
        setDays(groupIntoDays(comingUpEntries));

        const recentEntries: RecentEntry[] = [
          ...collapseHistoryRecords(
            [...sonarrHistory.records.filter(sonarrIsImported)].sort((a, b) => b.date.localeCompare(a.date)),
          ).map(
            ({ record: r, label }): RecentEntry => ({
              source: "sonarr",
              id: r.id,
              date: r.date,
              title: r.series?.title ?? "Unknown series",
              subtitle: label,
              seriesId: r.seriesId ?? 0,
            }),
          ),
          ...radarrHistory.records.filter(radarrIsImported).map(
            (r): RecentEntry => ({
              source: "radarr",
              id: r.id,
              date: r.date,
              title: r.movie?.title ?? "Unknown movie",
              movieId: r.movieId ?? 0,
            }),
          ),
        ].sort((a, b) => b.date.localeCompare(a.date));
        setRecent(recentEntries);

        const downloadingEntries: DownloadingEntry[] = [
          ...sonarrQueue.records.map(
            (item): DownloadingEntry => ({
              source: "sonarr",
              id: item.id,
              title: item.series?.title ?? "Unknown series",
              subtitle: item.episode ? `S${item.episode.seasonNumber}E${item.episode.episodeNumber}` : "",
              seriesId: item.seriesId ?? 0,
              percent: queuePercent(item),
              timeleft: item.timeleft,
            }),
          ),
          ...radarrQueue.records.map(
            (item): DownloadingEntry => ({
              source: "radarr",
              id: item.id,
              title: item.movie?.title ?? "Unknown movie",
              movieId: item.movieId ?? 0,
              percent: queuePercent(item),
              timeleft: item.timeleft,
            }),
          ),
        ];
        setDownloading(downloadingEntries);
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      }
    }

    load();
    const interval = setInterval(load, POLL_INTERVAL_MS);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, []);

  return { days, recent, downloading, unconfigured, error };
}
