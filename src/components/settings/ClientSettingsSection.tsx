import { useEffect, useRef, useState } from "react";
import { save, open } from "@tauri-apps/plugin-dialog";
import { writeTextFile, readTextFile } from "@tauri-apps/plugin-fs";
import { useAuth } from "../../lib/AuthContext";
import { useWatchlist } from "../../lib/WatchlistContext";
import type { Watchlist } from "../../lib/watchlist";
import {
  getSettings,
  saveSettings,
  applyAccentColor,
  DEFAULT_SETTINGS,
  HERO_HEIGHT_REM,
  HERO_BACKDROP_MAX_REM,
  ACCENT_COLOR_PRESETS,
  LANGUAGE_OPTIONS,
  type AppSettings,
} from "../../lib/settingsStore";
import { SectionHeader, selectClass } from "./shared";

/** A single backed-up watchlist entry, loose enough to accept an older/newer schema version on restore. */
function isWatchlistEntryLike(v: unknown): boolean {
  if (typeof v !== "object" || v === null) return false;
  const e = v as Record<string, unknown>;
  return typeof e.title === "string" && typeof e.addedAt === "string" && (typeof e.jellyfinId === "string" || typeof e.tmdbId === "number");
}

function isWatchlistLike(v: unknown): v is Watchlist {
  if (typeof v !== "object" || v === null) return false;
  const w = v as Record<string, unknown>;
  return Array.isArray(w.movie) && Array.isArray(w.series) && w.movie.every(isWatchlistEntryLike) && w.series.every(isWatchlistEntryLike);
}

type ActionState = "idle" | "working" | "done" | "error";

type BackdropHeightKey = "home_hero_backdrop_height" | "detail_hero_backdrop_height";

/**
 * Everything local to this install/device — not synced to the Jellyfin
 * account and not shared with any other client — gathered into one place:
 * accent color, which Home rows show, local playback fallbacks (the account
 * sync versions of these live in Playback), and watchlist management.
 * Subtitle rendering has its own section since it's large on its own.
 */
export default function ClientSettingsSection() {
  const { session } = useAuth();
  const watchlistCtx = useWatchlist();
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [loading, setLoading] = useState(true);
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "error">("idle");

  const [clearState, setClearState] = useState<ActionState>("idle");
  const [backupState, setBackupState] = useState<ActionState>("idle");
  const [restoreState, setRestoreState] = useState<ActionState>("idle");
  const [actionError, setActionError] = useState<string | null>(null);
  // Guards the confirm step for the two destructive actions (clear, restore-overwrites).
  const [confirmClear, setConfirmClear] = useState(false);
  const confirmTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => {
    getSettings()
      .then(setSettings)
      .catch(() => setSettings(DEFAULT_SETTINGS))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => () => clearTimeout(confirmTimerRef.current), []);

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

  function selectColor(hex: string) {
    applyAccentColor(hex);
    void persist({ ...settings, accent_color: hex });
  }

  // Sliders update locally while dragging and only save on release, so a
  // drag doesn't write settings.json once per step.
  function backdropSlider(key: BackdropHeightKey, id: string, label: string) {
    const value = settings[key] ?? HERO_HEIGHT_REM;
    const commit = () => void persist(settings);
    return (
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between gap-3">
          <label htmlFor={id} className="text-sm font-medium text-text-muted">
            {label} ({value}rem)
          </label>
          {value !== HERO_HEIGHT_REM && (
            <button
              type="button"
              onClick={() => persist({ ...settings, [key]: HERO_HEIGHT_REM })}
              className="text-xs text-text-faint transition-colors hover:text-accent"
            >
              Reset
            </button>
          )}
        </div>
        <input
          id={id}
          type="range"
          min={HERO_HEIGHT_REM}
          max={HERO_BACKDROP_MAX_REM}
          step={0.5}
          value={value}
          onChange={(e) => setSettings({ ...settings, [key]: Number(e.currentTarget.value) })}
          onPointerUp={commit}
          onKeyUp={commit}
          className="mt-2 accent-accent"
        />
      </div>
    );
  }

  function requestClear() {
    if (!confirmClear) {
      setConfirmClear(true);
      clearTimeout(confirmTimerRef.current);
      confirmTimerRef.current = setTimeout(() => setConfirmClear(false), 4000);
      return;
    }
    clearTimeout(confirmTimerRef.current);
    setConfirmClear(false);
    void doClear();
  }

  async function doClear() {
    setClearState("working");
    setActionError(null);
    try {
      await watchlistCtx.clear();
      setClearState("done");
      setTimeout(() => setClearState((s) => (s === "done" ? "idle" : s)), 2000);
    } catch (err) {
      setClearState("error");
      setActionError(err instanceof Error ? err.message : String(err));
    }
  }

  async function doBackup() {
    if (!watchlistCtx.watchlist) return;
    setBackupState("working");
    setActionError(null);
    try {
      const path = await save({
        title: "Backup watchlist",
        defaultPath: `jellyplayerr-watchlist-${new Date().toISOString().slice(0, 10)}.json`,
        filters: [{ name: "JSON", extensions: ["json"] }],
      });
      if (!path) {
        setBackupState("idle");
        return;
      }
      await writeTextFile(path, JSON.stringify(watchlistCtx.watchlist, null, 2));
      setBackupState("done");
      setTimeout(() => setBackupState((s) => (s === "done" ? "idle" : s)), 2000);
    } catch (err) {
      setBackupState("error");
      setActionError(err instanceof Error ? err.message : String(err));
    }
  }

  async function doRestore() {
    setRestoreState("working");
    setActionError(null);
    try {
      const path = await open({
        title: "Restore watchlist",
        multiple: false,
        filters: [{ name: "JSON", extensions: ["json"] }],
      });
      if (!path || Array.isArray(path)) {
        setRestoreState("idle");
        return;
      }
      const contents = await readTextFile(path);
      const parsed = JSON.parse(contents);
      if (!isWatchlistLike(parsed)) {
        throw new Error("That file isn't a JellyPlayerr watchlist backup.");
      }
      watchlistCtx.replaceAll(parsed);
      setRestoreState("done");
      setTimeout(() => setRestoreState((s) => (s === "done" ? "idle" : s)), 2000);
    } catch (err) {
      setRestoreState("error");
      setActionError(err instanceof Error ? err.message : String(err));
    }
  }

  if (loading) {
    return (
      <div className="flex flex-col gap-10">
        <SectionHeader title="Client settings" />
        <p className="text-text-muted">Loading…</p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-10">
      <SectionHeader title="Client settings" />
      <p className="text-xs text-text-faint">
        Local to this install — not part of your Jellyfin account and not shared with any other
        client you sign into.
      </p>

      <section className="flex flex-col gap-4">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-text-muted">Accent color</h2>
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
                  <span className="h-8 w-8 rounded-full border border-white/10" style={{ backgroundColor: preset.color }} />
                  <span className="text-xs text-text-muted">{preset.name}</span>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      <section className="flex flex-col gap-4">
        <div>
          <h2 className="text-sm font-semibold uppercase tracking-wide text-text-muted">Home screen</h2>
          <p className="mt-1.5 text-xs text-text-faint">Choose which rows appear on Home.</p>
        </div>

        <div className="flex flex-col gap-2.5 rounded-xl border border-border bg-surface p-5">
          <label className="flex items-center gap-2 text-sm text-text">
            <input
              type="checkbox"
              checked={settings.home_show_watchlist}
              disabled={!settings.watchlist_enabled}
              onChange={(e) => persist({ ...settings, home_show_watchlist: e.currentTarget.checked })}
            />
            <span className={!settings.watchlist_enabled ? "opacity-50" : undefined}>Show Watchlist</span>
          </label>

          <label className="flex items-center gap-2 text-sm text-text">
            <input
              type="checkbox"
              checked={settings.home_show_arr_activity}
              onChange={(e) => persist({ ...settings, home_show_arr_activity: e.currentTarget.checked })}
            />
            Show Coming Up / Recently Imported
          </label>

          <label className="flex items-center gap-2 text-sm text-text">
            <input
              type="checkbox"
              checked={settings.home_show_trending}
              onChange={(e) => persist({ ...settings, home_show_trending: e.currentTarget.checked })}
            />
            Show Trending
          </label>
        </div>

        <div className="flex flex-col gap-2.5 rounded-xl border border-border bg-surface p-5">
          <p className="text-sm font-medium text-text">Recently Added layout</p>
          {(
            [
              ["combined", "Show combined", "Movies and shows in one row."],
              ["tabs", "Split by tabs", "One tab per library."],
              ["split", "Split in half", "Movies and shows side by side, each taking half the width."],
            ] as const
          ).map(([value, label, hint]) => (
            <label key={value} className="flex items-start gap-2 text-sm text-text">
              <input
                type="radio"
                name="home_recent_layout"
                className="mt-1"
                checked={settings.home_recent_layout === value}
                onChange={() => persist({ ...settings, home_recent_layout: value })}
              />
              <span>
                {label}
                <span className="block text-xs text-text-faint">{hint}</span>
              </span>
            </label>
          ))}
        </div>

        <div className={`flex flex-col gap-2.5 rounded-xl border border-border bg-surface p-5 ${!settings.watchlist_enabled ? "opacity-50" : ""}`}>
          <p className="text-sm font-medium text-text">Watchlist layout</p>
          {(
            [
              ["tabs", "Tabs", "Shows and Movies tabs, top 3 as wide cards."],
              ["columns", "Side by side", "Top 3 shows and top 3 movies at once."],
            ] as const
          ).map(([value, label, hint]) => (
            <label key={value} className="flex items-start gap-2 text-sm text-text">
              <input
                type="radio"
                name="home_watchlist_layout"
                className="mt-1"
                disabled={!settings.watchlist_enabled}
                checked={settings.home_watchlist_layout === value}
                onChange={() => persist({ ...settings, home_watchlist_layout: value })}
              />
              <span>
                {label}
                <span className="block text-xs text-text-faint">{hint}</span>
              </span>
            </label>
          ))}
        </div>
      </section>

      <section className="flex flex-col gap-4">
        <div>
          <h2 className="text-sm font-semibold uppercase tracking-wide text-text-muted">Title pages</h2>
        </div>

        <div className="flex flex-col gap-2.5 rounded-xl border border-border bg-surface p-5">
          <label className="flex items-center gap-2 text-sm text-text">
            <input
              type="checkbox"
              checked={settings.favorite_button_enabled}
              onChange={(e) => persist({ ...settings, favorite_button_enabled: e.currentTarget.checked })}
            />
            Show the "Add to favorites" button on title pages
          </label>
          <p className="text-xs text-text-faint">
            Off by default — the watchlist covers most of the same purpose for most people.
          </p>
          <label className="mt-2 flex items-center gap-2 text-sm text-text">
            <input
              type="checkbox"
              checked={settings.detail_poster_enabled}
              onChange={(e) => persist({ ...settings, detail_poster_enabled: e.currentTarget.checked })}
            />
            Show the poster beside the title on movie and series pages
          </label>
        </div>
      </section>

      <section className="flex flex-col gap-4">
        <div>
          <h2 className="text-sm font-semibold uppercase tracking-wide text-text-muted">Hero banners</h2>
          <p className="mt-1.5 text-xs text-text-faint">
            How tall the backdrop image behind the hero is. At {HERO_HEIGHT_REM}rem it ends with the
            hero; taller shows more of the artwork, running on behind the content below and fading
            out there.
          </p>
        </div>

        <div className="flex flex-col gap-4 rounded-xl border border-border bg-surface p-5">
          {backdropSlider("home_hero_backdrop_height", "home-hero-height", "Home")}
          {backdropSlider("detail_hero_backdrop_height", "detail-hero-height", "Title pages")}
        </div>
      </section>

      <section className="flex flex-col gap-4">
        <div>
          <h2 className="text-sm font-semibold uppercase tracking-wide text-text-muted">Playback fallbacks</h2>
          <p className="mt-1.5 text-xs text-text-faint">
            Used as a local fallback when the account-level preference (Playback section) doesn't
            match a track on a given title.
          </p>
        </div>

        <div className="flex flex-col gap-4 rounded-xl border border-border bg-surface p-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="preferred-audio" className="text-sm font-medium text-text-muted">
                Preferred audio language
              </label>
              <select
                id="preferred-audio"
                value={settings.preferred_audio_language ?? ""}
                onChange={(e) => persist({ ...settings, preferred_audio_language: e.currentTarget.value || null })}
                className={selectClass}
              >
                <option value="">Use server/title default</option>
                {LANGUAGE_OPTIONS.map(([code, label]) => (
                  <option key={code} value={code}>
                    {label}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor="preferred-subtitle" className="text-sm font-medium text-text-muted">
                Preferred subtitle language
              </label>
              <select
                id="preferred-subtitle"
                value={settings.preferred_subtitle_language ?? ""}
                onChange={(e) => persist({ ...settings, preferred_subtitle_language: e.currentTarget.value || null })}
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
      </section>

      <section className="flex flex-col gap-4">
        <div>
          <h2 className="text-sm font-semibold uppercase tracking-wide text-text-muted">Watchlist</h2>
          <p className="mt-1.5 text-xs text-text-faint">
            The watchlist itself is still stored on your Jellyfin account (a preferences entry, not
            a real server feature) — these controls just manage that local to this app.
          </p>
        </div>

        <div className="flex flex-col gap-4 rounded-xl border border-border bg-surface p-5">
          <label className="flex items-center gap-2 text-sm text-text">
            <input
              type="checkbox"
              checked={settings.watchlist_enabled}
              onChange={(e) => persist({ ...settings, watchlist_enabled: e.currentTarget.checked })}
            />
            Enable the watchlist feature
          </label>
          <p className="text-xs text-text-faint">
            Turning this off hides the watchlist everywhere in the app (Home, Library, and the
            bookmark toggle on title pages). It does not delete anything already saved — turn it
            back on and your list is still there.
          </p>

          <div className="flex flex-wrap items-center gap-3 border-t border-border pt-4">
            <button
              type="button"
              onClick={doBackup}
              disabled={!session || !watchlistCtx.watchlist || backupState === "working"}
              className="rounded-lg border border-border bg-surface-raised px-3.5 py-2 text-sm font-medium text-text transition-colors hover:border-accent/60 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {backupState === "working" ? "Saving…" : "Backup watchlist…"}
            </button>

            <button
              type="button"
              onClick={doRestore}
              disabled={!session || restoreState === "working"}
              className="rounded-lg border border-border bg-surface-raised px-3.5 py-2 text-sm font-medium text-text transition-colors hover:border-accent/60 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {restoreState === "working" ? "Restoring…" : "Restore watchlist…"}
            </button>

            <button
              type="button"
              onClick={requestClear}
              disabled={!session || clearState === "working"}
              className={`rounded-lg border px-3.5 py-2 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                confirmClear
                  ? "border-danger bg-danger/15 text-danger"
                  : "border-border bg-surface-raised text-text hover:border-danger/60 hover:text-danger"
              }`}
            >
              {clearState === "working" ? "Clearing…" : confirmClear ? "Click again to confirm" : "Clear watchlist cache"}
            </button>
          </div>

          <p className="text-xs text-text-faint">
            Backup saves your current watchlist as a JSON file you choose. Restore replaces your
            current watchlist with one from a backup file. Clear deletes the watchlist stored on
            your Jellyfin account entirely — back it up first if you might want it again.
          </p>

          <p className="text-xs text-text-faint" aria-live="polite">
            {backupState === "done" && "Watchlist backed up."}
            {restoreState === "done" && "Watchlist restored."}
            {clearState === "done" && "Watchlist cache cleared."}
            {(backupState === "error" || restoreState === "error" || clearState === "error") &&
              (actionError ?? "Something went wrong.")}
          </p>
        </div>
      </section>
    </div>
  );
}
