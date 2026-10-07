import { Link } from "react-router-dom";
import type { RecentEntry } from "../../lib/useArrHomeActivity";

/**
 * Home's "Recent Downloads" panel — the same soft bg-surface treatment
 * Sonarr/Radarr's own ActivityPanel uses for its "Recent" half, minus the
 * "Downloading" section: Home already has its own in-progress affordances
 * (the hero's resume bar), so repeating live download progress here would
 * duplicate rather than summarize. Just the merged, newest-first import
 * feed, trimmed to 3 rows to stay a quiet companion to the Coming Up strip
 * rather than a competing list.
 */
export default function RecentActivityPanel({ entries }: { entries: RecentEntry[] }) {
  const recent = entries.slice(0, 3);

  return (
    <section className="flex min-w-0 flex-col gap-4">
      <div className="flex items-baseline justify-between">
        <h2 className="font-serif text-xl font-medium tracking-tight text-text">Recent Downloads</h2>
      </div>
      <div className="flex flex-col gap-1.5 rounded-xl bg-surface px-5 py-4">
        {recent.length === 0 && <p className="text-xs text-text-faint">No history yet.</p>}
        {recent.map((record) => (
          <div key={`${record.source}-${record.id}`} className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <Link
                to={record.source === "sonarr" ? `/sonarr/series/${record.seriesId}` : `/radarr/movie/${record.movieId}`}
                className="truncate text-[13px] text-text no-underline hover:underline"
              >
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
