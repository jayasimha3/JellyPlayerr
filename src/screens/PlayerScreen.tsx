import { useCallback, useEffect, useRef, useState } from "react";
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

        await destroy().catch(() => {});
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
        if (cancelled) {
          await destroy().catch(() => {});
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

      unlisten = await observeProperties(OBSERVED, ({ name, data }) => {
        switch (name) {
          case "pause":
            setPaused(Boolean(data));
            break;
          case "time-pos": {
            const pos = data ?? 0;
            setTimePos(pos);
            latestPositionRef.current = pos;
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
      });
    })();

    return () => {
      unlisten?.();
      unlistenEvents?.();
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
    // Exit fullscreen first, sequentially, and only if we're actually in
    // it — deliberately not an unmount effect (see toggleFullscreen's
    // comment on why that crashed before). Awaiting this before destroy()
    // keeps the two window-surface operations ordered rather than racing.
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
    const returnTo = searchParams.get("returnTo");
    navigate(returnTo || (itemId ? `/item/${itemId}` : "/"), { replace: true });
  }, [session, itemId, playSessionId, mediaSource, navigate, searchParams, isFullscreen]);

  // Clean up mpv if the component unmounts for any other reason (route change, etc.).
  useEffect(() => {
    return () => {
      destroy().catch(() => {});
    };
  }, []);

  // Let the window's own background show through (transparent) only while
  // this screen is mounted — see the body.player-active rule in App.css for
  // why this is necessary even though .player-stage is already transparent.
  useEffect(() => {
    document.body.classList.add("player-active");
    return () => {
      document.body.classList.remove("player-active");
    };
  }, []);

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

  return (
    <div
      className={controlsVisible ? "player-stage" : "player-stage player-stage-cursor-hidden"}
      onMouseMove={showControlsTemporarily}
      onMouseLeave={() => setControlsVisible(false)}
    >
      <div
        ref={videoRectRef}
        className="player-video-rect"
        // Click-anywhere-to-toggle-pause, like every other video player —
        // but only on a plain click on the video area itself, not on the
        // controls overlay (which sits in its own stacking layer above this).
        onClick={status === "playing" ? togglePause : undefined}
      />

      {status === "loading" && (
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
          <div className="player-controls-top">
            <button onClick={handleClose}>← Back</button>
            <span className="player-title">{item?.Name}</span>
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

          <div className="player-controls-bottom">
            <button onClick={() => seekRelative(-10)}>-10s</button>
            <button onClick={togglePause}>{paused ? "▶" : "⏸"}</button>
            <button onClick={() => seekRelative(10)}>+10s</button>
            <input
              type="range"
              min={0}
              max={duration || 0}
              value={timePos}
              onChange={(e) => command("seek", [Number(e.currentTarget.value), "absolute"]).catch(() => {})}
              className="player-seek-bar"
            />
            <span className="player-time">
              {formatClock(timePos)} / {formatClock(duration)}
            </span>

            <button onClick={toggleMute}>{muted || volume === 0 ? "🔇" : "🔊"}</button>
            <input
              type="range"
              min={0}
              max={100}
              value={muted ? 0 : volume}
              onChange={(e) => handleVolumeChange(Number(e.currentTarget.value))}
              className="player-volume-bar"
            />

            <button
              onClick={() => setActiveMenu(activeMenu === "audio" ? null : "audio")}
              disabled={!trackMap || trackMap.audioOptions.length <= 1}
              title="Audio track"
            >
              🎵
            </button>
            <button onClick={() => setActiveMenu(activeMenu === "subtitles" ? null : "subtitles")} title="Subtitles">
              💬
            </button>
            <button onClick={toggleFullscreen} title={isFullscreen ? "Exit fullscreen" : "Fullscreen"}>
              {isFullscreen ? "⤡" : "⤢"}
            </button>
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
