// Domain-level helpers built on top of lib/sonarr.ts's raw API wrappers —
// same role lib/library.ts plays for the Jellyfin SDK calls in lib/jellyfin.ts.
import {
  getEpisodes,
  getEpisodeFiles,
  getQueue,
  type SonarrCalendarEntry,
  type SonarrEpisode,
  type SonarrEpisodeFile,
  type SonarrQueueItem,
  type SonarrSeries,
} from "./sonarr";

/**
 * An episode plus the two bits of status Sonarr's webUI shows per-row but
 * `/episode` itself doesn't carry: the resolved quality of its downloaded
 * file (joined from `/episodefile` via `episodeFileId`), and its live queue
 * entry if it's currently downloading (joined from `/queue` via episode id).
 */
export interface SonarrEpisodeWithStatus extends SonarrEpisode {
  quality?: string;
  queueItem?: SonarrQueueItem;
}

export interface SonarrSeasonGroup {
  seasonNumber: number;
  monitored: boolean;
  episodes: SonarrEpisodeWithStatus[];
  /** Sum of that season's episode file sizes, in bytes — matches Sonarr's webUI season size. */
  sizeOnDisk: number;
}

/**
 * Groups a series' episodes (and their file sizes/quality/queue status) by
 * season, matching `series.seasons`' own monitored flags. Sorted descending
 * by season number — newest season first — the same order Sonarr's own
 * series detail page uses, with Specials (season 0) always last regardless
 * of direction.
 */
export function groupEpisodesBySeason(
  series: SonarrSeries,
  episodes: SonarrEpisode[],
  episodeFiles: SonarrEpisodeFile[] = [],
  queueItems: SonarrQueueItem[] = [],
): SonarrSeasonGroup[] {
  const monitoredBySeason = new Map(series.seasons.map((s) => [s.seasonNumber, s.monitored]));
  const sizeBySeason = new Map<number, number>();
  const fileById = new Map<number, SonarrEpisodeFile>();
  for (const file of episodeFiles) {
    sizeBySeason.set(file.seasonNumber, (sizeBySeason.get(file.seasonNumber) ?? 0) + (file.size ?? 0));
    fileById.set(file.id, file);
  }
  const queueByEpisodeId = new Map(queueItems.filter((q) => q.episodeId != null).map((q) => [q.episodeId!, q]));
  const bySeason = new Map<number, SonarrEpisodeWithStatus[]>();
  for (const ep of episodes) {
    const list = bySeason.get(ep.seasonNumber) ?? [];
    list.push({
      ...ep,
      quality: fileById.get(ep.episodeFileId)?.quality?.quality.name,
      queueItem: queueByEpisodeId.get(ep.id),
    });
    bySeason.set(ep.seasonNumber, list);
  }
  return Array.from(bySeason.entries())
    .sort(([a], [b]) => {
      if (a === 0) return 1;
      if (b === 0) return -1;
      return b - a;
    })
    .map(([seasonNumber, eps]) => ({
      seasonNumber,
      monitored: monitoredBySeason.get(seasonNumber) ?? false,
      episodes: eps.sort((a, b) => a.episodeNumber - b.episodeNumber),
      sizeOnDisk: sizeBySeason.get(seasonNumber) ?? 0,
    }));
}

/**
 * Mirrors Sonarr's own series detail page: a season section starts expanded
 * only when it's monitored and "currently airing" — it has at least one
 * episode airing within the surrounding week (so a season between its
 * premiere and finale, including one about to start or just wrapped up,
 * opens by default; everything else starts collapsed).
 */
export function isSeasonCurrentlyAiring(group: SonarrSeasonGroup): boolean {
  if (!group.monitored) return false;
  const now = Date.now();
  const weekMs = 7 * 24 * 60 * 60 * 1000;
  return group.episodes.some((ep) => {
    const raw = ep.airDateUtc ?? ep.airDate;
    if (!raw) return false;
    const aired = new Date(raw).getTime();
    if (Number.isNaN(aired)) return false;
    return Math.abs(aired - now) <= weekMs;
  });
}

/** Fetches a series' episodes and groups them by season in one call, for the series detail screen. */
export async function getSeriesSeasons(
  baseUrl: string,
  apiKey: string,
  series: SonarrSeries,
): Promise<SonarrSeasonGroup[]> {
  const [episodes, episodeFiles, queue] = await Promise.all([
    getEpisodes(baseUrl, apiKey, series.id),
    getEpisodeFiles(baseUrl, apiKey, series.id),
    getQueue(baseUrl, apiKey),
  ]);
  return groupEpisodesBySeason(series, episodes, episodeFiles, queue.records);
}

/**
 * Mirrors the 5 states (and priority order) of Sonarr webUI's own series
 * status color key: a series currently downloading something shows that
 * before anything else; otherwise a series with every *monitored* episode
 * on disk is "continuing" or "ended" depending on its air status, and one
 * missing a monitored episode's file is colored by whether that episode's
 * season is itself monitored.
 */
export type SonarrSeriesDownloadStatus = "continuing" | "ended" | "missingMonitored" | "missingUnmonitored" | "downloading";

/**
 * Rolls a series' per-season episode-file stats (plus whether it has an
 * active download) into one status for grid indicators. "Missing" only
 * applies to monitored episodes without a file — a season's `episodeCount`
 * is Sonarr's count of its monitored, aired episodes, distinct from
 * `totalEpisodeCount` (every episode regardless of monitored status), so an
 * unmonitored season or special sitting without files doesn't drag an
 * otherwise-complete series into "missing".
 */
export function getSeriesDownloadStatus(series: SonarrSeries, hasActiveDownload = false): SonarrSeriesDownloadStatus {
  if (hasActiveDownload) return "downloading";

  let anyMonitoredMissing = false;
  let missingSeasonMonitored = false;
  for (const season of series.seasons) {
    const stats = season.statistics;
    if (!stats) continue;
    const missing = stats.episodeFileCount < stats.episodeCount;
    if (missing) {
      anyMonitoredMissing = true;
      if (season.monitored) missingSeasonMonitored = true;
    }
  }

  if (!anyMonitoredMissing) return series.status === "ended" ? "ended" : "continuing";
  return missingSeasonMonitored ? "missingMonitored" : "missingUnmonitored";
}

/** Formats a byte count as Sonarr's webUI does: GB above 1 GB, otherwise MB. */
export function formatSonarrSize(bytes: number): string {
  const gb = bytes / (1024 * 1024 * 1024);
  return gb >= 1 ? `${gb.toFixed(1)} GB` : `${(bytes / (1024 * 1024)).toFixed(0)} MB`;
}

/** Sort comparators for the series grid's sort control. */
export const SONARR_SORTERS: Record<string, (a: SonarrSeries, b: SonarrSeries) => number> = {
  title: (a, b) => (a.sortTitle ?? a.title).localeCompare(b.sortTitle ?? b.title),
  added: (a, b) => (b.added ?? "").localeCompare(a.added ?? ""),
  year: (a, b) => (b.year ?? 0) - (a.year ?? 0),
};

export interface CalendarDay {
  /** Local-midnight Date for this column — compared by calendar day, not by timestamp. */
  date: Date;
  isToday: boolean;
  entries: SonarrCalendarEntry[];
}

/** Local-midnight Date, `offsetDays` from today (negative/positive both fine). */
function dayOffset(offsetDays: number): Date {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + offsetDays);
  return d;
}

function isSameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

/** Today's local-midnight Date and the end of the 6th day out — the inclusive 7-day window the calendar section requests from Sonarr. `end` is pinned to 23:59:59.999 so late-airing episodes on the last day aren't cut off by an exclusive midnight boundary. */
export function getCalendarWeekRange(): { start: Date; end: Date } {
  const end = dayOffset(6);
  end.setHours(23, 59, 59, 999);
  return { start: dayOffset(0), end };
}

/**
 * Buckets a flat `/calendar` response into one entry per day of the 7-day
 * window (today first), sorted by air time within each day — the shape the
 * calendar strip actually renders, so the component itself stays dumb.
 */
export function groupCalendarByDay(entries: SonarrCalendarEntry[]): CalendarDay[] {
  const days: CalendarDay[] = Array.from({ length: 7 }, (_, i) => ({
    date: dayOffset(i),
    isToday: i === 0,
    entries: [],
  }));
  for (const entry of entries) {
    const airDate = entry.airDateUtc ?? entry.airDate;
    if (!airDate) continue;
    const aired = new Date(airDate);
    const day = days.find((d) => isSameDay(d.date, aired));
    if (day) day.entries.push(entry);
  }
  for (const day of days) {
    day.entries.sort((a, b) => (a.airDateUtc ?? a.airDate ?? "").localeCompare(b.airDateUtc ?? b.airDate ?? ""));
  }
  return days;
}
