//! Persistence for app-level playback preferences.
//!
//! Same shape as `servers.rs` (plain JSON file under the app config dir) —
//! this is non-secret, user-chosen preference, not credentials.

use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;
use tauri::{AppHandle, Manager};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Settings {
    /// ISO 639-2/B language code (e.g. "eng"), used to auto-pick an audio
    /// track when a title has more than one and the server's own default
    /// doesn't match. `None` means "use the server's default track".
    pub preferred_audio_language: Option<String>,
    /// Same, for subtitles. Ignored entirely if `subtitles_default_off` is set.
    pub preferred_subtitle_language: Option<String>,
    /// If true, playback starts with subtitles off regardless of the
    /// server's default subtitle track or `preferred_subtitle_language`.
    #[serde(default)]
    pub subtitles_default_off: bool,
    #[serde(default)]
    pub subtitle_appearance: SubtitleAppearance,
    /// If true, show a "Skip Intro"/"Skip Credits" button during a
    /// server-detected Intro/Outro media segment (Jellyfin's built-in Media
    /// Segments feature — see lib/mediaSegments.ts). Defaults on; has no
    /// effect at all when the server has no segment provider installed.
    #[serde(default = "default_skip_intro_outro")]
    pub skip_intro_outro: bool,
    /// UI accent color as "#RRGGBB", mirrored onto the frontend's
    /// `--color-accent`/`--color-accent-hover` CSS variables (see
    /// App.css's `@theme` block) at startup. One of ACCENT_COLOR_PRESETS
    /// in settingsStore.ts, though not enforced here.
    #[serde(default = "default_accent_color")]
    pub accent_color: String,
    /// Maps to mpv's `audio-normalize-downmix`. When a surround track is
    /// downmixed to fewer channels, scales the mix so the folded-in channels
    /// can't clip — noticeably quieter overall (Jellyfin Media Player's
    /// "Normalize audio" does the same). Off matches mpv's own default.
    #[serde(default)]
    pub normalize_downmix: bool,
    /// Whether Home shows the watchlist panel beside Next Up. Off by
    /// default — the watchlist is an opt-in feature, so its Home presence
    /// should be too.
    #[serde(default)]
    pub home_show_watchlist: bool,
    /// Whether Home shows the Sonarr/Radarr Coming Up / Recently Imported
    /// row. On by default, matching the row's existing behavior.
    #[serde(default = "default_true")]
    pub home_show_arr_activity: bool,
    /// Whether Home shows the Seerr Trending shelf. On by default, matching
    /// the shelf's existing behavior.
    #[serde(default = "default_true")]
    pub home_show_trending: bool,
    /// Whether the watchlist feature (Home panel, Library section, and the
    /// bookmark toggle on item detail pages) is shown at all. On by default.
    /// Turning this off does NOT clear the watchlist stored in the user's
    /// Jellyfin preferences — see watchlist.ts's clearWatchlist for that.
    #[serde(default = "default_true")]
    pub watchlist_enabled: bool,
    /// Whether the "Add to favorites" heart button shows on item detail
    /// pages. Off by default — distinct from watchlist_enabled's default
    /// since favoriting duplicates what the watchlist already does for
    /// most users' purposes.
    #[serde(default)]
    pub favorite_button_enabled: bool,
    /// Show the title's poster beside its name in the detail page hero
    /// (movie and series pages only). Not enforced here.
    #[serde(default = "default_true")]
    pub detail_poster_enabled: bool,
    /// How Home's Recently Added section is laid out: "tabs" (one tab per
    /// library), "combined" (movies and shows in one row) or "split" (movies
    /// and shows as two half-width rows). Not enforced here.
    #[serde(default = "default_recent_layout")]
    pub home_recent_layout: String,
    /// How Home's watchlist panel is laid out: "tabs" (Shows/Movies tabs of
    /// wide cards) or "columns" (both lists side by side). Not enforced here.
    #[serde(default = "default_watchlist_layout")]
    pub home_watchlist_layout: String,
    /// Height, in rem, of the Home hero's backdrop image. Anything above the
    /// hero's own 32rem runs on behind the rows below and fades out there.
    /// Not clamped here — the settings slider bounds it.
    #[serde(default = "default_hero_backdrop_height")]
    pub home_hero_backdrop_height: f64,
    /// Same, for the movie/series/episode detail page hero.
    #[serde(default = "default_hero_backdrop_height")]
    pub detail_hero_backdrop_height: f64,
    /// Whether the AniList button (and its watching/activity panel) shows on
    /// Home. The access token itself lives in the OS keychain (anilist.rs).
    #[serde(default)]
    pub anilist_enabled: bool,
    /// Client id of the user's own AniList API client (anilist.co/settings/
    /// developer), used to build the login URL. Not a secret.
    #[serde(default)]
    pub anilist_client_id: String,
}

fn default_hero_backdrop_height() -> f64 {
    32.0
}

fn default_recent_layout() -> String {
    "tabs".to_string()
}

fn default_watchlist_layout() -> String {
    "tabs".to_string()
}

fn default_true() -> bool {
    true
}

fn default_skip_intro_outro() -> bool {
    true
}
fn default_accent_color() -> String {
    "#d7a765".to_string()
}

// Not #[derive(Default)] — that would give skip_intro_outro: false, which
// contradicts its own serde field default (true) used when loading a
// settings.json saved before this field existed. get_settings() falls back
// to this same Default::default() when no file exists at all yet, so both
// paths need to agree.
impl Default for Settings {
    fn default() -> Self {
        Settings {
            preferred_audio_language: None,
            preferred_subtitle_language: None,
            subtitles_default_off: false,
            subtitle_appearance: SubtitleAppearance::default(),
            skip_intro_outro: default_skip_intro_outro(),
            accent_color: default_accent_color(),
            normalize_downmix: false,
            home_show_watchlist: false,
            home_show_arr_activity: default_true(),
            home_show_trending: default_true(),
            watchlist_enabled: default_true(),
            favorite_button_enabled: false,
            detail_poster_enabled: default_true(),
            home_recent_layout: default_recent_layout(),
            home_watchlist_layout: default_watchlist_layout(),
            home_hero_backdrop_height: default_hero_backdrop_height(),
            detail_hero_backdrop_height: default_hero_backdrop_height(),
            anilist_enabled: false,
            anilist_client_id: String::new(),
        }
    }
}

/// User overrides for how mpv renders subtitles, mapped directly onto mpv's
/// own `sub-*` properties (see PlayerScreen's initialOptions). Exists
/// because styled (ASS/SSA) subtitles embed their own font/size/position —
/// which looks wrong often enough (tiny, huge, off-screen, clashing fonts)
/// that users need a way to override it, not just a language picker.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SubtitleAppearance {
    /// Maps to mpv's `sub-ass-override`. "no" leaves styled (ASS/SSA)
    /// subtitles exactly as authored; "force" overrides even an ASS
    /// track's own font/size/color/position with the fields below
    /// (mpv still renders the ASS track, just ignoring its style tags —
    /// its own positioning tags can still fight the forced sub-pos,
    /// which is why a track can end up rendered off-screen under "force");
    /// "strip" discards the ASS track's tags and styling outright and
    /// renders it as plain text, same as a plain SRT track — the most
    /// reliable way to force styling onto a broken/unreadable ASS track
    /// since there's no ASS positioning left to conflict with sub-pos.
    #[serde(default = "default_ass_override")]
    pub ass_override: AssOverrideMode,
    /// mpv `sub-font`. `None` leaves mpv's own default font.
    #[serde(default)]
    pub font_family: Option<String>,
    /// mpv `sub-font-size` (pixels at a 720p reference height).
    #[serde(default = "default_font_size")]
    pub font_size: u32,
    /// mpv `sub-scale` — a multiplier applied on top of font_size, and the
    /// only one of these that still affects an ASS track when ass_override
    /// is "no" (styled subs otherwise ignore font_size/color/etc. entirely).
    #[serde(default = "default_scale")]
    pub scale: f32,
    /// mpv `sub-color`, as "#RRGGBB".
    #[serde(default = "default_text_color")]
    pub text_color: String,
    /// mpv `sub-back-color`, as "#AARRGGBB" (background box behind the
    /// text — alpha 00 means no box, matching most users' expectations
    /// unless they specifically want a solid caption background).
    #[serde(default = "default_background_color")]
    pub background_color: String,
    /// mpv `sub-bold`.
    #[serde(default)]
    pub bold: bool,
    /// mpv `sub-pos` (0-100, vertical position as % of the frame height
    /// measured from the top — 100 is mpv's own default, i.e. bottom).
    #[serde(default = "default_vertical_position")]
    pub vertical_position: u8,
    /// mpv `sub-border-color`, as "#RRGGBB" — the text outline, distinct
    /// from `background_color`'s solid caption box.
    #[serde(default = "default_border_color")]
    pub border_color: String,
    /// mpv `sub-border-size`, in the same pixel-at-720p-reference units as
    /// `font_size`. 0 disables the outline entirely.
    #[serde(default = "default_border_size")]
    pub border_size: f32,
    /// mpv `sub-ass-force-style` toggle for `BorderStyle`/`Outline`/`Shadow`
    /// — when true, an ASS track's own border/shadow sizes are scaled by
    /// `scale` along with everything else instead of staying fixed at the
    /// size the subtitle author set. Only has an effect when `ass_override`
    /// is "no" or "scale" (otherwise the override already replaces the
    /// ASS track's border/shadow with border_size).
    #[serde(default)]
    pub ass_scale_border_and_shadow: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum AssOverrideMode {
    No,
    Yes,
    Force,
    Scale,
    Strip,
}

fn default_ass_override() -> AssOverrideMode {
    AssOverrideMode::No
}
fn default_font_size() -> u32 {
    55
}
fn default_scale() -> f32 {
    1.0
}
fn default_text_color() -> String {
    "#FFFFFF".to_string()
}
fn default_background_color() -> String {
    "#00000000".to_string()
}
fn default_vertical_position() -> u8 {
    100
}
fn default_border_color() -> String {
    "#000000".to_string()
}
fn default_border_size() -> f32 {
    3.0
}

impl Default for SubtitleAppearance {
    fn default() -> Self {
        SubtitleAppearance {
            ass_override: default_ass_override(),
            font_family: None,
            font_size: default_font_size(),
            scale: default_scale(),
            text_color: default_text_color(),
            background_color: default_background_color(),
            bold: false,
            vertical_position: default_vertical_position(),
            border_color: default_border_color(),
            border_size: default_border_size(),
            ass_scale_border_and_shadow: false,
        }
    }
}

fn settings_file_path(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_config_dir()
        .map_err(|e| format!("could not resolve app config directory: {e}"))?;
    fs::create_dir_all(&dir).map_err(|e| format!("could not create config directory: {e}"))?;
    Ok(dir.join("settings.json"))
}

/// Returns the saved settings, or defaults if none have been saved yet.
#[tauri::command(async)]
pub fn get_settings(app: AppHandle) -> Result<Settings, String> {
    let path = settings_file_path(&app)?;
    if !path.exists() {
        return Ok(Settings::default());
    }
    let contents =
        fs::read_to_string(&path).map_err(|e| format!("could not read settings.json: {e}"))?;
    if contents.trim().is_empty() {
        return Ok(Settings::default());
    }
    serde_json::from_str(&contents).map_err(|e| format!("could not parse settings.json: {e}"))
}

/// Replaces the saved settings wholesale.
#[tauri::command(async)]
pub fn save_settings(app: AppHandle, settings: Settings) -> Result<(), String> {
    // Runs off the main thread (`command(async)`), so two saves can overlap —
    // serialize the file write so they can't interleave into a torn file.
    static WRITE_LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());
    let _guard = WRITE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let path = settings_file_path(&app)?;
    let contents = serde_json::to_string_pretty(&settings)
        .map_err(|e| format!("could not serialize settings: {e}"))?;
    fs::write(&path, contents).map_err(|e| format!("could not write settings.json: {e}"))
}
