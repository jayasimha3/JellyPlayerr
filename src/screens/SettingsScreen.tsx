import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { getVersion } from "@tauri-apps/api/app";
import { useAuth } from "../lib/AuthContext";
import {
  getSettings,
  saveSettings,
  DEFAULT_SETTINGS,
  LANGUAGE_OPTIONS,
  FONT_FAMILY_OPTIONS,
  type AppSettings,
  type SubtitleAppearance,
  type AssOverrideMode,
} from "../lib/settingsStore";
import {
  getUserConfiguration,
  updateUserConfiguration,
  SubtitlePlaybackMode,
  SUBTITLE_MODE_LABELS,
  type UserConfiguration,
} from "../lib/jellyfinUserPrefs";
import Button from "../components/ui/Button";
import AppShell from "../components/AppShell";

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
 * No theming here by decision — a full UI rework is planned separately,
 * so cosmetics are deliberately out of scope for this screen.
 */
export default function SettingsScreen() {
  const { session, logout } = useAuth();
  const navigate = useNavigate();
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [loading, setLoading] = useState(true);
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [version, setVersion] = useState<string | null>(null);

  const [serverConfig, setServerConfig] = useState<UserConfiguration | null>(null);
  const [serverConfigLoading, setServerConfigLoading] = useState(true);
  const [serverSaveState, setServerSaveState] = useState<"idle" | "saving" | "saved" | "error">("idle");

  useEffect(() => {
    getSettings()
      .then(setSettings)
      .catch(() => setSettings(DEFAULT_SETTINGS))
      .finally(() => setLoading(false));
    getVersion()
      .then(setVersion)
      .catch(() => setVersion(null));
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

  function persistAppearance(patch: Partial<SubtitleAppearance>) {
    persist({ ...settings, subtitle_appearance: { ...settings.subtitle_appearance, ...patch } });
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

  async function handleSwitchServer() {
    await logout();
    navigate("/servers", { replace: true });
  }

  if (loading) {
    return (
      <AppShell>
        <p className="text-text-muted">Loading…</p>
      </AppShell>
    );
  }

  return (
    <AppShell>
      <div className="mx-auto flex max-w-lg flex-col gap-8 pb-10">
        <h1 className="text-2xl font-semibold">Settings</h1>

        <section className="flex flex-col gap-4">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-text-muted">
            Jellyfin account preferences
          </h2>
          <p className="text-xs text-text-faint">
            Stored on your Jellyfin account, not just this app — these are the same settings the
            official Jellyfin web client's Playback/Display preferences edit, and they follow you to
            any other Jellyfin client you sign into.
          </p>

          {serverConfigLoading ? (
            <p className="text-sm text-text-muted">Loading…</p>
          ) : !serverConfig ? (
            <p className="text-sm text-danger">Couldn't load your Jellyfin account preferences.</p>
          ) : (
            <>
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
                  className="rounded-lg border border-border bg-surface px-3 py-2 text-text outline-none focus:border-accent"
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
                  className="rounded-lg border border-border bg-surface px-3 py-2 text-text outline-none focus:border-accent"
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
                <label htmlFor="server-subtitle-mode" className="text-sm font-medium text-text-muted">
                  Subtitle mode
                </label>
                <select
                  id="server-subtitle-mode"
                  value={serverConfig.SubtitleMode ?? SubtitlePlaybackMode.Default}
                  onChange={(e) =>
                    persistServerConfig({ SubtitleMode: e.currentTarget.value as SubtitlePlaybackMode })
                  }
                  className="rounded-lg border border-border bg-surface px-3 py-2 text-text outline-none focus:border-accent"
                >
                  {Object.values(SubtitlePlaybackMode).map((mode) => (
                    <option key={mode} value={mode}>
                      {SUBTITLE_MODE_LABELS[mode]}
                    </option>
                  ))}
                </select>
              </div>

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

              <p className="text-xs text-text-faint" aria-live="polite">
                {serverSaveState === "saving" && "Saving to your Jellyfin account…"}
                {serverSaveState === "saved" && "Saved to your Jellyfin account."}
                {serverSaveState === "error" && "Couldn't save to your Jellyfin account."}
              </p>
            </>
          )}
        </section>

        <section className="flex flex-col gap-4">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-text-muted">
            JellyPlayerr playback (this app only)
          </h2>
          <p className="text-xs text-text-faint">
            These only apply in JellyPlayerr and aren't part of your Jellyfin account — use them as a
            local fallback when the account-level preference above doesn't match a track on a given title.
          </p>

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
              className="rounded-lg border border-border bg-surface px-3 py-2 text-text outline-none focus:border-accent"
            >
              <option value="">Use server/title default</option>
              {LANGUAGE_OPTIONS.map(([code, label]) => (
                <option key={code} value={code}>
                  {label}
                </option>
              ))}
            </select>
            <p className="text-xs text-text-faint">
              Used when a title has more than one audio track and doesn't already have its own default set.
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
              className="rounded-lg border border-border bg-surface px-3 py-2 text-text outline-none focus:border-accent disabled:opacity-50"
            >
              <option value="">Use server/title default</option>
              {LANGUAGE_OPTIONS.map(([code, label]) => (
                <option key={code} value={code}>
                  {label}
                </option>
              ))}
            </select>
          </div>

          <label className="flex items-center gap-2 text-sm text-text">
            <input
              type="checkbox"
              checked={settings.subtitles_default_off}
              onChange={(e) => persist({ ...settings, subtitles_default_off: e.currentTarget.checked })}
            />
            Always start playback with subtitles off
          </label>
        </section>

        <section className="flex flex-col gap-4">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-text-muted">Subtitle appearance</h2>
          <p className="text-xs text-text-faint">
            Styled subtitle tracks (ASS/SSA — common on anime releases) carry their own font, size,
            color, and position baked into the file. These settings can override that styling instead
            of just the language.
          </p>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="ass-override" className="text-sm font-medium text-text-muted">
              Styled (ASS/SSA) subtitle handling
            </label>
            <select
              id="ass-override"
              value={appearance.ass_override}
              onChange={(e) => persistAppearance({ ass_override: e.currentTarget.value as AssOverrideMode })}
              className="rounded-lg border border-border bg-surface px-3 py-2 text-text outline-none focus:border-accent"
            >
              <option value="no">Respect the subtitle's own styling (default)</option>
              <option value="scale">Respect styling, but apply my font size/scale below</option>
              <option value="yes">
                Override font, size, and color below — but keep the subtitle's own on-screen positioning
              </option>
              <option value="force">
                Override everything below, including position — most aggressive, best for broken/unreadable subtitles
              </option>
            </select>
          </div>

          <div className="grid grid-cols-2 gap-4">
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
                className="rounded-lg border border-border bg-surface px-3 py-2 text-text outline-none focus:border-accent"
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
                  className="flex-1"
                />
              </div>
            </div>
          </div>

          <label className="flex items-center gap-2 text-sm text-text">
            <input
              type="checkbox"
              checked={appearance.bold}
              onChange={(e) => persistAppearance({ bold: e.currentTarget.checked })}
            />
            Bold
          </label>

          <p className="text-xs text-text-faint" aria-live="polite">
            {saveState === "saving" && "Saving…"}
            {saveState === "saved" && "Saved. Takes effect next time you start playback."}
            {saveState === "error" && "Couldn't save settings."}
          </p>
        </section>

        <section className="flex flex-col gap-3">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-text-muted">Account</h2>
          {session && (
            <p className="text-sm text-text-muted">
              Signed in to <span className="text-text">{session.server.name}</span> (
              {session.server.url})
            </p>
          )}
          <div>
            <Button variant="secondary" onClick={handleSwitchServer}>
              Sign out / switch server
            </Button>
          </div>
        </section>

        <section className="flex flex-col gap-1">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-text-muted">About</h2>
          <p className="text-sm text-text-muted">JellyPlayerr{version ? ` v${version}` : ""}</p>
        </section>
      </div>
    </AppShell>
  );
}
