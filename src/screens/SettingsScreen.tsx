import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { getVersion } from "@tauri-apps/api/app";
import { useAuth } from "../lib/AuthContext";
import {
  getSettings,
  saveSettings,
  applyAccentColor,
  DEFAULT_SETTINGS,
  LANGUAGE_OPTIONS,
  FONT_FAMILY_OPTIONS,
  ACCENT_COLOR_PRESETS,
  type AppSettings,
  type SubtitleAppearance,
  type AssOverrideMode,
} from "../lib/settingsStore";
import {
  getUserConfiguration,
  updateUserConfiguration,
  getUserInfo,
  SubtitlePlaybackMode,
  SUBTITLE_MODE_LABELS,
  type UserConfiguration,
  type UserInfo,
} from "../lib/jellyfinUserPrefs";
import {
  getArrConfig,
  saveArrConfig,
  getSonarrApiKey,
  saveSonarrApiKey,
  deleteSonarrApiKey,
  getRadarrApiKey,
  saveRadarrApiKey,
  deleteRadarrApiKey,
  getSeerrApiKey,
  saveSeerrApiKey,
  deleteSeerrApiKey,
  getProwlarrApiKey,
  saveProwlarrApiKey,
  deleteProwlarrApiKey,
  splitAddressAndPort,
  composeBaseUrl,
  ARR_DEFAULT_PORTS,
  type ArrConfig,
  type ArrServerConfig,
} from "../lib/arrConfigStore";
import {
  testConnection as testSonarrConnection,
  SonarrUnreachableError,
  SonarrUnauthorizedError,
} from "../lib/sonarr";
import {
  testConnection as testRadarrConnection,
  RadarrUnreachableError,
  RadarrUnauthorizedError,
} from "../lib/radarr";
import {
  testConnection as testSeerrConnection,
  SeerrUnreachableError,
  SeerrUnauthorizedError,
} from "../lib/seerr";
import {
  testConnection as testProwlarrConnection,
  ProwlarrUnreachableError,
  ProwlarrUnauthorizedError,
} from "../lib/prowlarr";
import Button from "../components/ui/Button";

/**
 * Covers two distinct kinds of settings, kept clearly separated in the UI:
 * - This app's own local, client-only prefs (subtitle rendering/appearance
 *   — no Jellyfin server equivalent), via lib/settingsStore.ts.
 * - The signed-in user's actual Jellyfin account preferences
 *   (UserConfiguration — audio/subtitle language, subtitle mode, remember
 *   selections, autoplay next episode), via lib/jellyfinUserPrefs.ts. These
 *   live on the server and are shared with every other Jellyfin client the
 *   user signs into — same object the official web client's Playback/
 *   Display preference pages edit.
 *
 * Laid out as a menu of subsections (matching the Home/Library "Editorial
 * Cinema" identity — serif headings, pill actions, warm dark surfaces)
 * rather than one long scrolling form, with the global search bar hidden
 * for this route (see AppShell) since it has no role here. The app's
 * regular back button (also from AppShell) backs out of a subsection to
 * the menu, then out of Settings entirely — no second, Settings-only back
 * control. About has no settings of its own, so it's a static footer on
 * the menu rather than a subsection.
 */

type SectionId = "playback" | "subtitles" | "appearance" | "connections" | "account";

interface SectionDef {
  id: SectionId;
  title: string;
  description: string;
  icon: ReactNode;
}

const SECTIONS: SectionDef[] = [
  {
    id: "playback",
    title: "Playback",
    description: "Audio, subtitle language, and autoplay — synced to your Jellyfin account.",
    icon: (
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
        <path d="M3 2.5v11l10-5.5-10-5.5z" fill="currentColor" stroke="none" />
      </svg>
    ),
  },
  {
    id: "subtitles",
    title: "Subtitle appearance",
    description: "Font, size, color, and styled (ASS/SSA) subtitle overrides.",
    icon: (
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
        <rect x="3" y="5" width="18" height="14" rx="2" />
        <path d="M6 14h4M12 14h6M6 10h12" strokeWidth="1.6" />
      </svg>
    ),
  },
  {
    id: "appearance",
    title: "Appearance",
    description: "Pick the app's accent color.",
    icon: (
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
        <circle cx="12" cy="12" r="8.5" />
        <path d="M12 3.5v17M3.5 12h17" strokeWidth="1.4" opacity="0.5" />
      </svg>
    ),
  },
  {
    id: "connections",
    title: "Server connections",
    description: "Connect Sonarr, Radarr, Seerr, and Prowlarr to manage monitoring, searches, requests, and indexers from JellyPlayerr.",
    icon: (
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
        <rect x="3" y="4" width="18" height="7" rx="1.5" />
        <rect x="3" y="13" width="18" height="7" rx="1.5" />
        <path d="M7 7.5h.01M7 16.5h.01" strokeWidth="2.2" />
      </svg>
    ),
  },
  {
    id: "account",
    title: "Account",
    description: "Server connection and sign-out.",
    icon: (
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
        <circle cx="12" cy="8" r="3.5" />
        <path d="M4.5 20c1.4-3.6 4.4-5.5 7.5-5.5s6.1 1.9 7.5 5.5" />
      </svg>
    ),
  },
];

/** Section menu card — same editorial card language as the Library view's view cards. */
function SectionCard({ section, onOpen }: { section: SectionDef; onOpen: () => void }) {
  return (
    <button
      onClick={onOpen}
      className="group flex items-center gap-4 rounded-xl border border-border bg-surface px-5 py-4 text-left transition-all duration-150 hover:-translate-y-0.5 hover:border-accent/60 hover:bg-surface-raised"
    >
      <div className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-full bg-accent/15 text-accent">
        {section.icon}
      </div>
      <div className="min-w-0 flex-1">
        <p className="font-serif text-lg font-medium tracking-tight text-text">{section.title}</p>
        <p className="truncate text-sm text-text-muted">{section.description}</p>
      </div>
      <svg
        width="16"
        height="16"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        className="flex-shrink-0 text-text-faint transition-colors group-hover:text-accent"
      >
        <path d="M9 18l6-6-6-6" />
      </svg>
    </button>
  );
}

/** Subsection title — the app's own back button (AppShell) handles returning to the menu. */
function SectionHeader({ title }: { title: string }) {
  return <h1 className="font-serif text-2xl font-medium tracking-tight text-text">{title}</h1>;
}

/**
 * Small "(i)" trigger that reveals a popover of explanatory text on hover
 * or keyboard focus. Used next to controls whose options are named after
 * the underlying technical values (e.g. mpv property values) rather than
 * plain-language labels, so the meaning still needs to live somewhere.
 */
function InfoTooltip({ label, children }: { label: string; children: ReactNode }) {
  return (
    <span className="group relative inline-flex">
      <button
        type="button"
        aria-label={label}
        className="flex h-4 w-4 items-center justify-center rounded-full border border-text-faint/50 text-[10px] leading-none text-text-faint transition-colors hover:border-accent hover:text-accent focus-visible:border-accent focus-visible:text-accent"
      >
        i
      </button>
      <span
        role="tooltip"
        className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-2 w-72 -translate-x-1/2 rounded-lg border border-border bg-surface-raised p-3 text-xs leading-relaxed text-text-muted opacity-0 shadow-lg transition-opacity group-hover:opacity-100 group-focus-within:opacity-100"
      >
        {children}
      </span>
    </span>
  );
}

const selectClass =
  "rounded-lg border border-border bg-surface px-3 py-2 text-text outline-none transition-colors focus:border-accent";

function PlaybackSection() {
  const { session } = useAuth();
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [loading, setLoading] = useState(true);
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "error">("idle");

  const [serverConfig, setServerConfig] = useState<UserConfiguration | null>(null);
  const [serverConfigLoading, setServerConfigLoading] = useState(true);
  const [serverSaveState, setServerSaveState] = useState<"idle" | "saving" | "saved" | "error">("idle");

  useEffect(() => {
    getSettings()
      .then(setSettings)
      .catch(() => setSettings(DEFAULT_SETTINGS))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (!session) return;
    getUserConfiguration(session.api, session.userId)
      .then(setServerConfig)
      .catch(() => setServerConfig(null))
      .finally(() => setServerConfigLoading(false));
  }, [session]);

  async function persistServerConfig(patch: Partial<UserConfiguration>) {
    if (!session || !serverConfig) return;
    const next = { ...serverConfig, ...patch };
    setServerConfig(next);
    setServerSaveState("saving");
    try {
      await updateUserConfiguration(session.api, session.userId, next);
      setServerSaveState("saved");
      setTimeout(() => setServerSaveState((s) => (s === "saved" ? "idle" : s)), 1500);
    } catch {
      setServerSaveState("error");
    }
  }

  async function persist(next: AppSettings) {
    setSettings(next);
    setSaveState("saving");
    try {
      await saveSettings(next);
      setSaveState("saved");
      setTimeout(() => setSaveState((s) => (s === "saved" ? "idle" : s)), 1500);
    } catch {
      setSaveState("error");
    }
  }

  return (
    <div className="flex flex-col gap-10">
      <SectionHeader title="Playback" />

      <section className="flex flex-col gap-4">
        <div>
          <h2 className="text-sm font-semibold uppercase tracking-wide text-text-muted">
            Jellyfin account preferences
          </h2>
          <p className="mt-1.5 text-xs text-text-faint">
            Stored on your Jellyfin account, not just this app — these are the same settings the
            official Jellyfin web client's Playback/Display preferences edit, and they follow you to
            any other Jellyfin client you sign into.
          </p>
        </div>

        {serverConfigLoading ? (
          <p className="text-sm text-text-muted">Loading…</p>
        ) : !serverConfig ? (
          <p className="text-sm text-danger">Couldn't load your Jellyfin account preferences.</p>
        ) : (
          <div className="flex flex-col gap-4 rounded-xl border border-border bg-surface p-5">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <label htmlFor="server-audio-lang" className="text-sm font-medium text-text-muted">
                  Audio language preference
                </label>
                <select
                  id="server-audio-lang"
                  value={serverConfig.AudioLanguagePreference ?? ""}
                  onChange={(e) =>
                    persistServerConfig({ AudioLanguagePreference: e.currentTarget.value || null })
                  }
                  className={selectClass}
                >
                  <option value="">None</option>
                  {LANGUAGE_OPTIONS.map(([code, label]) => (
                    <option key={code} value={code}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-col gap-1.5">
                <label htmlFor="server-subtitle-lang" className="text-sm font-medium text-text-muted">
                  Subtitle language preference
                </label>
                <select
                  id="server-subtitle-lang"
                  value={serverConfig.SubtitleLanguagePreference ?? ""}
                  onChange={(e) =>
                    persistServerConfig({ SubtitleLanguagePreference: e.currentTarget.value || null })
                  }
                  className={selectClass}
                >
                  <option value="">None</option>
                  {LANGUAGE_OPTIONS.map(([code, label]) => (
                    <option key={code} value={code}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-col gap-1.5 sm:col-span-2">
                <label htmlFor="server-subtitle-mode" className="text-sm font-medium text-text-muted">
                  Subtitle mode
                </label>
                <select
                  id="server-subtitle-mode"
                  value={serverConfig.SubtitleMode ?? SubtitlePlaybackMode.Default}
                  onChange={(e) =>
                    persistServerConfig({ SubtitleMode: e.currentTarget.value as SubtitlePlaybackMode })
                  }
                  className={selectClass}
                >
                  {Object.values(SubtitlePlaybackMode).map((mode) => (
                    <option key={mode} value={mode}>
                      {SUBTITLE_MODE_LABELS[mode]}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex flex-col gap-2.5 border-t border-border pt-4">
              <label className="flex items-center gap-2 text-sm text-text">
                <input
                  type="checkbox"
                  checked={serverConfig.PlayDefaultAudioTrack ?? false}
                  onChange={(e) => persistServerConfig({ PlayDefaultAudioTrack: e.currentTarget.checked })}
                />
                Play default audio track regardless of language
              </label>

              <label className="flex items-center gap-2 text-sm text-text">
                <input
                  type="checkbox"
                  checked={serverConfig.RememberAudioSelections ?? false}
                  onChange={(e) => persistServerConfig({ RememberAudioSelections: e.currentTarget.checked })}
                />
                Remember audio track selection for each series
              </label>

              <label className="flex items-center gap-2 text-sm text-text">
                <input
                  type="checkbox"
                  checked={serverConfig.RememberSubtitleSelections ?? false}
                  onChange={(e) => persistServerConfig({ RememberSubtitleSelections: e.currentTarget.checked })}
                />
                Remember subtitle selection for each series
              </label>

              <label className="flex items-center gap-2 text-sm text-text">
                <input
                  type="checkbox"
                  checked={serverConfig.EnableNextEpisodeAutoPlay ?? false}
                  onChange={(e) => persistServerConfig({ EnableNextEpisodeAutoPlay: e.currentTarget.checked })}
                />
                Automatically play next episode
              </label>
            </div>

            <p className="text-xs text-text-faint" aria-live="polite">
              {serverSaveState === "saving" && "Saving to your Jellyfin account…"}
              {serverSaveState === "saved" && "Saved to your Jellyfin account."}
              {serverSaveState === "error" && "Couldn't save to your Jellyfin account."}
            </p>
          </div>
        )}
      </section>

      <section className="flex flex-col gap-4">
        <div>
          <h2 className="text-sm font-semibold uppercase tracking-wide text-text-muted">
            JellyPlayerr playback (this app only)
          </h2>
          <p className="mt-1.5 text-xs text-text-faint">
            These only apply in JellyPlayerr and aren't part of your Jellyfin account — use them as a
            local fallback when the account-level preference above doesn't match a track on a given title.
          </p>
        </div>

        {loading ? (
          <p className="text-sm text-text-muted">Loading…</p>
        ) : (
          <div className="flex flex-col gap-4 rounded-xl border border-border bg-surface p-5">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <label htmlFor="preferred-audio" className="text-sm font-medium text-text-muted">
                  Preferred audio language
                </label>
                <select
                  id="preferred-audio"
                  value={settings.preferred_audio_language ?? ""}
                  onChange={(e) =>
                    persist({ ...settings, preferred_audio_language: e.currentTarget.value || null })
                  }
                  className={selectClass}
                >
                  <option value="">Use server/title default</option>
                  {LANGUAGE_OPTIONS.map(([code, label]) => (
                    <option key={code} value={code}>
                      {label}
                    </option>
                  ))}
                </select>
                <p className="text-xs text-text-faint">
                  Used when a title has more than one audio track and doesn't already have its own
                  default set.
                </p>
              </div>

              <div className="flex flex-col gap-1.5">
                <label htmlFor="preferred-subtitle" className="text-sm font-medium text-text-muted">
                  Preferred subtitle language
                </label>
                <select
                  id="preferred-subtitle"
                  value={settings.preferred_subtitle_language ?? ""}
                  onChange={(e) =>
                    persist({ ...settings, preferred_subtitle_language: e.currentTarget.value || null })
                  }
                  disabled={settings.subtitles_default_off}
                  className={`${selectClass} disabled:opacity-50`}
                >
                  <option value="">Use server/title default</option>
                  {LANGUAGE_OPTIONS.map(([code, label]) => (
                    <option key={code} value={code}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <label className="flex items-center gap-2 border-t border-border pt-4 text-sm text-text">
              <input
                type="checkbox"
                checked={settings.subtitles_default_off}
                onChange={(e) => persist({ ...settings, subtitles_default_off: e.currentTarget.checked })}
              />
              Always start playback with subtitles off
            </label>

            <div className="flex flex-col gap-1.5">
              <label className="flex items-center gap-2 text-sm text-text">
                <input
                  type="checkbox"
                  checked={settings.skip_intro_outro}
                  onChange={(e) => persist({ ...settings, skip_intro_outro: e.currentTarget.checked })}
                />
                Show a "Skip Intro" / "Skip Credits" button when one is detected
              </label>
              <p className="text-xs text-text-faint">
                Relies on your Jellyfin server detecting intros/credits (Media Segments) — has no
                effect if your server doesn't have a segment provider installed.
              </p>
            </div>

            <div className="flex flex-col gap-1.5">
              <label className="flex items-center gap-2 text-sm text-text">
                <input
                  type="checkbox"
                  checked={settings.normalize_downmix}
                  onChange={(e) => persist({ ...settings, normalize_downmix: e.currentTarget.checked })}
                />
                Normalize surround audio when downmixing to stereo
              </label>
              <p className="text-xs text-text-faint">
                Prevents clipping when 5.1/7.1 audio is played on stereo speakers or headphones, but
                makes it quieter — matches Jellyfin Media Player's "Normalize audio". Takes effect on
                the next video you play.
              </p>
            </div>

            <p className="text-xs text-text-faint" aria-live="polite">
              {saveState === "saving" && "Saving…"}
              {saveState === "saved" && "Saved."}
              {saveState === "error" && "Couldn't save settings."}
            </p>
          </div>
        )}
      </section>
    </div>
  );
}

/**
 * Fakes a text outline of the given size/color as a ring of 8 text-shadows
 * (N/S/E/W plus the 4 diagonals) — not CSS `-webkit-text-stroke`, which
 * clips glyphs oddly at the font sizes subtitles use.
 */
function textStrokeShadow(sizePx: number, color: string): string {
  const offsets = [
    [0, -sizePx],
    [0, sizePx],
    [-sizePx, 0],
    [sizePx, 0],
    [-sizePx, -sizePx],
    [sizePx, -sizePx],
    [-sizePx, sizePx],
    [sizePx, sizePx],
  ];
  return offsets.map(([dx, dy]) => `${dx}px ${dy}px 0 ${color}`).join(", ");
}

/** Common video frame shapes, so the preview can match the user's actual content instead of an arbitrary box. */
const PREVIEW_ASPECT_RATIOS: Array<{ label: string; ratio: number }> = [
  { label: "16:9 (most TV/web video)", ratio: 16 / 9 },
  { label: "21:9 (ultrawide/cinematic)", ratio: 21 / 9 },
  { label: "4:3 (older TV)", ratio: 4 / 3 },
  { label: "1:1 (square)", ratio: 1 },
];

/**
 * Mock "video frame" with a live-rendered sample subtitle line, styled from
 * the same SubtitleAppearance the form below edits — so changes are visible
 * immediately instead of only after the next time playback starts. The
 * frame's own shape is adjustable (see PREVIEW_ASPECT_RATIOS) since mpv's
 * window — and therefore the subtitle's apparent size/position — looks
 * different at 16:9 vs. ultrawide vs. 4:3 content.
 *
 * Mirrors mpv's own geometry, not just the colors: mpv's sub-font-size is
 * in pixels against a reference OSD height of 720 (its default
 * sub-osd-height), and sub-pos is "distance from the top, as a % of frame
 * height" (0 = top, 100 = baseline sits at the very bottom). Scaling
 * font-size and bottom-offset by this frame's actual rendered pixel height
 * (tracked via ResizeObserver, since CSS aspect-ratio derives that height
 * from the available width rather than a fixed number) against that same
 * 720 reference keeps the preview's proportions matching what mpv will
 * actually draw during playback, not just a rough approximation.
 */
function SubtitlePreview({ appearance }: { appearance: SubtitleAppearance }) {
  const MPV_REFERENCE_HEIGHT = 720;
  const [aspectRatio, setAspectRatio] = useState(PREVIEW_ASPECT_RATIOS[0].ratio);
  const frameRef = useRef<HTMLDivElement>(null);
  const [frameHeight, setFrameHeight] = useState(220);

  useEffect(() => {
    const frame = frameRef.current;
    if (!frame) return;
    const observer = new ResizeObserver(([entry]) => setFrameHeight(entry.contentRect.height));
    observer.observe(frame);
    return () => observer.disconnect();
  }, []);

  const pxScale = frameHeight / MPV_REFERENCE_HEIGHT;
  const fontSizePx = appearance.font_size * appearance.scale * pxScale;
  // sub-pos is "% down from the top of the frame"; 100 sits at the very
  // bottom edge, so convert to a CSS bottom-offset for a bottom-anchored box.
  const bottomPercent = Math.max(0, 100 - appearance.vertical_position);

  const ass = appearance.ass_override;
  const showsOwnAssStyling = ass === "no" || ass === "scale";

  // Matches mpv's own sub-border-color behavior (per its manual): the
  // outline is ignored whenever the background box isn't fully
  // transparent, since a solid box behind the text makes an outline
  // redundant.
  const backgroundIsTransparent = appearance.background_color.slice(1, 3).toUpperCase() === "00";
  const borderSizePx = appearance.border_size * pxScale;
  const textOutline =
    backgroundIsTransparent && borderSizePx > 0
      ? textStrokeShadow(borderSizePx, appearance.border_color)
      : "0 1px 3px rgba(0,0,0,0.6)";

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm font-medium text-text-muted">Live preview</p>
        <select
          aria-label="Preview frame aspect ratio"
          value={aspectRatio}
          onChange={(e) => setAspectRatio(Number(e.currentTarget.value))}
          className={`${selectClass} py-1 text-sm`}
        >
          {PREVIEW_ASPECT_RATIOS.map(({ label, ratio }) => (
            <option key={label} value={ratio}>
              {label}
            </option>
          ))}
        </select>
      </div>
      <div
        ref={frameRef}
        className="relative mx-auto w-full overflow-hidden rounded-xl border border-border bg-black"
        style={{ aspectRatio, maxHeight: "60vh" }}
      >
        {/* Faint gradient stands in for a paused video frame. */}
        <div className="absolute inset-0 bg-gradient-to-br from-neutral-800/80 via-neutral-900 to-black" />

        <div
          className="absolute inset-x-0 flex justify-center px-6 text-center"
          style={{ bottom: `${bottomPercent}%`, transform: "translateY(50%)" }}
        >
          <span
            style={{
              fontFamily: appearance.font_family ?? "inherit",
              fontSize: `${fontSizePx}px`,
              fontWeight: appearance.bold ? 700 : 400,
              color: appearance.text_color,
              backgroundColor: appearance.background_color,
              padding: "0.1em 0.35em",
              borderRadius: "0.15em",
              lineHeight: 1.25,
              textShadow: textOutline,
              whiteSpace: "pre-line",
            }}
          >
            {showsOwnAssStyling
              ? "Styled (ASS) subtitles keep their own look —\nthis previews plain-text tracks only."
              : "Like this, the dog ran across the yard."}
          </span>
        </div>
      </div>
      {showsOwnAssStyling && (
        <p className="text-xs text-text-faint">
          With “{ass}” selected, styled (ASS/SSA) tracks won't actually look like this — only plain-text formats
          (SRT, etc.) do. Choose an override mode above (yes/force/strip) to preview styled tracks too.
        </p>
      )}
    </div>
  );
}

function SubtitleAppearanceSection() {
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [loading, setLoading] = useState(true);
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "error">("idle");

  useEffect(() => {
    getSettings()
      .then(setSettings)
      .catch(() => setSettings(DEFAULT_SETTINGS))
      .finally(() => setLoading(false));
  }, []);

  async function persist(next: AppSettings) {
    setSettings(next);
    setSaveState("saving");
    try {
      await saveSettings(next);
      setSaveState("saved");
      setTimeout(() => setSaveState((s) => (s === "saved" ? "idle" : s)), 1500);
    } catch {
      setSaveState("error");
    }
  }

  function persistAppearance(patch: Partial<SubtitleAppearance>) {
    persist({ ...settings, subtitle_appearance: { ...settings.subtitle_appearance, ...patch } });
  }

  if (loading) {
    return (
      <div className="flex flex-col gap-10">
        <SectionHeader title="Subtitle appearance" />
        <p className="text-text-muted">Loading…</p>
      </div>
    );
  }

  const appearance = settings.subtitle_appearance;
  // background_color is stored/sent to mpv as "#AARRGGBB"; <input type="color">
  // only handles "#RRGGBB", so alpha is edited as a separate 0-100 slider.
  const backgroundHex = `#${appearance.background_color.slice(-6)}`;
  const backgroundAlphaPercent = Math.round(
    (parseInt(appearance.background_color.slice(1, 3) || "00", 16) / 255) * 100,
  );

  function setBackgroundHex(hex: string) {
    const alphaHex = appearance.background_color.slice(1, 3) || "00";
    persistAppearance({ background_color: `#${alphaHex}${hex.replace("#", "")}` });
  }

  function setBackgroundAlphaPercent(percent: number) {
    const alphaHex = Math.round((percent / 100) * 255)
      .toString(16)
      .padStart(2, "0")
      .toUpperCase();
    persistAppearance({ background_color: `#${alphaHex}${appearance.background_color.slice(-6)}` });
  }

  return (
    <div className="flex flex-col gap-10">
      <SectionHeader title="Subtitle appearance" />

      <section className="flex flex-col gap-4">
        <p className="text-xs text-text-faint">
          Styled subtitle tracks (ASS/SSA — common on anime releases) carry their own font, size,
          color, and position baked into the file. These settings can override that styling instead
          of just the language.
        </p>

        <SubtitlePreview appearance={appearance} />

        <div className="flex flex-col gap-5 rounded-xl border border-border bg-surface p-5">
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center gap-1.5">
              <label htmlFor="ass-override" className="text-sm font-medium text-text-muted">
                Styled (ASS/SSA) subtitle handling
              </label>
              <InfoTooltip label="What these options mean">
                <dl className="flex flex-col gap-2">
                  <div>
                    <dt className="font-semibold text-text">no (default)</dt>
                    <dd>Respect the subtitle's own styling exactly as authored.</dd>
                  </div>
                  <div>
                    <dt className="font-semibold text-text">scale</dt>
                    <dd>Respect styling, but apply the font size/scale set below.</dd>
                  </div>
                  <div>
                    <dt className="font-semibold text-text">yes</dt>
                    <dd>Override font, size, and color below — but keep the subtitle's own on-screen positioning.</dd>
                  </div>
                  <div>
                    <dt className="font-semibold text-text">force</dt>
                    <dd>
                      Override everything below, including position. Most aggressive while still using the ASS
                      renderer — the track's own positioning tags are still active underneath, so this can
                      occasionally push a subtitle off-screen instead of just restyling it.
                    </dd>
                  </div>
                  <div>
                    <dt className="font-semibold text-text">strip</dt>
                    <dd>
                      Discard the subtitle's ASS tags and styling entirely and render it as plain text. The most
                      reliable way to force styling onto a broken or unreadable track, since there's no ASS
                      positioning left to conflict with it.
                    </dd>
                  </div>
                </dl>
              </InfoTooltip>
            </div>
            <select
              id="ass-override"
              value={appearance.ass_override}
              onChange={(e) => persistAppearance({ ass_override: e.currentTarget.value as AssOverrideMode })}
              className={selectClass}
            >
              <option value="no">no (default) — respect the subtitle's own styling</option>
              <option value="scale">scale — respect styling, apply my font size/scale</option>
              <option value="yes">yes — override font/size/color, keep positioning</option>
              <option value="force">force — override everything, including position</option>
              <option value="strip">strip — discard ASS styling, render as plain text</option>
            </select>
          </div>

          <div className="grid grid-cols-2 gap-5 border-t border-border pt-5">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="sub-font" className="text-sm font-medium text-text-muted">
                Font
              </label>
              <input
                id="sub-font"
                list="sub-font-options"
                value={appearance.font_family ?? ""}
                onChange={(e) => persistAppearance({ font_family: e.currentTarget.value || null })}
                placeholder="mpv default"
                className={selectClass}
              />
              <datalist id="sub-font-options">
                {FONT_FAMILY_OPTIONS.map((font) => (
                  <option key={font} value={font} />
                ))}
              </datalist>
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor="sub-size" className="text-sm font-medium text-text-muted">
                Font size ({appearance.font_size}px)
              </label>
              <input
                id="sub-size"
                type="range"
                min={20}
                max={100}
                value={appearance.font_size}
                onChange={(e) => persistAppearance({ font_size: Number(e.currentTarget.value) })}
                className="mt-2 accent-accent"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor="sub-scale" className="text-sm font-medium text-text-muted">
                Scale ({appearance.scale.toFixed(1)}×)
              </label>
              <input
                id="sub-scale"
                type="range"
                min={0.5}
                max={2}
                step={0.1}
                value={appearance.scale}
                onChange={(e) => persistAppearance({ scale: Number(e.currentTarget.value) })}
                className="mt-2 accent-accent"
              />
              <p className="text-xs text-text-faint">Also applies to styled subtitles mpv would otherwise leave alone.</p>
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor="sub-position" className="text-sm font-medium text-text-muted">
                Vertical position ({appearance.vertical_position}%)
              </label>
              <input
                id="sub-position"
                type="range"
                min={0}
                max={100}
                value={appearance.vertical_position}
                onChange={(e) => persistAppearance({ vertical_position: Number(e.currentTarget.value) })}
                className="mt-2 accent-accent"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor="sub-color" className="text-sm font-medium text-text-muted">
                Text color
              </label>
              <input
                id="sub-color"
                type="color"
                value={appearance.text_color}
                onChange={(e) => persistAppearance({ text_color: e.currentTarget.value })}
                className="h-9 w-full rounded-lg border border-border bg-surface"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor="sub-bg-color" className="text-sm font-medium text-text-muted">
                Background box ({backgroundAlphaPercent}% opacity)
              </label>
              <div className="flex gap-2">
                <input
                  id="sub-bg-color"
                  type="color"
                  value={backgroundHex}
                  onChange={(e) => setBackgroundHex(e.currentTarget.value)}
                  className="h-9 w-16 rounded-lg border border-border bg-surface"
                />
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={backgroundAlphaPercent}
                  onChange={(e) => setBackgroundAlphaPercent(Number(e.currentTarget.value))}
                  className="flex-1 accent-accent"
                />
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor="sub-border-color" className="text-sm font-medium text-text-muted">
                Outline color
              </label>
              <input
                id="sub-border-color"
                type="color"
                value={appearance.border_color}
                onChange={(e) => persistAppearance({ border_color: e.currentTarget.value })}
                className="h-9 w-full rounded-lg border border-border bg-surface"
              />
              <p className="text-xs text-text-faint">Ignored while the background box above has any opacity.</p>
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor="sub-border-size" className="text-sm font-medium text-text-muted">
                Outline size ({appearance.border_size}px)
              </label>
              <input
                id="sub-border-size"
                type="range"
                min={0}
                max={10}
                step={0.5}
                value={appearance.border_size}
                onChange={(e) => persistAppearance({ border_size: Number(e.currentTarget.value) })}
                className="mt-2 accent-accent"
              />
              <p className="text-xs text-text-faint">0 removes the outline entirely.</p>
            </div>
          </div>

          <div className="flex flex-col gap-3 border-t border-border pt-4">
            <label className="flex items-center gap-2 text-sm text-text">
              <input
                type="checkbox"
                checked={appearance.bold}
                onChange={(e) => persistAppearance({ bold: e.currentTarget.checked })}
              />
              Bold
            </label>

            <label className="flex items-center gap-2 text-sm text-text">
              <input
                type="checkbox"
                checked={appearance.ass_scale_border_and_shadow}
                onChange={(e) => persistAppearance({ ass_scale_border_and_shadow: e.currentTarget.checked })}
              />
              Scale styled (ASS/SSA) subtitles' own outline/shadow along with Scale above
            </label>
            <p className="-mt-1 text-xs text-text-faint">
              Only matters when styled subtitle handling above is set to respect the subtitle's own styling —
              the override modes replace the outline with "Outline size" instead.
            </p>
          </div>

          <p className="text-xs text-text-faint" aria-live="polite">
            {saveState === "saving" && "Saving…"}
            {saveState === "saved" && "Saved. Takes effect next time you start playback."}
            {saveState === "error" && "Couldn't save settings."}
          </p>
        </div>
      </section>
    </div>
  );
}

/**
 * Accent color picker — a curated swatch grid (ACCENT_COLOR_PRESETS) rather
 * than a free-form <input type="color">, so every option keeps a matching,
 * pre-picked hover shade and known-good contrast against the dark theme.
 * Applies live via applyAccentColor (CSS variable overrides) before the
 * save round-trip finishes, same immediate-feedback pattern as the
 * subtitle preview above.
 */
function AppearanceSection() {
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [loading, setLoading] = useState(true);
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "error">("idle");

  useEffect(() => {
    getSettings()
      .then(setSettings)
      .catch(() => setSettings(DEFAULT_SETTINGS))
      .finally(() => setLoading(false));
  }, []);

  async function selectColor(hex: string) {
    applyAccentColor(hex);
    const next = { ...settings, accent_color: hex };
    setSettings(next);
    setSaveState("saving");
    try {
      await saveSettings(next);
      setSaveState("saved");
      setTimeout(() => setSaveState((s) => (s === "saved" ? "idle" : s)), 1500);
    } catch {
      setSaveState("error");
    }
  }

  if (loading) {
    return (
      <div className="flex flex-col gap-10">
        <SectionHeader title="Appearance" />
        <p className="text-text-muted">Loading…</p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-10">
      <SectionHeader title="Appearance" />
      <section className="flex flex-col gap-4">
        <p className="text-xs text-text-faint">
          Changes JellyPlayerr's accent color — used for highlights, active states, and buttons
          throughout the app. Takes effect immediately.
        </p>

        <div className="rounded-xl border border-border bg-surface p-5">
          <div className="grid grid-cols-3 gap-3 sm:grid-cols-5">
            {ACCENT_COLOR_PRESETS.map((preset) => {
              const active = preset.color.toLowerCase() === settings.accent_color.toLowerCase();
              return (
                <button
                  key={preset.color}
                  type="button"
                  onClick={() => selectColor(preset.color)}
                  aria-pressed={active}
                  className={`flex flex-col items-center gap-2 rounded-lg border p-3 transition-colors ${
                    active ? "border-accent bg-accent/10" : "border-border hover:border-accent/50"
                  }`}
                >
                  <span
                    className="h-8 w-8 rounded-full border border-white/10"
                    style={{ backgroundColor: preset.color }}
                  />
                  <span className="text-xs text-text-muted">{preset.name}</span>
                </button>
              );
            })}
          </div>

          <p className="mt-4 text-xs text-text-faint" aria-live="polite">
            {saveState === "saving" && "Saving…"}
            {saveState === "saved" && "Saved."}
            {saveState === "error" && "Couldn't save settings."}
          </p>
        </div>
      </section>
    </div>
  );
}

type ConnectionTestState =
  | { status: "idle" }
  | { status: "testing" }
  | { status: "success"; version: string }
  | { status: "error"; message: string };

/** Shared shape ArrConnectionAccordionItem needs to read/write one integration's slice of ArrConfig. */
interface ArrIntegrationAdapter {
  name: string;
  /** What enabling this integration actually turns on in the rest of the app — shown under the card's heading. */
  enabledDescription: string;
  /** Short form of the same fact, for the enable checkbox's own label. */
  enabledLabel: string;
  /** This service's conventional port — pre-fills the port field and composes the default base_url with the shared address. */
  defaultPort: number;
  apiKeyHint: string;
  readConfig: (config: ArrConfig) => ArrServerConfig | null;
  writeConfig: (config: ArrConfig, next: ArrServerConfig) => ArrConfig;
  getApiKey: () => Promise<string | null>;
  saveApiKey: (apiKey: string) => Promise<void>;
  deleteApiKey: () => Promise<void>;
  testConnection: (baseUrl: string, apiKey: string) => Promise<{ version: string }>;
  isUnreachableError: (err: unknown) => boolean;
  isUnauthorizedError: (err: unknown) => boolean;
}

const SONARR_ADAPTER: ArrIntegrationAdapter = {
  name: "Sonarr",
  enabledDescription: "The Sonarr tab stays hidden until this is configured and enabled.",
  enabledLabel: "Enable the Sonarr tab and show detail-page controls",
  defaultPort: ARR_DEFAULT_PORTS.sonarr,
  apiKeyHint: "Found in Sonarr under Settings → General → Security",
  readConfig: (config) => config.sonarr,
  writeConfig: (config, next) => ({ ...config, sonarr: next }),
  getApiKey: getSonarrApiKey,
  saveApiKey: saveSonarrApiKey,
  deleteApiKey: deleteSonarrApiKey,
  testConnection: testSonarrConnection,
  isUnreachableError: (err) => err instanceof SonarrUnreachableError,
  isUnauthorizedError: (err) => err instanceof SonarrUnauthorizedError,
};

const RADARR_ADAPTER: ArrIntegrationAdapter = {
  name: "Radarr",
  enabledDescription: "The Radarr tab stays hidden until this is configured and enabled.",
  enabledLabel: "Enable the Radarr tab and show detail-page controls",
  defaultPort: ARR_DEFAULT_PORTS.radarr,
  apiKeyHint: "Found in Radarr under Settings → General → Security",
  readConfig: (config) => config.radarr,
  writeConfig: (config, next) => ({ ...config, radarr: next }),
  getApiKey: getRadarrApiKey,
  saveApiKey: saveRadarrApiKey,
  deleteApiKey: deleteRadarrApiKey,
  testConnection: testRadarrConnection,
  isUnreachableError: (err) => err instanceof RadarrUnreachableError,
  isUnauthorizedError: (err) => err instanceof RadarrUnauthorizedError,
};

/**
 * Unlike Sonarr/Radarr, Seerr has no dedicated nav tab (see the search
 * integration) — enabling it only turns on the "Not in your
 * library" section of search results. enabledDescription says so instead
 * of ArrConnectionAccordionItem's generic "the {name} tab stays hidden" copy, which
 * would be wrong here.
 */
const SEERR_ADAPTER: ArrIntegrationAdapter = {
  name: "Seerr",
  enabledDescription: "Search results stay Jellyfin-only until this is configured and enabled.",
  enabledLabel: "Enable Seerr results and requests in search",
  defaultPort: ARR_DEFAULT_PORTS.seerr,
  apiKeyHint: "Found in Seerr under Settings → General → API Key",
  readConfig: (config) => config.seerr,
  writeConfig: (config, next) => ({ ...config, seerr: next }),
  getApiKey: getSeerrApiKey,
  saveApiKey: saveSeerrApiKey,
  deleteApiKey: deleteSeerrApiKey,
  testConnection: testSeerrConnection,
  isUnreachableError: (err) => err instanceof SeerrUnreachableError,
  isUnauthorizedError: (err) => err instanceof SeerrUnauthorizedError,
};

/**
 * Prowlarr has no nav tab and no library-management workflow of its own —
 * enabling it only turns on the indexer status list on the Maintenance
 * page (see MaintenanceScreen), which is read-only (status + test button
 * per indexer, nothing to monitor/search/request). enabledDescription says
 * so instead of ArrConnectionAccordionItem's generic "the {name} tab" copy.
 */
const PROWLARR_ADAPTER: ArrIntegrationAdapter = {
  name: "Prowlarr",
  enabledDescription: "The Indexers list on the Maintenance page stays hidden until this is configured and enabled.",
  enabledLabel: "Enable the Indexers list on the Maintenance page",
  defaultPort: ARR_DEFAULT_PORTS.prowlarr,
  apiKeyHint: "Found in Prowlarr under Settings → General → Security",
  readConfig: (config) => config.prowlarr,
  writeConfig: (config, next) => ({ ...config, prowlarr: next }),
  getApiKey: getProwlarrApiKey,
  saveApiKey: saveProwlarrApiKey,
  deleteApiKey: deleteProwlarrApiKey,
  testConnection: testProwlarrConnection,
  isUnreachableError: (err) => err instanceof ProwlarrUnreachableError,
  isUnauthorizedError: (err) => err instanceof ProwlarrUnauthorizedError,
};

/**
 * One integration's connection accordion item — a collapsed single-line
 * header (icon-style initial badge, resolved address, enabled pill) that
 * expands to the full form (port, override toggle/address, API key,
 * enable toggle, test/save). Collapsed by default so four integrations
 * fit in far less space than one full card each; expanding is the only
 * way to reach the API key or override fields, matching the fact that
 * most visits here are "is this still on" glances rather than edits.
 *
 * Takes the currently-saved ArrConfig from the parent (which owns the
 * single shared load) and reports changes back up through onSaved, rather
 * than loading/saving the whole ArrConfig independently — that's what
 * caused the Sonarr/Radarr save-clobbers-the-other-one bug this component
 * replaces.
 *
 * The actual base_url saved is always composed from address + port (see
 * composeBaseUrl) — the address defaults to the shared one set above this
 * item, but a checkbox inside the expanded form lets it be overridden to a
 * different host for setups where a service doesn't live on the same box
 * as the rest of the arr stack.
 */
function ArrConnectionAccordionItem({
  adapter,
  config,
  sharedAddress,
  expanded,
  onToggle,
  onSaved,
}: {
  adapter: ArrIntegrationAdapter;
  config: ArrConfig;
  sharedAddress: string;
  expanded: boolean;
  onToggle: () => void;
  onSaved: (next: ArrConfig) => void;
}) {
  const saved = adapter.readConfig(config);
  const savedSplit = saved ? splitAddressAndPort(saved.base_url) : null;
  const initialOverridden = savedSplit !== null && savedSplit.address !== sharedAddress;

  const [loading, setLoading] = useState(true);
  const [overridden, setOverridden] = useState(initialOverridden);
  const [overrideAddress, setOverrideAddress] = useState(initialOverridden ? savedSplit!.address : "");
  const [port, setPort] = useState<number>(savedSplit?.port ?? adapter.defaultPort);
  const [apiKey, setApiKey] = useState("");
  const [apiKeyDirty, setApiKeyDirty] = useState(false);
  const [enabled, setEnabled] = useState(saved?.enabled ?? false);
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [testState, setTestState] = useState<ConnectionTestState>({ status: "idle" });

  useEffect(() => {
    adapter
      .getApiKey()
      .then((key) => setApiKey(key ?? ""))
      .catch(() => setApiKey(""))
      .finally(() => setLoading(false));
    // Only on mount — the API key lives in the OS keychain, separate from
    // the `config` prop, and isn't re-fetched just because a sibling
    // item's save round-trips a new `config` object through this one too.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const effectiveAddress = overridden ? overrideAddress : sharedAddress;
  const baseUrl = composeBaseUrl(effectiveAddress, port);

  async function handleTestConnection() {
    if (!effectiveAddress.trim() || !apiKey.trim()) {
      setTestState({ status: "error", message: "Enter both an address and an API key first." });
      return;
    }
    setTestState({ status: "testing" });
    try {
      const status = await adapter.testConnection(baseUrl, apiKey.trim());
      setTestState({ status: "success", version: status.version });
    } catch (err) {
      if (adapter.isUnauthorizedError(err) || adapter.isUnreachableError(err)) {
        setTestState({ status: "error", message: (err as Error).message });
      } else {
        setTestState({ status: "error", message: err instanceof Error ? err.message : "Connection failed." });
      }
    }
  }

  async function handleSave() {
    setSaveState("saving");
    try {
      const nextConfig = adapter.writeConfig(config, { base_url: baseUrl, enabled });
      await saveArrConfig(nextConfig);
      if (apiKeyDirty) {
        if (apiKey.trim()) {
          await adapter.saveApiKey(apiKey.trim());
        } else {
          await adapter.deleteApiKey();
        }
        setApiKeyDirty(false);
      }
      onSaved(nextConfig);
      setSaveState("saved");
      setTimeout(() => setSaveState((s) => (s === "saved" ? "idle" : s)), 1500);
    } catch {
      setSaveState("error");
    }
  }

  const idPrefix = adapter.name.toLowerCase();

  return (
    <div className="rounded-xl border border-border bg-surface">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={expanded}
        className="flex w-full items-center gap-3 px-4 py-3 text-left"
      >
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold text-text">{adapter.name}</span>
          <span className="block truncate font-mono text-xs text-text-faint">
            {baseUrl || "Not configured"}
            {overridden ? " · custom address" : ""}
          </span>
        </span>
        <span
          className={`flex-shrink-0 rounded-full px-2.5 py-1 text-[0.68rem] font-semibold ${
            enabled ? "bg-accent/15 text-accent" : "bg-surface-raised text-text-faint"
          }`}
        >
          {enabled ? "enabled" : "disabled"}
        </span>
        <svg
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          className={`flex-shrink-0 text-text-faint transition-transform ${expanded ? "rotate-90" : ""}`}
        >
          <path d="M9 18l6-6-6-6" />
        </svg>
      </button>

      {expanded && (
        <div className="flex flex-col gap-4 border-t border-border px-4 py-4">
          <p className="text-xs text-text-faint">
            Connect JellyPlayerr to a {adapter.name} instance to manage monitoring and run searches
            without leaving the app. {adapter.enabledDescription}
          </p>

          <div className="flex flex-wrap items-end gap-4">
            <div className="flex flex-col gap-1.5">
              <label htmlFor={`${idPrefix}-port`} className="text-sm font-medium text-text-muted">
                Port
              </label>
              <input
                id={`${idPrefix}-port`}
                type="number"
                value={port}
                onChange={(e) => {
                  setPort(Number(e.currentTarget.value) || adapter.defaultPort);
                  setTestState({ status: "idle" });
                }}
                className={`${selectClass} w-28`}
              />
            </div>

            <div className="flex min-w-[220px] flex-1 flex-col gap-1.5">
              <label htmlFor={`${idPrefix}-api-key`} className="text-sm font-medium text-text-muted">
                API key
              </label>
              <input
                id={`${idPrefix}-api-key`}
                type="password"
                value={loading ? "" : apiKey}
                onChange={(e) => {
                  setApiKey(e.currentTarget.value);
                  setApiKeyDirty(true);
                  setTestState({ status: "idle" });
                }}
                placeholder={loading ? "Loading…" : adapter.apiKeyHint}
                disabled={loading}
                autoComplete="off"
                className={`${selectClass} disabled:opacity-50`}
              />
            </div>
          </div>

          <label className="flex items-center gap-2 text-sm text-text">
            <input
              type="checkbox"
              checked={overridden}
              onChange={(e) => {
                setOverridden(e.currentTarget.checked);
                setTestState({ status: "idle" });
              }}
            />
            Use a different address for {adapter.name}
          </label>

          {overridden && (
            <div className="flex flex-col gap-1.5">
              <label htmlFor={`${idPrefix}-url`} className="text-sm font-medium text-text-muted">
                {adapter.name} address
              </label>
              <input
                id={`${idPrefix}-url`}
                type="text"
                value={overrideAddress}
                onChange={(e) => {
                  setOverrideAddress(e.currentTarget.value);
                  setTestState({ status: "idle" });
                }}
                placeholder="http://192.168.1.50"
                className={selectClass}
              />
            </div>
          )}

          <label className="flex items-center gap-2 border-t border-border pt-4 text-sm text-text">
            <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.currentTarget.checked)} />
            {adapter.enabledLabel}
          </label>

          <div className="flex flex-wrap items-center gap-3 border-t border-border pt-4">
            <Button variant="secondary" onClick={handleTestConnection} disabled={testState.status === "testing"}>
              {testState.status === "testing" ? "Testing…" : "Test connection"}
            </Button>
            <Button variant="primary" onClick={handleSave} disabled={saveState === "saving" || loading}>
              {saveState === "saving" ? "Saving…" : "Save"}
            </Button>
            {testState.status === "success" && (
              <p className="text-sm text-accent">
                Connected — {adapter.name} v{testState.version}.
              </p>
            )}
            {testState.status === "error" && <p className="text-sm text-danger">{testState.message}</p>}
          </div>

          <p className="text-xs text-text-faint" aria-live="polite">
            {saveState === "saving" && "Saving…"}
            {saveState === "saved" && "Saved."}
            {saveState === "error" && `Couldn't save ${adapter.name} settings.`}
          </p>
        </div>
      )}
    </div>
  );
}

const ARR_ADAPTERS = [SONARR_ADAPTER, RADARR_ADAPTER, SEERR_ADAPTER, PROWLARR_ADAPTER];

/**
 * Merged Sonarr + Radarr + Seerr + Prowlarr connection settings: base URL
 * (non-secret, plain JSON — see arr_config.rs) and API key (secret, OS
 * keychain — see credentials.rs's arr_* commands) for each, mirroring the
 * Jellyfin server/credential split. Unlike the Jellyfin/subtitle sections
 * above, there's no server-side counterpart here — this is purely local
 * app config for external services, shown as a collapsed-by-default
 * accordion list (one ArrConnectionAccordionItem per integration) rather
 * than a full card each, so glancing at which services are on/off doesn't
 * take a full page of scrolling.
 *
 * The ArrConfig load/save is owned here, once, and handed down to every
 * item — each item only ever patches its own slice (see
 * ArrIntegrationAdapter.writeConfig) off of the latest config this component
 * holds, so saving one integration can no longer clobber another's
 * already-saved settings. Expanded state is also owned here (rather than
 * each item's own local state) so only one accordion item opens at a time.
 */
function ServerConnectionsSection() {
  const [config, setConfig] = useState<ArrConfig | null>(null);
  const [sharedAddress, setSharedAddress] = useState("");
  const [sharedSaveState, setSharedSaveState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [expanded, setExpanded] = useState<string | null>(null);

  useEffect(() => {
    getArrConfig()
      .then((loaded) => {
        setConfig(loaded);
        setSharedAddress(loaded.shared_address ?? "");
      })
      .catch(() => {
        setConfig({ shared_address: null, sonarr: null, radarr: null, seerr: null, prowlarr: null });
      });
  }, []);

  async function persistSharedAddress() {
    if (!config) return;
    const trimmed = sharedAddress.trim();
    const nextConfig = { ...config, shared_address: trimmed || null };
    setConfig(nextConfig);
    setSharedSaveState("saving");
    try {
      await saveArrConfig(nextConfig);
      setSharedSaveState("saved");
      setTimeout(() => setSharedSaveState((s) => (s === "saved" ? "idle" : s)), 1500);
    } catch {
      setSharedSaveState("error");
    }
  }

  if (config === null) {
    return (
      <div className="flex flex-col gap-10">
        <SectionHeader title="Server connections" />
        <p className="text-text-muted">Loading…</p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-8">
      <SectionHeader title="Server connections" />
      <p className="-mt-4 text-xs text-text-faint">
        Connect Sonarr, Radarr, Seerr, and Prowlarr to manage monitoring, searches, requests, and
        indexers from JellyPlayerr. Tap a service below to configure it.
      </p>

      <div className="flex items-center gap-3 rounded-xl border border-border bg-surface px-4 py-3">
        <label htmlFor="shared-address" className="flex-shrink-0 text-sm font-medium text-text-muted">
          Shared address
        </label>
        <input
          id="shared-address"
          type="text"
          value={sharedAddress}
          onChange={(e) => setSharedAddress(e.currentTarget.value)}
          onBlur={persistSharedAddress}
          placeholder="http://localhost or http://192.168.1.50"
          className={`${selectClass} flex-1`}
        />
        <p className="w-14 flex-shrink-0 text-xs text-text-faint" aria-live="polite">
          {sharedSaveState === "saving" && "Saving…"}
          {sharedSaveState === "saved" && "Saved."}
          {sharedSaveState === "error" && "Error"}
        </p>
      </div>
      <p className="-mt-6 text-xs text-text-faint">
        Most setups run all four on the same machine, each on its own port — set that machine's
        address once here, and each service below only needs its port unless it's configured to
        use a different address.
      </p>

      <div className="flex flex-col gap-2">
        {ARR_ADAPTERS.map((adapter) => (
          <ArrConnectionAccordionItem
            key={adapter.name}
            adapter={adapter}
            config={config}
            sharedAddress={sharedAddress}
            expanded={expanded === adapter.name}
            onToggle={() => setExpanded((current) => (current === adapter.name ? null : adapter.name))}
            onSaved={setConfig}
          />
        ))}
      </div>
    </div>
  );
}

/** Formats an ISO date string the way the official web client's account page does. */
function formatDate(iso: string | null): string | undefined {
  if (!iso) return undefined;
  return new Date(iso).toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

/** One label/value pair in the account facts grid. */
function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="mb-1 text-xs font-semibold uppercase tracking-[0.1em] text-text-faint">{label}</p>
      <p className="text-[15px] font-medium text-text">{value}</p>
    </div>
  );
}

function AccountSection() {
  const { session, logout } = useAuth();
  const navigate = useNavigate();
  const [userInfo, setUserInfo] = useState<UserInfo | null>(null);
  const [userInfoLoading, setUserInfoLoading] = useState(true);

  useEffect(() => {
    if (!session) return;
    getUserInfo(session.api, session.userId)
      .then(setUserInfo)
      .catch(() => setUserInfo(null))
      .finally(() => setUserInfoLoading(false));
  }, [session]);

  async function handleSwitchServer() {
    await logout();
    navigate("/servers", { replace: true });
  }

  const facts: Array<[string, string]> = [];
  if (userInfo?.name) facts.push(["Username", userInfo.name]);
  if (session) facts.push(["Server", session.server.name]);
  if (userInfo) facts.push(["Role", userInfo.isAdministrator ? "Administrator" : "Standard user"]);
  const lastLogin = formatDate(userInfo?.lastLoginDate ?? null);
  if (lastLogin) facts.push(["Last sign-in", lastLogin]);

  return (
    <div className="flex flex-col gap-10">
      <SectionHeader title="Account" />
      <section className="flex flex-col gap-5 rounded-xl border border-border bg-surface p-5">
        <div className="flex items-center gap-4">
          <div className="flex h-14 w-14 flex-shrink-0 items-center justify-center rounded-full bg-accent/15 text-xl font-semibold text-accent">
            {userInfo?.name?.[0]?.toUpperCase() ?? "?"}
          </div>
          <div className="min-w-0">
            <p className="truncate font-serif text-lg font-medium text-text">
              {userInfoLoading ? "Loading…" : userInfo?.name ?? "Unknown user"}
            </p>
            {session && (
              <p className="truncate text-sm text-text-muted">
                {session.server.name} · {session.server.url}
              </p>
            )}
          </div>
        </div>

        {!userInfoLoading && facts.length > 0 && (
          <div className="grid grid-cols-2 gap-4 border-t border-border pt-5 sm:grid-cols-4">
            {facts.map(([label, value]) => (
              <Fact key={label} label={label} value={value} />
            ))}
          </div>
        )}

        <div className="border-t border-border pt-5">
          <Button variant="secondary" onClick={handleSwitchServer}>
            Sign out / switch server
          </Button>
        </div>
      </section>
    </div>
  );
}

/** Static footer on the menu screen — About has no settings of its own, so no subsection either. */
function AboutFooter() {
  const [version, setVersion] = useState<string | null>(null);

  useEffect(() => {
    getVersion()
      .then(setVersion)
      .catch(() => setVersion(null));
  }, []);

  return (
    <div className="mt-auto flex flex-col items-center gap-0.5 pt-10 text-center">
      <p className="text-xs font-medium text-text-muted">JellyPlayerr{version ? ` v${version}` : ""}</p>
      <p className="text-xs text-text-faint">A dedicated Jellyfin client built with Tauri.</p>
    </div>
  );
}

export default function SettingsScreen() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  // The active subsection lives in the URL (not just component state) so
  // the app's regular back button — plain browser-history navigate(-1), via
  // AppShell — steps subsection → menu → wherever Settings was opened from,
  // the same as it does on every other screen, with no separate in-page
  // back control needed here.
  const active = searchParams.get("section") as SectionId | null;

  return (
    <div className="mx-auto flex min-h-full max-w-2xl flex-col gap-8 pb-10 pt-10">
      {active === null ? (
        <>
          <h1 className="font-serif text-2xl font-medium tracking-tight text-text">Settings</h1>
          <div className="flex flex-col gap-3">
            {SECTIONS.map((section) => (
              <SectionCard
                key={section.id}
                section={section}
                onOpen={() => navigate(`/settings?section=${section.id}`)}
              />
            ))}
          </div>
          <AboutFooter />
        </>
      ) : active === "playback" ? (
        <PlaybackSection />
      ) : active === "subtitles" ? (
        <SubtitleAppearanceSection />
      ) : active === "appearance" ? (
        <AppearanceSection />
      ) : active === "connections" ? (
        <ServerConnectionsSection />
      ) : (
        <AccountSection />
      )}
    </div>
  );
}
