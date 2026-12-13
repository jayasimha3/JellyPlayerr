import { useNavigate } from "react-router-dom";
import type { ComingUpDay } from "../../lib/useArrHomeActivity";

const WEEKDAY_FORMAT = new Intl.DateTimeFormat(undefined, { weekday: "short" });

/**
 * Home's aggregated "Coming Up" — the exact borderless 7-column layout
 * Sonarr/Radarr's own CalendarStrip use (hairline column dividers, serif
 * header, accent underline+dot for today), just fed a merged Sonarr+Radarr
 * feed instead of one service's own calendar. Renders nothing if every day
 * is empty, same as ShelfRow collapsing when its shelf has no items.
 */
export default function ComingUpStrip({ days }: { days: ComingUpDay[] }) {
  const navigate = useNavigate();
  if (days.every((d) => d.entries.length === 0)) return null;

  return (
    <section className="flex min-w-0 flex-col gap-4">
      <div className="flex items-baseline justify-between">
        <h2 className="font-serif text-xl font-medium tracking-tight text-text">Coming Up</h2>
        <span className="text-xs text-text-faint">
          {days[0].date.toLocaleDateString(undefined, { month: "short", day: "numeric" })} –{" "}
          {days[6].date.toLocaleDateString(undefined, { month: "short", day: "numeric" })}
        </span>
      </div>
      <div className="grid grid-cols-7">
        {days.map((day, i) => (
          <div
            key={day.date.toISOString()}
            className={`flex flex-col gap-2 px-4 ${i < 6 ? "border-r border-border" : ""} ${i === 0 ? "pl-0" : ""} ${
              i === 6 ? "pr-0" : ""
            }`}
          >
            <div
              className={`flex items-baseline gap-1.5 pb-2 ${
                day.isToday ? "border-b-2 border-accent" : "border-b border-border"
              }`}
            >
              {day.isToday && <span className="h-1.5 w-1.5 flex-shrink-0 rounded-full bg-accent" />}
              <span
                className={`text-[11px] font-semibold uppercase tracking-wide ${
                  day.isToday ? "text-accent" : "text-text-faint"
                }`}
              >
                {WEEKDAY_FORMAT.format(day.date)} {day.date.getDate()}
              </span>
            </div>
            {day.entries.length === 0 && <p className="text-xs text-text-faint">—</p>}
            {day.entries.map((entry) => (
              <button
                key={`${entry.source}-${entry.id}`}
                onClick={() =>
                  navigate(entry.source === "sonarr" ? `/sonarr/series/${entry.seriesId}` : `/radarr/movie/${entry.movieId}`)
                }
                className="flex flex-col text-left"
              >
                <span className="truncate text-[13px] font-semibold text-text hover:underline">{entry.title}</span>
                <span className="truncate text-[11px] text-text-faint">{entry.subtitle}</span>
              </button>
            ))}
          </div>
        ))}
      </div>
    </section>
  );
}
