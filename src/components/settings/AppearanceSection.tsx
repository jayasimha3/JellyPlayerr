import { useEffect, useState } from "react";
import {
  getSettings,
  saveSettings,
  applyAccentColor,
  DEFAULT_SETTINGS,
  ACCENT_COLOR_PRESETS,
  type AppSettings,
} from "../../lib/settingsStore";
import { SectionHeader } from "./shared";

/**
 * Accent color picker — a curated swatch grid (ACCENT_COLOR_PRESETS) rather
 * than a free-form <input type="color">, so every option keeps a matching,
 * pre-picked hover shade and known-good contrast against the dark theme.
 * Applies live via applyAccentColor (CSS variable overrides) before the
 * save round-trip finishes, same immediate-feedback pattern as the
 * subtitle preview above.
 */
export default function AppearanceSection() {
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
