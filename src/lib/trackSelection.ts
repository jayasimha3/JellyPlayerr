// Audio/subtitle track selection, modeled directly on jellyfin-mpv-shim's
// approach (jellyfin_mpv_shim/media.py Video.map_streams(), v2.10.0) rather
// than querying mpv's own track-list at runtime: reading that property as a
// whole structured ("node") value reproducibly crashed the app natively on
// this plugin, and — more importantly — it's unnecessary. Jellyfin's own
// MediaStreams array (already in hand from PlaybackInfo, before mpv even
// opens the file) is the authoritative track list; mpv is only ever told
// *which* track to play (aid/sid), never asked to report back what it has.
import type { MediaSourceInfo } from "@jellyfin/sdk/lib/generated-client/models/media-source-info";
import type { MediaStream } from "@jellyfin/sdk/lib/generated-client/models/media-stream";
import { MediaStreamType } from "@jellyfin/sdk/lib/generated-client/models/media-stream-type";
import { SubtitleDeliveryMethod } from "@jellyfin/sdk/lib/generated-client/models/subtitle-delivery-method";

export interface AudioTrackOption {
  /** Jellyfin's own MediaStream.Index — stable across direct play and transcode. */
  index: number;
  label: string;
  isDefault: boolean;
}

export interface SubtitleTrackOption {
  index: number;
  label: string;
  isDefault: boolean;
  deliveryMethod: SubtitleDeliveryMethod;
  /** Only set for External delivery — the URL to mpv's sub-add. */
  deliveryUrl?: string;
}

export interface TrackMap {
  audioOptions: AudioTrackOption[];
  subtitleOptions: SubtitleTrackOption[];
  /** Jellyfin Index -> mpv's own local track number, for Embed audio/subs only. */
  audioLocalIndex: Map<number, number>;
  subtitleLocalIndex: Map<number, number>;
  /** Jellyfin Indexes of subtitles the server would burn into a transcode
   *  (Encode delivery) — selecting one of these requires a fresh stream
   *  from the server, not an in-place mpv property change. */
  encodedSubtitleIndexes: Set<number>;
}

/**
 * Builds the full track map for a resolved media source. mpv (via ffmpeg)
 * assigns tracks of each type a 1-based sequential local index in the order
 * they appear in the stream it actually demuxes — which only includes
 * Embed-delivery streams; External (sidecar) and Encode (burned-in,
 * server-only) streams never reach mpv as a track at all, so they're
 * excluded from the local-index count, matching map_streams()'s
 * `if not stream.get("IsExternal"): index += 1` logic.
 */
export function buildTrackMap(mediaSource: MediaSourceInfo): TrackMap {
  const audioOptions: AudioTrackOption[] = [];
  const subtitleOptions: SubtitleTrackOption[] = [];
  const audioLocalIndex = new Map<number, number>();
  const subtitleLocalIndex = new Map<number, number>();
  const encodedSubtitleIndexes = new Set<number>();

  let nextAudioLocal = 1;
  let nextSubtitleLocal = 1;

  for (const stream of mediaSource.MediaStreams ?? []) {
    if (stream.Index == null) continue;

    if (stream.Type === MediaStreamType.Audio) {
      audioOptions.push({
        index: stream.Index,
        label: describeAudioTrack(stream),
        isDefault: Boolean(stream.IsDefault),
      });
      if (!stream.IsExternal) {
        audioLocalIndex.set(stream.Index, nextAudioLocal++);
      }
      continue;
    }

    if (stream.Type === MediaStreamType.Subtitle) {
      const deliveryMethod = stream.DeliveryMethod ?? SubtitleDeliveryMethod.Embed;
      subtitleOptions.push({
        index: stream.Index,
        label: describeSubtitleTrack(stream),
        isDefault: Boolean(stream.IsDefault),
        deliveryMethod,
        deliveryUrl: deliveryMethod === SubtitleDeliveryMethod.External ? stream.DeliveryUrl ?? undefined : undefined,
      });
      if (deliveryMethod === SubtitleDeliveryMethod.Embed) {
        subtitleLocalIndex.set(stream.Index, nextSubtitleLocal++);
      } else if (deliveryMethod === SubtitleDeliveryMethod.Encode) {
        encodedSubtitleIndexes.add(stream.Index);
      }
      // External subtitles aren't counted into the local sequence — mpv
      // only learns of them via an explicit sub-add, not by demuxing.
      continue;
    }
  }

  return { audioOptions, subtitleOptions, audioLocalIndex, subtitleLocalIndex, encodedSubtitleIndexes };
}

function describeAudioTrack(stream: MediaStream): string {
  const parts = [stream.DisplayTitle || stream.Title || stream.Language || "Audio"];
  if (stream.Codec) parts.push(stream.Codec.toUpperCase());
  if (stream.ChannelLayout) parts.push(stream.ChannelLayout);
  return parts.join(" · ");
}

function describeSubtitleTrack(stream: MediaStream): string {
  return stream.DisplayTitle || stream.Title || stream.Language || `Subtitle ${stream.Index}`;
}

function firstMatchingLanguage(
  streams: MediaStream[],
  type: MediaStreamType,
  preferredLanguages: Array<string | null | undefined>,
): number | null {
  for (const lang of preferredLanguages) {
    if (!lang) continue;
    const match = streams.find((s) => s.Type === type && s.Language === lang);
    if (match?.Index != null) return match.Index;
  }
  return null;
}

/**
 * Picks which audio track to start playback with, in priority order: an
 * explicit pending selection (e.g. resuming a reload after a user pick),
 * then the server's own default track, then the caller's preferred
 * languages in the order given — e.g. [this app's local override, the
 * Jellyfin account's AudioLanguagePreference] — then just the first option.
 * Jellyfin itself doesn't apply AudioLanguagePreference to MediaSource's
 * DefaultAudioStreamIndex server-side; every client (including this one)
 * is expected to apply it itself, which is what this function is for.
 */
export function pickDefaultAudioIndex(
  trackMap: TrackMap,
  pendingIndex: number | undefined,
  serverDefaultIndex: number | null | undefined,
  preferredLanguages: Array<string | null | undefined>,
  streams: MediaStream[],
): number | null {
  if (pendingIndex != null) return pendingIndex;
  if (serverDefaultIndex != null) return serverDefaultIndex;
  const match = firstMatchingLanguage(streams, MediaStreamType.Audio, preferredLanguages);
  if (match != null) return match;
  return trackMap.audioOptions[0]?.index ?? null;
}

/**
 * Same idea for subtitles, but with an extra "default off" escape hatch and
 * no server-default fallback before the language match — Jellyfin's
 * DefaultSubtitleStreamIndex is frequently unset even when a server default
 * audio track is, and forcing subtitles on nobody asked for is more
 * intrusive than forcing an audio track.
 */
export function pickDefaultSubtitleIndex(
  pendingIndex: number | undefined,
  serverDefaultIndex: number | null | undefined,
  preferredLanguages: Array<string | null | undefined>,
  subtitlesDefaultOff: boolean,
  streams: MediaStream[],
): number | "off" {
  if (pendingIndex != null) return pendingIndex;
  if (subtitlesDefaultOff) return "off";
  if (serverDefaultIndex != null) return serverDefaultIndex;
  const match = firstMatchingLanguage(streams, MediaStreamType.Subtitle, preferredLanguages);
  if (match != null) return match;
  return "off";
}

/**
 * Whether switching to this audio index requires a fresh PlaybackInfo/reload
 * rather than an in-place mpv "aid" set — true whenever the current stream
 * is itself a server-side transcode (the server would need to re-encode
 * with a different audio stream selected), matching set_streams()'s
 * `if self.is_transcode: need_restart = True` for audio.
 */
export function audioSwitchNeedsReload(isTranscode: boolean): boolean {
  return isTranscode;
}

/**
 * Whether switching to this subtitle index requires a fresh PlaybackInfo/
 * reload — true only for Encode (burned-in) delivery, since mpv has no
 * subtitle track to toggle for those; everything else (Embed via "sid",
 * External via sub-add, or turning subtitles off) is in-place.
 */
export function subtitleSwitchNeedsReload(index: number | "off", trackMap: TrackMap): boolean {
  return index !== "off" && trackMap.encodedSubtitleIndexes.has(index);
}
