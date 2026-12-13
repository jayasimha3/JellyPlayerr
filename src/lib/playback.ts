// Jellyfin playback: resolving a MediaSource to play (direct play vs.
// transcode), building the actual stream URL mpv will open, and reporting
// playback start/progress/stop back to the server so resume points and
// "Continue Watching" stay accurate across clients.
import type { Api } from "@jellyfin/sdk";
import { getMediaInfoApi } from "@jellyfin/sdk/lib/utils/api/media-info-api";
import { getSessionApi } from "@jellyfin/sdk/lib/utils/api/session-api";
import type { MediaSourceInfo } from "@jellyfin/sdk/lib/generated-client/models/media-source-info";
import { PlayMethod } from "@jellyfin/sdk/lib/generated-client/models/play-method";
import { buildMpvDeviceProfile } from "./deviceProfile";

export interface ResolvedPlayback {
  /** Absolute URL mpv should open directly. */
  streamUrl: string;
  mediaSource: MediaSourceInfo;
  playSessionId: string;
  playMethod: PlayMethod;
}

/**
 * Asks the server how this item can be played (direct play, direct stream,
 * or transcode) and returns the first usable media source plus a ready-to-play
 * URL. Sends an explicit DeviceProfile describing libmpv's real (broad)
 * codec/container support — without one, Jellyfin falls back to its
 * built-in generic/browser-oriented default profile, which transcodes much
 * more aggressively (and at a conservative default audio bitrate/downmix)
 * than mpv actually requires. See deviceProfile.ts.
 */
export async function resolvePlayback(
  api: Api,
  userId: string,
  itemId: string,
  options: {
    startTimeTicks?: number;
    audioStreamIndex?: number;
    subtitleStreamIndex?: number;
    /**
     * Caps the server's direct-play/transcode decision to this bitrate
     * (bits/sec) — same mechanism as Jellyfin Web's quality selector.
     * Omitted (or left at the device profile's effectively-unlimited
     * default) lets the server direct-play whenever the source allows it.
     */
    maxStreamingBitrate?: number;
  } = {},
): Promise<ResolvedPlayback> {
  const res = await getMediaInfoApi(api).getPostedPlaybackInfo({
    itemId,
    userId,
    startTimeTicks: options.startTimeTicks,
    audioStreamIndex: options.audioStreamIndex,
    subtitleStreamIndex: options.subtitleStreamIndex,
    maxStreamingBitrate: options.maxStreamingBitrate,
    enableDirectPlay: true,
    enableDirectStream: true,
    enableTranscoding: true,
    allowVideoStreamCopy: true,
    allowAudioStreamCopy: true,
    playbackInfoDto: {
      UserId: userId,
      DeviceProfile: buildMpvDeviceProfile(),
    },
  });

  const playSessionId = res.data.PlaySessionId ?? crypto.randomUUID();
  const mediaSource = res.data.MediaSources?.[0];
  if (!mediaSource) {
    throw new Error("The server didn't return a playable media source for this item.");
  }

  const streamUrl = buildStreamUrl(api, itemId, mediaSource, playSessionId);
  const playMethod = mediaSource.SupportsDirectPlay
    ? PlayMethod.DirectPlay
    : mediaSource.SupportsDirectStream
      ? PlayMethod.DirectStream
      : PlayMethod.Transcode;

  return { streamUrl, mediaSource, playSessionId, playMethod };
}

/**
 * Resolves a subtitle MediaStream's DeliveryUrl (External delivery only)
 * into an absolute, authenticated URL mpv's sub-add can actually fetch.
 * Jellyfin returns DeliveryUrl as a server-relative path with no auth —
 * every other media URL this app builds (video stream, images) attaches
 * api_key itself; this one needs the same treatment, since mpv's HTTP
 * demuxer has no browser session/cookies to fall back on and otherwise
 * fails the request outright (no base to resolve a relative path against).
 */
export function buildExternalSubtitleUrl(api: Api, deliveryUrl: string): string {
  const absolute = api.getUri(deliveryUrl);
  const url = new URL(absolute);
  if (!url.searchParams.has("api_key")) {
    url.searchParams.set("api_key", api.accessToken);
  }
  return url.toString();
}

/** Builds the absolute URL to actually stream from, given a resolved media source. */
function buildStreamUrl(
  api: Api,
  itemId: string,
  mediaSource: MediaSourceInfo,
  playSessionId: string,
): string {
  // Transcode/direct-stream sources carry their own relative playback URL
  // (typically an .m3u8 HLS playlist) — just resolve it against the server.
  if (mediaSource.TranscodingUrl) {
    return api.getUri(mediaSource.TranscodingUrl);
  }

  // Direct play: static file stream, same container as the source.
  const params = new URLSearchParams({
    Static: "true",
    MediaSourceId: mediaSource.Id ?? itemId,
    PlaySessionId: playSessionId,
    api_key: api.accessToken,
  });
  if (mediaSource.Container) {
    params.set("Container", mediaSource.Container);
  }
  return `${api.basePath}/Videos/${itemId}/stream?${params.toString()}`;
}

/** Call once when playback actually begins (after mpv reports it has a frame/started). */
export async function reportPlaybackStart(
  api: Api,
  itemId: string,
  mediaSourceId: string | null | undefined,
  playSessionId: string,
  playMethod: PlayMethod,
  canSeek: boolean,
): Promise<void> {
  await getSessionApi(api).reportPlaybackStart({
    playbackStartInfo: {
      ItemId: itemId,
      MediaSourceId: mediaSourceId,
      PlaySessionId: playSessionId,
      PlayMethod: playMethod,
      CanSeek: canSeek,
    },
  });
}

/** Call periodically (e.g. every 10s) and on pause/seek while playback is active. */
export async function reportPlaybackProgress(
  api: Api,
  itemId: string,
  mediaSourceId: string | null | undefined,
  playSessionId: string,
  playMethod: PlayMethod,
  positionTicks: number,
  isPaused: boolean,
): Promise<void> {
  await getSessionApi(api).reportPlaybackProgress({
    playbackProgressInfo: {
      ItemId: itemId,
      MediaSourceId: mediaSourceId,
      PlaySessionId: playSessionId,
      PlayMethod: playMethod,
      PositionTicks: positionTicks,
      IsPaused: isPaused,
    },
  });
}

/** Call once when the player closes/unloads the item, so the resume point is final. */
export async function reportPlaybackStopped(
  api: Api,
  itemId: string,
  mediaSourceId: string | null | undefined,
  playSessionId: string,
  positionTicks: number,
): Promise<void> {
  await getSessionApi(api).reportPlaybackStopped({
    playbackStopInfo: {
      ItemId: itemId,
      MediaSourceId: mediaSourceId,
      PlaySessionId: playSessionId,
      PositionTicks: positionTicks,
    },
  });
}

/** Ticks-per-second conversion — Jellyfin positions are in 100-nanosecond ticks. */
export const TICKS_PER_SECOND = 10_000_000;

export function secondsToTicks(seconds: number): number {
  return Math.round(seconds * TICKS_PER_SECOND);
}

export function ticksToSeconds(ticks: number): number {
  return ticks / TICKS_PER_SECOND;
}

export { PlayMethod };
export type { MediaSourceInfo };

export interface QualityOption {
  label: string;
  /** undefined = Auto (no cap — let the server direct-play whenever it can). */
  maxStreamingBitrate: number | undefined;
}

/** Mirrors Jellyfin Web's own quality presets (bitrates in bits/sec). */
export const QUALITY_OPTIONS: QualityOption[] = [
  { label: "Auto", maxStreamingBitrate: undefined },
  { label: "4K · 120 Mbps", maxStreamingBitrate: 120_000_000 },
  { label: "1080p · 20 Mbps", maxStreamingBitrate: 20_000_000 },
  { label: "1080p · 10 Mbps", maxStreamingBitrate: 10_000_000 },
  { label: "720p · 8 Mbps", maxStreamingBitrate: 8_000_000 },
  { label: "720p · 4 Mbps", maxStreamingBitrate: 4_000_000 },
  { label: "480p · 3 Mbps", maxStreamingBitrate: 3_000_000 },
  { label: "480p · 1.5 Mbps", maxStreamingBitrate: 1_500_000 },
];

export const PLAYBACK_SPEED_OPTIONS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2] as const;
