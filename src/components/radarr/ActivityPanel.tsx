import { Link } from "react-router-dom";
import type { RadarrHistoryRecord, RadarrQueueItem } from "../../lib/radarr";

function movieLabel(item: { movie?: { title: string } }): string {
  return item.movie?.title ?? "Unknown movie";
}

/**
 * Same narrowing as Sonarr's ActivityPanel: Radarr's history feed mixes
 * grabs, failures, and housekeeping events in with actual completed
 * imports, so "Recent" is limited to the import event itself.
 */
function isImportedEvent(record: { eventType: string }): boolean {
  return record.eventType === "movieFileImported" || record.eventType === "downloadFolderImported";
}

/** Condensed queue + recent-history view for the Radarr home page — mirrors Sonarr's ActivityPanel exactly. */
export default function ActivityPanel({
  queue,
  history,
}: {
  queue: RadarrQueueItem[] | null;
  history: RadarrHistoryRecord[] | null;
}) {
  const downloading = queue?.slice(0, 3) ?? [];
  const recent = history?.filter(isImportedEvent).slice(0, 3) ?? [];

  return (
    <section className="flex min-w-0 flex-col gap-4">
      <div className="flex items-baseline justify-between">
        <h2 className="font-serif text-xl font-medium tracking-tight text-text">Activity</h2>
        <Link to="/radarr/activity" className="text-xs font-medium text-accent no-underline hover:underline">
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
                  <p className="truncate text-[13px] text-text">{movieLabel(item)}</p>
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
          {recent.map((record) => (
            <div key={record.id} className="flex items-center justify-between gap-2">
              <p className="truncate text-[13px] text-text">{movieLabel(record)}</p>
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
