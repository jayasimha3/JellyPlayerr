// Jellyfin DeviceProfile tuned for libmpv (via tauri-plugin-libmpv), used in
// the PlaybackInfo request so the server knows what we can actually direct
// play. Without this, Jellyfin falls back to its built-in generic/browser-
// oriented default profile, which is deliberately conservative and will
// transcode (at a modest default bitrate/stereo downmix) far more often
// than necessary — observed as noticeably worse audio quality on sources
// mpv could have played untouched. libmpv/ffmpeg supports nearly every
// container/codec combination in real-world use, so this profile is
// intentionally broad on the direct-play side and only falls back to a
// single conservative HLS transcoding profile for genuinely incompatible
// sources.
import type { DeviceProfile } from "@jellyfin/sdk/lib/generated-client/models/device-profile";
import type { DirectPlayProfile } from "@jellyfin/sdk/lib/generated-client/models/direct-play-profile";
import type { SubtitleProfile } from "@jellyfin/sdk/lib/generated-client/models/subtitle-profile";
import { DlnaProfileType } from "@jellyfin/sdk/lib/generated-client/models/dlna-profile-type";
import { MediaStreamProtocol } from "@jellyfin/sdk/lib/generated-client/models/media-stream-protocol";
import { EncodingContext } from "@jellyfin/sdk/lib/generated-client/models/encoding-context";
import { SubtitleDeliveryMethod } from "@jellyfin/sdk/lib/generated-client/models/subtitle-delivery-method";

const DIRECT_PLAY_CONTAINERS = [
  "mp4",
  "m4v",
  "mkv",
  "webm",
  "mov",
  "avi",
  "ts",
  "m2ts",
  "wmv",
  "asf",
  "flv",
  "ogg",
  "ogv",
  "3gp",
];

const VIDEO_CODECS = [
  "h264",
  "hevc",
  "vp8",
  "vp9",
  "av1",
  "mpeg2video",
  "mpeg4",
  "vc1",
  "msmpeg4v2",
  "msmpeg4v3",
].join(",");

const AUDIO_CODECS = [
  "aac",
  "ac3",
  "eac3",
  "dts",
  "truehd",
  "flac",
  "alac",
  "mp3",
  "mp2",
  "opus",
  "vorbis",
  "pcm_s16le",
  "pcm_s24le",
].join(",");

// Subtitle formats mpv/libass render natively — both text-based (via
// libass) and bitmap-based (decoded directly by mpv's demuxer/decoder, no
// rendering library needed). An empty SubtitleProfiles list — the previous
// state here — tells Jellyfin the client can't display ANY subtitle
// format, which forces it to transcode the whole stream (video+audio
// included) just to burn in subtitles it otherwise wouldn't have touched;
// observed in practice as an unwanted full transcode reported by the
// server as "The subtitle codec is not supported" even though video/audio
// alone would have direct-played fine.
const EMBEDDED_SUBTITLE_FORMATS = [
  "srt",
  "subrip",
  "ass",
  "ssa",
  "vtt",
  "webvtt",
  "pgssub",
  "dvdsub",
  "dvbsub",
  "ttml",
];

function buildSubtitleProfiles(): SubtitleProfile[] {
  const profiles: SubtitleProfile[] = EMBEDDED_SUBTITLE_FORMATS.map((format) => ({
    Format: format,
    Method: SubtitleDeliveryMethod.Embed,
  }));
  // Also accept the same formats delivered as a separate sidecar file/URL
  // (e.g. external .srt alongside the video) — mpv's sub-add handles this
  // identically to an embedded track once added.
  for (const format of EMBEDDED_SUBTITLE_FORMATS) {
    profiles.push({ Format: format, Method: SubtitleDeliveryMethod.External });
  }
  return profiles;
}

/**
 * Builds the DeviceProfile sent as part of a PlaybackInfo request. Declaring
 * one DirectPlayProfile per container (rather than a single profile with no
 * container restriction) matches how Jellyfin's own built-in profiles are
 * structured and avoids container/codec mismatches being silently ignored.
 */
export function buildMpvDeviceProfile(): DeviceProfile {
  const directPlayProfiles: DirectPlayProfile[] = DIRECT_PLAY_CONTAINERS.map((container) => ({
    Container: container,
    Type: DlnaProfileType.Video,
    VideoCodec: VIDEO_CODECS,
    AudioCodec: AUDIO_CODECS,
  }));

  // Audio-only direct play (music library playback, if/when added).
  directPlayProfiles.push({
    Container: "mp3,flac,aac,m4a,ogg,wma,wav,alac,ape,opus",
    Type: DlnaProfileType.Audio,
    AudioCodec: "aac,mp3,flac,alac,opus,vorbis,wma,ape,pcm_s16le,pcm_s24le",
  });

  return {
    Name: "JellyPlayerr (libmpv)",
    MaxStreamingBitrate: 120_000_000,
    MaxStaticBitrate: 120_000_000,
    MusicStreamingTranscodingBitrate: 320_000,
    DirectPlayProfiles: directPlayProfiles,
    TranscodingProfiles: [
      {
        Container: "ts",
        Type: DlnaProfileType.Video,
        VideoCodec: "h264",
        AudioCodec: "aac,ac3",
        Protocol: MediaStreamProtocol.Hls,
        Context: EncodingContext.Streaming,
        MinSegments: 1,
        BreakOnNonKeyFrames: true,
      },
      {
        Container: "mp3",
        Type: DlnaProfileType.Audio,
        AudioCodec: "mp3",
        Protocol: MediaStreamProtocol.Http,
        Context: EncodingContext.Streaming,
      },
    ],
    // No container/codec profiles beyond the direct-play list above — those
    // only exist to express *conditions* (e.g. max bitrate per profile)
    // that would additionally restrict direct play; omitting them keeps
    // this profile's behavior equivalent to "direct play unless the codec
    // isn't in the list above at all."
    ContainerProfiles: [],
    CodecProfiles: [],
    SubtitleProfiles: buildSubtitleProfiles(),
  };
}
