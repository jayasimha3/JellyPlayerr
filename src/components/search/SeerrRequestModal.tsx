import { useEffect, useState } from "react";
import Button from "../ui/Button";
import OverlayScrollbar from "../ui/OverlayScrollbar";
import {
  getRadarrServiceDetail,
  getRadarrServices,
  getSonarrServiceDetail,
  getSonarrServices,
  requestMovie,
  requestTv,
  SeerrMediaStatus,
  type SeerrMediaType,
  type SeerrSeasonDetail,
  type SeerrService,
  type SeerrServiceDetail,
} from "../../lib/seerr";
import Modal, { useModalExit } from "../ui/Modal";

/** Same wording as ItemDetailScreen's seerrStatusLabel, plus an explicit "Not requested" for a season with no status at all — shown for every season row here (ItemDetailScreen's Seerr branch only shows a pill when there IS a status, since unrequested is just the unlabeled default there). */
function seasonStatusLabel(status: SeerrMediaStatus | undefined): string {
  switch (status) {
    case SeerrMediaStatus.Pending:
      return "Pending";
    case SeerrMediaStatus.Processing:
      return "Requested";
    case SeerrMediaStatus.PartiallyAvailable:
      return "Partially available";
    case SeerrMediaStatus.Available:
      return "Available";
    default:
      return "Not requested";
  }
}

interface SeerrRequestModalProps {
  baseUrl: string;
  apiKey: string;
  tmdbId: number;
  mediaType: SeerrMediaType;
  title: string;
  /** Already-known per-season availability (from the detail fetch) — lets this skip straight to picking seasons instead of a second detail round-trip. Movies pass undefined. */
  seasons?: SeerrSeasonDetail[];
  existingSeasonStatus?: Map<number, SeerrMediaStatus>;
  onClose: () => void;
  onRequested: () => void;
}

/**
 * Full Seerr request dialog — mirrors Seerr/Jellyseerr's own webui
 * "Request" modal: one season list (TV only) with a header-level "select
 * all" checkbox above the individual per-season checkboxes — not a
 * separate all/specific mode toggle, and not a literal "all" sent to the
 * API — picking "all" there just bulk-selects every not-yet-available
 * season into the same selection, which is then submitted as that same
 * explicit list either way. Plus target server, quality profile, and tags.
 * No root folder picker — Seerr already has a configured default per
 * server and this app doesn't need to expose overriding it. Movies get
 * the same dialog minus the season section.
 *
 * Seerr itself caches each configured Radarr/Sonarr server's profiles/root
 * folders/tags (populated server-side when the admin sets it up in Seerr's
 * Settings) — but only behind a *per-server* detail endpoint
 * (`/service/{radarr,sonarr}/:id`), not the bare server list
 * (`/service/{radarr,sonarr}`), which carries none of that. So this talks
 * to Seerr's /service/* endpoints twice: once up front for the server
 * list (to default-select one), then again for that server's own
 * profiles/root folders/tags — same two-step flow Seerr's own webui
 * follows when you open its Request dialog and pick a server.
 */
export default function SeerrRequestModal({
  baseUrl,
  apiKey,
  tmdbId,
  mediaType,
  title,
  seasons,
  existingSeasonStatus,
  onClose: onCloseProp,
  onRequested,
}: SeerrRequestModalProps) {
  const { close: onClose, modalProps } = useModalExit(onCloseProp);
  const [services, setServices] = useState<SeerrService[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [serverId, setServerId] = useState<number | undefined>(undefined);
  const [detail, setDetail] = useState<SeerrServiceDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  const [profileId, setProfileId] = useState<number | undefined>(undefined);
  // Not user-facing (see this component's doc comment) — still submitted,
  // defaulted from the selected server's own configured root folder.
  const [rootFolder, setRootFolder] = useState<string | undefined>(undefined);
  const [selectedTagIds, setSelectedTagIds] = useState<number[]>([]);

  const [selectedSeasons, setSelectedSeasons] = useState<Set<number>>(new Set());

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const isTv = mediaType === "tv";

  // Server list, to populate the picker and default-select one.
  useEffect(() => {
    let cancelled = false;
    const fetchServices = isTv ? getSonarrServices : getRadarrServices;
    fetchServices(baseUrl, apiKey)
      .then((list) => {
        if (cancelled) return;
        setServices(list);
        const defaultServer = list.find((s) => s.isDefault) ?? list[0];
        if (defaultServer) setServerId(defaultServer.id);
      })
      .catch((err) => {
        if (!cancelled) setLoadError(err instanceof Error ? err.message : String(err));
      });
    return () => {
      cancelled = true;
    };
  }, [baseUrl, apiKey, isTv]);

  // Detail (profiles/root folders/tags) for whichever server is currently
  // selected — re-fetched every time serverId changes, since each server
  // has its own set of all three.
  useEffect(() => {
    if (serverId == null) return;
    let cancelled = false;
    setDetail(null);
    setDetailError(null);
    setDetailLoading(true);
    const fetchDetail = isTv ? getSonarrServiceDetail : getRadarrServiceDetail;
    fetchDetail(baseUrl, apiKey, serverId)
      .then((d) => {
        if (cancelled) return;
        setDetail(d);
        setProfileId(d.server.activeProfileId || d.profiles[0]?.id);
        setRootFolder(d.rootFolders[0]?.path ?? d.server.activeDirectory);
        setSelectedTagIds(d.server.activeTags);
      })
      .catch((err) => {
        if (!cancelled) setDetailError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (!cancelled) setDetailLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [baseUrl, apiKey, isTv, serverId]);

  // Seasons not yet available/already in progress — the ones a request can
  // actually cover. Both the default selection and the header "select
  // all" checkbox work over this set, same as Seerr's own webui.
  const unrequestedSeasons = (seasons ?? [])
    .filter((s) => s.seasonNumber > 0)
    .filter((s) => {
      const status = existingSeasonStatus?.get(s.seasonNumber);
      return status !== SeerrMediaStatus.Available && status !== SeerrMediaStatus.Processing;
    });

  // Defaults to every unrequested season checked — same starting point as
  // Seerr's own webui's season list.
  useEffect(() => {
    if (!seasons) return;
    setSelectedSeasons(new Set(unrequestedSeasons.map((s) => s.seasonNumber)));
    // unrequestedSeasons is derived fresh every render from seasons/existingSeasonStatus — depending on those two instead avoids an infinite loop from a new array/closure identity each time.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seasons, existingSeasonStatus]);

  const allSelected = unrequestedSeasons.length > 0 && unrequestedSeasons.every((s) => selectedSeasons.has(s.seasonNumber));

  function toggleSeason(seasonNumber: number) {
    setSelectedSeasons((prev) => {
      const next = new Set(prev);
      if (next.has(seasonNumber)) next.delete(seasonNumber);
      else next.add(seasonNumber);
      return next;
    });
  }

  /** Header checkbox: selects every unrequested season, or clears the selection entirely — same bulk-toggle behavior as Seerr's own webui season list. */
  function toggleAllSeasons() {
    setSelectedSeasons(allSelected ? new Set() : new Set(unrequestedSeasons.map((s) => s.seasonNumber)));
  }

  function toggleTag(tagId: number) {
    setSelectedTagIds((prev) => (prev.includes(tagId) ? prev.filter((id) => id !== tagId) : [...prev, tagId]));
  }

  function handleSelectServer(nextServerId: number) {
    setServerId(nextServerId);
    // Profile/root folder/tags all reset once the new server's own detail
    // fetch above resolves — cleared here so stale options from the
    // previous server don't linger on screen during that fetch.
    setProfileId(undefined);
    setRootFolder(undefined);
    setSelectedTagIds([]);
  }

  const canSubmit = !isTv || selectedSeasons.size > 0;

  async function handleSubmit() {
    if (!canSubmit) return;
    setSubmitting(true);
    setSubmitError(null);
    const options = { serverId, profileId, rootFolder, tags: selectedTagIds };
    try {
      if (isTv) {
        await requestTv(baseUrl, apiKey, tmdbId, Array.from(selectedSeasons), options);
      } else {
        await requestMovie(baseUrl, apiKey, tmdbId, options);
      }
      onRequested();
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : String(err));
      setSubmitting(false);
    }
  }

  const loading = !services && !loadError;

  return (
    <Modal {...modalProps}>
      <OverlayScrollbar
        wrapperClassName="max-h-[85vh] w-[32rem]"
        className="max-h-[85vh] flex flex-col gap-5 rounded-xl border border-border bg-bg p-6 shadow-2xl"
      >
        <div className="flex items-center justify-between gap-4">
          <div className="min-w-0">
            <p className="font-serif text-lg font-medium text-text">Request {isTv ? "series" : "movie"}</p>
            <p className="truncate text-sm text-text-muted">{title}</p>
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
        {loading && <p className="text-sm text-text-muted">Loading…</p>}

        {!loading && !loadError && services && services.length === 0 && (
          <p className="text-sm text-text-muted">No {isTv ? "Sonarr" : "Radarr"} server is configured in Seerr.</p>
        )}

        {!loading && services && services.length > 0 && (
          <div className="flex flex-col gap-4">
            {isTv && seasons && seasons.length > 0 && (
              <div className="flex flex-col gap-1.5">
                <span className="text-sm font-medium text-text-muted">Seasons</span>
                <OverlayScrollbar
                  wrapperClassName="max-h-56 w-full rounded-lg border border-border"
                  className="max-h-56 flex flex-col"
                >
                  <label className="flex items-center gap-2 border-b border-border bg-white/[0.02] px-2.5 py-2 text-sm font-medium text-text hover:bg-white/5">
                    <input
                      type="checkbox"
                      checked={allSelected}
                      onChange={toggleAllSeasons}
                      disabled={unrequestedSeasons.length === 0}
                      className="h-3.5 w-3.5 flex-shrink-0 accent-accent"
                    />
                    <span>All seasons</span>
                  </label>
                  <div className="flex flex-col gap-1 p-2">
                    {seasons
                      .filter((s) => s.seasonNumber > 0)
                      .map((s) => {
                        const status = existingSeasonStatus?.get(s.seasonNumber);
                        const alreadyHandled =
                          status === SeerrMediaStatus.Available || status === SeerrMediaStatus.Processing;
                        return (
                          <label
                            key={s.seasonNumber}
                            className={`flex items-center gap-2.5 rounded px-1.5 py-1 text-sm hover:bg-white/5 ${
                              alreadyHandled ? "text-text-faint" : "text-text"
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={selectedSeasons.has(s.seasonNumber)}
                              onChange={() => toggleSeason(s.seasonNumber)}
                              disabled={alreadyHandled}
                              className="h-3.5 w-3.5 flex-shrink-0 accent-accent"
                            />
                            <span className="min-w-0 flex-1 truncate">{s.name || `Season ${s.seasonNumber}`}</span>
                            <span className="flex-shrink-0 text-xs text-text-faint">
                              {s.episodeCount} {s.episodeCount === 1 ? "episode" : "episodes"}
                            </span>
                            <span className="w-28 flex-shrink-0 text-right text-[11px] text-text-faint">
                              {seasonStatusLabel(status)}
                            </span>
                          </label>
                        );
                      })}
                  </div>
                </OverlayScrollbar>
              </div>
            )}

            {services.length > 1 && (
              <label className="flex flex-col gap-1.5">
                <span className="text-sm font-medium text-text-muted">Server</span>
                <select
                  value={serverId}
                  onChange={(e) => handleSelectServer(Number(e.currentTarget.value))}
                  className="rounded-lg border border-border bg-surface px-3 py-2 text-sm text-text outline-none transition-colors focus:border-accent"
                >
                  {services.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                      {s.is4k ? " (4K)" : ""}
                    </option>
                  ))}
                </select>
              </label>
            )}

            {detailError && <p className="text-sm text-danger">{detailError}</p>}
            {detailLoading && <p className="text-sm text-text-muted">Loading server options…</p>}

            {detail && detail.profiles.length > 0 && (
              <label className="flex flex-col gap-1.5">
                <span className="text-sm font-medium text-text-muted">Quality profile</span>
                <select
                  value={profileId}
                  onChange={(e) => setProfileId(Number(e.currentTarget.value))}
                  className="rounded-lg border border-border bg-surface px-3 py-2 text-sm text-text outline-none transition-colors focus:border-accent"
                >
                  {detail.profiles.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </label>
            )}

            {detail && detail.tags.length > 0 && (
              <div className="flex flex-col gap-1.5">
                <span className="text-sm font-medium text-text-muted">Tags</span>
                <div className="flex flex-wrap gap-1.5">
                  {detail.tags.map((tag) => {
                    const active = selectedTagIds.includes(tag.id);
                    return (
                      <button
                        key={tag.id}
                        onClick={() => toggleTag(tag.id)}
                        className={`rounded-full px-2.5 py-1 text-xs font-medium transition-colors ${
                          active
                            ? "bg-accent/15 text-accent"
                            : "border border-border text-text-muted hover:border-text-faint hover:text-text"
                        }`}
                      >
                        {tag.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {submitError && <p className="text-sm text-danger">{submitError}</p>}

            <div className="flex justify-end gap-2.5 pt-1">
              <Button variant="ghost" onClick={onClose} disabled={submitting}>
                Cancel
              </Button>
              <Button variant="primary" onClick={handleSubmit} disabled={submitting || !canSubmit}>
                {submitting ? "Requesting…" : "Request"}
              </Button>
            </div>
          </div>
        )}
      </OverlayScrollbar>
    </Modal>
  );
}
