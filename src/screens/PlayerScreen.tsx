import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  init,
  destroy,
  command,
  setProperty,
  getProperty,
  observeProperties,
  listenEvents,
  setVideoMarginRatio,
  type MpvConfig,
  type MpvObservableProperty,
} from "tauri-plugin-libmpv-api";
import { useAuth } from "../lib/AuthContext";
import { getItemDetail } from "../lib/library";
import {
  resolvePlayback,
  reportPlaybackStart,
  reportPlaybackProgress,
  reportPlaybackStopped,
  secondsToTicks,
  ticksToSeconds,
  buildExternalSubtitleUrl,
  QUALITY_OPTIONS,
  PLAYBACK_SPEED_OPTIONS,
  type MediaSourceInfo,
  PlayMethod,
} from "../lib/playback";
import {
  buildTrackMap,
  audioSwitchNeedsReload,
  subtitleSwitchNeedsReload,
  pickDefaultAudioIndex,
  pickDefaultSubtitleIndex,
  type TrackMap,
} from "../lib/trackSelection";
import { getSettings, DEFAULT_SETTINGS, buildSubtitleMpvOptions, type AppSettings } from "../lib/settingsStore";
import { getUserConfiguration, SubtitlePlaybackMode, type UserConfiguration } from "../lib/jellyfinUserPrefs";
import {
  getIntroOutroSegments,
  findActiveSegment,
  skipLabelFor,
  type MediaSegmentDto,
} from "../lib/mediaSegments";
import { buildStreamInfo } from "../lib/streamInfo";
import { setPlaybackProgress, clearPlaybackProgress } from "../lib/taskbar";
import { SubtitleDeliveryMethod } from "@jellyfin/sdk/lib/generated-client/models/subtitle-delivery-method";
import type { BaseItemDto } from "@jellyfin/sdk/lib/generated-client/models";
import { BaseItemKind } from "@jellyfin/sdk/lib/generated-client/models/base-item-kind";
import "./PlayerScreen.css";

const OBSERVED = [
  ["pause", "flag"],
  ["time-pos", "double", "none"],
  ["duration", "double", "none"],
  ["eof-reached", "flag", "none"],
  ["volume", "double"],
  ["mute", "flag"],
] as const satisfies MpvObservableProperty[];

const PROGRESS_REPORT_INTERVAL_MS = 10_000;

// A single click on the video toggles pause, a double-click toggles
// fullscreen — the click waits this long to see whether it's the first
// half of a double-click before pausing, so a double-click doesn't also
// pause+unpause playback underneath.
const CLICK_TO_PAUSE_DELAY_MS = 220;

/**
 * Ordered teardown: stop mpv, then leave fullscreen. Sequential on purpose
 * — an earlier version raced setFullscreen(false) against destroy() (both
 * touch the main window, which mpv renders into) and reproducibly crashed
 * the app natively.
 */
async function teardownPlayer(exitFullscreen: boolean) {
  await destroy().catch(() => {});
  if (exitFullscreen) {
    await getCurrentWindow().setFullscreen(false).catch(() => {});
  }
}

/**
 * Resolves once mpv's own "file-loaded" event fires for the file just
 * queued with loadfile (i.e. mpv has actually demuxed it and knows its
 * track list) — or on "end-file" with an error, or after a generous
 * timeout, whichever comes first, so a stream type/situation that never
 * fires either event can't hang playback forever. loadfile's own promise
 * only covers the IPC call being accepted, not mpv finishing the open, so
 * callers that need the track list to exist (sid/aid) must wait on this
 * first — see its call site for the "error accessing property" failure
 * this exists to avoid.
 */
async function waitForFileLoaded(timeoutMs = 8000): Promise<void> {
  return new Promise((resolve) => {
    let unlisten: (() => void) | undefined;
    const timer = setTimeout(() => {
      unlisten?.();
      resolve();
    }, timeoutMs);
    listenEvents((event) => {
      if (event.event === "file-loaded" || (event.event === "end-file" && event.reason === "error")) {
        clearTimeout(timer);
        unlisten?.();
        resolve();
      }
    }).then((fn) => {
      unlisten = fn;
    });
  });
}

/**
 * Playback screen: embeds mpv and drives it from a resolved Jellyfin
 * PlaybackInfo. No AppShell chrome — the stage fills the window below the
 * custom titlebar (and the whole window in fullscreen, where the titlebar
 * hides).
 *
 * How the video gets on screen: tauri-plugin-libmpv embeds mpv as a native
 * child of the main window, beneath the webview, and the page goes
 * transparent so the video shows through behind the controls. The main
 * window itself is opaque black (tauri.conf.json: `transparent: false`,
 * with only the webview's background transparent), so whenever mpv hasn't
 * drawn anything yet, or has just been torn down, what shows is black,
 * never the desktop. That's why there's no frame-readiness timing here —
 * the old desktop flash came from the window itself being transparent,
 * which no amount of JS timing could fully cover.
 *
 * Audio/subtitle track selection is modeled on jellyfin-mpv-shim rather than
 * on querying mpv's own track-list at runtime: the track menu is built
 * entirely from Jellyfin's MediaStreams (already in hand from PlaybackInfo),
 * and mpv is only ever told which track to play (aid/sid) — see
 * lib/trackSelection.ts for why, including a native crash that reading
 * mpv's track-list as a whole structured value reproducibly caused here.
 */
export default function PlayerScreen() {
  const { itemId } = useParams<{ itemId: string }>();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { session } = useAuth();

  const [item, setItem] = useState<BaseItemDto | null>(null);
  const [mediaSource, setMediaSource] = useState<MediaSourceInfo | null>(null);
  const [trackMap, setTrackMap] = useState<TrackMap | null>(null);
  const [playSessionId, setPlaySessionId] = useState<string | null>(null);
  const [playMethod, setPlayMethod] = useState<PlayMethod>(PlayMethod.DirectPlay);
  const [selectedAudioIndex, setSelectedAudioIndex] = useState<number | null>(null);
  const [selectedSubtitleIndex, setSelectedSubtitleIndex] = useState<number | "off">("off");
  const [status, setStatus] = useState<"loading" | "playing" | "error">("loading");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [paused, setPaused] = useState(true);
  const [timePos, setTimePos] = useState(0);
  const [duration, setDuration] = useState(0);
  const [controlsVisible, setControlsVisible] = useState(true);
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
  const [volume, setVolume] = useState(100);
  const [muted, setMuted] = useState(false);
  const [activeMenu, setActiveMenu] = useState<"audio" | "subtitles" | "info" | null>(null);
  const [playbackSpeed, setPlaybackSpeed] = useState(1);
  // Mirrors playbackSpeed for the init effect, which sets it as an mpv
  // initialOption (so it survives a quality/track reload) without wanting
  // the effect to re-run on every speed change the way a dependency would.
  const playbackSpeedRef = useRef(1);
  // Index into QUALITY_OPTIONS — persists across a quality-triggered reload
  // via pendingStreamSelectionRef.maxStreamingBitrate.
  const [qualityIndex, setQualityIndex] = useState(0);
  // mpv's hwdec-current, read each time the playback info panel opens —
  // mpv can fall back from hardware to software decoding mid-file, so a
  // value read once at load could go stale.
  const [hwdecCurrent, setHwdecCurrent] = useState<string | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  // Intro/Outro segments for the current item (Jellyfin's built-in Media
  // Segments feature — see lib/mediaSegments.ts), and whichever one
  // currently contains timePos, if any. Empty/null whenever the feature is
  // off or the server has no segment provider installed.
  const [segments, setSegments] = useState<MediaSegmentDto[]>([]);
  const [activeSegment, setActiveSegment] = useState<MediaSegmentDto | null>(null);
  // User-dismissed this specific segment (by Id) for the current item —
  // e.g. clicked the skip button already, or closed it — so it doesn't pop
  // back up for the remainder of that same segment's range after a seek
  // lands back inside it.
  const dismissedSegmentIdRef = useRef<string | null>(null);
  // Last segment Id (or null) already logged by the time-pos observer, so
  // console logging only fires on an actual enter/leave transition instead
  // of every tick (several times a second).
  const lastLoggedSegmentIdRef = useRef<string | null | undefined>(undefined);
  // True the instant handleClose starts (set synchronously, before any
  // await) — turns the page opaque again on the way out.
  const [closing, setClosing] = useState(false);
  // True once mpv reports video actually flowing for the current load —
  // only drives the "Loading…" message now, not any transparency.
  const [videoStarted, setVideoStarted] = useState(false);
  // Mirrors isFullscreen for the unmount cleanup, which can't read state.
  const isFullscreenRef = useRef(false);
  // Serializes fullscreen toggles so a held/rapid F key or a double-click
  // landing mid-transition can't queue overlapping window resizes.
  const fullscreenBusyRef = useRef(false);
  // Set once handleClose has run the teardown, so the unmount cleanup
  // doesn't repeat it.
  const tornDownRef = useRef(false);

  // Shows a minimal volume/mute indicator in the top-right corner, briefly,
  // independent of the main controls' visibility — so the volume and mute
  // keyboard shortcuts give feedback even while the cursor's been idle and
  // the regular transport bar has faded out. Null hides it.
  const [volumeIndicator, setVolumeIndicator] = useState<{ volume: number; muted: boolean } | null>(null);

  const videoRectRef = useRef<HTMLDivElement>(null);
  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const volumeIndicatorTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const clickTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const startReportedRef = useRef(false);
  // Latest position, read by the progress-report interval and the unmount
  // cleanup without retriggering their effects on every tick. Also used to
  // resume at the same spot across an in-place-impossible track switch reload.
  const latestPositionRef = useRef(0);
  // Mirrors `duration` state for the time-pos mpv observer below, whose
  // callback is registered once per item load (see that effect's
  // deliberately-narrow dependency array) and so closes over `duration` at
  // its stale initial value (0) for the observer's whole lifetime — reading
  // this ref instead gets the current value on every tick, the same fix
  // `latestPositionRef` applies to position.
  const durationRef = useRef(0);
  // Throttles native taskbar progress-bar updates (set_playback_progress) to
  // roughly once a second — time-pos fires far more often than the taskbar
  // strip needs to visibly move.
  const lastTaskbarProgressUpdateRef = useRef(0);
  // Bumped to force the init effect to re-run for a reload (new audio/
  // subtitle selection that needs a fresh PlaybackInfo), as opposed to a
  // plain re-render — itemId alone doesn't change on a track switch.
  const [reloadToken, setReloadToken] = useState(0);
  const pendingStreamSelectionRef = useRef<{
    audioStreamIndex?: number;
    subtitleStreamIndex?: number;
    maxStreamingBitrate?: number;
  }>({});
  // Loaded once up front (not per-item) — see the init effect, which awaits
  // this before resolving track defaults so a slow settings read can't race
  // the very first load.
  const settingsRef = useRef<AppSettings>(DEFAULT_SETTINGS);
  // Same idea, for the Jellyfin account's own server-side preferences
  // (UserConfiguration) — consulted as the fallback after this app's own
  // local language override, see pickDefaultAudioIndex/pickDefaultSubtitleIndex.
  const userConfigRef = useRef<UserConfiguration>({});

  const startTimeTicks = item?.UserData?.PlaybackPositionTicks ?? 0;

  // Resolve the item + playback info, then init mpv and load the stream.
  // Re-runs on reloadToken bumps (a track switch that can't be done in-place).
  useEffect(() => {
    if (!session || !itemId) return;
    let cancelled = false;

    (async () => {
      try {
        setStatus("loading");
        setVideoStarted(false);
        // Only fetched once per mount, not re-fetched on a track-switch
        // reload — the ref already holds the last-read value by then.
        if (reloadToken === 0) {
          settingsRef.current = await getSettings().catch(() => DEFAULT_SETTINGS);
          userConfigRef.current = await getUserConfiguration(session.api, session.userId).catch(() => ({}));
        }
        const detail = await getItemDetail(session.api, session.userId, itemId);
        if (cancelled) return;
        setItem(detail);

        // Not re-fetched on a track-switch reload (reloadToken > 0) — same
        // item, same segments. Gated on the setting so it's skipped
        // entirely when the feature is off.
        if (reloadToken === 0) {
          dismissedSegmentIdRef.current = null;
          setActiveSegment(null);
          if (settingsRef.current.skip_intro_outro) {
            setSegments(await getIntroOutroSegments(session.api, itemId));
          } else {
            console.log("[mediaSegments] skip_intro_outro setting is off — not fetching segments");
            setSegments([]);
          }
        }

        const pending = pendingStreamSelectionRef.current;
        const resumeTicks =
          reloadToken > 0 ? secondsToTicks(latestPositionRef.current) : detail.UserData?.PlaybackPositionTicks;

        const resolved = await resolvePlayback(session.api, session.userId, itemId, {
          startTimeTicks: resumeTicks,
          audioStreamIndex: pending.audioStreamIndex,
          subtitleStreamIndex: pending.subtitleStreamIndex,
          maxStreamingBitrate: pending.maxStreamingBitrate,
        });
        if (cancelled) return;
        setMediaSource(resolved.mediaSource);
        const map = buildTrackMap(resolved.mediaSource);
        setTrackMap(map);
        setPlaySessionId(resolved.playSessionId);
        setPlayMethod(resolved.playMethod);
        const streams = resolved.mediaSource.MediaStreams ?? [];
        const settings = settingsRef.current;
        const userConfig = userConfigRef.current;
        // This app's own local override takes priority over the Jellyfin
        // account's own AudioLanguagePreference/SubtitleLanguagePreference
        // when both are set — the account-level one is the fallback shared
        // across every Jellyfin client, the local one is an explicit
        // per-app override of it.
        const audioIndex = pickDefaultAudioIndex(
          map,
          pending.audioStreamIndex,
          resolved.mediaSource.DefaultAudioStreamIndex,
          [settings.preferred_audio_language, userConfig.AudioLanguagePreference],
          streams,
        );
        const subtitlesOff = settings.subtitles_default_off || userConfig.SubtitleMode === SubtitlePlaybackMode.None;
        const subtitleIndex = pickDefaultSubtitleIndex(
          pending.subtitleStreamIndex,
          resolved.mediaSource.DefaultSubtitleStreamIndex,
          [settings.preferred_subtitle_language, userConfig.SubtitleLanguagePreference],
          subtitlesOff,
          streams,
        );
        setSelectedAudioIndex(audioIndex);
        setSelectedSubtitleIndex(subtitleIndex);
        startReportedRef.current = false;

        // A track-switch reload re-runs this with the previous instance
        // still alive, and the plugin's init() silently no-ops while one
        // exists — so tear it down first. A no-op on a fresh mount. Safe to
        // do unconditionally: with the window opaque, a torn-down mpv just
        // leaves black showing.
        await destroy().catch(() => {});
        const config: MpvConfig = {
          initialOptions: {
            vo: "gpu-next",
            hwdec: "auto-safe",
            "keep-open": "yes",
            "force-window": "yes",
            speed: playbackSpeedRef.current,
            "audio-normalize-downmix": settings.normalize_downmix,
            ...buildSubtitleMpvOptions(settings.subtitle_appearance),
          },
          observedProperties: OBSERVED,
        };
        await init(config);
        if (cancelled) {
          await destroy().catch(() => {});
          return;
        }
        await command("loadfile", [resolved.streamUrl]);

        // loadfile only enqueues the open — mpv demuxes the file and builds
        // its track list asynchronously after that, surfaced via the
        // "file-loaded" event. Wait for it (with a generous timeout as a
        // backstop, in case this mpv build/situation never fires it for
        // some stream type) before touching track selection at all, since
        // the track list doesn't exist yet otherwise.
        await waitForFileLoaded();

        // mpv auto-selects a subtitle track on its own once loadfile demuxes
        // the file (its own --sid=auto heuristic, keyed off the container's
        // disposition flags / --slang) — which frequently does *not* match
        // the track Jellyfin/this app just resolved as the default above.
        // Left alone, that produces exactly the bug this block exists to
        // avoid: the UI confidently shows e.g. "English" selected while mpv
        // is actually playing a different track, or none at all. So every
        // case — off, Embed, External — is always driven explicitly here
        // rather than trusting mpv's own default to agree with it.
        // Uses the just-resolved subtitleIndex (not just `pending`) so a
        // server-default or preferred-language subtitle is actually applied
        // on the very first load too, not only after a manual pick.
        if (subtitleIndex === "off") {
          // setProperty("sid", ...) rejects with mpv's own "error accessing
          // property" regardless of value here — this plugin's set_property
          // always sends the value JSON-encoded through a native shim that
          // sid/aid specifically don't seem to accept (plain properties like
          // "volume" work fine through it). mpv's "set" input command hits a
          // different native entry point (the same one sub-add already uses
          // successfully) and is the documented equivalent of --sid=<value>,
          // so track selection goes through command("set", ...) instead.
          await command("set", ["sid", "no"]).catch((e) => console.error("[subtitles] sid=no failed", e));
        } else {
          const subtitleOption = map.subtitleOptions.find((s) => s.index === subtitleIndex);
          if (subtitleOption?.deliveryMethod === SubtitleDeliveryMethod.External && subtitleOption.deliveryUrl) {
            // External subtitles (sidecar files Jellyfin can serve by URL)
            // aren't demuxed from the stream itself — mpv only knows about
            // them once explicitly added. sub-add's default flags arg is
            // "select", so no separate sid set is needed for this branch.
            const absoluteUrl = buildExternalSubtitleUrl(session.api, subtitleOption.deliveryUrl);
            await command("sub-add", [absoluteUrl]).catch((e) =>
              console.error("[subtitles] sub-add failed", absoluteUrl, e),
            );
          } else {
            const localIndex = map.subtitleLocalIndex.get(subtitleIndex);
            if (localIndex == null) {
              console.error("[subtitles] no local mpv index for Jellyfin subtitle index", subtitleIndex, subtitleOption);
            } else {
              await command("set", ["sid", localIndex]).catch((e) =>
                console.error("[subtitles] sid set failed", localIndex, e),
              );
            }
          }
        }

        setStatus("playing");
      } catch (err) {
        if (!cancelled) {
          setStatus("error");
          setErrorMessage(err instanceof Error ? err.message : String(err));
        }
      }
    })();

    return () => {
      cancelled = true;
    };
    // Intentionally excludes most state — this effect's job is the initial
    // resolve+load, re-run only when the item changes or a track switch
    // forces a reload (reloadToken), never on routine playback state updates.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, itemId, reloadToken]);

  // Observe mpv state once initialized.
  useEffect(() => {
    if (status !== "playing") return;
    let unlisten: (() => void) | undefined;
    let unlistenEvents: (() => void) | undefined;

    (async () => {
      // observeProperties only reports *changes* — mpv's initial snapshot for
      // each observed property fires right when init() registers them, which
      // is before this listener exists, so a property that never changes
      // again after that (e.g. "pause" staying false on a stream that starts
      // playing immediately) would otherwise never reach this component.
      // Read the current values explicitly once as this listener attaches.
      const [initialPause, initialDuration, initialVolume, initialMute] = await Promise.all([
        getProperty("pause", "flag").catch(() => null),
        getProperty("duration", "double").catch(() => null),
        getProperty("volume", "double").catch(() => null),
        getProperty("mute", "flag").catch(() => null),
      ]);
      if (initialPause != null) setPaused(initialPause);
      if (initialDuration != null) {
        setDuration(initialDuration);
        durationRef.current = initialDuration;
      }
      if (initialVolume != null) setVolume(initialVolume);
      if (initialMute != null) setMuted(initialMute);

      unlisten = await observeProperties(OBSERVED, ({ name, data }) => {
        switch (name) {
          case "pause":
            setPaused(Boolean(data));
            break;
          case "time-pos": {
            const pos = data ?? 0;
            setTimePos(pos);
            latestPositionRef.current = pos;
            // Backstop for the events below, so the loading message can't
            // get stuck if neither fires for some stream type.
            setVideoStarted(true);
            // Taskbar progress strip, throttled to ~1/sec — time-pos fires
            // far more often than that.
            const now = Date.now();
            if (now - lastTaskbarProgressUpdateRef.current >= 1000 && durationRef.current > 0) {
              lastTaskbarProgressUpdateRef.current = now;
              setPlaybackProgress((pos / durationRef.current) * 100);
            }
            const segment = findActiveSegment(segments, pos);
            const isDismissed = segment != null && segment.Id === dismissedSegmentIdRef.current;
            // Once playback has moved on to a different (or no) segment,
            // the old dismissal no longer applies — e.g. the user rewinds
            // back into the same segment later and should see the button
            // again.
            if (!isDismissed) dismissedSegmentIdRef.current = null;
            const nextActiveSegment = isDismissed ? null : segment;
            // Logged only on transitions (not every tick, which would spam
            // the console several times a second) — lets you see exactly
            // when the button should appear/disappear and why, e.g. a
            // segment entered but immediately suppressed because dismissed.
            if (nextActiveSegment?.Id !== lastLoggedSegmentIdRef.current) {
              lastLoggedSegmentIdRef.current = nextActiveSegment?.Id ?? null;
              if (nextActiveSegment) {
                console.log(
                  `[mediaSegments] entered ${nextActiveSegment.Type} segment at ${pos.toFixed(1)}s — showing skip button`,
                );
              } else if (segment && isDismissed) {
                console.log(
                  `[mediaSegments] inside ${segment.Type} segment at ${pos.toFixed(1)}s but it was dismissed — button hidden`,
                );
              } else {
                console.log(`[mediaSegments] left segment range at ${pos.toFixed(1)}s — hiding skip button`);
              }
            }
            setActiveSegment(nextActiveSegment);
            if (!startReportedRef.current && session && itemId && playSessionId) {
              startReportedRef.current = true;
              reportPlaybackStart(
                session.api,
                itemId,
                mediaSource?.Id,
                playSessionId,
                playMethod,
                mediaSource?.RunTimeTicks != null,
              ).catch(() => {});
            }
            break;
          }
          case "duration":
            setDuration(data ?? 0);
            durationRef.current = data ?? 0;
            break;
          case "volume":
            setVolume(data ?? 100);
            break;
          case "mute":
            setMuted(Boolean(data));
            break;
        }
      });

      unlistenEvents = await listenEvents((event) => {
        if (event.event === "end-file" && event.reason === "error") {
          setStatus("error");
          setErrorMessage("Playback failed (mpv reported an error loading the stream).");
        }
        if (event.event === "video-reconfig" || event.event === "playback-restart") {
          setVideoStarted(true);
        }
      });
    })();

    return () => {
      unlisten?.();
      unlistenEvents?.();
    };
  }, [status, session, itemId, playSessionId, playMethod, mediaSource, segments]);

  // Seek to the resume position once mpv has actually loaded the file
  // (duration becomes known) — loadfile's own start-time isn't used here
  // since PlaybackInfo's startTimeTicks already informed transcode URLs,
  // but direct-play static streams need an explicit seek after load.
  const seekedToResumeRef = useRef(false);
  useEffect(() => {
    seekedToResumeRef.current = false;
  }, [reloadToken]);
  useEffect(() => {
    if (status !== "playing" || seekedToResumeRef.current || duration <= 0) return;
    if (startTimeTicks > 0 && playMethod === PlayMethod.DirectPlay) {
      seekedToResumeRef.current = true;
      const seconds = ticksToSeconds(startTimeTicks);
      if (seconds > 0 && seconds < duration) {
        command("seek", [seconds, "absolute"]).catch(() => {});
      }
    }
  }, [status, duration, startTimeTicks, playMethod]);

  useEffect(() => {
    if (activeMenu !== "info") return;
    let cancelled = false;
    getProperty("hwdec-current", "string")
      .then((value) => {
        if (!cancelled) setHwdecCurrent(value);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [activeMenu]);

  // Periodic progress reporting while playing.
  useEffect(() => {
    if (status !== "playing" || !session || !itemId || !playSessionId) return;
    const interval = setInterval(() => {
      reportPlaybackProgress(
        session.api,
        itemId,
        mediaSource?.Id,
        playSessionId,
        playMethod,
        secondsToTicks(latestPositionRef.current),
        paused,
      ).catch(() => {});
    }, PROGRESS_REPORT_INTERVAL_MS);
    return () => clearInterval(interval);
  }, [status, session, itemId, playSessionId, playMethod, mediaSource, paused]);

  // Taskbar progress strip is only meaningful while this screen is mounted
  // and actually playing — clear it on pause (so the taskbar doesn't keep
  // showing stale progress for a paused video) and on unmount (navigating
  // away, closing the app). The time-pos observer above re-sets it once
  // playback resumes.
  useEffect(() => {
    if (status !== "playing" || paused) {
      clearPlaybackProgress();
    }
  }, [status, paused]);

  useEffect(() => {
    return () => {
      clearPlaybackProgress();
    };
  }, []);

  // Keep mpv's visible video region matched to the full-bleed stage div.
  //
  // mpv is embedded directly into the main window's own HWND (tauri-plugin-
  // libmpv's `wid` mode — see its desktop.rs), and resizes its render
  // surface via its own internal win32 WM_SIZE handling, entirely outside
  // this app's or the plugin's control. That internal handling has a known
  // class of bug (upstream mpv's w32_common.c) where it caches a stale
  // client rect across the *first* WM_SIZE delivered right after the
  // embedded surface was just created — i.e. exactly "maximize right after
  // loading a video" — so the video briefly renders at the old size until a
  // second resize (minimize, then maximize again) gives mpv a WM_SIZE against
  // an already-settled cache. Re-sending the current margin ratio shortly
  // after detecting a maximize transition is a deliberate extra nudge that
  // mimics that second resize, without needing a real one from the user.
  useEffect(() => {
    const el = videoRectRef.current;
    if (!el || status !== "playing") return;
    const update = () => {
      const rect = el.getBoundingClientRect();
      setVideoMarginRatio({
        left: rect.left / window.innerWidth,
        right: 1 - rect.right / window.innerWidth,
        top: rect.top / window.innerHeight,
        bottom: 1 - rect.bottom / window.innerHeight,
      }).catch(() => {});
    };
    const observer = new ResizeObserver(update);
    observer.observe(el);
    update();

    const win = getCurrentWindow();
    let cancelled = false;
    let wasMaximized = false;
    let nudgeTimer: ReturnType<typeof setTimeout> | undefined;
    win.isMaximized().then((m) => {
      wasMaximized = m;
    }).catch(() => {});
    const onResized = () => {
      win
        .isMaximized()
        .then((isMaximized) => {
          if (cancelled) return;
          if (isMaximized && !wasMaximized) {
            clearTimeout(nudgeTimer);
            nudgeTimer = setTimeout(update, 120);
          }
          wasMaximized = isMaximized;
        })
        .catch(() => {});
    };
    let unlistenResized: (() => void) | undefined;
    win.onResized(onResized).then((fn) => {
      if (cancelled) fn();
      else unlistenResized = fn;
    });

    return () => {
      cancelled = true;
      clearTimeout(nudgeTimer);
      unlistenResized?.();
      observer.disconnect();
    };
  }, [status]);

  const handleClose = useCallback(async () => {
    // Page back to opaque first — a synchronous state update, so the
    // body.player-active layout effect drops it on the very next commit.
    // Everything behind the page is black at every step below anyway; this
    // just keeps the hand-off to the next screen a clean cut.
    setClosing(true);
    tornDownRef.current = true;

    if (session && itemId && playSessionId && startReportedRef.current) {
      await reportPlaybackStopped(
        session.api,
        itemId,
        mediaSource?.Id,
        playSessionId,
        secondsToTicks(latestPositionRef.current),
      ).catch(() => {});
    }
    await teardownPlayer(isFullscreenRef.current);
    const returnTo = searchParams.get("returnTo");
    navigate(returnTo || (itemId ? `/item/${itemId}` : "/"), { replace: true });
  }, [session, itemId, playSessionId, mediaSource, navigate, searchParams]);

  // Tear everything down if the screen unmounts any way other than
  // handleClose (e.g. the mouse's back button navigating away).
  useEffect(() => {
    return () => {
      if (clickTimerRef.current) clearTimeout(clickTimerRef.current);
      if (volumeIndicatorTimerRef.current) clearTimeout(volumeIndicatorTimerRef.current);
      if (!tornDownRef.current) {
        teardownPlayer(isFullscreenRef.current);
      }
    };
  }, []);

  // Track real window fullscreen state, not just our own toggles, so the
  // titlebar and the button icon stay right however fullscreen changes.
  useEffect(() => {
    const win = getCurrentWindow();
    let cancelled = false;
    let unlisten: (() => void) | undefined;
    const sync = () => {
      win
        .isFullscreen()
        .then((fullscreen) => {
          if (cancelled) return;
          isFullscreenRef.current = fullscreen;
          setIsFullscreen(fullscreen);
        })
        .catch(() => {});
    };
    sync();
    win.onResized(sync).then((fn) => {
      if (cancelled) fn();
      else unlisten = fn;
    });
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, []);

  // Keyboard shortcuts: F fullscreen, Space/K play-pause, Left/Right seek
  // ±10s (same step as the skip buttons), Up/Down volume ±5, M mute, Esc
  // closes an open track menu or else leaves fullscreen. Suppressed while a
  // track menu is open (except Esc) — same reasoning as the mouse lockout
  // in .player-controls-locked: a key meant to interact with the menu
  // shouldn't also drive playback underneath it. Also skipped while
  // anything in the page itself has focus (e.g. a range input just
  // dragged with the mouse) so arrow keys there adjust that control
  // instead of double-handling as a player shortcut.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.altKey || e.metaKey || e.repeat) return;
      if (e.key === "Escape") {
        if (activeMenu) {
          setActiveMenu(null);
        } else if (isFullscreenRef.current) {
          toggleFullscreen();
        }
        return;
      }
      if (activeMenu) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "BUTTON")) return;
      switch (e.key) {
        case "f":
        case "F":
          e.preventDefault();
          toggleFullscreen();
          break;
        case " ":
        case "k":
        case "K":
          e.preventDefault();
          togglePause().catch(() => {});
          break;
        case "ArrowLeft":
          e.preventDefault();
          seekRelative(-10).catch(() => {});
          break;
        case "ArrowRight":
          e.preventDefault();
          seekRelative(10).catch(() => {});
          break;
        case "ArrowUp": {
          e.preventDefault();
          const nextVolume = Math.min(100, volume + 5);
          handleVolumeChange(nextVolume).catch(() => {});
          // Raising volume also unmutes (see handleVolumeChange) — reflect
          // that in the indicator immediately rather than waiting on the
          // mute property round-trip through mpv's observer.
          flashVolumeIndicator({ volume: nextVolume, muted: false });
          break;
        }
        case "ArrowDown": {
          e.preventDefault();
          const nextVolume = Math.max(0, volume - 5);
          handleVolumeChange(nextVolume).catch(() => {});
          flashVolumeIndicator({ volume: nextVolume, muted: false });
          break;
        }
        case "m":
        case "M":
          e.preventDefault();
          toggleMute().catch(() => {});
          flashVolumeIndicator({ volume, muted: !muted });
          break;
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
    // toggleFullscreen/togglePause/seekRelative/toggleMute only read refs or
    // are plain mpv commands, so a stale closure of those is fine — volume
    // and muted are the values that actually need to be current (they're
    // read, not just dispatched), hence the explicit dependencies.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeMenu, volume, muted]);

  // The page is transparent (revealing mpv, or the window's own black
  // behind it) for as long as the player is up, and goes opaque again the
  // moment closing starts. useLayoutEffect so the class change lands in the
  // same commit as the state change, with no painted in-between frame.
  useLayoutEffect(() => {
    document.body.classList.toggle("player-active", !closing);
    return () => {
      document.body.classList.remove("player-active");
    };
  }, [closing]);

  // Hides the custom titlebar and lets the stage fill the window (App.css,
  // PlayerScreen.css) — in fullscreen only; windowed, the titlebar stays.
  useLayoutEffect(() => {
    document.body.classList.toggle("player-fullscreen", isFullscreen);
    return () => {
      document.body.classList.remove("player-fullscreen");
    };
  }, [isFullscreen]);

  // Show the controls briefly when video first appears (and after each
  // reload), then let them auto-hide like any mouse movement would.
  useEffect(() => {
    if (videoStarted) showControlsTemporarily();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [videoStarted]);

  function showControlsTemporarily() {
    setControlsVisible(true);
    if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
    hideTimerRef.current = setTimeout(() => setControlsVisible(false), 3000);
  }

  /** Briefly shows the top-right volume/mute indicator — see volumeIndicator. */
  function flashVolumeIndicator(next: { volume: number; muted: boolean }) {
    setVolumeIndicator(next);
    if (volumeIndicatorTimerRef.current) clearTimeout(volumeIndicatorTimerRef.current);
    volumeIndicatorTimerRef.current = setTimeout(() => setVolumeIndicator(null), 1200);
  }

  async function togglePause() {
    await command("cycle", ["pause"]);
  }

  async function seekRelative(deltaSeconds: number) {
    await command("seek", [deltaSeconds, "relative"]);
  }

  /** Jumps to the end of the active Intro/Outro segment and dismisses its button for this pass through. */
  async function skipActiveSegment() {
    if (!activeSegment) return;
    dismissedSegmentIdRef.current = activeSegment.Id ?? null;
    setActiveSegment(null);
    await command("seek", [ticksToSeconds(activeSegment.EndTicks ?? 0), "absolute"]).catch(() => {});
  }

  async function handleVolumeChange(next: number) {
    setVolume(next);
    await setProperty("volume", next);
    if (muted && next > 0) {
      await setProperty("mute", false);
    }
  }

  async function toggleMute() {
    await setProperty("mute", !muted);
  }

  // Only ever called from user input (button, F/Esc, double-click) or the
  // ordered teardown — never raced against mpv init/destroy. The undecorated
  // window's fullscreen-while-maximized bug is fixed natively (see the
  // WM_NCCALCSIZE hook in src-tauri/src/fullscreen_fix.rs), so a plain
  // setFullscreen is all this needs.
  async function toggleFullscreen() {
    if (fullscreenBusyRef.current) return;
    fullscreenBusyRef.current = true;
    try {
      const win = getCurrentWindow();
      const next = !(await win.isFullscreen());
      await win.setFullscreen(next);
      isFullscreenRef.current = next;
      setIsFullscreen(next);
    } catch {
      // Window API failure — leave state as the resize listener reports it.
    } finally {
      fullscreenBusyRef.current = false;
    }
  }

  // Single click toggles pause, double-click toggles fullscreen (see
  // CLICK_TO_PAUSE_DELAY_MS). While a track menu is open, a click here is
  // the user clicking off it to dismiss it — close the menu instead of
  // also pausing/resuming underneath.
  function handleVideoClick(e: React.MouseEvent) {
    if (activeMenu) {
      setActiveMenu(null);
      return;
    }
    if (e.detail > 1) return; // second click of a double-click
    if (clickTimerRef.current) clearTimeout(clickTimerRef.current);
    clickTimerRef.current = setTimeout(() => {
      clickTimerRef.current = undefined;
      togglePause().catch(() => {});
    }, CLICK_TO_PAUSE_DELAY_MS);
  }

  function handleVideoDoubleClick() {
    if (clickTimerRef.current) {
      clearTimeout(clickTimerRef.current);
      clickTimerRef.current = undefined;
    }
    toggleFullscreen();
  }

  /** Forces the init effect to re-resolve PlaybackInfo and reload mpv with a new stream selection. */
  function reloadWithSelection(
    audioStreamIndex: number | undefined,
    subtitleStreamIndex: number | undefined,
    maxStreamingBitrate?: number,
  ) {
    pendingStreamSelectionRef.current = {
      audioStreamIndex,
      subtitleStreamIndex,
      maxStreamingBitrate: maxStreamingBitrate ?? pendingStreamSelectionRef.current.maxStreamingBitrate,
    };
    setReloadToken((t) => t + 1);
  }

  /**
   * Changes mpv's playback rate in place — no reload needed, unlike track/
   * quality switches. Leaves the info panel open (unlike selectAudioTrack/
   * selectSubtitleTrack) since this is a session setting the user may want
   * to glance at or adjust again, not a one-shot pick from a list.
   */
  async function selectPlaybackSpeed(speed: number) {
    playbackSpeedRef.current = speed;
    setPlaybackSpeed(speed);
    await setProperty("speed", speed);
  }

  /**
   * Re-resolves PlaybackInfo with a capped maxStreamingBitrate so the server
   * makes a fresh direct-play/transcode decision at (approximately) that
   * quality — the same mechanism Jellyfin Web's own quality selector uses.
   * Always reloads, even going back to Auto, since there's no in-place way
   * to undo a transcode the server already committed to.
   */
  function selectQuality(index: number) {
    setActiveMenu(null);
    setQualityIndex(index);
    reloadWithSelection(
      selectedAudioIndex ?? undefined,
      selectedSubtitleIndex === "off" ? undefined : selectedSubtitleIndex,
      QUALITY_OPTIONS[index].maxStreamingBitrate,
    );
  }

  async function selectAudioTrack(index: number) {
    setActiveMenu(null);
    if (!trackMap) return;
    if (audioSwitchNeedsReload(playMethod === PlayMethod.Transcode)) {
      reloadWithSelection(index, selectedSubtitleIndex === "off" ? undefined : selectedSubtitleIndex);
      return;
    }
    const localIndex = trackMap.audioLocalIndex.get(index);
    if (localIndex == null) return; // external audio tracks aren't supported by mpv's aid
    // See selectSubtitleTrack's sid comment — setProperty rejects aid/sid
    // outright, so track selection goes through mpv's "set" input command.
    await command("set", ["aid", localIndex]);
    setSelectedAudioIndex(index);
  }

  async function selectSubtitleTrack(index: number | "off") {
    setActiveMenu(null);
    if (!trackMap) return;
    if (subtitleSwitchNeedsReload(index, trackMap)) {
      reloadWithSelection(selectedAudioIndex ?? undefined, index === "off" ? undefined : index);
      return;
    }
    if (index === "off") {
      // command("set", ...) instead of setProperty — see the init effect's
      // sid="off" handling above for why.
      await command("set", ["sid", "no"]);
      setSelectedSubtitleIndex("off");
      return;
    }
    const option = trackMap.subtitleOptions.find((s) => s.index === index);
    if (option?.deliveryMethod === SubtitleDeliveryMethod.External && option.deliveryUrl) {
      // mpv assigns the newly-added external subtitle the next sequential
      // local id — sub-add returns it, but the plugin's command() doesn't
      // surface a return value, so fall back to a reload for correctness
      // rather than guessing the resulting local id.
      reloadWithSelection(selectedAudioIndex ?? undefined, index);
      return;
    }
    const localIndex = trackMap.subtitleLocalIndex.get(index);
    if (localIndex == null) {
      console.error("[subtitles] no local mpv index for Jellyfin subtitle index", index, option);
      return;
    }
    await command("set", ["sid", localIndex]).catch((e) => console.error("[subtitles] sid set failed", localIndex, e));
    setSelectedSubtitleIndex(index);
  }

  if (!session) return null;

  const seriesLabel = item?.Type === BaseItemKind.Episode ? item.SeriesName : undefined;
  const tag = item?.Type === BaseItemKind.Episode ? episodeTag(item) : undefined;
  const displayTitle =
    item?.Type === BaseItemKind.Episode ? item.Name ?? seriesLabel : item?.Name;
  // Chapter start times in seconds, for tick marks on the scrubber — skips
  // the chapter at (or essentially at) 0:00, since a mark there would sit
  // right under the thumb's resting position and add nothing.
  const chapterMarks = (item?.Chapters ?? [])
    .map((c) => ticksToSeconds(c.StartPositionTicks ?? 0))
    .filter((seconds) => seconds > 0.5);
  // Wall-clock time playback will reach the end, at today's rate (no
  // allowance for pauses) — only meaningful once mpv has reported a real
  // duration, and only shown while actually playing (frozen/misleading
  // while paused, since the remaining-time countdown isn't advancing).
  const streamInfo =
    activeMenu === "info" && mediaSource
      ? buildStreamInfo({
          mediaSource,
          playMethod,
          audioIndex: selectedAudioIndex,
          subtitleIndex: selectedSubtitleIndex,
          hwdecCurrent,
        })
      : null;
  const endsAtLabel =
    duration > 0 && !paused ? formatClockTime(new Date(Date.now() + (duration - timePos) * 1000)) : null;

  // Transparent exactly when body is (see the player-active layout effect).
  const stageClasses = [
    "player-stage",
    closing ? "" : "stage-video-active",
    controlsVisible ? "" : "player-stage-cursor-hidden",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div className={stageClasses} onMouseMove={showControlsTemporarily}>
      <div
        ref={videoRectRef}
        className="player-video-rect"
        // Click to pause, double-click for fullscreen — only on the video
        // area itself, not the controls overlay (its own stacking layer).
        onClick={status === "playing" ? handleVideoClick : undefined}
        onDoubleClick={handleVideoDoubleClick}
      />

      {/* Top-right volume/mute indicator — flashed briefly by the volume
          and mute keyboard shortcuts (flashVolumeIndicator). Sits outside
          .player-controls so it stays visible even while the regular
          transport bar has auto-hidden after mouse idle. */}
      {volumeIndicator && (
        <div className="player-volume-indicator">
          {volumeIndicator.muted || volumeIndicator.volume === 0 ? (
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
            {volumeIndicator.muted ? "Muted" : `${Math.round(volumeIndicator.volume)}%`}
          </span>
        </div>
      )}

      {/* Until mpv reports video flowing for this load (first open or a
          track-switch reload). Fades in only after a short delay (see
          .player-loading), so a fast start goes straight from black to
          video with nothing in between; a slow one (transcode spin-up, slow
          server) gets a quiet spinner plus a way back out. */}
      {!videoStarted && !closing && status !== "error" && (
        <div className="player-loading">
          <button className="player-icon-btn player-loading-back" onClick={handleClose} aria-label="Back">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M15 18l-6-6 6-6" />
            </svg>
          </button>
          <div className="player-spinner" role="status" aria-label="Loading" />
        </div>
      )}

      {status === "error" && (
        <div className="player-overlay-message player-overlay-error">
          <p>{errorMessage ?? "Playback failed."}</p>
          <button onClick={handleClose}>Back</button>
        </div>
      )}

      {/* Only once video is actually on screen — before that there's
          nothing to scrub, and an empty bar over black reads as broken.
          Stays mounted while hidden so it can fade (.player-controls-hidden). */}
      {status === "playing" && videoStarted && !closing && (
        <div
          className={controlsVisible ? "player-controls" : "player-controls player-controls-hidden"}
          // While a track menu is open, the first click anywhere outside it
          // (including on another control underneath) dismisses the menu
          // and is swallowed rather than also activating whatever it
          // landed on — capture phase so this runs before the control's
          // own onClick. The menu-toggle buttons opt back in via
          // data-menu-toggle so clicking one still switches/closes menus
          // normally instead of being eaten here.
          onClickCapture={(e) => {
            if (!activeMenu) return;
            const target = e.target as HTMLElement;
            if (target.closest(".player-menu") || target.closest("[data-menu-toggle]")) return;
            e.preventDefault();
            e.stopPropagation();
            setActiveMenu(null);
          }}
        >
          {/* Top: back button + a quiet title block — series name (muted,
              small) above the episode/movie title (serif, same pairing as
              HeroBanner), not a loud amber eyebrow row. */}
          <div className="player-controls-top">
            <button className="player-icon-btn" onClick={handleClose} aria-label="Back">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M15 18l-6-6 6-6" />
              </svg>
            </button>
            <div className="player-title-block">
              {seriesLabel && (
                <span className="player-title-series">
                  {seriesLabel}
                  {tag && <span className="player-title-tag"> · {tag}</span>}
                </span>
              )}
              <span className="player-title">{displayTitle}</span>
            </div>
          </div>

          {activeMenu && trackMap && (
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
                            onClick={() => selectPlaybackSpeed(speed)}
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
                        onChange={(e) => selectQuality(Number(e.currentTarget.value))}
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
                      onClick={() => selectAudioTrack(t.index)}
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
                    onClick={() => selectSubtitleTrack("off")}
                  >
                    Off
                  </button>
                  {trackMap.subtitleOptions.map((t) => (
                    <button
                      key={t.index}
                      className={t.index === selectedSubtitleIndex ? "player-menu-item active" : "player-menu-item"}
                      onClick={() => selectSubtitleTrack(t.index)}
                    >
                      {t.label}
                    </button>
                  ))}
                </>
              )}
            </div>
          )}

          {/* Bottom: two rows. Row 1 is the transport buttons — skip-back10 /
              play·pause / skip-forward10 grouped on the left, then on the
              right mute + a volume slider, a divider, and tracks/fullscreen.
              Row 2 is the scrubber alone on its own full-width row. */}
          <div className={activeMenu ? "player-controls-bottom player-controls-locked" : "player-controls-bottom"}>
            <div className="player-transport-row">
              <div className="player-transport-group">
                <button className="player-icon-btn" onClick={() => seekRelative(-10)} aria-label="Replay 10 seconds">
                  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
                    <path d="M3 12a9 9 0 1 0 2.6-6.4L3 8" />
                    <path d="M3 3v5h5" />
                    <text x="12" y="15.5" fontSize="7" fill="currentColor" stroke="none" textAnchor="middle" fontFamily="Inter" fontWeight="700">
                      10
                    </text>
                  </svg>
                </button>
                <button className="player-icon-btn" onClick={togglePause} aria-label={paused ? "Play" : "Pause"}>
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
                <button className="player-icon-btn" onClick={() => seekRelative(10)} aria-label="Forward 10 seconds">
                  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" transform="scale(-1,1)">
                    <path d="M3 12a9 9 0 1 0 2.6-6.4L3 8" />
                    <path d="M3 3v5h5" />
                    <text x="12" y="15.5" fontSize="7" fill="currentColor" stroke="none" textAnchor="middle" fontFamily="Inter" fontWeight="700" transform="scale(-1,1) translate(-24,0)">
                      10
                    </text>
                  </svg>
                </button>
                {endsAtLabel && <span className="player-ends-at">Ends at {endsAtLabel}</span>}
              </div>

              <div className="player-transport-group">
                <button className="player-icon-btn" onClick={toggleMute} aria-label={muted ? "Unmute" : "Mute"}>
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
                  onChange={(e) => handleVolumeChange(Number(e.currentTarget.value))}
                  className="player-volume-bar"
                  aria-label="Volume"
                  style={{ "--fill": `${muted ? 0 : volume}%` } as CSSProperties}
                />
                <div className="player-volume-divider" />
                <button
                  className={activeMenu === "audio" ? "player-icon-btn active" : "player-icon-btn"}
                  onClick={() => setActiveMenu(activeMenu === "audio" ? null : "audio")}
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
                  onClick={() => setActiveMenu(activeMenu === "subtitles" ? null : "subtitles")}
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
                  onClick={() => setActiveMenu(activeMenu === "info" ? null : "info")}
                  disabled={!mediaSource}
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
                  onClick={toggleFullscreen}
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
                  <div
                    className="player-seek-hover-time"
                    style={{ left: `${(hoverSeconds / duration) * 100}%` }}
                  >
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
                  onInput={(e) => setScrubValue(Number(e.currentTarget.value))}
                  onChange={(e) => setScrubValue(Number(e.currentTarget.value))}
                  onPointerUp={(e) => {
                    const target = Number(e.currentTarget.value);
                    setScrubValue(null);
                    command("seek", [target, "absolute"]).catch(() => {});
                  }}
                  onKeyUp={(e) => {
                    // Arrow-key/Home/End adjustments don't fire pointerup —
                    // commit on key release instead.
                    if (scrubValue == null) return;
                    const target = Number(e.currentTarget.value);
                    setScrubValue(null);
                    command("seek", [target, "absolute"]).catch(() => {});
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
                    <div
                      key={i}
                      className="player-chapter-mark"
                      style={{ left: `${(startSeconds / duration) * 100}%` }}
                    />
                  ))}
              </div>
              <span className="player-time player-time-end">{formatClock(duration)}</span>
            </div>
          </div>

          {/* Shown whenever playback is inside a server-detected Intro/Outro
              segment. Lives inside .player-controls so it fades with the
              rest of the bar on mouse-idle auto-hide rather than staying
              pinned on screen. */}
          {activeSegment && (
            <button className="player-skip-segment-btn" onClick={skipActiveSegment}>
              {skipLabelFor(activeSegment.Type)}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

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

/** "S2 · E4", mirroring HeroBanner's episodeTag — undefined when either number is missing. */
function episodeTag(item: BaseItemDto): string | undefined {
  const season = item.ParentIndexNumber;
  const episode = item.IndexNumber;
  if (season == null || episode == null) return undefined;
  return `S${season} · E${episode}`;
}
