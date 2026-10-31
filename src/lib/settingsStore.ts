// Thin wrapper around the Rust-side app settings commands (src-tauri/src/settings.rs).
import { invoke } from "@tauri-apps/api/core";

/** Mirrors settings::AssOverrideMode — same lowercase values mpv's own sub-ass-override property expects. */
export type AssOverrideMode = "no" | "yes" | "force" | "scale" | "strip";

export interface SubtitleAppearance {
  ass_override: AssOverrideMode;
  font_family: string | null;
  font_size: number;
  scale: number;
  text_color: string;
  background_color: string;
  bold: boolean;
  vertical_position: number;
  /** mpv sub-border-color, as "#RRGGBB" — the text outline, distinct from background_color's solid box. */
  border_color: string;
  /** mpv sub-border-size (same pixel-at-720p units as font_size). 0 disables the outline. */
  border_size: number;
  /** mpv sub-ass-force-style — scales an ASS track's own border/shadow by `scale` too, instead of leaving it fixed. */
  ass_scale_border_and_shadow: boolean;
}

export const DEFAULT_SUBTITLE_APPEARANCE: SubtitleAppearance = {
  ass_override: "no",
  font_family: null,
  font_size: 55,
  scale: 1,
  text_color: "#FFFFFF",
  background_color: "#00000000",
  bold: false,
  vertical_position: 100,
  border_color: "#000000",
  border_size: 3,
  ass_scale_border_and_shadow: false,
};

export interface AppSettings {
  preferred_audio_language: string | null;
  preferred_subtitle_language: string | null;
  subtitles_default_off: boolean;
  subtitle_appearance: SubtitleAppearance;
  /** Show a "Skip Intro"/"Skip Credits" button during a server-detected media segment. */
  skip_intro_outro: boolean;
  /** UI accent color as "#RRGGBB" — one of ACCENT_COLOR_PRESETS. Applied to --color-accent (see applyAccentColor). */
  accent_color: string;
  /** mpv audio-normalize-downmix — scales a surround-to-stereo downmix down so it can't clip (quieter overall). */
  normalize_downmix: boolean;
  /** Show the watchlist panel beside Next Up on Home. Off by default — the watchlist itself is opt-in. */
  home_show_watchlist: boolean;
  /** Show the Sonarr/Radarr Coming Up / Recently Imported row on Home. */
  home_show_arr_activity: boolean;
  /** Show the Seerr Trending shelf on Home. */
  home_show_trending: boolean;
  /**
   * Whether the watchlist feature (Home panel, Library section, and the
   * bookmark toggle on item detail pages) is shown at all. Turning this off
   * does NOT clear the watchlist stored in the user's Jellyfin preferences
   * — see watchlist.ts's clearWatchlist for that.
   */
  watchlist_enabled: boolean;
  /** Show the "Add to favorites" heart button on item detail pages. Off by default. */
  favorite_button_enabled: boolean;
  /** Show the poster beside the title in the detail page hero (movie and series pages). */
  detail_poster_enabled: boolean;
  /** Home's Recently Added layout: a tab per library, one combined row, or movies/shows as two half-width rows. */
  home_recent_layout: RecentLayout;
  /** Home's watchlist panel: Shows/Movies tabs of wide cards, or both lists side by side. */
  home_watchlist_layout: WatchlistLayout;
  /** Home hero backdrop image height in rem. Above HERO_HEIGHT_REM, the art runs on behind the rows below and fades out. */
  home_hero_backdrop_height: number;
  /** Same, for the detail page hero. */
  detail_hero_backdrop_height: number;
  /** Show the AniList button (watching list + activity feed) on Home. The token itself is in the OS keychain. */
  anilist_enabled: boolean;
  /** Client id of the user's own AniList API client — builds the login URL. */
  anilist_client_id: string;
}

/** The heroes' own box height in rem — also the backdrop height setting's default and minimum. */
export const HERO_HEIGHT_REM = 32;
/** Upper bound for the backdrop height sliders. */
export const HERO_BACKDROP_MAX_REM = 48;

export type RecentLayout = "tabs" | "combined" | "split";

export type WatchlistLayout = "tabs" | "columns";

export const DEFAULT_SETTINGS: AppSettings = {
  preferred_audio_language: null,
  preferred_subtitle_language: null,
  subtitles_default_off: false,
  subtitle_appearance: DEFAULT_SUBTITLE_APPEARANCE,
  skip_intro_outro: true,
  accent_color: "#d7a765",
  normalize_downmix: false,
  home_show_watchlist: false,
  home_show_arr_activity: true,
  home_show_trending: true,
  watchlist_enabled: true,
  favorite_button_enabled: false,
  detail_poster_enabled: true,
  home_recent_layout: "tabs",
  home_watchlist_layout: "tabs",
  home_hero_backdrop_height: HERO_HEIGHT_REM,
  detail_hero_backdrop_height: HERO_HEIGHT_REM,
  anilist_enabled: false,
  anilist_client_id: "",
};

/** Curated accent color choices, each with a pre-picked lighter hover shade (App.css's --color-accent-hover). */
export const ACCENT_COLOR_PRESETS: Array<{ name: string; color: string; hover: string }> = [
  { name: "Amber", color: "#d7a765", hover: "#e4bb82" },
  { name: "Rose", color: "#d88a94", hover: "#e4a5ad" },
  { name: "Garnet", color: "#b0485a", hover: "#b95e6e" },
  { name: "Terracotta", color: "#c9704a", hover: "#cf8160" },
  { name: "Moss", color: "#7a9b5e", hover: "#8aa771" },
  { name: "Verdigris", color: "#4f9b8f", hover: "#64a79c" },
  { name: "Sky", color: "#6fa8d6", hover: "#8fbce0" },
  { name: "Violet", color: "#9b87d4", hover: "#b3a3de" },
  { name: "Plum", color: "#8f5a8c", hover: "#9c6e9a" },
];

/** Applies the user's chosen accent color to the CSS variables App.css's @theme block defines (bg-accent, text-accent, etc. all derive from these at runtime). The app icon is multi-color and does not follow the accent. Call once at startup and whenever the setting changes. */
export function applyAccentColor(hex: string): void {
  const preset = ACCENT_COLOR_PRESETS.find((p) => p.color.toLowerCase() === hex.toLowerCase());
  document.documentElement.style.setProperty("--color-accent", hex);
  document.documentElement.style.setProperty("--color-accent-hover", preset?.hover ?? hex);
}

/** Common system/bundled fonts likely to render acceptably via mpv's libass fallback. Free text is also allowed. */
export const FONT_FAMILY_OPTIONS = [
  "Arial",
  "Helvetica",
  "Verdana",
  "Tahoma",
  "Trebuchet MS",
  "Georgia",
  "Times New Roman",
  "Comic Sans MS",
  "Segoe UI",
];

/**
 * Converts "#RRGGBB" / "#AARRGGBB" (as stored/edited via an <input type="color">
 * plus a separate opacity, or typed directly) into mpv's own "#AARRGGBB"
 * sub-color/sub-back-color property format. mpv wants alpha first; a plain
 * 6-digit hex is treated as fully opaque.
 */
function toMpvColor(hex: string): string {
  const clean = hex.replace("#", "");
  if (clean.length === 8) return `#${clean}`;
  if (clean.length === 6) return `#FF${clean}`;
  return "#FFFFFFFF";
}

/**
 * Builds the subset of mpv initialOptions that control subtitle rendering,
 * from the user's saved SubtitleAppearance. Spread into PlayerScreen's own
 * initialOptions alongside vo/hwdec/etc.
 *
 * sub-ass-override is the key switch: "no" leaves an ASS/SSA track's own
 * embedded font/size/color/position exactly as authored (the other fields
 * here still apply to plain-text subtitle formats like SRT, which have no
 * styling of their own); "force" makes mpv render even an ASS track using
 * these fields instead of its own style tags, though the track's own ASS
 * positioning tags are still active underneath and can conflict with
 * sub-pos (can push the subtitle off-screen); "strip" avoids that by
 * discarding the ASS track's tags/styling entirely first, so it renders
 * as plain text same as SRT — the most reliable way to force styling
 * onto a broken or unreadable ASS track.
 *
 * sub-ass-force-style's ScaledBorderAndShadow is independent of that
 * switch: it applies even when ass_override is "no"/"scale" (i.e. the ASS
 * track keeps its own border/shadow *sizes*, but whether those sizes get
 * scaled along with the rest of the subtitle is controlled here).
 */
export function buildSubtitleMpvOptions(appearance: SubtitleAppearance): Record<string, string | number | boolean> {
  const options: Record<string, string | number | boolean> = {
    "sub-ass-override": appearance.ass_override,
    "sub-font-size": appearance.font_size,
    "sub-scale": appearance.scale,
    "sub-color": toMpvColor(appearance.text_color),
    "sub-back-color": toMpvColor(appearance.background_color),
    "sub-bold": appearance.bold,
    "sub-pos": appearance.vertical_position,
    "sub-border-color": toMpvColor(appearance.border_color),
    "sub-border-size": appearance.border_size,
    "sub-ass-force-style": appearance.ass_scale_border_and_shadow
      ? "ScaledBorderAndShadow=yes"
      : "ScaledBorderAndShadow=no",
  };
  if (appearance.font_family) {
    options["sub-font"] = appearance.font_family;
  }
  return options;
}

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
