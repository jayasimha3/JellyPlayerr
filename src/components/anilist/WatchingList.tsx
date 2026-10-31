import { useState } from "react";
import { useAniList } from "../../lib/AniListContext";
import { formatScore, type AniListEntry, type ScoreFormat } from "../../lib/anilist";
import EntryEditor from "./EntryEditor";
import ScoreInput from "./ScoreInput";
import { EntrySubline, Poster, ProgressBar } from "./shared";

/** Shown right after Mark completed: the series has left the list, but this is the moment to rate it. */
export function JustCompletedCard({ format }: { format: ScoreFormat }) {
  const { justCompleted, setScore, dismissJustCompleted } = useAniList();
  if (!justCompleted) return null;
  const rated = justCompleted.score > 0;
  return (
    <div className="mx-3 my-2.5 flex flex-col gap-2.5 rounded-lg border border-success/40 bg-success/5 p-3">
      <p className="text-[13px] text-text">
        <span className="font-semibold">{justCompleted.title}</span> marked completed.{" "}
        {rated ? `Rated ${formatScore(justCompleted.score, format)}.` : "How was it?"}
      </p>
      <ScoreInput value={justCompleted.score} format={format} onChange={(s) => setScore(justCompleted.mediaId, s)} />
      <div>
        <button
          type="button"
          onClick={dismissJustCompleted}
          className="cursor-pointer text-xs text-text-muted transition-colors hover:text-text"
        >
          {rated ? "Done" : "Skip rating"}
        </button>
      </div>
    </div>
  );
}

function PlusOne({ entry }: { entry: AniListEntry }) {
  const { setProgress } = useAniList();
  const caughtUp = entry.aired !== null && entry.progress >= entry.aired;
  return (
    <button
      type="button"
      disabled={caughtUp}
      title={caughtUp ? "Caught up" : "Log next episode"}
      aria-label={`Log episode ${entry.progress + 1} of ${entry.title}`}
      onClick={(e) => {
        e.stopPropagation();
        setProgress(entry.mediaId, entry.progress + 1);
      }}
      className="h-7 w-9 flex-shrink-0 cursor-pointer rounded-md border border-border bg-surface-raised text-xs font-semibold text-accent transition-colors hover:border-accent hover:bg-accent hover:text-white disabled:cursor-default disabled:opacity-40 disabled:hover:border-border disabled:hover:bg-surface-raised disabled:hover:text-accent"
    >
      +1
    </button>
  );
}

function Row({
  entry,
  active,
  onClick,
  expanded,
}: {
  entry: AniListEntry;
  active?: boolean;
  onClick: () => void;
  expanded?: boolean;
}) {
  return (
    <div
      role="button"
      tabIndex={0}
      aria-expanded={expanded}
      onClick={onClick}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onClick();
        }
      }}
      className={`flex cursor-pointer items-center gap-3 px-3.5 py-2.5 outline-none transition-colors hover:bg-surface-raised/60 focus-visible:bg-surface-raised ${
        active ? "bg-surface-raised" : ""
      }`}
    >
      <Poster src={entry.cover} color={entry.color} className="h-[52px] w-9" />
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <p className="truncate text-[13.5px] font-medium text-text">{entry.title}</p>
        <EntrySubline entry={entry} />
        <ProgressBar entry={entry} />
      </div>
      <PlusOne entry={entry} />
    </div>
  );
}

function EmptyWatching() {
  return <p className="px-4 py-8 text-center text-sm text-text-muted">Nothing is marked as watching on your AniList.</p>;
}

/** Popover version: each row expands in place to its editor. */
export function ExpandingWatchingList({ format }: { format: ScoreFormat }) {
  const { entries, justCompleted } = useAniList();
  const [openId, setOpenId] = useState<number | null>(null);

  return (
    <div className="flex flex-col">
      <JustCompletedCard format={format} />
      {entries.length === 0 && !justCompleted && <EmptyWatching />}
      {entries.map((entry) => {
        const open = openId === entry.mediaId;
        return (
          <div key={entry.mediaId} className="border-b border-border last:border-b-0">
            <Row entry={entry} expanded={open} onClick={() => setOpenId(open ? null : entry.mediaId)} />
            {open && (
              <div className="px-3.5 pb-4 pt-1">
                <EntryEditor entry={entry} format={format} />
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

/** Drawer version: the list only; the selected entry's editor lives in the detail pane. */
export function SelectableWatchingList({ format }: { format: ScoreFormat }) {
  const { entries, justCompleted, selectedId, select } = useAniList();
  return (
    <div className="flex flex-col">
      <JustCompletedCard format={format} />
      {entries.length === 0 && !justCompleted && <EmptyWatching />}
      {entries.map((entry) => (
        <div key={entry.mediaId} className="border-b border-border last:border-b-0">
          <Row entry={entry} active={selectedId === entry.mediaId} onClick={() => select(entry.mediaId)} />
        </div>
      ))}
    </div>
  );
}
