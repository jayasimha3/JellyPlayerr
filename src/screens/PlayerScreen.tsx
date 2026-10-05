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

// Small buffer after mpv's best available readiness signal before trusting
// that a frame is actually visible on screen — see videoPainting's own
// comment for the signal priority this backs up and why a pure signal
// (video-reconfig) wasn't enough on its own: the VO reporting its render
// surface is configured is still a step before the OS compositor has
// necessarily put a frame on screen, so a small residual margin remains
// even behind the best signal available. Deliberately short — this is a
// backstop for compositor handoff jitter, not the primary mechanism
// (video-reconfig/playback-restart are), so it shouldn't need to be large.
const VIDEO_SETTLE_MS = 40;

// Whether mpv currently has a live, initialized instance — module-scope
// (not component state/ref) because mpv itself is a singleton tied to the
// native window, not to any one mount of PlayerScreen: it can easily
// outlive the component instance that created it (a track-switch reload
// unmounts and remounts nothing, but a plain navigation away and back
// unmounts/remounts the whole component while mpv, if not explicitly torn
// down, keeps running). Set true right after init() succeeds, false right
// after destroy() — read by the init effect below to skip a redundant
// destroy() on a fresh mount where mpv was never started (or was already
// cleanly torn down by the previous mount's own close path), which used to
// run unconditionally and tore down + rebuilt mpv's embedded native window
// every single time, flashing its surface, even when nothing needed
// tearing down.
let mpvLive = false;

/**
 * Full-window playback screen: embeds mpv (via the Phase 3 spike's proven
 * mechanism — see MpvSpikeScreen, kept as a standing diagnostic route) and
 * drives it from a resolved Jellyfin PlaybackInfo. No AppShell chrome —
 * this screen owns the whole window so mpv's video surface has room to
 * show through the transparent background behind the overlay controls.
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
  const [volume, setVolume] = useState(100);
  const [muted, setMuted] = useState(false);
  const [activeMenu, setActiveMenu] = useState<"audio" | "subtitles" | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  // True the instant handleClose starts (set synchronously, before any
  // await) — forces .player-stage back opaque immediately on close, ahead
  // of destroy() tearing mpv down, so there's no frame where mpv's native
  // surface is gone but the stage is still transparent. See .player-stage
  // in PlayerScreen.css for why the stage itself (not .player-video-rect)
  // is what toggles opacity.
  const [closing, setClosing] = useState(false);
  // True once mpv has actually configured/started painting real video — not
  // merely that the loadfile command was accepted (status flips to
  // "playing" as soon as that's ACKed, well before anything is on screen).
  // Gating the stage's transparency on status alone left the whole
  // resolve-PlaybackInfo/init/loadfile/demux/decode gap showing the raw
  // desktop through the window, confirmed directly.
  //
  // Signal priority, earliest/most-specific first (arming is debounced to
  // the first one that fires, see armVideoPaintingSoon):
  //   1. "video-reconfig" — mpv's event for "the video output has
  //      (re)configured its render surface for this file," i.e. the VO
  //      itself, not just the decode/playback clock, is ready. Structurally
  //      earlier/more specific than playback-restart for exactly the signal
  //      we need (the thing that paints the window, not the thing that
  //      advances the clock).
  //   2. "playback-restart" — mpv's own event for "a frame is genuinely
  //      flowing now," fired once decode/demux has truly resumed. Kept as a
  //      fallback in case video-reconfig is ever skipped for some stream type.
  //   3. first "time-pos" update — a playback-clock property, not a
  //      frame-presented signal; last-resort backstop so the stage can never
  //      get stuck opaque if both events above are somehow missed.
  // Even the best of these (video-reconfig) only means the VO's render
  // surface is configured, not that the OS compositor has actually put a
  // frame on screen yet — confirmed directly that playback-restart/time-pos
  // alone left a small residual flash. VIDEO_SETTLE_MS adds a short buffer
  // after whichever signal fires first, to cover that last compositor-
  // handoff gap without relying on a long fixed delay as the primary signal.
  const [videoPainting, setVideoPainting] = useState(false);
  const settleTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const videoRectRef = useRef<HTMLDivElement>(null);
  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const startReportedRef = useRef(false);
  // Latest position, read by the progress-report interval and the unmount
  // cleanup without retriggering their effects on every tick. Also used to
  // resume at the same spot across an in-place-impossible track switch reload.
  const latestPositionRef = useRef(0);
  // Bumped to force the init effect to re-run for a reload (new audio/
  // subtitle selection that needs a fresh PlaybackInfo), as opposed to a
  // plain re-render — itemId alone doesn't change on a track switch.
  const [reloadToken, setReloadToken] = useState(0);
  const pendingStreamSelectionRef = useRef<{ audioStreamIndex?: number; subtitleStreamIndex?: number }>({});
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
        setVideoPainting(false);
        // Cancel any settle timer left armed from a previous load (a
        // track-switch reload re-runs this effect without unmounting the
        // component, so the cleanup function below never fires for it) —
        // otherwise a timer armed just before the reload could fire mid-load
        // and flip videoPainting true before the NEW stream has painted.
        if (settleTimerRef.current) {
          clearTimeout(settleTimerRef.current);
          settleTimerRef.current = undefined;
        }
        // Only fetched once per mount, not re-fetched on a track-switch
        // reload — the ref already holds the last-read value by then.
        if (reloadToken === 0) {
          settingsRef.current = await getSettings().catch(() => DEFAULT_SETTINGS);
          userConfigRef.current = await getUserConfiguration(session.api, session.userId).catch(() => ({}));
        }
        const detail = await getItemDetail(session.api, session.userId, itemId);
        if (cancelled) return;
        setItem(detail);

        const pending = pendingStreamSelectionRef.current;
        const resumeTicks =
          reloadToken > 0 ? secondsToTicks(latestPositionRef.current) : detail.UserData?.PlaybackPositionTicks;

        const resolved = await resolvePlayback(session.api, session.userId, itemId, {
          startTimeTicks: resumeTicks,
          audioStreamIndex: pending.audioStreamIndex,
          subtitleStreamIndex: pending.subtitleStreamIndex,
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

        // Only tear down an mpv instance that's actually live (see mpvLive's
        // own comment) — this used to call destroy() unconditionally here,
        // which tore down and rebuilt mpv's embedded native window on every
        // single mount, even a fresh one with nothing to tear down, and
        // that teardown+rebuild of mpv's own native surface is a flicker
        // nothing on the CSS/webview side can smooth over.
        if (mpvLive) {
          await destroy().catch(() => {});
          mpvLive = false;
        }
        const config: MpvConfig = {
          initialOptions: {
            vo: "gpu-next",
            hwdec: "auto-safe",
            "keep-open": "yes",
            "force-window": "yes",
            ...buildSubtitleMpvOptions(settings.subtitle_appearance),
          },
          observedProperties: OBSERVED,
        };
        await init(config);
        mpvLive = true;
        if (cancelled) {
          await destroy().catch(() => {});
          mpvLive = false;
          return;
        }
        await command("loadfile", [resolved.streamUrl]);

        // External subtitles (sidecar files Jellyfin can serve by URL)
        // aren't demuxed from the stream itself — mpv only knows about
        // them once explicitly added. Embed subtitles need no extra step
        // here; mpv already has them from the stream it just loaded.
        // Uses the just-resolved subtitleIndex (not just `pending`) so a
        // server-default or preferred-language external subtitle gets
        // added on the very first load too, not only after a manual pick.
        const subtitleOption = map.subtitleOptions.find((s) => s.index === subtitleIndex);
        if (subtitleOption?.deliveryMethod === SubtitleDeliveryMethod.External && subtitleOption.deliveryUrl) {
          await command("sub-add", [subtitleOption.deliveryUrl]).catch(() => {});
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
      if (initialDuration != null) setDuration(initialDuration);
      if (initialVolume != null) setVolume(initialVolume);
      if (initialMute != null) setMuted(initialMute);

      // Schedules videoPainting -> true a short VIDEO_SETTLE_MS after the
      // FIRST readiness signal to fire (video-reconfig, playback-restart, or
      // time-pos, in that priority — see videoPainting's own comment).
      // Guarded by the ref so later/repeat signals (time-pos fires on every
      // position update, not just the first) don't keep pushing the timer
      // back; only ever arms once per load, reset to undefined at the top
      // of every new load/reload.
      const armVideoPaintingSoon = () => {
        if (settleTimerRef.current) return;
        settleTimerRef.current = setTimeout(() => {
          settleTimerRef.current = undefined;
          setVideoPainting(true);
        }, VIDEO_SETTLE_MS);
      };

      unlisten = await observeProperties(OBSERVED, ({ name, data }) => {
        switch (name) {
          case "pause":
            setPaused(Boolean(data));
            break;
          case "time-pos": {
            const pos = data ?? 0;
            setTimePos(pos);
            latestPositionRef.current = pos;
            // Last-resort fallback readiness signal (see videoPainting's own
            // comment for the full priority list) — only a backstop in case
            // both video-reconfig and playback-restart are ever missed for
            // some stream type, so the stage can never get stuck opaque
            // forever. armVideoPaintingSoon no-ops if already armed, so this
            // has no effect once an earlier signal has already fired.
            armVideoPaintingSoon();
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
        // See videoPainting's own comment for the full signal-priority
        // rationale. video-reconfig (the VO's render surface is configured)
        // and playback-restart (decode/demux has truly resumed) are both
        // handled identically here — armVideoPaintingSoon only acts on
        // whichever fires first, so listing both costs nothing and means
        // video-reconfig gets used whenever it's the earlier of the two.
        if (event.event === "video-reconfig" || event.event === "playback-restart") {
          armVideoPaintingSoon();
        }
      });
    })();

    return () => {
      unlisten?.();
      unlistenEvents?.();
      if (settleTimerRef.current) {
        clearTimeout(settleTimerRef.current);
        settleTimerRef.current = undefined;
      }
    };
  }, [status, session, itemId, playSessionId, playMethod, mediaSource]);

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

  // Keep mpv's visible video region matched to the full-bleed stage div.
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
    return () => observer.disconnect();
  }, [status]);

  const handleClose = useCallback(async () => {
    // Go opaque *before* tearing mpv down — otherwise there's a frame where
    // mpv's embedded surface is already destroyed but .player-stage is
    // still transparent, exposing raw desktop through the (always-
    // transparent, see tauri.conf.json) window underneath. This is a
    // synchronous state update, so React applies it (and status is still
    // "playing" — only `closing` changes) before any of the awaits below
    // run, well ahead of destroy().
    setClosing(true);

    // Exit fullscreen first, sequentially, and only if we're actually in
    // it — deliberately not an unmount effect (see toggleFullscreen's
    // comment on why that crashed before). Awaiting this before destroy()
    // keeps the two window-surface operations ordered rather than racing.
    // No maximize-state juggling needed here (see the decorations effect
    // below and toggleFullscreen's own comment) — the player's own window
    // is decorated, so Windows reconciles maximized/fullscreen on its own
    // the same way it always did pre-redesign.
    if (isFullscreen) {
      await getCurrentWindow().setFullscreen(false).catch(() => {});
    }
    if (session && itemId && playSessionId && startReportedRef.current) {
      await reportPlaybackStopped(
        session.api,
        itemId,
        mediaSource?.Id,
        playSessionId,
        secondsToTicks(latestPositionRef.current),
      ).catch(() => {});
    }
    await destroy().catch(() => {});
    mpvLive = false;
    const returnTo = searchParams.get("returnTo");
    navigate(returnTo || (itemId ? `/item/${itemId}` : "/"), { replace: true });
  }, [session, itemId, playSessionId, mediaSource, navigate, searchParams, isFullscreen]);

  // Clean up mpv if the component unmounts for any other reason (route change, etc.).
  useEffect(() => {
    return () => {
      destroy().catch(() => {});
      mpvLive = false;
    };
  }, []);

  // Restore native window decorations for the duration of this screen, and
  // undo that on the way out — the rest of the app runs undecorated (see
  // TitleBar.tsx/tauri.conf.json) for the custom titlebar, but that's what
  // broke fullscreen here: an undecorated window's maximized state doesn't
  // get reconciled with setFullscreen by Windows itself the way a decorated
  // one's does (see toggleFullscreen's own comment for the full story —
  // this was tried as an in-place unmaximize/remaximize dance first, which
  // fixed the stuck-fullscreen bug but introduced a visible stutter of its
  // own). The native titlebar this briefly brings back is a real, visible
  // tradeoff (a ~30px strip at the top while windowed/maximized — gone
  // again automatically once actually in fullscreen, since Windows hides
  // the native titlebar for borderless/exclusive fullscreen on its own),
  // accepted deliberately in exchange for a native, single-step,
  // stutter-free maximize<->fullscreen transition.
  //
  // Plain mount/unmount, not gated on videoPainting/closing like
  // body.player-active above — this has to be in place before the user can
  // even reach the fullscreen button, not just once mpv has a frame up.
  useEffect(() => {
    const win = getCurrentWindow();
    win.setDecorations(true).catch(() => {});
    return () => {
      win.setDecorations(false).catch(() => {});
    };
  }, []);

  // Let the window's own background show through (transparent) ONLY once mpv
  // is actually painting a frame — the same videoPainting/closing readiness
  // gate .player-stage itself uses (see its own state comment above), not
  // merely "this screen is mounted". This used to be tied to mount/unmount
  // alone, which was the actual cause of the every-open-after-the-first
  // desktop flash: body sits underneath .player-stage, so the instant body
  // went transparent on mount, the ONLY thing left opaque between the
  // webview and the real (always-transparent-capable) native window was
  // .player-stage's own fill — and there is a real stretch between mount
  // and mpv's first painted frame (resolving PlaybackInfo, init(),
  // loadfile(), demux/decode spin-up) where that stage fill is doing all
  // the work alone. Gating body the same way .player-stage already is means
  // body only ever goes transparent once there's truly something for it to
  // reveal, so a timing seam at that moment has an opaque body backing it
  // up instead of exposing the native window straight through.
  // useLayoutEffect (not useEffect) so this class change lands in the same
  // synchronous commit as the triggering render, before the browser gets a
  // chance to paint an in-between frame.
  useLayoutEffect(() => {
    if (videoPainting && !closing) {
      document.body.classList.add("player-active");
    } else {
      document.body.classList.remove("player-active");
    }

    return () => {
      document.body.classList.remove("player-active");
    };
  }, [videoPainting, closing]);

  function showControlsTemporarily() {
    setControlsVisible(true);
    if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
    hideTimerRef.current = setTimeout(() => setControlsVisible(false), 3000);
  }

  async function togglePause() {
    await command("cycle", ["pause"]);
  }

  async function seekRelative(deltaSeconds: number) {
    await command("seek", [deltaSeconds, "relative"]);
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

  // Deliberately a plain user-triggered toggle only — no effect ties this
  // to mount/unmount. An earlier version called setFullscreen(false)
  // unconditionally in an unmount cleanup (to "reset" the window on every
  // close) and that reproducibly native-crashed the app: it raced Tauri's
  // window-surface resize against destroy() tearing down mpv's "wid"
  // embedding on the same HWND, on every single playback session — not
  // just when fullscreen was ever used. This mirrors the plugin's own
  // example app's Controls.tsx, which only calls setFullscreen from a
  // button click and never from a lifecycle effect.
  //
  // A plain setFullscreen is all this needs — see the decorations effect
  // below for why. (It wasn't, briefly: once the custom titlebar made the
  // window undecorated, Windows' own maximize geometry started winning
  // over a plain setFullscreen(true) call made while maximized — the
  // window just stayed at its maximized size, taskbar strip and all — and
  // working around that undecorated-only quirk in here [unmaximize/
  // remaximize around the call, DWM transition-animation suppression to
  // hide the resulting two-step resize] traded that bug for a visible
  // stutter. Restoring decorations for this screen's own window state
  // fixes the root cause instead: a decorated window reconciles
  // maximized/fullscreen on its own, same as it always did pre-redesign.)
  async function toggleFullscreen() {
    const next = !isFullscreen;
    await getCurrentWindow().setFullscreen(next);
    setIsFullscreen(next);
  }

  /** Forces the init effect to re-resolve PlaybackInfo and reload mpv with a new stream selection. */
  function reloadWithSelection(audioStreamIndex: number | undefined, subtitleStreamIndex: number | undefined) {
    pendingStreamSelectionRef.current = { audioStreamIndex, subtitleStreamIndex };
    setReloadToken((t) => t + 1);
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
    await setProperty("aid", localIndex);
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
      await setProperty("sid", false);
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
    if (localIndex == null) return;
    await setProperty("sid", localIndex);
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
  const endsAtLabel =
    duration > 0 && !paused ? formatClockTime(new Date(Date.now() + (duration - timePos) * 1000)) : null;

  // .player-stage is opaque by default and only turns transparent once mpv
  // has actually delivered a real frame (videoPainting) and we're not in
  // the process of closing — see the CSS comment on .player-stage, and
  // videoPainting's own comment, for why this (not status, and not
  // .player-video-rect, which must stay statically transparent) is what
  // toggles.
  const stageClasses = [
    "player-stage",
    videoPainting && !closing ? "stage-video-active" : "",
    controlsVisible ? "" : "player-stage-cursor-hidden",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div className={stageClasses} onMouseMove={showControlsTemporarily} onMouseLeave={() => setControlsVisible(false)}>
      <div
        ref={videoRectRef}
        className="player-video-rect"
        // Click-anywhere-to-toggle-pause, like every other video player —
        // but only on a plain click on the video area itself, not on the
        // controls overlay (which sits in its own stacking layer above this).
        onClick={status === "playing" ? togglePause : undefined}
      />

      {/* Shown for the whole stretch the stage stays opaque with nothing
          to reveal yet — not just status === "loading" (PlaybackInfo/init/
          loadfile), but also the gap right after status flips to
          "playing" where mpv has accepted loadfile but hasn't actually
          decoded/painted a frame yet (videoPainting still false). Without
          this condition covering that second gap too, closing it (see
          .player-stage's CSS comment) traded a desktop flash for a
          same-length stretch of blank black screen with no feedback at
          all, which is its own regression. Excludes status === "error":
          videoPainting is also false there (it only ever becomes true via
          a real time-pos update), but the error overlay below already
          covers that case on its own. */}
      {!videoPainting && !closing && status !== "error" && (
        <div className="player-overlay-message">Loading playback info…</div>
      )}

      {status === "error" && (
        <div className="player-overlay-message player-overlay-error">
          <p>{errorMessage ?? "Playback failed."}</p>
          <button onClick={handleClose}>Back</button>
        </div>
      )}

      {status === "playing" && controlsVisible && (
        <div className="player-controls">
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
            <div className="player-menu" onClick={(e) => e.stopPropagation()}>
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
          <div className="player-controls-bottom">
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
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
                    <rect x="2.5" y="5" width="19" height="14" rx="2.5" />
                    <path d="M7 14.5h3M7 10.5h10M13.5 14.5h3.5" strokeLinecap="round" />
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
              <span className="player-time">{formatClock(timePos)}</span>
              <div className="player-seek-wrap">
                <input
                  type="range"
                  min={0}
                  max={duration || 0}
                  value={timePos}
                  onChange={(e) => command("seek", [Number(e.currentTarget.value), "absolute"]).catch(() => {})}
                  className="player-seek-bar"
                  aria-label="Seek"
                  style={{ "--fill": `${duration > 0 ? (timePos / duration) * 100 : 0}%` } as CSSProperties}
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
