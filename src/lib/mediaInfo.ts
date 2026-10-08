// Formats a Jellyfin item's technical media info (video quality, audio
// tracks, subtitle tracks) for display on the detail page — the same facts
// Jellyfin's own web client shows under a movie/episode's "Media Info"
// section. Reads straight off BaseItemDto.MediaStreams (populated by
// getItem for the default media source) rather than requiring a separate
// PlaybackInfo round-trip; a title's detail page should be able to show
// this before the user has committed to playing anything.
import type { BaseItemDto } from "@jellyfin/sdk/lib/generated-client/models/base-item-dto";
import type { MediaSourceInfo } from "@jellyfin/sdk/lib/generated-client/models/media-source-info";
import type { MediaStream } from "@jellyfin/sdk/lib/generated-client/models/media-stream";
import { MediaStreamType } from "@jellyfin/sdk/lib/generated-client/models/media-stream-type";
import { VideoRangeType } from "@jellyfin/sdk/lib/generated-client/models/video-range-type";

export interface MediaInfoSummary {
  /** One source per MediaSources entry — almost always exactly one for a local library item. */
  video?: VideoTrackInfo;
  audioTracks: AudioTrackInfo[];
  subtitleTracks: SubtitleTrackInfo[];
  container?: string;
  fileSizeLabel?: string;
}

export interface VideoTrackInfo {
  resolutionLabel?: string; // "3840×2160" style, or a friendly bucket like "4K"
  qualityBadge?: string; // "4K", "1080p", "720p", "SD"
  codecLabel?: string; // "HEVC", "H.264", ...
  dynamicRangeLabel?: string; // "HDR10", "Dolby Vision", "SDR", ...
  bitrateLabel?: string; // "18.4 Mbps"
}

export interface AudioTrackInfo {
  label: string; // "English · DTS-HD MA · 5.1"
  isDefault: boolean;
}

export interface SubtitleTrackInfo {
  label: string; // "English · SRT" / "English · ASS · Forced"
  isDefault: boolean;
  isForced: boolean;
  isExternal: boolean;
}

/** Codec names as Jellyfin's own clients capitalize them, for the common ones — anything else just gets uppercased. */
const CODEC_LABELS: Record<string, string> = {
  hevc: "HEVC",
  h265: "HEVC",
  h264: "H.264",
  avc: "H.264",
  av1: "AV1",
  vp9: "VP9",
  mpeg2video: "MPEG-2",
  mpeg4: "MPEG-4",
  vc1: "VC-1",
  truehd: "TrueHD",
  dts: "DTS",
  eac3: "E-AC3",
  ac3: "AC3",
  aac: "AAC",
  flac: "FLAC",
  opus: "Opus",
  pcm_s16le: "PCM",
  mp3: "MP3",
  subrip: "SRT",
  srt: "SRT",
  ass: "ASS",
  ssa: "SSA",
  pgssub: "PGS",
  dvdsub: "VobSub",
  dvbsub: "DVB",
};

export function codecLabel(codec: string | null | undefined): string | undefined {
  if (!codec) return undefined;
  const key = codec.toLowerCase();
  return CODEC_LABELS[key] ?? codec.toUpperCase();
}

/** Height-based quality bucket, same thresholds Jellyfin's web client uses for its quality badge. */
export function qualityBadge(width: number | null | undefined, height: number | null | undefined): string | undefined {
  if (!height && !width) return undefined;
  const h = height ?? 0;
  const w = width ?? 0;
  if (h >= 2000 || w >= 3800) return "4K";
  if (h >= 1000 || w >= 1900) return "1080p";
  if (h >= 700 || w >= 1200) return "720p";
  if (h > 0) return "SD";
  return undefined;
}

export function dynamicRangeLabel(stream: MediaStream): string | undefined {
  switch (stream.VideoRangeType) {
    case VideoRangeType.Dovi:
    case VideoRangeType.DoviWithHdr10:
    case VideoRangeType.DoviWithHlg:
    case VideoRangeType.DoviWithSdr:
    case VideoRangeType.DoviWithEl:
    case VideoRangeType.DoviWithHdr10Plus:
    case VideoRangeType.DoviWithElhdr10Plus:
      return "Dolby Vision";
    case VideoRangeType.Hdr10Plus:
      return "HDR10+";
    case VideoRangeType.Hdr10:
      return "HDR10";
    case VideoRangeType.Hlg:
      return "HLG";
    case VideoRangeType.Sdr:
      return "SDR";
    default:
      // Older servers only ever set the string VideoRange ("SDR"/"HDR"), not VideoRangeType.
      if (stream.VideoRange === "HDR") return "HDR";
      if (stream.VideoRange === "SDR") return "SDR";
      return undefined;
  }
}

export function bitrateLabel(bitsPerSecond: number | null | undefined): string | undefined {
  if (!bitsPerSecond || bitsPerSecond <= 0) return undefined;
  const mbps = bitsPerSecond / 1_000_000;
  return `${mbps >= 10 ? mbps.toFixed(0) : mbps.toFixed(1)} Mbps`;
}

export function fileSizeLabel(bytes: number | null | undefined): string | undefined {
  if (!bytes || bytes <= 0) return undefined;
  const gb = bytes / 1_000_000_000;
  if (gb >= 1) return `${gb.toFixed(1)} GB`;
  const mb = bytes / 1_000_000;
  return `${mb.toFixed(0)} MB`;
}

/** "English", "English (Commentary)", or the raw Title/Language if DisplayTitle isn't set (older/non-English servers). */
function streamName(stream: MediaStream, fallback: string): string {
  return stream.Title || stream.Language || fallback;
}

function describeAudio(stream: MediaStream): string {
  const parts = [streamName(stream, "Unknown")];
  const codec = codecLabel(stream.Codec);
  if (stream.AudioSpatialFormat === "DolbyAtmos") {
    parts.push(codec ? `${codec} (Dolby Atmos)` : "Dolby Atmos");
  } else if (stream.AudioSpatialFormat === "DTSX") {
    parts.push(codec ? `${codec} (DTS:X)` : "DTS:X");
  } else if (codec) {
    parts.push(codec);
  }
  if (stream.ChannelLayout) parts.push(stream.ChannelLayout);
  return parts.join(" · ");
}

function describeSubtitle(stream: MediaStream): string {
  const parts = [streamName(stream, `Subtitle ${stream.Index ?? ""}`.trim())];
  const codec = codecLabel(stream.Codec);
  if (codec) parts.push(codec);
  return parts.join(" · ");
}

/** Picks the media source to read from — the one matching Jellyfin's own default, or just the first. */
function pickMediaSource(item: BaseItemDto): MediaSourceInfo | undefined {
  return item.MediaSources?.[0];
}

/**
 * Builds the display-ready media info summary for a movie or episode.
 * Returns undefined if the item carries no media stream info at all (e.g.
 * a series/season page, which has no file of its own).
 */
export function getMediaInfoSummary(item: BaseItemDto): MediaInfoSummary | undefined {
  const mediaSource = pickMediaSource(item);
  const streams = mediaSource?.MediaStreams ?? item.MediaStreams ?? undefined;
  if (!streams || streams.length === 0) return undefined;

  const videoStream = streams.find((s) => s.Type === MediaStreamType.Video);
  const audioTracks: AudioTrackInfo[] = streams
    .filter((s) => s.Type === MediaStreamType.Audio)
    .map((s) => ({ label: describeAudio(s), isDefault: Boolean(s.IsDefault) }));
  const subtitleTracks: SubtitleTrackInfo[] = streams
    .filter((s) => s.Type === MediaStreamType.Subtitle)
    .map((s) => ({
      label: describeSubtitle(s),
      isDefault: Boolean(s.IsDefault),
      isForced: Boolean(s.IsForced),
      isExternal: Boolean(s.IsExternal),
    }));

  let video: VideoTrackInfo | undefined;
  if (videoStream) {
    const resolutionLabel =
      videoStream.Width && videoStream.Height ? `${videoStream.Width}×${videoStream.Height}` : undefined;
    video = {
      resolutionLabel,
      qualityBadge: qualityBadge(videoStream.Width, videoStream.Height),
      codecLabel: codecLabel(videoStream.Codec),
      dynamicRangeLabel: dynamicRangeLabel(videoStream),
      bitrateLabel: bitrateLabel(videoStream.BitRate ?? mediaSource?.Bitrate),
    };
  }

  return {
    video,
    audioTracks,
    subtitleTracks,
    container: mediaSource?.Container?.toUpperCase() ?? item.Container?.toUpperCase() ?? undefined,
    fileSizeLabel: fileSizeLabel(mediaSource?.Size),
  };
}
