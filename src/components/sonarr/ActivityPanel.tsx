import { Link } from "react-router-dom";
import type { SonarrHistoryRecord, SonarrQueueItem } from "../../lib/sonarr";
import { collapseHistoryRecords } from "../../lib/sonarrLibrary";

function episodeLabel(item: {
  series?: { title: string };
  episode?: { seasonNumber: number; episodeNumber: number };
}): string {
  if (!item.series || !item.episode) return "Unknown episode";
  return `${item.series.title} · S${item.episode.seasonNumber}E${item.episode.episodeNumber}`;
}

/**
 * Sonarr's history feed mixes grabs, failures, and housekeeping events (file
 * deleted, series renamed, etc.) in with actual completed imports — this
 * "Recent" list is meant to read as "what's landed in the library lately",
 * so it's narrowed to just the import event, not every download-pipeline
 * event. SonarrActivityScreen's own History tab still shows everything
 * unfiltered.
 */
function isImportedEvent(record: { eventType: string }): boolean {
  return record.eventType === "downloadFolderImported";
}

/**
 * Condensed queue + recent-history view for the Sonarr home page — the one
 * section on this page that gets the "soft card" treatment (Option F): a
 * live progress bar reads better in a contained surface than loose in the
 * page, unlike the calendar above it. Full detail (remove-from-queue,
 * full history) still lives on SonarrActivityScreen; this links there.
 */
export default function ActivityPanel({
  queue,
  history,
}: {
  queue: SonarrQueueItem[] | null;
  history: SonarrHistoryRecord[] | null;
}) {
  const downloading = queue?.slice(0, 3) ?? [];
  const recent = collapseHistoryRecords(history?.filter(isImportedEvent) ?? []).slice(0, 3);

  return (
    <section className="flex min-w-0 flex-col gap-4">
      <div className="flex items-baseline justify-between">
        <h2 className="font-serif text-xl font-medium tracking-tight text-text">Activity</h2>
        <Link to="/sonarr/activity" className="text-xs font-medium text-accent no-underline hover:underline">
          View all →
        </Link>
      </div>
      <div className="flex flex-col gap-3.5 rounded-xl bg-surface px-5 py-4">
        <div className="flex flex-col gap-2">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-text-faint">Downloading</p>
          {downloading.length === 0 && <p className="text-xs text-text-faint">Nothing downloading right now.</p>}
          {downloading.map((item) => {
            const percent = item.size > 0 ? Math.round(((item.size - item.sizeleft) / item.size) * 100) : 0;
            return (
              <div key={item.id}>
                <div className="flex items-center justify-between gap-2">
                  <p className="truncate text-[13px] text-text">{episodeLabel(item)}</p>
                  <span className="flex-shrink-0 text-[11px] text-text-faint">{item.timeleft ?? "—"}</span>
                </div>
                <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-white/10">
                  <div className="h-full rounded-full bg-accent" style={{ width: `${percent}%` }} />
                </div>
              </div>
            );
          })}
        </div>
        <div className="h-px bg-border" />
        <div className="flex flex-col gap-1.5">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-text-faint">Recent</p>
          {recent.length === 0 && <p className="text-xs text-text-faint">No history yet.</p>}
          {recent.map(({ key, record, label }) => (
            <div key={key} className="flex items-center justify-between gap-2">
              <p className="truncate text-[13px] text-text">
                {record.series && label ? `${record.series.title} · ${label}` : "Unknown episode"}
              </p>
              <span className="flex-shrink-0 text-[11px] text-text-faint">
                {new Date(record.date).toLocaleDateString(undefined, { month: "short", day: "numeric" })}
              </span>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
