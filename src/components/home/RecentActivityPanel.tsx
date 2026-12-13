import { Link } from "react-router-dom";
import type { DownloadingEntry, RecentEntry } from "../../lib/useArrHomeActivity";

function detailHref(entry: { source: "sonarr" | "radarr"; seriesId?: number; movieId?: number }): string {
  return entry.source === "sonarr" ? `/sonarr/series/${entry.seriesId}` : `/radarr/movie/${entry.movieId}`;
}

/**
 * Home's "Recent Downloads" panel — the same soft bg-surface treatment
 * Sonarr/Radarr's own ActivityPanel uses for its "Recent" half. In-progress
 * queue items are merged in ahead of imported history (newest-first below
 * them) rather than given their own section, so the card keeps the same
 * fixed 3-row height regardless of how many downloads are active.
 */
export default function RecentActivityPanel({
  downloading,
  entries,
}: {
  downloading: DownloadingEntry[];
  entries: RecentEntry[];
}) {
  const rows = 3;
  const activeDownloads = downloading.slice(0, rows);
  const recent = entries.slice(0, rows - activeDownloads.length);

  return (
    <section className="flex min-w-0 flex-col gap-4">
      <div className="flex items-baseline justify-between">
        <h2 className="font-serif text-xl font-medium tracking-tight text-text">Recent Downloads</h2>
      </div>
      <div className="flex flex-col gap-1.5 rounded-xl bg-surface px-5 py-4">
        {activeDownloads.length === 0 && recent.length === 0 && (
          <p className="text-xs text-text-faint">No history yet.</p>
        )}
        {activeDownloads.map((item) => (
          <div key={`${item.source}-${item.id}`}>
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <Link to={detailHref(item)} className="truncate text-[13px] text-text no-underline hover:underline">
                  {item.title}
                </Link>
                {item.source === "sonarr" && item.subtitle && (
                  <span className="text-[13px] text-text-muted"> · {item.subtitle}</span>
                )}
              </div>
              <span className="flex-shrink-0 text-[11px] text-text-faint">{item.timeleft ?? `${item.percent}%`}</span>
            </div>
            <div className="mt-1 h-1 overflow-hidden rounded-full bg-white/10">
              <div className="h-full rounded-full bg-accent" style={{ width: `${item.percent}%` }} />
            </div>
          </div>
        ))}
        {recent.map((record) => (
          <div key={`${record.source}-${record.id}`} className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <Link to={detailHref(record)} className="truncate text-[13px] text-text no-underline hover:underline">
                {record.title}
              </Link>
              {record.source === "sonarr" && record.subtitle && (
                <span className="text-[13px] text-text-muted"> · {record.subtitle}</span>
              )}
            </div>
            <span className="flex-shrink-0 text-[11px] text-text-faint">
              {new Date(record.date).toLocaleDateString(undefined, { month: "short", day: "numeric" })}
            </span>
          </div>
        ))}
      </div>
    </section>
  );
}
