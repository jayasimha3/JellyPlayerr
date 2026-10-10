import { useEffect, useRef, useState } from "react";
import { getSettings, saveSettings, DEFAULT_SETTINGS, type AppSettings, type SubtitleAppearance } from "./settingsStore";

export type SaveState = "idle" | "saving" | "saved" | "error";

/**
 * Loads the app settings and saves subtitle-appearance edits back
 * immediately — shared by the Settings section and SubtitlePreviewScreen,
 * so both persist the same way.
 */
export function useSubtitleAppearanceSettings() {
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [loading, setLoading] = useState(true);
  const [saveState, setSaveState] = useState<SaveState>("idle");
  // Latest settings for persistAppearance, so two patches in quick
  // succession (e.g. a slider drag) each build on the one before instead of
  // both on the same stale render's value.
  const settingsRef = useRef(settings);

  useEffect(() => {
    getSettings()
      .catch(() => DEFAULT_SETTINGS)
      .then((loaded) => {
        settingsRef.current = loaded;
        setSettings(loaded);
      })
      .finally(() => setLoading(false));
  }, []);

  async function persist(next: AppSettings) {
    settingsRef.current = next;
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
    const current = settingsRef.current;
    void persist({ ...current, subtitle_appearance: { ...current.subtitle_appearance, ...patch } });
  }

  return { appearance: settings.subtitle_appearance, loading, saveState, persistAppearance };
}
