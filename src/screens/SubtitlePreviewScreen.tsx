import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { invoke } from "@tauri-apps/api/core";
import { init, destroy, command, listenEvents, type MpvConfig } from "tauri-plugin-libmpv-api";
import { buildSubtitleMpvOptions, type SubtitleAppearance } from "../lib/settingsStore";
import { useSubtitleAppearanceSettings } from "../lib/useSubtitleAppearanceSettings";
import { teardownPlayer } from "../lib/mpvPlayer";
import { useMpvVideoRect } from "../components/player/useMpvVideoRect";
import { useWindowFullscreen } from "../components/player/useWindowFullscreen";
import SubtitleAppearanceControls from "../components/settings/SubtitleAppearanceControls";
import { selectClass } from "../components/settings/shared";
import "./PlayerScreen.css";

type SampleKind = "srt" | "ass";

/** Frame shapes, as the lavfi source's own size — mpv letterboxes it into the stage exactly as it would real content. */
const FRAME_SIZES: Array<{ label: string; size: string }> = [
  { label: "16:9", size: "1920x1080" },
  { label: "21:9", size: "2560x1080" },
  { label: "4:3", size: "1440x1080" },
  { label: "1:1", size: "1080x1080" },
];

/**
 * Backdrops, as ffmpeg lavfi source filters (libmpv-2.dll is built with
 * lavfi, so mpv generates these itself — no media file or server needed).
 * Light and color bars are there to check outline/background readability
 * against more than just black.
 */
const BACKDROPS: Array<{ label: string; source: string }> = [
  { label: "Dark", source: "color=c=0x1e1e1e" },
  { label: "Light", source: "color=c=0xe6e6e6" },
  { label: "Color bars", source: "smptehdbars" },
];

function backdropUrl(backdropIndex: number, sizeIndex: number): string {
  // Low frame rate: the frame never changes, so there's nothing to gain
  // from rendering it at 24+ fps. loop-file keeps it going past d=.
  return `av://lavfi:${BACKDROPS[backdropIndex].source}:s=${FRAME_SIZES[sizeIndex].size}:r=10:d=3600`;
}

/**
 * The appearance as mpv `set` commands' string values. sub-font is always
 * present (unlike buildSubtitleMpvOptions, which omits it to leave mpv's
 * default alone at startup) so clearing the font field live actually
 * reverts it, instead of leaving the last typed font applied.
 */
function toMpvSetValues(appearance: SubtitleAppearance): Record<string, string> {
  const values: Record<string, string> = { "sub-font": "sans-serif" };
  for (const [key, value] of Object.entries(buildSubtitleMpvOptions(appearance))) {
    values[key] = typeof value === "boolean" ? (value ? "yes" : "no") : String(value);
  }
  return values;
}

/**
 * Sends mpv property changes serialized, latest-wins per property — the
 * same reasoning as useMpvVideoRect: the plugin's IPC calls run with no
 * ordering between them, so a fast slider drag could otherwise land an
 * older value after a newer one and leave the preview showing a stale
 * setting.
 */
function createPropertyQueue() {
  const pending = new Map<string, string>();
  let running = false;
  async function drain() {
    running = true;
    while (pending.size > 0) {
      const [key, value] = pending.entries().next().value as [string, string];
      pending.delete(key);
      await command("set", [key, value]).catch((e) => console.error("[subtitle-preview] set failed", key, value, e));
    }
    running = false;
  }
  return {
    set(key: string, value: string) {
      pending.set(key, value);
      if (!running) void drain();
    },
  };
}

/**
 * Live subtitle appearance editor: mpv plays a generated blank backdrop
 * with a sample subtitle loaded, and a side panel of the same controls as
 * Settings → Subtitle appearance. Every edit is both saved and pushed
 * straight into mpv's sub-* properties, which mpv re-renders immediately —
 * so what shows here is mpv's own renderer, not an approximation of it.
 *
 * Shares the player's rendering setup (mpv as a native child beneath a
 * transparent webview, fitted to a placeholder div via useMpvVideoRect) but
 * none of its playback logic, so it isn't built on PlayerScreen itself.
 * No auth gate: nothing here touches the Jellyfin server.
 */
export default function SubtitlePreviewScreen() {
  const navigate = useNavigate();
  const { appearance, loading, saveState, persistAppearance } = useSubtitleAppearanceSettings();
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [closing, setClosing] = useState(false);
  const [sample, setSample] = useState<SampleKind>("srt");
  const [backdropIndex, setBackdropIndex] = useState(0);
  const [sizeIndex, setSizeIndex] = useState(0);
  const { isFullscreen, isFullscreenRef, toggleFullscreen } = useWindowFullscreen();

  const videoRectRef = useRef<HTMLDivElement>(null);
  const [queue] = useState(createPropertyQueue);
  // Sample file paths from prepare_subtitle_preview, and which one to load —
  // read by the file-loaded listener, which is registered once.
  const samplePathsRef = useRef<{ srt_path: string; ass_path: string } | null>(null);
  const sampleRef = useRef<SampleKind>("srt");
  // Last values sent to mpv, so an edit only sends what actually changed.
  const appliedRef = useRef<Record<string, string>>({});
  const tornDownRef = useRef(false);

  // Init mpv once settings are loaded (the initial options carry the saved
  // appearance), then load the backdrop. Each loadfile — this one and the
  // reloads below — gets the sample added from the "file-loaded" listener,
  // since mpv drops a file's external subtitles when the next one loads.
  useEffect(() => {
    if (loading) return;
    let cancelled = false;
    let unlisten: (() => void) | undefined;

    (async () => {
      try {
        samplePathsRef.current = await invoke<{ srt_path: string; ass_path: string }>("prepare_subtitle_preview");
        // Subscribed before init() — see listenForFileLoaded for why.
        unlisten = await listenEvents((event) => {
          if (event.event !== "file-loaded") return;
          const paths = samplePathsRef.current;
          if (!paths) return;
          const path = sampleRef.current === "ass" ? paths.ass_path : paths.srt_path;
          command("sub-add", [path, "select"]).catch((e) => console.error("[subtitle-preview] sub-add failed", e));
        });
        if (cancelled) {
          unlisten();
          return;
        }

        await destroy().catch(() => {});
        const config: MpvConfig = {
          initialOptions: {
            vo: "gpu-next",
            "keep-open": "yes",
            "force-window": "yes",
            "loop-file": "inf",
            "osd-level": 0,
            "sub-auto": "no",
            ...buildSubtitleMpvOptions(appearance),
          },
          observedProperties: [],
        };
        await init(config);
        if (cancelled) {
          await destroy().catch(() => {});
          return;
        }
        appliedRef.current = toMpvSetValues(appearance);
        await command("loadfile", [backdropUrl(0, 0)]);
        if (!cancelled) setStatus("ready");
      } catch (err) {
        if (!cancelled) {
          setStatus("error");
          setErrorMessage(err instanceof Error ? err.message : String(err));
        }
      }
    })();

    return () => {
      cancelled = true;
      unlisten?.();
    };
    // Once, after the settings load — later appearance edits go through
    // the property queue below instead of re-initializing mpv.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading]);

  // Push appearance edits into mpv live.
  useEffect(() => {
    if (status !== "ready") return;
    const next = toMpvSetValues(appearance);
    for (const [key, value] of Object.entries(next)) {
      if (appliedRef.current[key] !== value) queue.set(key, value);
    }
    appliedRef.current = next;
  }, [appearance, status, queue]);

  // Backdrop/frame/sample changes reload the backdrop; the file-loaded
  // listener adds whichever sample is current. Skips the first ready
  // render, whose loadfile the init effect already sent.
  const loadedSourceRef = useRef({ backdropIndex: 0, sizeIndex: 0, sample: "srt" as SampleKind });
  useEffect(() => {
    sampleRef.current = sample;
    if (status !== "ready") return;
    const last = loadedSourceRef.current;
    if (last.backdropIndex === backdropIndex && last.sizeIndex === sizeIndex && last.sample === sample) return;
    loadedSourceRef.current = { backdropIndex, sizeIndex, sample };
    command("loadfile", [backdropUrl(backdropIndex, sizeIndex)]).catch((e) =>
      console.error("[subtitle-preview] loadfile failed", e),
    );
  }, [backdropIndex, sizeIndex, sample, status]);

  useMpvVideoRect(videoRectRef, status === "ready");

  // Transparent page while mpv is up, so the video shows through — same
  // mechanism as PlayerScreen (App.css's body.player-active).
  useLayoutEffect(() => {
    document.body.classList.toggle("player-active", !closing);
    return () => {
      document.body.classList.remove("player-active");
    };
  }, [closing]);

  // Hides the custom titlebar in fullscreen — same class PlayerScreen sets.
  useLayoutEffect(() => {
    document.body.classList.toggle("player-fullscreen", isFullscreen);
    return () => {
      document.body.classList.remove("player-fullscreen");
    };
  }, [isFullscreen]);

  async function handleClose() {
    if (tornDownRef.current) return;
    setClosing(true);
    tornDownRef.current = true;
    await teardownPlayer(isFullscreenRef.current);
    navigate(-1);
  }

  // Tear down if left any other way (e.g. the mouse's back button).
  useEffect(() => {
    return () => {
      // Value at unmount time on purpose — see PlayerScreen's same cleanup.
      // eslint-disable-next-line react-hooks/exhaustive-deps
      if (!tornDownRef.current) void teardownPlayer(isFullscreenRef.current);
    };
  }, [isFullscreenRef]);

  // Esc leaves fullscreen first, then closes; F toggles fullscreen unless
  // typing in a field (the font input) or using a dropdown.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.altKey || e.metaKey || e.repeat) return;
      if (e.key === "Escape") {
        if (isFullscreenRef.current) void toggleFullscreen();
        else void handleClose();
        return;
      }
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "SELECT")) return;
      if (e.key === "f" || e.key === "F") {
        e.preventDefault();
        void toggleFullscreen();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div
      className={`fixed inset-x-0 bottom-0 ${isFullscreen ? "top-0" : "top-8"} ${closing ? "bg-black" : "bg-transparent"}`}
    >
      {/* Transparent placeholder mpv's video is fitted to (useMpvVideoRect)
          — the whole stage, with the options floating over it. Double-click
          toggles fullscreen, like the player. */}
      <div ref={videoRectRef} className="absolute inset-0" onDoubleClick={() => void toggleFullscreen()}>
        {status === "error" && (
          <div className="absolute inset-0 flex items-center justify-center p-8 text-center text-sm text-text-muted">
            Couldn't start the preview: {errorMessage}
          </div>
        )}
      </div>

      {/* Back button and title exactly where the player has them — its
          top bar. No scrim, for the same reason as the bottom row below
          (and the styled sample's sign line sits up here). */}
      <div className="player-controls-top" style={{ background: "none" }}>
        <button className="player-icon-btn" onClick={handleClose} aria-label="Back">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M15 18l-6-6 6-6" />
          </svg>
        </button>
        <div className="player-title-block">
          <h1 className="player-title">Subtitle preview</h1>
        </div>
      </div>

      {/* Fullscreen sits exactly where it does in the player — the right
          end of the bottom transport row. No scrim behind it (unlike the
          player's bar), since a darkened band would skew how readable the
          subtitle above it looks. */}
      <div className="player-controls-bottom" style={{ background: "none" }}>
        {/* Inline, not a justify-end class: PlayerScreen.css's unlayered
            space-between would win over the Tailwind utility, and with a
            single child that puts the button at the left. */}
        <div className="player-transport-row" style={{ justifyContent: "flex-end" }}>
          <button
            className="player-icon-btn"
            onClick={() => void toggleFullscreen()}
            aria-label={isFullscreen ? "Exit fullscreen" : "Fullscreen"}
            title={isFullscreen ? "Exit fullscreen (F)" : "Fullscreen (F)"}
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

      {/* Floating, translucent, and only as tall as its content (capped,
          scrolling past that, clear of the fullscreen button below) so the
          frame stays visible around it. */}
      <aside className="absolute right-4 top-4 flex max-h-[min(680px,calc(100%-6rem))] w-[340px] flex-col overflow-hidden rounded-xl border border-border/70 bg-bg/80 shadow-2xl">
        <div className="border-b border-border/70 px-5 py-4">
          <h2 className="font-serif text-lg font-medium tracking-tight text-text">Subtitle appearance</h2>
        </div>

        <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto p-5">
          <div className="grid grid-cols-2 gap-3">
            <div className="col-span-2 flex flex-col gap-1.5">
              <span className="text-sm font-medium text-text-muted">Sample subtitle</span>
              <div className="grid grid-cols-2 gap-1 rounded-lg border border-border bg-surface p-1">
                {(
                  [
                    ["srt", "Plain (SRT)"],
                    ["ass", "Styled (ASS)"],
                  ] as const
                ).map(([kind, label]) => (
                  <button
                    key={kind}
                    onClick={() => setSample(kind)}
                    className={`rounded-md px-2 py-1.5 text-sm transition-colors ${
                      sample === kind ? "bg-accent/15 text-accent" : "text-text-muted hover:text-text"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <label className="flex flex-col gap-1.5">
              <span className="text-sm font-medium text-text-muted">Backdrop</span>
              <select
                value={backdropIndex}
                onChange={(e) => setBackdropIndex(Number(e.currentTarget.value))}
                className={`${selectClass} py-1 text-sm`}
              >
                {BACKDROPS.map(({ label }, i) => (
                  <option key={label} value={i}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="text-sm font-medium text-text-muted">Frame</span>
              <select
                value={sizeIndex}
                onChange={(e) => setSizeIndex(Number(e.currentTarget.value))}
                className={`${selectClass} py-1 text-sm`}
              >
                {FRAME_SIZES.map(({ label }, i) => (
                  <option key={label} value={i}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {sample === "ass" && appearance.ass_override === "no" && (
            <p className="text-xs text-text-faint">
              The styled sample keeps its own look with handling set to “no” — pick another mode below to see the
              overrides apply.
            </p>
          )}

          {!loading && (
            <div className="flex flex-col gap-5 border-t border-border pt-5">
              <SubtitleAppearanceControls appearance={appearance} onChange={persistAppearance} compact />
            </div>
          )}
        </div>

        <p className="border-t border-border/70 px-5 py-3 text-xs text-text-faint" aria-live="polite">
          {saveState === "saving" && "Saving…"}
          {saveState === "saved" && "Saved."}
          {saveState === "error" && "Couldn't save settings."}
          {saveState === "idle" && "Changes save automatically."}
        </p>
      </aside>
    </div>
  );
}
