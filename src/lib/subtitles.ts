// Jellyfin subtitle editing: list a server's known languages, search remote
// subtitles for an item (handled server-side by whatever subtitle-fetcher
// plugin is installed, e.g. OpenSubtitles — this app only ever talks to
// Jellyfin's own /Items/{id}/RemoteSearch/Subtitles, never the plugin
// directly), download a chosen remote result (which Jellyfin then saves as
// a new external subtitle stream on the item), and delete an existing
// external subtitle stream. Mirrors Jellyfin's web client's "Edit
// Subtitles" dialog (components/mediainfo/subtitleEditor).
import type { Api } from "@jellyfin/sdk";
import type { CultureDto } from "@jellyfin/sdk/lib/generated-client/models/culture-dto";
import type { RemoteSubtitleInfo } from "@jellyfin/sdk/lib/generated-client/models/remote-subtitle-info";
import { getLocalizationApi } from "@jellyfin/sdk/lib/utils/api/localization-api";
import { getSubtitleApi } from "@jellyfin/sdk/lib/utils/api/subtitle-api";

export type { CultureDto, RemoteSubtitleInfo };

/**
 * Jellyfin gates every subtitle search/download/delete endpoint behind the
 * logged-in user's own "Subtitle management" policy (UserPolicy.
 * EnableSubtitleManagement) — off by default for non-admin accounts, and
 * distinct from general admin rights. A 403 from any of these calls means
 * that, not a bug in the request, so it's rethrown with a message pointing
 * at the fix (Dashboard > Users > this user > Permissions) instead of the
 * raw "Request failed with status code 403".
 */
function rethrowAsSubtitleError(err: unknown): never {
  const status = (err as { response?: { status?: number } } | undefined)?.response?.status;
  if (status === 403) {
    throw new Error(
      "This account doesn't have subtitle management enabled. In Jellyfin, go to Dashboard > Users > (this user) > Profile and turn on \"Allow subtitle management\", then sign in again.",
    );
  }
  throw err instanceof Error ? err : new Error(String(err));
}

/** The server's known languages/cultures, for the "search by language" picker. */
export async function getCultures(api: Api): Promise<CultureDto[]> {
  try {
    const res = await getLocalizationApi(api).getCultures();
    return res.data ?? [];
  } catch (err) {
    rethrowAsSubtitleError(err);
  }
}

/**
 * Searches for remote subtitles for this item in the given language —
 * handled server-side by whichever subtitle-fetcher plugin is installed
 * (OpenSubtitles being the common one); this call itself is plugin-agnostic.
 */
export async function searchRemoteSubtitles(
  api: Api,
  itemId: string,
  language: string,
  isPerfectMatch?: boolean,
): Promise<RemoteSubtitleInfo[]> {
  try {
    const res = await getSubtitleApi(api).searchRemoteSubtitles({ itemId, language, isPerfectMatch });
    return res.data ?? [];
  } catch (err) {
    rethrowAsSubtitleError(err);
  }
}

/** Downloads a chosen remote search result and saves it as a new external subtitle stream on the item. */
export async function downloadRemoteSubtitle(api: Api, itemId: string, subtitleId: string): Promise<void> {
  try {
    await getSubtitleApi(api).downloadRemoteSubtitles({ itemId, subtitleId });
  } catch (err) {
    rethrowAsSubtitleError(err);
  }
}

/** Deletes an existing external subtitle stream (by its MediaStream.Index) from the item. */
export async function deleteSubtitle(api: Api, itemId: string, index: number): Promise<void> {
  try {
    await getSubtitleApi(api).deleteSubtitle({ itemId, index });
  } catch (err) {
    rethrowAsSubtitleError(err);
  }
}
