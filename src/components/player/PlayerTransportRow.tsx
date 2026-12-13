import type { CSSProperties } from "react";
import type { TrackMap } from "../../lib/trackSelection";
import { EndsAtLabel, type TimePosStore } from "./PlayerScrubRow";
import type { PlayerMenu } from "./PlayerTrackMenu";

interface PlayerTransportRowProps {
  paused: boolean;
  volume: number;
  muted: boolean;
  activeMenu: PlayerMenu | null;
  trackMap: TrackMap | null;
  hasMediaSource: boolean;
  isFullscreen: boolean;
  timePosStore: TimePosStore;
  duration: number;
  onSeekRelative: (deltaSeconds: number) => void;
  onTogglePause: () => void;
  onToggleMute: () => void;
  onVolumeChange: (volume: number) => void;
  onToggleMenu: (menu: PlayerMenu) => void;
  onToggleFullscreen: () => void;
}

/**
 * Transport buttons — skip-back10 / play·pause / skip-forward10 grouped on
 * the left, then on the right mute + a volume slider, a divider, and
 * tracks/info/fullscreen.
 */
export default function PlayerTransportRow({
  paused,
  volume,
  muted,
  activeMenu,
  trackMap,
  hasMediaSource,
  isFullscreen,
  timePosStore,
  duration,
  onSeekRelative,
  onTogglePause,
  onToggleMute,
  onVolumeChange,
  onToggleMenu,
  onToggleFullscreen,
}: PlayerTransportRowProps) {
  return (
    <div className="player-transport-row">
      <div className="player-transport-group">
        <button className="player-icon-btn" onClick={() => onSeekRelative(-10)} aria-label="Replay 10 seconds">
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
            <path d="M3 12a9 9 0 1 0 2.6-6.4L3 8" />
            <path d="M3 3v5h5" />
            <text x="12" y="15.5" fontSize="7" fill="currentColor" stroke="none" textAnchor="middle" fontFamily="Inter" fontWeight="700">
              10
            </text>
          </svg>
        </button>
        <button className="player-icon-btn" onClick={onTogglePause} aria-label={paused ? "Play" : "Pause"}>
          {paused ? (
            <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" style={{ marginLeft: 1 }}>
              <path d="M3 2.5v11l10-5.5-10-5.5z" />
            </svg>
          ) : (
            <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor">
              <rect x="3" y="2" width="3.2" height="12" rx="1" />
              <rect x="9.8" y="2" width="3.2" height="12" rx="1" />
            </svg>
          )}
        </button>
        <button className="player-icon-btn" onClick={() => onSeekRelative(10)} aria-label="Forward 10 seconds">
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" transform="scale(-1,1)">
            <path d="M3 12a9 9 0 1 0 2.6-6.4L3 8" />
            <path d="M3 3v5h5" />
            <text x="12" y="15.5" fontSize="7" fill="currentColor" stroke="none" textAnchor="middle" fontFamily="Inter" fontWeight="700" transform="scale(-1,1) translate(-24,0)">
              10
            </text>
          </svg>
        </button>
        <EndsAtLabel store={timePosStore} duration={duration} paused={paused} />
      </div>

      <div className="player-transport-group">
        <button className="player-icon-btn" onClick={onToggleMute} aria-label={muted ? "Unmute" : "Mute"}>
          {muted || volume === 0 ? (
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
              <path d="M11 5 6 9H2v6h4l5 4V5z" />
              <path d="M16 9l5 5M21 9l-5 5" />
            </svg>
          ) : (
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
              <path d="M11 5 6 9H2v6h4l5 4V5z" />
              <path d="M15.5 8.5a5 5 0 0 1 0 7" />
            </svg>
          )}
        </button>
        <input
          type="range"
          min={0}
          max={100}
          value={muted ? 0 : volume}
          onChange={(e) => onVolumeChange(Number(e.currentTarget.value))}
          className="player-volume-bar"
          aria-label="Volume"
          style={{ "--fill": `${muted ? 0 : volume}%` } as CSSProperties}
        />
        <div className="player-volume-divider" />
        <button
          className={activeMenu === "audio" ? "player-icon-btn active" : "player-icon-btn"}
          onClick={() => onToggleMenu("audio")}
          disabled={!trackMap || trackMap.audioOptions.length <= 1}
          aria-label="Audio track"
          data-menu-toggle
        >
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
            <path d="M9 18V5l12-2v13" />
            <circle cx="6" cy="18" r="3" />
            <circle cx="18" cy="16" r="3" />
          </svg>
        </button>
        <button
          className={activeMenu === "subtitles" ? "player-icon-btn active" : "player-icon-btn"}
          onClick={() => onToggleMenu("subtitles")}
          aria-label="Subtitles"
          data-menu-toggle
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
            <rect x="2.5" y="5" width="19" height="14" rx="2.5" />
            <path d="M7 14.5h3M7 10.5h10M13.5 14.5h3.5" strokeLinecap="round" />
          </svg>
        </button>
        <button
          className={activeMenu === "info" ? "player-icon-btn active" : "player-icon-btn"}
          onClick={() => onToggleMenu("info")}
          disabled={!hasMediaSource}
          aria-label="Playback info"
          data-menu-toggle
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
            <circle cx="12" cy="12" r="3" />
            <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
          </svg>
        </button>
        <button
          className="player-icon-btn"
          onClick={onToggleFullscreen}
          aria-label={isFullscreen ? "Exit fullscreen" : "Fullscreen"}
        >
          {isFullscreen ? (
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
              <path d="M9 3v4a2 2 0 0 1-2 2H3M15 3v4a2 2 0 0 0 2 2h4M9 21v-4a2 2 0 0 0-2-2H3M15 21v-4a2 2 0 0 1 2-2h4" />
            </svg>
          ) : (
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
              <path d="M8 3H5a2 2 0 0 0-2 2v3M16 3h3a2 2 0 0 1 2 2v3M21 16v3a2 2 0 0 1-2 2h-3M3 16v3a2 2 0 0 0 2 2h3" />
            </svg>
          )}
        </button>
      </div>
    </div>
  );
}
