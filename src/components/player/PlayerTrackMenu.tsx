import { QUALITY_OPTIONS, PLAYBACK_SPEED_OPTIONS } from "../../lib/playback";
import type { TrackMap } from "../../lib/trackSelection";
import type { StreamInfo } from "../../lib/streamInfo";

export type PlayerMenu = "audio" | "subtitles" | "info";

interface PlayerTrackMenuProps {
  activeMenu: PlayerMenu;
  trackMap: TrackMap;
  /** Only built while the info menu is open. */
  streamInfo: StreamInfo | null;
  playbackSpeed: number;
  qualityIndex: number;
  selectedAudioIndex: number | null;
  selectedSubtitleIndex: number | "off";
  onSelectSpeed: (speed: number) => void;
  onSelectQuality: (index: number) => void;
  onSelectAudio: (index: number) => void;
  onSelectSubtitle: (index: number | "off") => void;
}

/** The popover above the transport bar: playback info + speed/quality, or an audio/subtitle track list. */
export default function PlayerTrackMenu({
  activeMenu,
  trackMap,
  streamInfo,
  playbackSpeed,
  qualityIndex,
  selectedAudioIndex,
  selectedSubtitleIndex,
  onSelectSpeed,
  onSelectQuality,
  onSelectAudio,
  onSelectSubtitle,
}: PlayerTrackMenuProps) {
  return (
    <div
      className={activeMenu === "info" ? "player-menu player-menu-info" : "player-menu"}
      onClick={(e) => e.stopPropagation()}
    >
      {activeMenu === "info" && streamInfo && (
        <>
          <div className="player-menu-title player-info-heading">
            Playback info
            <span className={streamInfo.isTranscoding ? "player-info-method transcoding" : "player-info-method"}>
              {streamInfo.playMethodLabel}
            </span>
          </div>
          <div className="player-info-rows">
            {streamInfo.rows.map(([label, value]) => (
              <div key={label} className="player-info-row">
                <span className="player-info-label">{label}</span>
                <span className="player-info-value">{value}</span>
              </div>
            ))}
          </div>

          {/* Editable controls, same panel as the read-only rows
              above — not a separate menu, since these are settings
              for this playback session rather than a track pick. */}
          <div className="player-info-divider" />
          <div className="player-info-controls">
            <div className="player-info-control-row">
              <span className="player-info-label">Speed</span>
              <div className="player-info-pill-group">
                {PLAYBACK_SPEED_OPTIONS.map((speed) => (
                  <button
                    key={speed}
                    className={speed === playbackSpeed ? "player-info-pill active" : "player-info-pill"}
                    onClick={() => onSelectSpeed(speed)}
                  >
                    {speed === 1 ? "1×" : `${speed}×`}
                  </button>
                ))}
              </div>
            </div>
            <div className="player-info-control-row">
              <span className="player-info-label">Quality</span>
              <select
                className="player-info-select"
                value={qualityIndex}
                onChange={(e) => onSelectQuality(Number(e.currentTarget.value))}
                aria-label="Quality"
              >
                {QUALITY_OPTIONS.map((option, index) => (
                  <option key={option.label} value={index}>
                    {option.label}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </>
      )}
      {activeMenu === "audio" && (
        <>
          <div className="player-menu-title">Audio</div>
          {trackMap.audioOptions.length === 0 && (
            <div className="player-menu-empty">No audio tracks</div>
          )}
          {trackMap.audioOptions.map((t) => (
            <button
              key={t.index}
              className={t.index === selectedAudioIndex ? "player-menu-item active" : "player-menu-item"}
              onClick={() => onSelectAudio(t.index)}
            >
              {t.label}
            </button>
          ))}
        </>
      )}
      {activeMenu === "subtitles" && (
        <>
          <div className="player-menu-title">Subtitles</div>
          <button
            className={selectedSubtitleIndex === "off" ? "player-menu-item active" : "player-menu-item"}
            onClick={() => onSelectSubtitle("off")}
          >
            Off
          </button>
          {trackMap.subtitleOptions.map((t) => (
            <button
              key={t.index}
              className={t.index === selectedSubtitleIndex ? "player-menu-item active" : "player-menu-item"}
              onClick={() => onSelectSubtitle(t.index)}
            >
              {t.label}
            </button>
          ))}
        </>
      )}
    </div>
  );
}
