import { useEffect, useState } from "react";
import { getReleasesForMovie, grabRelease, type RadarrRelease } from "../../lib/radarr";
import OverlayScrollbar from "../ui/OverlayScrollbar";

function formatSize(bytes: number): string {
  const gb = bytes / (1024 * 1024 * 1024);
  return gb >= 1 ? `${gb.toFixed(1)} GB` : `${(bytes / (1024 * 1024)).toFixed(0)} MB`;
}

/**
 * Same seeder-based health tiering as Sonarr's InteractiveSearchModal —
 * see that file's doc comment for the reasoning behind the thresholds.
 */
type PeerHealth = "none" | "weak" | "fair" | "strong";

function peerHealth(release: RadarrRelease): PeerHealth {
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

/** Matches Radarr's own "Age" column: sub-day releases show hours/minutes instead of rounding to "0 days". */
function formatAge(release: RadarrRelease): string {
  if (release.age >= 1) return `${release.age}d`;
  if (release.ageHours !== undefined && release.ageHours >= 1) return `${Math.round(release.ageHours)}h`;
  if (release.ageMinutes !== undefined) return `${Math.round(release.ageMinutes)}m`;
  return "—";
}

/** Same one-line error shortening as Sonarr's InteractiveSearchModal. */
function summarizeGrabError(message: string): string {
  const firstLine = message.split("\n")[0].trim();
  const MAX = 90;
  return firstLine.length > MAX ? `${firstLine.slice(0, MAX - 1)}…` : firstLine;
}

interface InteractiveSearchModalProps {
  baseUrl: string;
  apiKey: string;
  movieId: number;
  movieTitle: string;
  onClose: () => void;
}

/**
 * Radarr's "interactive search" — list candidate releases for one movie
 * (GET /release) and let the user grab a specific one (POST /release).
 * Mirrors Sonarr's InteractiveSearchModal, minus the Scene Info column:
 * Radarr releases carry no scene/TheXEM mapping concept (that's a TV-only
 * numbering problem), so there's nothing to flag there. Only supports a
 * plain grab, same scope limitation as the Sonarr version.
 */
export default function InteractiveSearchModal({
  baseUrl,
  apiKey,
  movieId,
  movieTitle,
  onClose,
}: InteractiveSearchModalProps) {
  const [releases, setReleases] = useState<RadarrRelease[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [grabbingGuid, setGrabbingGuid] = useState<string | null>(null);
  const [grabErrors, setGrabErrors] = useState<Map<string, string>>(new Map());

  useEffect(() => {
    let cancelled = false;
    getReleasesForMovie(baseUrl, apiKey, movieId)
      .then((data) => {
        if (!cancelled) setReleases(data);
      })
      .catch((err) => {
        if (!cancelled) setLoadError(err instanceof Error ? err.message : String(err));
      });
    return () => {
      cancelled = true;
    };
  }, [baseUrl, apiKey, movieId]);

  async function handleGrab(release: RadarrRelease) {
    setGrabbingGuid(release.guid);
    setGrabErrors((prev) => {
      if (!prev.has(release.guid)) return prev;
      const next = new Map(prev);
      next.delete(release.guid);
      return next;
    });
    try {
      await grabRelease(baseUrl, apiKey, release);
      onClose();
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setGrabErrors((prev) => new Map(prev).set(release.guid, message));
    } finally {
      setGrabbingGuid(null);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-6" onClick={onClose}>
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[85vh] w-[96vw] flex-col gap-4 rounded-xl border border-border bg-bg p-6 shadow-2xl 2xl:w-[88vw]"
      >
        <div className="flex items-center justify-between gap-4">
          <div className="min-w-0">
            <p className="font-serif text-lg font-medium text-text">Interactive search</p>
            <p className="truncate text-sm text-text-muted">{movieTitle}</p>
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
