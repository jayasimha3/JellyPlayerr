// Builds the "Playback info" panel shown from the player's gear button — a
// condensed take on Jellyfin's own web player Playback Info overlay: how
// the server is delivering the stream (direct play vs. transcode, and
// why), plus one summary line each for the video and the currently
// selected audio/subtitle tracks.
//
// Transcode details come from TranscodingUrl's own query string: Jellyfin
// encodes its transcode decisions there (VideoCodec, AudioCodec, bitrates,
// TranscodeReasons, ...), and this SDK's MediaSourceInfo has no separate
// TranscodeReasons field to read instead.
import type { MediaSourceInfo } from "@jellyfin/sdk/lib/generated-client/models/media-source-info";
import { MediaStreamType } from "@jellyfin/sdk/lib/generated-client/models/media-stream-type";
import { PlayMethod } from "@jellyfin/sdk/lib/generated-client/models/play-method";
import { SubtitleDeliveryMethod } from "@jellyfin/sdk/lib/generated-client/models/subtitle-delivery-method";
import { bitrateLabel, codecLabel, dynamicRangeLabel, qualityBadge } from "./mediaInfo";

export interface StreamInfo {
  playMethodLabel: string;
  /** Whether the server is re-encoding anything (as opposed to direct play / remux). */
  isTranscoding: boolean;
  rows: Array<[label: string, value: string]>;
}

const PLAY_METHOD_LABELS: Record<PlayMethod, string> = {
  [PlayMethod.DirectPlay]: "Direct Play",
  [PlayMethod.DirectStream]: "Direct Stream",
  [PlayMethod.Transcode]: "Transcode",
};

const SPATIAL_LABELS: Record<string, string> = {
  DolbyAtmos: "Atmos",
  DTSX: "DTS:X",
};

/** "ContainerNotSupported" -> "Container not supported". */
function humanizeReason(reason: string): string {
  const spaced = reason.replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

/** Joins the parts that are actually known with " · ", or undefined if none are. */
function summary(parts: Array<string | null | undefined>): string | undefined {
  const known = parts.filter(Boolean);
  return known.length > 0 ? known.join(" · ") : undefined;
}

export function buildStreamInfo(options: {
  mediaSource: MediaSourceInfo;
  playMethod: PlayMethod;
  audioIndex: number | null;
  subtitleIndex: number | "off";
  /** mpv's hwdec-current ("d3d11va", "no", ...), or null if not read yet. */
  hwdecCurrent: string | null;
}): StreamInfo {
  const { mediaSource, playMethod, audioIndex, subtitleIndex, hwdecCurrent } = options;
  const streams = mediaSource.MediaStreams ?? [];
  const transcodeParams = mediaSource.TranscodingUrl
    ? new URL(mediaSource.TranscodingUrl, "http://placeholder").searchParams
    : null;
  const rows: StreamInfo["rows"] = [];
  const push = (label: string, value: string | undefined) => {
    if (value) rows.push([label, value]);
  };

  const reasons = transcodeParams?.get("TranscodeReasons");
  push("Reason", reasons?.split(",").map(humanizeReason).join(", "));

  const video = streams.find((s) => s.Type === MediaStreamType.Video);
  if (video) {
    push("Video", summary([qualityBadge(video.Width, video.Height), codecLabel(video.Codec), dynamicRangeLabel(video)]));
  }

  const audio = streams.find((s) => s.Type === MediaStreamType.Audio && s.Index === audioIndex);
  if (audio) {
    push("Audio", summary([codecLabel(audio.Codec), SPATIAL_LABELS[audio.AudioSpatialFormat ?? ""], audio.ChannelLayout]));
  }

  const subtitle =
    subtitleIndex === "off"
      ? undefined
      : streams.find((s) => s.Type === MediaStreamType.Subtitle && s.Index === subtitleIndex);
  if (subtitle) {
    // Burn-in is the one delivery method worth calling out — it's what
    // forces a full video transcode.
    push("Subtitles", summary([codecLabel(subtitle.Codec), subtitle.DeliveryMethod === SubtitleDeliveryMethod.Encode ? "burned in" : undefined]));
  }

  push("Bitrate", bitrateLabel(mediaSource.Bitrate));

  if (transcodeParams) {
    push(
      "Output",
      summary([
        codecLabel(transcodeParams.get("VideoCodec")?.split(",")[0]),
        codecLabel(transcodeParams.get("AudioCodec")?.split(",")[0]),
        bitrateLabel(Number(transcodeParams.get("VideoBitrate")) || undefined),
      ]),
    );
  }

  if (hwdecCurrent != null) {
    push("Decoder", hwdecCurrent === "no" || hwdecCurrent === "" ? "Software" : `Hardware (${hwdecCurrent})`);
  }

  return {
    playMethodLabel: PLAY_METHOD_LABELS[playMethod],
    isTranscoding: playMethod === PlayMethod.Transcode,
    rows,
  };
}
