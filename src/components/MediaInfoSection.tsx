// Compact technical media info strip for a movie/episode detail page —
// video quality, audio track, and subtitle track, the same facts Jellyfin's
// own web client surfaces per item, folded into a single row rather than
// its own titled section so it reads as part of the header area, not a new
// page section. Jellyfin-only: a Seerr/TMDB title isn't a real file yet, so
// there's nothing here to show (see ItemDetailScreen, which only renders
// this for Jellyfin items).
import type { AudioTrackInfo, MediaInfoSummary, SubtitleTrackInfo } from "../lib/mediaInfo";

function Pill({ children }: { children: React.ReactNode }) {
  return (
    <span className="rounded-full border border-border bg-white/[0.03] px-3 py-1 text-xs font-medium text-text-muted">
      {children}
    </span>
  );
}

/** The track to show selected by default: the server/file's own default, or just the first. */
function defaultIndex<T extends { isDefault: boolean }>(tracks: T[]): number {
  const i = tracks.findIndex((t) => t.isDefault);
  return i >= 0 ? i : 0;
}

/**
 * One audio/subtitle slot in the row: a plain pill when there's only one
 * track (nothing to pick between), or a <select> standing in for "and N
 * more" when there's more than one — pre-set to the default track.
 */
function TrackPicker({
  icon,
  tracks,
}: {
  icon: React.ReactNode;
  tracks: Array<{ label: string; isDefault: boolean }>;
}) {
  if (tracks.length === 0) return null;

  if (tracks.length === 1) {
    return (
      <Pill>
        <span className="inline-flex items-center gap-1.5">
          {icon}
          {tracks[0].label}
        </span>
      </Pill>
    );
  }

  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-white/[0.03] pl-3 pr-1.5">
      {icon}
      <select
        defaultValue={defaultIndex(tracks)}
        className="max-w-[12rem] rounded-full bg-transparent py-1 text-xs font-medium text-text-muted [color-scheme:dark]"
      >
        {tracks.map((track, i) => (
          <option key={i} value={i}>
            {track.label}
            {track.isDefault ? " (Default)" : ""}
          </option>
        ))}
      </select>
    </span>
  );
}

const AudioIcon = (
  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="flex-shrink-0">
    <path d="M3 10v4h4l5 5V5L7 10H3z" />
    <path d="M16 8a5 5 0 0 1 0 8" />
  </svg>
);

const SubtitleIcon = (
  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="flex-shrink-0">
    <rect x="3" y="5" width="18" height="14" rx="2" />
    <path d="M7 13h4M13 13h4M7 16h10" />
  </svg>
);

const EditIcon = (
  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="flex-shrink-0">
    <path d="M4 20h4L19 9l-4-4L4 16v4z" />
    <path d="M13.5 6.5l4 4" />
  </svg>
);

export default function MediaInfoSection({
  info,
  onEditSubtitles,
}: {
  info: MediaInfoSummary;
  /** Opens the Edit Subtitles dialog — omitted where subtitle editing isn't available (e.g. no session/item id yet). */
  onEditSubtitles?: () => void;
}) {
  const hasVideo = Boolean(info.video);
  const hasAudio = info.audioTracks.length > 0;
  const hasSubtitles = info.subtitleTracks.length > 0;
  if (!hasVideo && !hasAudio && !hasSubtitles) return null;

  return (
    <div className="flex flex-wrap items-center gap-2">
      {info.video?.qualityBadge && <Pill>{info.video.qualityBadge}</Pill>}
      {info.video?.resolutionLabel && <Pill>{info.video.resolutionLabel}</Pill>}
      {info.video?.codecLabel && <Pill>{info.video.codecLabel}</Pill>}
      {info.video?.dynamicRangeLabel && <Pill>{info.video.dynamicRangeLabel}</Pill>}
      {info.video?.bitrateLabel && <Pill>{info.video.bitrateLabel}</Pill>}
      {info.container && <Pill>{info.container}</Pill>}
      {info.fileSizeLabel && <Pill>{info.fileSizeLabel}</Pill>}
      <TrackPicker icon={AudioIcon} tracks={info.audioTracks as AudioTrackInfo[]} />
      <TrackPicker icon={SubtitleIcon} tracks={info.subtitleTracks as SubtitleTrackInfo[]} />
      {onEditSubtitles && (
        <button
          onClick={onEditSubtitles}
          title="Edit subtitles"
          aria-label="Edit subtitles"
          className="inline-flex h-[1.625rem] w-[1.625rem] flex-shrink-0 items-center justify-center rounded-full border border-border bg-white/[0.03] text-text-muted transition-colors hover:border-text-faint hover:text-text"
        >
          {EditIcon}
        </button>
      )}
    </div>
  );
}
