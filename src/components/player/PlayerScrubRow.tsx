// The player's per-tick UI — the scrubber row and the "Ends at" label —
// split out of PlayerScreen so mpv's time-pos observer (which fires on
// every frame or so) only re-renders these, not the whole player screen.
// Position flows through a tiny external store instead of PlayerScreen
// state; these components subscribe with useSyncExternalStore.
import { memo, useEffect, useRef, useState, useSyncExternalStore, type CSSProperties } from "react";
import { command } from "tauri-plugin-libmpv-api";

/** How close mpv's reported position must get to a committed seek target before the thumb lets go of the target and follows playback again. */
const SEEK_SETTLE_TOLERANCE_SECONDS = 1.5;
/** Fallback: stop holding the thumb at the seek target after this long even if mpv never reports a position near it (seek clamped, failed, etc.). */
const SEEK_SETTLE_TIMEOUT_MS = 3000;

/** Notification granularity, in seconds — 4 updates a second is plenty for the clock and the fill bar, versus mpv's per-frame time-pos. */
const PUBLISH_STEP_SECONDS = 0.25;

export interface TimePosStore {
  /** Feeds a raw mpv time-pos; subscribers are notified only when it crosses into a new PUBLISH_STEP_SECONDS bucket (so seeks still show immediately). */
  set(pos: number): void;
  /** Last published position — stable between notifications, as useSyncExternalStore requires. */
  get(): number;
  subscribe(listener: () => void): () => void;
}

export function createTimePosStore(): TimePosStore {
  let published = 0;
  let publishedBucket = 0;
  const listeners = new Set<() => void>();
  return {
    set(pos) {
      const bucket = Math.floor(pos / PUBLISH_STEP_SECONDS);
      if (bucket === publishedBucket) return;
      publishedBucket = bucket;
      published = pos;
      listeners.forEach((l) => l());
    },
    get: () => published,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

interface PlayerScrubRowProps {
  store: TimePosStore;
  duration: number;
  /** Chapter start times in seconds — must be referentially stable (memoized) for this component's memo to help. */
  chapterMarks: number[];
}

export const PlayerScrubRow = memo(function PlayerScrubRow({ store, duration, chapterMarks }: PlayerScrubRowProps) {
  const timePos = useSyncExternalStore(store.subscribe, store.get);
  // While the user is actively dragging the scrubber thumb, holds the
  // in-progress value so the input stays responsive to pointer movement
  // without mpv's own time-pos observer yanking it back to the (lagging)
  // real playback position on every tick — and so the real seek command
  // only fires once, on release, instead of on every intermediate value a
  // dragged <input type="range"> reports (which is most of them), which is
  // what caused the stutter: each one is a real mpv seek that interrupts
  // whatever the previous one was still doing.
  const [scrubValue, setScrubValue] = useState<number | null>(null);
  // Seconds under the pointer while hovering the scrubber (not dragging —
  // that's scrubValue), purely for the hover-time tooltip. Null when the
  // pointer isn't over the track.
  const [hoverSeconds, setHoverSeconds] = useState<number | null>(null);
  // Target of a just-committed seek. scrubValue keeps the thumb on it until
  // mpv actually reports a position there — releasing it immediately snaps
  // the thumb back to the pre-seek position (the store hasn't heard of the
  // seek yet) before it jumps forward again.
  const pendingSeekRef = useRef<number | null>(null);
  const settleTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => {
    if (scrubValue == null || pendingSeekRef.current == null) return;
    if (Math.abs(timePos - pendingSeekRef.current) <= SEEK_SETTLE_TOLERANCE_SECONDS) {
      pendingSeekRef.current = null;
      clearTimeout(settleTimerRef.current);
      setScrubValue(null);
    }
  }, [timePos, scrubValue]);

  useEffect(() => () => clearTimeout(settleTimerRef.current), []);

  function commitSeek(target: number) {
    pendingSeekRef.current = target;
    setScrubValue(target);
    clearTimeout(settleTimerRef.current);
    settleTimerRef.current = setTimeout(() => {
      if (pendingSeekRef.current !== target) return;
      pendingSeekRef.current = null;
      setScrubValue(null);
    }, SEEK_SETTLE_TIMEOUT_MS);
    command("seek", [target, "absolute"]).catch(() => {});
  }

  /** A new drag/keypress supersedes any seek still settling. */
  function startScrub(value: number) {
    // The native change event that trails a release reports the same
    // value just committed — not a new scrub.
    if (value === pendingSeekRef.current) return;
    pendingSeekRef.current = null;
    clearTimeout(settleTimerRef.current);
    setScrubValue(value);
  }

  return (
    <div className="player-scrub-row">
      <span className="player-time">{formatClock(scrubValue ?? timePos)}</span>
      <div
        className="player-seek-wrap"
        onPointerMove={(e) => {
          if (duration <= 0) return;
          const rect = e.currentTarget.getBoundingClientRect();
          const fraction = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
          setHoverSeconds(fraction * duration);
        }}
        onPointerLeave={() => setHoverSeconds(null)}
      >
        {hoverSeconds != null && duration > 0 && (
          <div className="player-seek-hover-time" style={{ left: `${(hoverSeconds / duration) * 100}%` }}>
            {formatClock(hoverSeconds)}
          </div>
        )}
        <input
          type="range"
          min={0}
          max={duration || 0}
          value={scrubValue ?? timePos}
          // Fires continuously while dragging — only move the thumb
          // and the displayed time locally here. The actual mpv
          // seek is deferred to pointer-up/commit below so dragging
          // issues one seek, not dozens.
          onInput={(e) => startScrub(Number(e.currentTarget.value))}
          onChange={(e) => startScrub(Number(e.currentTarget.value))}
          onPointerDown={(e) => {
            // Commit on the release wherever it lands — a drag routinely
            // ends off the thin track (above/below it, or past either
            // end), where the input itself never gets the pointerup, so
            // listening on the input alone silently dropped those seeks.
            const input = e.currentTarget;
            const commit = () => {
              window.removeEventListener("pointerup", commit);
              window.removeEventListener("pointercancel", commit);
              commitSeek(Number(input.value));
            };
            window.addEventListener("pointerup", commit);
            window.addEventListener("pointercancel", commit);
          }}
          onKeyUp={(e) => {
            // Arrow-key/Home/End adjustments don't fire pointerup —
            // commit on key release instead.
            if (scrubValue == null || pendingSeekRef.current != null) return;
            commitSeek(Number(e.currentTarget.value));
          }}
          className="player-seek-bar"
          aria-label="Seek"
          style={{ "--fill": `${duration > 0 ? ((scrubValue ?? timePos) / duration) * 100 : 0}%` } as CSSProperties}
        />
        {/* Chapter tick marks, overlaid on top of the native range
            input — a plain range can't draw marks on its own track,
            so these are separate absolutely-positioned elements at
            each chapter's start, pointer-events:none so they don't
            intercept drags meant for the slider underneath. Skips
            a tick at 0:00 (the very start, where a mark would sit
            right on top of the thumb at rest) and requires a known
            duration to place them by percentage. */}
        {duration > 0 &&
          chapterMarks.map((startSeconds, i) => (
            <div key={i} className="player-chapter-mark" style={{ left: `${(startSeconds / duration) * 100}%` }} />
          ))}
      </div>
      <span className="player-time player-time-end">{formatClock(duration)}</span>
    </div>
  );
});

interface EndsAtLabelProps {
  store: TimePosStore;
  duration: number;
  paused: boolean;
}

/**
 * Wall-clock time playback will reach the end, at today's rate (no
 * allowance for pauses) — only meaningful once mpv has reported a real
 * duration. While paused, keeps showing the last computed time rather
 * than updating (the countdown isn't advancing) or disappearing.
 */
export const EndsAtLabel = memo(function EndsAtLabel({ store, duration, paused }: EndsAtLabelProps) {
  // Whole seconds are enough for a minute-resolution label — the 4Hz
  // store notifications then bail out without re-rendering 3 times in 4.
  const wholeSeconds = useSyncExternalStore(store.subscribe, () => Math.floor(store.get()));
  const frozenLabelRef = useRef<string | null>(null);
  if (duration <= 0) return null;
  if (!paused || frozenLabelRef.current == null) {
    frozenLabelRef.current = formatClockTime(new Date(Date.now() + (duration - wholeSeconds) * 1000));
  }
  return <span className="player-ends-at">Ends at {frozenLabelRef.current}</span>;
});

function formatClock(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) seconds = 0;
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  const pad = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

/** Wall-clock time of day, e.g. "9:47 PM" — locale-formatted, no seconds. */
function formatClockTime(date: Date): string {
  return date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}
