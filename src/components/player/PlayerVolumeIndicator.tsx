/**
 * Top-right volume/mute indicator, flashed briefly by the volume and mute
 * keyboard shortcuts. Rendered outside .player-controls so it stays visible
 * even while the regular transport bar has auto-hidden after mouse idle.
 */
export default function PlayerVolumeIndicator({ volume, muted }: { volume: number; muted: boolean }) {
  return (
    <div className="player-volume-indicator">
      {muted || volume === 0 ? (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
          <path d="M11 5 6 9H2v6h4l5 4V5z" />
          <path d="M16 9l5 5M21 9l-5 5" />
        </svg>
      ) : (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
          <path d="M11 5 6 9H2v6h4l5 4V5z" />
          <path d="M15.5 8.5a5 5 0 0 1 0 7" />
        </svg>
      )}
      <span className="player-volume-indicator-value">
        {muted ? "Muted" : `${Math.round(volume)}%`}
      </span>
    </div>
  );
}
