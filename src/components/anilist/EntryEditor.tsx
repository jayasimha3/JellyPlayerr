import { useAniList } from "../../lib/AniListContext";
import type { AniListEntry, ScoreFormat } from "../../lib/anilist";
import Button from "../ui/Button";
import ScoreInput from "./ScoreInput";
import { fullyReleased, labelClass, newEpisodes, openExternal } from "./shared";

/** Episode chips stop being useful past this; long runs get just the stepper. */
const MAX_CHIPS = 30;

const stepButton =
  "flex h-7 w-7 cursor-pointer items-center justify-center rounded-md border border-border bg-surface-raised text-sm font-semibold text-accent transition-colors hover:border-accent disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:border-border";

/**
 * Everything you can change on one watching series: progress (stepper plus
 * clickable episode chips — unaired episodes are disabled), score, and Mark
 * completed. Shared by the popover's expanding rows and the drawer's detail pane.
 */
export default function EntryEditor({ entry, format }: { entry: AniListEntry; format: ScoreFormat }) {
  const { setProgress, complete, setScore } = useAniList();
  const ceiling = entry.aired ?? entry.episodes ?? Infinity;
  const fresh = newEpisodes(entry);
  const showChips = entry.episodes !== null && entry.episodes <= MAX_CHIPS;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <p className={labelClass}>Progress</p>
        <div className="flex flex-wrap items-center gap-3">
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
          {fresh > 0 && (
            <span className="rounded-full bg-accent/15 px-2 py-px text-[11px] font-semibold text-accent">{fresh} unwatched</span>
          )}
        </div>
        {showChips && (
          <div className="flex flex-wrap gap-1" role="group" aria-label="Episodes">
            {Array.from({ length: entry.episodes! }, (_, i) => i + 1).map((n) => {
              const done = n <= entry.progress;
              const unaired = entry.aired !== null && n > entry.aired;
              return (
                <button
                  key={n}
                  type="button"
                  disabled={unaired}
                  title={unaired ? "Not aired yet" : n === entry.progress ? `Unmark episode ${n}` : `Set progress to episode ${n}`}
                  onClick={() => setProgress(entry.mediaId, n === entry.progress ? n - 1 : n)}
                  className={`h-6 w-7 rounded-md border text-[11px] font-medium tabular-nums transition-colors ${
                    unaired
                      ? "cursor-not-allowed border-dashed border-border text-text-faint opacity-50"
                      : done
                        ? "cursor-pointer border-accent/50 bg-accent/20 text-accent"
                        : "cursor-pointer border-border text-text-faint hover:border-accent"
                  }`}
                >
                  {n}
                </button>
              );
            })}
          </div>
        )}
      </div>

      <div className="flex flex-col gap-2">
        <p className={labelClass}>Score</p>
        <ScoreInput value={entry.score} format={format} onChange={(score) => setScore(entry.mediaId, score)} />
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Button
          variant="primary"
          className="!px-3 !py-1.5 !text-xs"
          disabled={!fullyReleased(entry)}
          title={fullyReleased(entry) ? undefined : "Available once the final episode has aired"}
          onClick={() => complete(entry.mediaId)}
        >
          Mark completed
        </Button>
        {entry.siteUrl && (
          <button
            type="button"
            onClick={() => openExternal(entry.siteUrl)}
            className="ml-auto cursor-pointer text-xs text-text-muted transition-colors hover:text-accent"
          >
            Open on anilist.co ↗
          </button>
        )}
      </div>
    </div>
  );
}
