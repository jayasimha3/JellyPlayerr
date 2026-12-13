import { useEffect, useState } from "react";
import { useAniList } from "../../lib/AniListContext";
import { searchAnime, type AniListMedia, type ListStatus, type ScoreFormat } from "../../lib/anilist";
import EntryEditor from "./EntryEditor";
import SeriesDetail from "./SeriesDetail";
import { EntrySubline, Poster, labelClass, openExternal } from "./shared";

const STATUSES: Array<[ListStatus, string]> = [
  ["CURRENT", "Watching"],
  ["PLANNING", "Planning"],
  ["COMPLETED", "Completed"],
  ["PAUSED", "Paused"],
  ["DROPPED", "Dropped"],
];

/** Repeating shows as Watching in the picker. */
function pickerStatus(s: ListStatus | null): ListStatus | null {
  return s === "REPEATING" ? "CURRENT" : s;
}

function StatusBadge({ status }: { status: ListStatus }) {
  const label = STATUSES.find(([k]) => k === pickerStatus(status))?.[1] ?? status;
  return <span className="rounded-full bg-accent/15 px-2 py-px text-[11px] font-semibold text-accent">{label}</span>;
}

function StatusPicker({ value, onChange }: { value: ListStatus | null; onChange: (s: ListStatus) => void }) {
  const current = pickerStatus(value);
  return (
    <div className="flex flex-col gap-2">
      <p className={labelClass}>{value ? "On your list" : "Add to your list"}</p>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="List status">
        {STATUSES.map(([key, label]) => (
          <button
            key={key}
            type="button"
            aria-pressed={current === key}
            onClick={() => current !== key && onChange(key)}
            className={`cursor-pointer rounded-md border px-3 py-1.5 text-xs font-medium transition-colors ${
              current === key
                ? "border-accent bg-accent text-white"
                : "border-border bg-surface-raised text-text-muted hover:border-accent hover:text-text"
            }`}
          >
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}

function ResultRow({ media, status, active, onClick }: { media: AniListMedia; status: ListStatus | null; active: boolean; onClick: () => void }) {
  const meta = [media.format, media.year, media.episodes !== null ? `${media.episodes} ep` : null].filter(Boolean).join(" · ");
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex w-full cursor-pointer items-center gap-3 border-b border-border px-3.5 py-2.5 text-left outline-none transition-colors last:border-b-0 hover:bg-surface-raised/60 focus-visible:bg-surface-raised ${
        active ? "bg-surface-raised" : ""
      }`}
    >
      <Poster src={media.cover} color={media.color} className="h-[52px] w-9" />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <p className="truncate text-[13.5px] font-medium text-text">{media.title}</p>
        <p className="truncate text-xs text-text-faint">{meta}</p>
      </div>
      {status && <StatusBadge status={status} />}
    </button>
  );
}

/** Drawer body while the header search box has text: results on the left, the picked series' details (with add / status controls) on the right. */
export default function SearchPane({ term, format }: { term: string; format: ScoreFormat }) {
  const { entries, setListStatus } = useAniList();
  const [results, setResults] = useState<AniListMedia[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  // Statuses changed from here, layered over the (cached) search results.
  const [overrides, setOverrides] = useState<Record<number, ListStatus>>({});

  useEffect(() => {
    const q = term.trim();
    if (q.length < 2) {
      setResults(null);
      setError(null);
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    const timer = setTimeout(() => {
      searchAnime(q)
        .then((list) => {
          if (cancelled) return;
          setResults(list);
          setError(null);
          setLoading(false);
        })
        .catch((err) => {
          if (cancelled) return;
          setError(err instanceof Error ? err.message : String(err));
          setLoading(false);
        });
    }, 350);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [term]);

  const statusOf = (m: AniListMedia): ListStatus | null => overrides[m.mediaId] ?? m.listStatus;
  const selected = results?.find((m) => m.mediaId === selectedId) ?? null;
  const entry = selected ? entries.find((e) => e.mediaId === selected.mediaId) : undefined;

  function change(media: AniListMedia, status: ListStatus) {
    setOverrides((o) => ({ ...o, [media.mediaId]: status }));
    setListStatus(media.mediaId, status);
  }

  return (
    <div className="grid min-h-0 flex-1 grid-cols-[17rem_1fr]">
      <div className="flex min-h-0 flex-col border-r border-border">
        <div className="min-h-0 flex-1 overflow-y-auto">
          {error ? (
            <p className="px-4 py-8 text-center text-sm text-danger">{error}</p>
          ) : results === null ? (
            <p className="px-4 py-8 text-center text-sm text-text-muted">{loading ? "Searching…" : "Keep typing…"}</p>
          ) : results.length === 0 ? (
            <p className="px-4 py-8 text-center text-sm text-text-muted">{loading ? "Searching…" : "No matches."}</p>
          ) : (
            <div className={loading ? "opacity-60 transition-opacity" : "transition-opacity"}>
              {results.map((m) => (
                <ResultRow key={m.mediaId} media={m} status={statusOf(m)} active={selectedId === m.mediaId} onClick={() => setSelectedId(m.mediaId)} />
              ))}
            </div>
          )}
        </div>
      </div>
      <div className="min-h-0 overflow-y-auto">
        {selected ? (
          <SeriesDetail
            key={selected.mediaId}
            mediaId={selected.mediaId}
            seed={selected}
            subline={entry ? <EntrySubline entry={entry} /> : undefined}
          >
            <StatusPicker value={statusOf(selected)} onChange={(s) => change(selected, s)} />
            {entry && <EntryEditor entry={entry} format={format} />}
            {!entry && selected.siteUrl && (
              <button
                type="button"
                onClick={() => openExternal(selected.siteUrl)}
                className="cursor-pointer self-start text-xs text-text-muted transition-colors hover:text-accent"
              >
                Open on anilist.co ↗
              </button>
            )}
          </SeriesDetail>
        ) : (
          <p className="px-6 py-10 text-center text-sm text-text-muted">Pick a result to see its details.</p>
        )}
      </div>
    </div>
  );
}
