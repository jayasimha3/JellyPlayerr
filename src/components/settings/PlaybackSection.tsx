import { useEffect, useState } from "react";
import { useAuth } from "../../lib/AuthContext";
import { LANGUAGE_OPTIONS } from "../../lib/settingsStore";
import {
  getUserConfiguration,
  updateUserConfiguration,
  SubtitlePlaybackMode,
  SUBTITLE_MODE_LABELS,
  type UserConfiguration,
} from "../../lib/jellyfinUserPrefs";
import { SectionHeader, selectClass } from "./shared";

/** Your Jellyfin account's own Playback/Display preferences — same object the official web client's preference pages edit, shared with every other Jellyfin client you sign into. Local, client-only fallbacks live in Client settings instead. */
export default function PlaybackSection() {
  const { session } = useAuth();

  const [serverConfig, setServerConfig] = useState<UserConfiguration | null>(null);
  const [serverConfigLoading, setServerConfigLoading] = useState(true);
  const [serverSaveState, setServerSaveState] = useState<"idle" | "saving" | "saved" | "error">("idle");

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
    </div>
  );
}
