import { useEffect, useState } from "react";
import { getReleasesForEpisode, grabRelease, type SonarrRelease } from "../../lib/sonarr";
import OverlayScrollbar from "../ui/OverlayScrollbar";

function formatSize(bytes: number): string {
  const gb = bytes / (1024 * 1024 * 1024);
  return gb >= 1 ? `${gb.toFixed(1)} GB` : `${(bytes / (1024 * 1024)).toFixed(0)} MB`;
}

/**
 * Seeder-based health tier for the Peers column — absolute thresholds
 * (not relative to the other rows in this result set), so a row's color
 * doesn't shift as more/fewer results come back and stays meaningful if
 * read in isolation. Usenet releases have no peer concept and are left
 * neutral rather than scored.
 *
 * Deliberately strict: most real torrents sit in the single digits, so
 * thresholds that only distinguished "healthy" past 5 seeders and
 * "strong" past 25 barely colored anything — "strong" now means an
 * actually well-seeded release, not just "better than terrible". Also
 * weighed against leechers: a handful of seeders starved by many more
 * leechers (more demand than supply) is worse than the same seeder count
 * with few/no leechers, so a lopsided ratio caps the tier even when the
 * raw seeder count alone would look fine.
 */
type PeerHealth = "none" | "weak" | "fair" | "strong";

function peerHealth(release: SonarrRelease): PeerHealth {
  const seeders = release.seeders ?? 0;
  const leechers = release.leechers ?? 0;
  if (seeders === 0) return "none";
  const ratio = seeders / Math.max(leechers, 1);
  if (seeders < 3 || ratio < 0.5) return "weak";
  if (seeders < 15 || ratio < 1.5) return "fair";
  return "strong";
}

const PEER_HEALTH_CLASS: Record<PeerHealth, string> = {
  none: "text-danger",
  weak: "text-amber-400",
  fair: "text-accent",
  strong: "text-emerald-400",
};

/** Matches Sonarr's own "Age" column: sub-day releases show hours/minutes instead of rounding to "0 days". */
function formatAge(release: SonarrRelease): string {
  if (release.age >= 1) return `${release.age}d`;
  if (release.ageHours !== undefined && release.ageHours >= 1) return `${Math.round(release.ageHours)}h`;
  if (release.ageMinutes !== undefined) return `${Math.round(release.ageMinutes)}m`;
  return "—";
}

/**
 * Whether this release's Scene Info is worth flagging at all — most
 * releases carry no scene/TheXEM mapping, which is the normal case and
 * shows nothing (matching Sonarr's own ReleaseSceneIndicator). Only a
 * mapping that's actually ambiguous/mismatched, or a release Sonarr
 * couldn't confirm maps to the requested episode, earns the warning icon.
 */
function sceneInfoIsSuspect(release: SonarrRelease): boolean {
  if (release.episodeRequested === false) return true;
  const origin = release.sceneMapping?.sceneOrigin;
  return origin === "mixed" || origin === "unknown" || origin === "unknown:tvdb";
}

function sceneInfoTooltip(release: SonarrRelease): string {
  const mapping = release.sceneMapping;
  const lines: string[] = [];
  if (release.episodeRequested === false) {
    lines.push("This release doesn't appear to map to the episode you searched for.");
  }
  if (mapping?.comment) lines.push(mapping.comment);
  if (mapping?.title) lines.push(`Scene title: ${mapping.title}`);
  if (mapping?.seasonNumber !== undefined && mapping.episodeNumbers?.length) {
    lines.push(`Scene numbering: S${mapping.seasonNumber}E${mapping.episodeNumbers.join("E")}`);
  }
  return lines.length > 0 ? lines.join("\n") : "Scene numbering for this release is ambiguous.";
}

interface InteractiveSearchModalProps {
  baseUrl: string;
  apiKey: string;
  episodeId: number;
  episodeTitle: string;
  onClose: () => void;
  /**
   * Fired right before `onClose` after a successful grab (not on a plain
   * dismiss) so the series detail screen can refresh its queue — otherwise
   * the episode row keeps showing "Missing" until the screen is revisited,
   * since grabbing only adds a Sonarr queue record, it doesn't change
   * anything `getSeriesSeasons` already fetched before the modal opened.
   */
  onGrabbed?: () => void;
}

/**
 * Sonarr's "interactive search" — list candidate releases for one episode
 * (GET /release) and let the user grab a specific one (POST /release)
 * instead of letting Sonarr's automatic search pick for them. Modal rather
 * than a separate route: it's a short-lived, single-episode action
 * triggered from the episode row, not a destination worth its own URL.
 *
 * Columns mirror Sonarr's own interactive search table (Age, Title, Scene
 * Info, Indexer, Size, Peers, Languages, Quality, Rejections). Scene Info
 * and Rejections are both indicator+tooltip, not inline text/lists,
 * matching how Sonarr itself presents them — most releases have nothing
 * to flag in either column, so spelling it all out inline would mostly
 * just be noise crowding out the Title column, which needs the room far
 * more (release titles run long and are the main thing being compared).
 *
 * Only supports a plain grab ("Add to download queue"), not Sonarr's
 * separate "override and add to download queue" (which lets you manually
 * re-pick series/season/episode/quality before grabbing) — out of scope
 * for now; this modal's grab always sends the release exactly as returned.
 */
/**
 * Shortens a raw Sonarr/transport error (which can run to a full sentence
 * or more — a rejected-release message, a download-client failure, etc.)
 * to a one-line summary fit for a toast, with the full text kept around
 * only for a hover tooltip rather than ever being dumped inline.
 */
function summarizeGrabError(message: string): string {
  const firstLine = message.split("\n")[0].trim();
  const MAX = 90;
  return firstLine.length > MAX ? `${firstLine.slice(0, MAX - 1)}…` : firstLine;
}

export default function InteractiveSearchModal({
  baseUrl,
  apiKey,
  episodeId,
  episodeTitle,
  onClose,
  onGrabbed,
}: InteractiveSearchModalProps) {
  const [releases, setReleases] = useState<SonarrRelease[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [grabbingGuid, setGrabbingGuid] = useState<string | null>(null);
  // Keyed by release guid so one release's failed grab doesn't get
  // confused for another's, and stays attached to that specific row
  // instead of a single modal-wide banner — fixes a prior version that
  // dumped the raw error message into the whole results window.
  const [grabErrors, setGrabErrors] = useState<Map<string, string>>(new Map());

  useEffect(() => {
    let cancelled = false;
    getReleasesForEpisode(baseUrl, apiKey, episodeId)
      .then((data) => {
        if (!cancelled) setReleases(data);
      })
      .catch((err) => {
        if (!cancelled) setLoadError(err instanceof Error ? err.message : String(err));
      });
    return () => {
      cancelled = true;
    };
  }, [baseUrl, apiKey, episodeId]);

  async function handleGrab(release: SonarrRelease) {
    setGrabbingGuid(release.guid);
    setGrabErrors((prev) => {
      if (!prev.has(release.guid)) return prev;
      const next = new Map(prev);
      next.delete(release.guid);
      return next;
    });
    try {
      await grabRelease(baseUrl, apiKey, release);
      onGrabbed?.();
      onClose();
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setGrabErrors((prev) => new Map(prev).set(release.guid, message));
    } finally {
      setGrabbingGuid(null);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-6"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[85vh] w-[96vw] flex-col gap-4 rounded-xl border border-border bg-bg p-6 shadow-2xl 2xl:w-[88vw]"
      >
        <div className="flex items-center justify-between gap-4">
          <div className="min-w-0">
            <p className="font-serif text-lg font-medium text-text">Interactive search</p>
            <p className="truncate text-sm text-text-muted">{episodeTitle}</p>
          </div>
          <button
            onClick={onClose}
            aria-label="Close"
            className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full text-text-muted hover:bg-white/10 hover:text-text"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>

        {loadError && <p className="text-sm text-danger">{loadError}</p>}
        {!releases && !loadError && (
          <p className="text-sm text-text-muted">Searching indexers… this can take up to a minute or two.</p>
        )}
        {releases && releases.length === 0 && (
          <p className="text-sm text-text-muted">No releases found.</p>
        )}

        {releases && releases.length > 0 && (
          <OverlayScrollbar className="h-full">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-bg uppercase tracking-wide text-text-faint">
                <tr>
                  <th className="pb-2 pr-3 font-medium">Age</th>
                  <th className="pb-2 pr-3 font-medium">Title</th>
                  <th className="pb-2 pr-2 font-medium">Scene</th>
                  <th className="pb-2 pr-3 font-medium">Indexer</th>
                  <th className="pb-2 pr-3 font-medium">Size</th>
                  <th className="pb-2 pr-3 font-medium">Peers</th>
                  <th className="pb-2 pr-3 font-medium">Languages</th>
                  <th className="pb-2 pr-3 font-medium">Quality</th>
                  <th className="pb-2 pr-2 font-medium">Issues</th>
                  <th className="pb-2 pr-1 font-medium" />
                </tr>
              </thead>
              <tbody>
                {releases.map((release) => (
                  <tr key={release.guid} className="border-t border-border">
                    <td className="whitespace-nowrap py-2 pr-3 text-text-muted">{formatAge(release)}</td>
                    <td className="py-2 pr-3 text-text" title={release.title}>
                      <span className="line-clamp-2 break-all">{release.title}</span>
                    </td>
                    <td className="py-2 pr-2 text-center">
                      {sceneInfoIsSuspect(release) && (
                        <span title={sceneInfoTooltip(release)} className="inline-flex cursor-help text-amber-400">
                          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                            <path d="M12 9v4M12 17h.01" />
                            <path d="M10.3 3.9 2.6 17.5a1.5 1.5 0 0 0 1.3 2.25h16.2a1.5 1.5 0 0 0 1.3-2.25L13.7 3.9a1.5 1.5 0 0 0-2.6 0z" />
                          </svg>
                        </span>
                      )}
                    </td>
                    <td className="whitespace-nowrap py-2 pr-3 text-text-muted">{release.indexer}</td>
                    <td className="whitespace-nowrap py-2 pr-3 text-text-muted">{formatSize(release.size)}</td>
                    <td className="whitespace-nowrap py-2 pr-3">
                      {release.protocol === "torrent" ? (
                        <span className={`font-medium ${PEER_HEALTH_CLASS[peerHealth(release)]}`}>
                          {release.seeders ?? 0} / {release.leechers ?? 0}
                        </span>
                      ) : (
                        <span className="text-text-muted">—</span>
                      )}
                    </td>
                    <td className="whitespace-nowrap py-2 pr-3 text-text-muted">
                      {release.languages && release.languages.length > 0
                        ? release.languages.map((l) => l.name).join(", ")
                        : "—"}
                    </td>
                    <td className="whitespace-nowrap py-2 pr-3 text-text-muted">{release.quality.quality.name}</td>
                    <td className="py-2 pr-2 text-center">
                      {release.rejections && release.rejections.length > 0 && (
                        <span
                          title={release.rejections.join("\n")}
                          className="inline-flex cursor-help text-danger"
                        >
                          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                            <path d="M12 9v4M12 17h.01" />
                            <path d="M10.3 3.9 2.6 17.5a1.5 1.5 0 0 0 1.3 2.25h16.2a1.5 1.5 0 0 0 1.3-2.25L13.7 3.9a1.5 1.5 0 0 0-2.6 0z" />
                          </svg>
                        </span>
                      )}
                    </td>
                    <td className="py-2 pr-1 text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        {grabErrors.has(release.guid) && (
                          <span
                            title={grabErrors.get(release.guid)}
                            className="inline-flex cursor-help items-center gap-1 rounded-full bg-danger/15 px-1.5 py-0.5 text-[10px] font-medium text-danger"
                          >
                            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" className="flex-shrink-0">
                              <path d="M12 9v4M12 17h.01" />
                              <circle cx="12" cy="12" r="9" />
                            </svg>
                            {summarizeGrabError(grabErrors.get(release.guid)!)}
                          </span>
                        )}
                        <button
                          onClick={() => handleGrab(release)}
                          disabled={grabbingGuid !== null}
                          title="Add to download queue"
                          aria-label={`Add "${release.title}" to download queue`}
                          className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full text-text-muted transition-colors hover:bg-white/10 hover:text-accent disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          {grabbingGuid === release.guid ? (
                            <svg
                              width="14"
                              height="14"
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="2"
                              className="animate-spin"
                            >
                              <path d="M21 12a9 9 0 1 1-2.6-6.4" />
                            </svg>
                          ) : (
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                              <path d="M12 4v12m0 0 5-5m-5 5-5-5" />
                              <path d="M4 19.5h16" />
                            </svg>
                          )}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </OverlayScrollbar>
        )}
      </div>
    </div>
  );
}
