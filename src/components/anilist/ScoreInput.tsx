import { SCORE_FORMATS, type ScoreFormat } from "../../lib/anilist";

const chip =
  "flex h-7 min-w-7 cursor-pointer items-center justify-center rounded-md border px-1.5 text-xs font-semibold tabular-nums transition-colors";
const chipOff = "border-border text-text-muted hover:border-accent hover:text-text";
const chipOn = "border-accent bg-accent text-white";

const THREE_POINT: Array<[number, string]> = [
  [1, "Disliked"],
  [2, "Neutral"],
  [3, "Liked"],
];

/**
 * Rating control for whichever scoring system the AniList account uses:
 * 1–10 chips, 1–5 stars, three labelled buttons, or a number box for the
 * 100-point and decimal formats. Clicking the current value clears it
 * (AniList stores 0 as "unrated").
 */
export default function ScoreInput({
  value,
  format,
  onChange,
}: {
  value: number;
  format: ScoreFormat;
  onChange: (score: number) => void;
}) {
  if (format === "POINT_10") {
    return (
      <div className="flex flex-wrap gap-1" role="group" aria-label="Score out of 10">
        {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
          <button
            key={n}
            type="button"
            aria-pressed={value === n}
            onClick={() => onChange(value === n ? 0 : n)}
            className={`${chip} ${value === n ? chipOn : chipOff}`}
          >
            {n}
          </button>
        ))}
      </div>
    );
  }

  if (format === "POINT_5") {
    return (
      <div className="flex gap-0.5" role="group" aria-label="Score out of 5">
        {Array.from({ length: 5 }, (_, i) => i + 1).map((n) => (
          <button
            key={n}
            type="button"
            aria-label={`${n} star${n === 1 ? "" : "s"}`}
            aria-pressed={value === n}
            onClick={() => onChange(value === n ? 0 : n)}
            className={`cursor-pointer p-0.5 transition-colors ${n <= value ? "text-accent" : "text-text-faint hover:text-accent"}`}
          >
            <svg width="22" height="22" viewBox="0 0 24 24" fill={n <= value ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round">
              <path d="M12 3.2l2.6 5.5 6 .8-4.4 4.2 1.1 6-5.3-2.9-5.3 2.9 1.1-6L3.4 9.5l6-.8z" />
            </svg>
          </button>
        ))}
      </div>
    );
  }

  if (format === "POINT_3") {
    return (
      <div className="flex gap-1.5" role="group" aria-label="Score">
        {THREE_POINT.map(([n, label]) => (
          <button
            key={n}
            type="button"
            aria-pressed={value === n}
            onClick={() => onChange(value === n ? 0 : n)}
            className={`${chip} px-3 ${value === n ? chipOn : chipOff}`}
          >
            {label}
          </button>
        ))}
      </div>
    );
  }

  const { max, step } = SCORE_FORMATS[format];
  function commit(raw: string) {
    const parsed = parseFloat(raw);
    const next = Number.isNaN(parsed) ? 0 : Math.min(max, Math.max(0, Math.round(parsed / step) * step));
    const rounded = Math.round(next * 10) / 10;
    if (rounded !== value) onChange(rounded);
  }
  return (
    <div className="flex items-center gap-2">
      {/* Keyed on the stored value so it resets after a save or a rejected edit. */}
      <input
        key={value}
        type="number"
        min={0}
        max={max}
        step={step}
        defaultValue={value > 0 ? value : ""}
        placeholder="–"
        aria-label={`Score out of ${max}`}
        onBlur={(e) => commit(e.currentTarget.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
        }}
        className="h-8 w-20 rounded-md border border-border bg-surface px-2 text-sm tabular-nums text-text outline-none transition-colors focus:border-accent"
      />
      <span className="text-xs text-text-faint">/ {max}</span>
    </div>
  );
}
