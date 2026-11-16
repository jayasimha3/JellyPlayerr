import { useNavigate } from "react-router-dom";
import type { SonarrCalendarEntry } from "../../lib/sonarr";
import { collapseCalendarEntries, groupCalendarByDay } from "../../lib/sonarrLibrary";

const WEEKDAY_FORMAT = new Intl.DateTimeFormat(undefined, { weekday: "short" });

/**
 * The "Coming up" section — a plain 7-column row with no card frame,
 * matching ShelfRow's borderless editorial language rather than a boxed
 * dashboard widget. Columns are separated by hairline dividers; today is
 * marked with an accent underline + dot instead of a filled background.
 */
export default function CalendarStrip({
  entries,
  onOpenFull,
}: {
  entries: SonarrCalendarEntry[];
  onOpenFull: () => void;
}) {
  const navigate = useNavigate();
  const days = groupCalendarByDay(entries);

  return (
    <section className="flex min-w-0 flex-col gap-4">
      <div className="flex items-baseline justify-between">
        <h2 className="font-serif text-xl font-medium tracking-tight text-text">Coming up</h2>
        <div className="flex items-baseline gap-3">
          <span className="text-xs text-text-faint">
            {days[0].date.toLocaleDateString(undefined, { month: "short", day: "numeric" })} –{" "}
            {days[6].date.toLocaleDateString(undefined, { month: "short", day: "numeric" })}
          </span>
          <button onClick={onOpenFull} className="text-xs font-medium text-accent hover:underline">
            Full calendar
          </button>
        </div>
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
            {collapseCalendarEntries(day.entries).map(({ key, entry, label }) => (
              <button
                key={key}
                onClick={() => navigate(`/sonarr/series/${entry.seriesId}`)}
                className="flex flex-col text-left"
              >
                <span className="truncate text-[13px] font-semibold text-text hover:underline">
                  {entry.series?.title ?? "Unknown series"}
                </span>
                <span className="truncate text-[11px] text-text-faint">{label}</span>
              </button>
            ))}
          </div>
        ))}
      </div>
    </section>
  );
}
