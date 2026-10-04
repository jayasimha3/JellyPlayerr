import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { getVersion } from "@tauri-apps/api/app";
import { useAuth } from "../lib/AuthContext";
import { getSettings, saveSettings, DEFAULT_SETTINGS, LANGUAGE_OPTIONS, type AppSettings } from "../lib/settingsStore";
import Button from "../components/ui/Button";
import AppShell from "../components/AppShell";

/**
 * Functional settings only, per decision: no theming here (a full UI
 * rework is planned separately later, so cosmetics are deliberately
 * out of scope for this screen). Playback-language preferences are read
 * by PlayerScreen via lib/trackSelection's pickDefault*Index helpers.
 */
export default function SettingsScreen() {
  const { session, logout } = useAuth();
  const navigate = useNavigate();
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [loading, setLoading] = useState(true);
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [version, setVersion] = useState<string | null>(null);

  useEffect(() => {
    getSettings()
      .then(setSettings)
      .catch(() => setSettings(DEFAULT_SETTINGS))
      .finally(() => setLoading(false));
    getVersion()
      .then(setVersion)
      .catch(() => setVersion(null));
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
          <h2 className="text-sm font-semibold uppercase tracking-wide text-text-muted">Playback</h2>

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

          <p className="text-xs text-text-faint" aria-live="polite">
            {saveState === "saving" && "Saving…"}
            {saveState === "saved" && "Saved."}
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
