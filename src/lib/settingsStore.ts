// Thin wrapper around the Rust-side app settings commands (src-tauri/src/settings.rs).
import { invoke } from "@tauri-apps/api/core";

export interface AppSettings {
  preferred_audio_language: string | null;
  preferred_subtitle_language: string | null;
  subtitles_default_off: boolean;
}

export const DEFAULT_SETTINGS: AppSettings = {
  preferred_audio_language: null,
  preferred_subtitle_language: null,
  subtitles_default_off: false,
};

export function getSettings(): Promise<AppSettings> {
  return invoke("get_settings");
}

export function saveSettings(settings: AppSettings): Promise<void> {
  return invoke("save_settings", { settings });
}

/** (code, label) pairs for the language picker — common library/subtitle languages, ISO 639-2/B. */
export const LANGUAGE_OPTIONS: Array<[string, string]> = [
  ["eng", "English"],
  ["jpn", "Japanese"],
  ["kor", "Korean"],
  ["spa", "Spanish"],
  ["fre", "French"],
  ["ger", "German"],
  ["ita", "Italian"],
  ["por", "Portuguese"],
  ["rus", "Russian"],
  ["chi", "Chinese"],
  ["hin", "Hindi"],
  ["ara", "Arabic"],
];
