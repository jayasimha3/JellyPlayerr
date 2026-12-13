// Server-side Jellyfin user preferences (UserConfiguration) — the same
// settings the official web client's Playback/Display preference pages
// edit, stored on the user's account on the server (GET /Users/Me,
// POST /Users/{id}/Configuration) and shared across every client that
// user signs into. Deliberately separate from lib/settingsStore.ts, which
// is this app's own *local* client-only prefs (subtitle appearance/
// rendering, which has no Jellyfin server-side equivalent).
import type { Api } from "@jellyfin/sdk";
import { getUserApi } from "@jellyfin/sdk/lib/utils/api/user-api";
import type { UserConfiguration } from "@jellyfin/sdk/lib/generated-client/models/user-configuration";
import { SubtitlePlaybackMode } from "@jellyfin/sdk/lib/generated-client/models/subtitle-playback-mode";

export type { UserConfiguration };
export { SubtitlePlaybackMode };

/** Fetches the signed-in user's current server-side configuration. */
export async function getUserConfiguration(api: Api, userId: string): Promise<UserConfiguration> {
  const res = await getUserApi(api).getUserById({ userId });
  return res.data.Configuration ?? {};
}

/** The bits of the Jellyfin user profile the Account settings section shows. */
export interface UserInfo {
  name: string | null;
  isAdministrator: boolean;
  lastLoginDate: string | null;
  lastActivityDate: string | null;
}

/** Fetches the signed-in user's profile info (name, role, recent activity) for display. */
export async function getUserInfo(api: Api, userId: string): Promise<UserInfo> {
  const res = await getUserApi(api).getUserById({ userId });
  const user = res.data;
  return {
    name: user.Name ?? null,
    isAdministrator: user.Policy?.IsAdministrator ?? false,
    lastLoginDate: user.LastLoginDate ?? null,
    lastActivityDate: user.LastActivityDate ?? null,
  };
}

/**
 * Replaces the signed-in user's server-side configuration wholesale —
 * matches how the official web client's preferences pages save (they also
 * read-modify-write the whole object, not per-field patches), so callers
 * should spread over a freshly-fetched `getUserConfiguration` result
 * rather than constructing one from scratch.
 */
export async function updateUserConfiguration(
  api: Api,
  userId: string,
  configuration: UserConfiguration,
): Promise<void> {
  await getUserApi(api).updateUserConfiguration({ userId, userConfiguration: configuration });
}

/** Human-readable labels for SubtitlePlaybackMode, matching the official web client's wording. */
export const SUBTITLE_MODE_LABELS: Record<SubtitlePlaybackMode, string> = {
  [SubtitlePlaybackMode.Default]: "Default (let each app decide)",
  [SubtitlePlaybackMode.Smart]: "Smart (only when audio doesn't match your language)",
  [SubtitlePlaybackMode.Always]: "Always",
  [SubtitlePlaybackMode.OnlyForced]: "Only forced subtitles",
  [SubtitlePlaybackMode.None]: "None",
};
