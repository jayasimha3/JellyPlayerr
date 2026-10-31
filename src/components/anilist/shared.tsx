import { openUrl } from "@tauri-apps/plugin-opener";
import FadeImage from "../ui/FadeImage";
import { timeUntil, type AniListEntry } from "../../lib/anilist";

/** Cover art over AniList's own average color, so a slow image never leaves a hole. */
export function Poster({ src, color, className = "" }: { src: string | null; color: string | null; className?: string }) {
  return (
    <div
      className={`flex-shrink-0 overflow-hidden rounded-md bg-surface-raised ${className}`}
      style={color ? { backgroundColor: color } : undefined}
    >
      {src && <FadeImage src={src} alt="" draggable={false} className="h-full w-full object-cover" />}
    </div>
  );
}

/** Episodes out that haven't been logged yet. */
export function newEpisodes(entry: AniListEntry): number {
  return entry.aired !== null ? Math.max(0, entry.aired - entry.progress) : 0;
}

/** True once there's nothing left to air, so "Mark completed" is honest. */
export function fullyReleased(entry: AniListEntry): boolean {
  return entry.episodes === null || entry.aired === null || entry.aired >= entry.episodes;
}

/** "Ep 6 of 10", plus either how many are new or when the next one airs. */
export function EntrySubline({ entry }: { entry: AniListEntry }) {
  const fresh = newEpisodes(entry);
  return (
    <span className="flex items-center gap-2 text-xs text-text-muted">
      <span className="tabular-nums">
        Ep {entry.progress}
        {entry.episodes !== null ? ` of ${entry.episodes}` : ""}
      </span>
      {fresh > 0 ? (
        <span className="rounded-full bg-accent/15 px-2 py-px text-[11px] font-semibold text-accent">{fresh} new</span>
      ) : entry.nextAiring ? (
        <span className="text-text-faint">
          Ep {entry.nextAiring.episode} {timeUntil(entry.nextAiring.airingAt)}
        </span>
      ) : null}
    </span>
  );
}

export function openExternal(url: string | null | undefined): void {
  if (url) void openUrl(url).catch(() => {});
}

export function ProgressBar({ entry }: { entry: AniListEntry }) {
  const pct = entry.episodes ? Math.min(100, (entry.progress / entry.episodes) * 100) : 0;
  return (
    <div className="h-1 overflow-hidden rounded-full bg-border">
      <div className="h-full rounded-full bg-accent" style={{ width: `${pct}%` }} />
    </div>
  );
}

export const labelClass = "text-[11px] font-semibold uppercase tracking-[0.12em] text-text-faint";
