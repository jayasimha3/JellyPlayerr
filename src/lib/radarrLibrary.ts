// Domain-level helpers built on top of lib/radarr.ts's raw API wrappers —
// mirrors lib/sonarrLibrary.ts's role, but flatter: a movie has one file
// and one monitored flag instead of per-season/per-episode state, so there's
// no equivalent of groupEpisodesBySeason here.
import type { RadarrCalendarEntry, RadarrMovie, RadarrQueueItem } from "./radarr";

/**
 * Mirrors Radarr's own movie status color key: a movie currently
 * downloading takes priority over everything else; otherwise a monitored
 * movie missing its file is "missing", an unmonitored one missing its file
 * is "missingUnmonitored", and anything with a file on disk is
 * "downloaded" regardless of monitored state.
 */
export type RadarrMovieDownloadStatus = "downloaded" | "missingMonitored" | "missingUnmonitored" | "downloading";

export function getMovieDownloadStatus(movie: RadarrMovie, hasActiveDownload = false): RadarrMovieDownloadStatus {
  if (hasActiveDownload) return "downloading";
  if (movie.hasFile) return "downloaded";
  return movie.monitored ? "missingMonitored" : "missingUnmonitored";
}

/** Formats a byte count the same way sonarrLibrary's formatSonarrSize does. */
export function formatRadarrSize(bytes: number): string {
  const gb = bytes / (1024 * 1024 * 1024);
  return gb >= 1 ? `${gb.toFixed(1)} GB` : `${(bytes / (1024 * 1024)).toFixed(0)} MB`;
}

/** Formats a runtime in minutes as "1h 52m" (or just "45m" under an hour). */
export function formatRuntime(minutes?: number): string | null {
  if (!minutes) return null;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m}m`;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

/** Sort comparators for the movie grid's sort control. */
export const RADARR_SORTERS: Record<string, (a: RadarrMovie, b: RadarrMovie) => number> = {
  title: (a, b) => (a.sortTitle ?? a.title).localeCompare(b.sortTitle ?? b.title),
  added: (a, b) => (b.added ?? "").localeCompare(a.added ?? ""),
  year: (a, b) => (b.year ?? 0) - (a.year ?? 0),
};

export interface CalendarDay {
  /** Local-midnight Date for this column — compared by calendar day, not by timestamp. */
  date: Date;
  isToday: boolean;
  entries: RadarrCalendarEntry[];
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

/** Today's local-midnight Date and the end of the 6th day out — the inclusive 7-day window the calendar section requests from Radarr. `end` is pinned to 23:59:59.999 so late releases on the last day aren't cut off by an exclusive midnight boundary. */
export function getCalendarWeekRange(): { start: Date; end: Date } {
  const end = dayOffset(6);
  end.setHours(23, 59, 59, 999);
  return { start: dayOffset(0), end };
}

/**
 * The release date this calendar cares about for a given entry: Radarr's
 * `/calendar` returns movies around their cinema/physical/digital release
 * dates, all of which can be set independently — prefer whichever of
 * digital/physical/cinema is actually present, in that order (digital and
 * physical are the releases that put a copy in the user's library; cinema
 * is more of a "coming soon" heads-up and is the fallback).
 */
export function calendarDate(entry: RadarrCalendarEntry): string | undefined {
  return entry.digitalRelease ?? entry.physicalRelease ?? entry.inCinemas;
}

/**
 * Buckets a flat `/calendar` response into one entry per day of the 7-day
 * window (today first), mirroring sonarrLibrary's groupCalendarByDay.
 */
export function groupCalendarByDay(entries: RadarrCalendarEntry[]): CalendarDay[] {
  const days: CalendarDay[] = Array.from({ length: 7 }, (_, i) => ({
    date: dayOffset(i),
    isToday: i === 0,
    entries: [],
  }));
  for (const entry of entries) {
    const releaseDate = calendarDate(entry);
    if (!releaseDate) continue;
    const released = new Date(releaseDate);
    const day = days.find((d) => isSameDay(d.date, released));
    if (day) day.entries.push(entry);
  }
  for (const day of days) {
    day.entries.sort((a, b) => (calendarDate(a) ?? "").localeCompare(calendarDate(b) ?? ""));
  }
  return days;
}

/** Movie ids with at least one file actively downloading, from a `/queue` response. */
export function getDownloadingMovieIds(queue: RadarrQueueItem[]): Set<number> {
  const ids = new Set<number>();
  for (const item of queue) {
    if (item.movieId != null) ids.add(item.movieId);
  }
  return ids;
}
