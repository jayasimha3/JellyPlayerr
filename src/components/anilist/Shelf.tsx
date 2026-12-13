import { Fragment, useState } from "react";
import { useAniList } from "../../lib/AniListContext";
import { timeUntil, type AniListEntry, type ScoreFormat } from "../../lib/anilist";
import Button from "../ui/Button";
import ScoreInput from "./ScoreInput";
import { JustCompletedCard } from "./WatchingList";
import { Poster, fullyReleased, labelClass, newEpisodes, openExternal } from "./shared";

type Filter = "all" | "new" | "week";

const COLUMNS = 4;
const WEEK_SECONDS = 7 * 86400;
/** Episode buttons stop being useful past this; long runs get a stepper instead. */
const MAX_EPISODE_BUTTONS = 30;

/** "3d" / "6h" / "20m": short enough for a corner badge. */
function shortUntil(unixSeconds: number): string {
  const s = Math.max(0, unixSeconds - Date.now() / 1000);
  if (s >= 86400) return `${Math.floor(s / 86400)}d`;
  if (s >= 3600) return `${Math.floor(s / 3600)}h`;
  return `${Math.max(1, Math.floor(s / 60))}m`;
}

function airsThisWeek(entry: AniListEntry): boolean {
  return entry.nextAiring !== null && entry.nextAiring.airingAt - Date.now() / 1000 < WEEK_SECONDS;
}

function FilterChip({ active, onClick, label, count }: { active: boolean; onClick: () => void; label: string; count?: number }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={`cursor-pointer rounded-full border px-3 py-1 text-[11.5px] font-medium transition-colors ${
        active ? "border-text bg-text font-semibold text-surface" : "border-border text-text-muted hover:text-text"
      }`}
    >
      {label}
      {count !== undefined && count > 0 && <span className={`ml-1 ${active ? "" : "text-accent"}`}>{count}</span>}
    </button>
  );
}

/**
 * One cover: a "+N" badge for unwatched episodes (or a countdown to the next),
 * progress along the bottom, and a +1 that appears on hover. The +1 is a
 * sibling of the cover button, not inside it, since buttons can't nest.
 */
function ShelfPoster({ entry, open, onClick }: { entry: AniListEntry; open: boolean; onClick: () => void }) {
  const { setProgress } = useAniList();
  const fresh = newEpisodes(entry);
  const total = entry.episodes ?? entry.aired;
  const watchedPct = total ? Math.min(100, (entry.progress / total) * 100) : 0;
  const freshPct = total ? Math.min(100 - watchedPct, (fresh / total) * 100) : 0;
  const caughtUp = entry.progress >= (entry.aired ?? entry.episodes ?? Infinity);

  return (
    <div className="group relative">
      <button
        type="button"
        onClick={onClick}
        aria-expanded={open}
        aria-label={`${entry.title}, episode ${entry.progress}${entry.episodes !== null ? ` of ${entry.episodes}` : ""}${fresh > 0 ? `, ${fresh} new` : ""}`}
        title={entry.title}
        className={`relative block cursor-pointer rounded-lg outline-offset-2 transition-[outline-color] ${
          open ? "outline-2 outline-accent" : "outline-2 outline-transparent hover:outline-border"
        }`}
      >
        <Poster src={entry.cover} color={entry.color} className="aspect-[2/3] w-full !rounded-lg" />
        {fresh > 0 ? (
          <span className="absolute right-1.5 top-1.5 rounded-full bg-accent px-1.5 py-px text-[11px] font-bold text-black shadow-md shadow-black/30">
            +{fresh}
          </span>
        ) : entry.nextAiring ? (
          <span className="absolute right-1.5 top-1.5 rounded-full bg-black/70 px-1.5 py-px text-[11px] font-semibold text-text backdrop-blur-sm">
            {shortUntil(entry.nextAiring.airingAt)}
          </span>
        ) : null}
        <span className="absolute inset-x-0 bottom-0 flex items-center gap-1.5 rounded-b-lg bg-gradient-to-t from-black/85 to-transparent px-2 pb-1.5 pt-5">
          {total ? (
            <span className="flex h-[3px] flex-1 overflow-hidden rounded-full bg-white/20">
              <span className="h-full bg-text" style={{ width: `${watchedPct}%` }} />
              <span className="h-full bg-accent/80" style={{ width: `${freshPct}%` }} />
            </span>
          ) : (
            <span className="flex-1" />
          )}
          <span className="text-[10.5px] font-semibold tabular-nums text-text">
            {entry.progress}
            {entry.episodes !== null ? `/${entry.episodes}` : ""}
          </span>
        </span>
      </button>
      {!caughtUp && (
        <button
          type="button"
          onClick={() => setProgress(entry.mediaId, entry.progress + 1)}
          aria-label={`Log episode ${entry.progress + 1} of ${entry.title}`}
          title={`Watched episode ${entry.progress + 1}`}
          className="absolute bottom-7 right-1.5 flex h-8 min-w-8 cursor-pointer items-center justify-center rounded-full border border-white/15 bg-black/70 px-2 text-xs font-bold text-accent opacity-0 shadow-md shadow-black/40 backdrop-blur-sm transition-[opacity,background-color,color] hover:bg-accent hover:text-black focus-visible:opacity-100 group-hover:opacity-100"
        >
          +1
        </button>
      )}
    </div>
  );
}

/** Round, numbered episode buttons: watched, last watched (solid), aired, not yet aired (dashed, disabled). */
function EpisodeButtons({ entry }: { entry: AniListEntry }) {
  const { setProgress } = useAniList();
  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(1.5rem,1fr))] gap-1" role="group" aria-label="Episodes">
      {Array.from({ length: entry.episodes! }, (_, i) => i + 1).map((n) => {
        const unaired = entry.aired !== null && n > entry.aired;
        const last = n === entry.progress;
        const done = n < entry.progress;
        return (
          <button
            key={n}
            type="button"
            disabled={unaired}
            title={unaired ? "Not aired yet" : last ? `Unmark episode ${n}` : `Set progress to episode ${n}`}
            onClick={() => setProgress(entry.mediaId, last ? n - 1 : n)}
            className={`h-6 rounded-full text-[10.5px] tabular-nums transition-colors ${
              unaired
                ? "cursor-not-allowed border border-dashed border-border text-text-faint opacity-60"
                : last
                  ? "cursor-pointer bg-accent font-bold text-black"
                  : done
                    ? "cursor-pointer bg-accent/20 font-semibold text-accent hover:bg-accent/30"
                    : "cursor-pointer border border-border font-medium text-text-muted hover:border-accent hover:text-text"
            }`}
          >
            {n}
          </button>
        );
      })}
    </div>
  );
}

const stepButton =
  "flex h-7 w-7 cursor-pointer items-center justify-center rounded-md border border-border bg-surface text-sm font-semibold text-accent transition-colors hover:border-accent disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:border-border";

function EpisodeStepper({ entry, ceiling }: { entry: AniListEntry; ceiling: number }) {
  const { setProgress } = useAniList();
  return (
    <div className="flex items-center gap-2">
      <button
        type="button"
        className={stepButton}
        disabled={entry.progress <= 0}
        onClick={() => setProgress(entry.mediaId, entry.progress - 1)}
        aria-label="Remove one episode"
      >
        −
      </button>
      <span className="min-w-14 text-center text-[15px] font-semibold tabular-nums text-text">
        {entry.progress}
        {entry.episodes !== null ? ` / ${entry.episodes}` : ""}
      </span>
      <button
        type="button"
        className={stepButton}
        disabled={entry.progress >= ceiling}
        onClick={() => setProgress(entry.mediaId, entry.progress + 1)}
        aria-label="Add one episode"
      >
        +
      </button>
    </div>
  );
}

/** The editor that opens under the selected cover's row, with a caret pointing up at it. */
function Tray({ entry, column, format }: { entry: AniListEntry; column: number; format: ScoreFormat }) {
  const { setProgress, complete, setScore } = useAniList();
  const ceiling = entry.aired ?? entry.episodes ?? Infinity;
  const caughtUp = entry.progress >= ceiling;
  const fresh = newEpisodes(entry);
  // Centre of the column: each column is (100% - (COLUMNS - 1) gaps) / COLUMNS wide, gaps are 0.625rem.
  const caretLeft = `calc((100% - ${COLUMNS - 1} * 0.625rem) / ${COLUMNS} * ${column + 0.5} + ${column} * 0.625rem - 6px)`;

  return (
    <div className="relative col-span-full mt-1 flex flex-col gap-3.5 rounded-xl border border-border bg-surface-raised p-3.5">
      <span
        aria-hidden
        className="absolute -top-[7px] h-3 w-3 rotate-45 border-l border-t border-border bg-surface-raised"
        style={{ left: caretLeft }}
      />
      <div className="flex items-baseline justify-between gap-3">
        <button
          type="button"
          onClick={() => openExternal(entry.siteUrl)}
          title="Open on anilist.co"
          className="min-w-0 cursor-pointer text-left font-serif text-[19px] font-medium leading-tight tracking-tight text-text transition-colors hover:text-accent"
        >
          {entry.title}
        </button>
        <span className="flex-shrink-0 text-[11.5px] text-text-faint">
          {fresh > 0 ? (
            <span className="font-semibold text-accent">{fresh} new</span>
          ) : entry.nextAiring ? (
            `Ep ${entry.nextAiring.episode} ${timeUntil(entry.nextAiring.airingAt)}`
          ) : null}
        </span>
      </div>

      {entry.episodes !== null && entry.episodes <= MAX_EPISODE_BUTTONS ? (
        <EpisodeButtons entry={entry} />
      ) : (
        <EpisodeStepper entry={entry} ceiling={ceiling} />
      )}

      <div className="flex flex-col gap-2">
        <p className={labelClass}>Score</p>
        <ScoreInput value={entry.score} format={format} onChange={(score) => setScore(entry.mediaId, score)} />
      </div>

      <div className="flex gap-2">
        <Button
          variant="primary"
          className="flex-1 !py-2 !text-[12.5px]"
          disabled={caughtUp}
          onClick={() => setProgress(entry.mediaId, entry.progress + 1)}
        >
          {caughtUp ? "Caught up" : `Watched episode ${entry.progress + 1}`}
        </Button>
        <Button
          className="!py-2 !text-[12.5px]"
          disabled={!fullyReleased(entry)}
          title={fullyReleased(entry) ? undefined : "Available once the final episode has aired"}
          onClick={() => complete(entry.mediaId)}
        >
          Complete
        </Button>
      </div>
    </div>
  );
}

/**
 * Popover's Watching tab: covers in a four-column grid, filterable to series
 * with unwatched episodes or one airing in the next week. Picking a cover opens
 * its editor in a tray under that row.
 */
export default function Shelf({ format }: { format: ScoreFormat }) {
  const { entries, justCompleted } = useAniList();
  const [filter, setFilter] = useState<Filter>("all");
  const [openId, setOpenId] = useState<number | null>(null);

  const newCount = entries.filter((e) => newEpisodes(e) > 0).length;
  const weekCount = entries.filter(airsThisWeek).length;
  const shown =
    filter === "new" ? entries.filter((e) => newEpisodes(e) > 0) : filter === "week" ? entries.filter(airsThisWeek) : entries;
  const openIndex = shown.findIndex((e) => e.mediaId === openId);
  // The tray goes after the last cover in the open one's row.
  const trayAfter = openIndex < 0 ? -1 : Math.min(shown.length - 1, Math.floor(openIndex / COLUMNS) * COLUMNS + COLUMNS - 1);

  return (
    <div className="flex flex-col">
      {entries.length > 0 && (
        <div className="flex flex-wrap gap-1.5 px-3.5 pb-3">
          <FilterChip active={filter === "all"} onClick={() => setFilter("all")} label="All" />
          <FilterChip active={filter === "new"} onClick={() => setFilter("new")} label="New episodes" count={newCount} />
          <FilterChip active={filter === "week"} onClick={() => setFilter("week")} label="Airing this week" count={weekCount} />
        </div>
      )}
      <JustCompletedCard format={format} />
      {entries.length === 0 && !justCompleted ? (
        <p className="px-4 py-8 text-center text-sm text-text-muted">Nothing is marked as watching on your AniList.</p>
      ) : shown.length === 0 && entries.length > 0 ? (
        <p className="px-4 py-8 text-center text-sm text-text-muted">
          {filter === "new" ? "You're caught up on everything." : "Nothing on your list airs this week."}
        </p>
      ) : (
        <div className="grid grid-cols-4 gap-2.5 px-3.5 pb-3.5">
          {shown.map((entry, i) => (
            <Fragment key={entry.mediaId}>
              <ShelfPoster
                entry={entry}
                open={entry.mediaId === openId}
                onClick={() => setOpenId(entry.mediaId === openId ? null : entry.mediaId)}
              />
              {i === trayAfter && <Tray entry={shown[openIndex]} column={openIndex % COLUMNS} format={format} />}
            </Fragment>
          ))}
        </div>
      )}
    </div>
  );
}
