import { useEffect, useMemo, useState } from "react";
import type { Api } from "@jellyfin/sdk";
import type { MediaStream } from "@jellyfin/sdk/lib/generated-client/models/media-stream";
import { MediaStreamType } from "@jellyfin/sdk/lib/generated-client/models/media-stream-type";
import Button from "../ui/Button";
import OverlayScrollbar from "../ui/OverlayScrollbar";
import {
  deleteSubtitle,
  downloadRemoteSubtitle,
  getCultures,
  searchRemoteSubtitles,
  type CultureDto,
  type RemoteSubtitleInfo,
} from "../../lib/subtitles";
import Modal, { useModalExit } from "../ui/Modal";

/** Preferred default language for the search picker: the item's own audio/subtitle language if it has one, else English. */
function defaultLanguage(streams: MediaStream[]): string {
  const withLang = streams.find((s) => s.Language);
  return withLang?.Language || "eng";
}

function formatDate(iso: string | null | undefined): string | undefined {
  if (!iso) return undefined;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return undefined;
  return date.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
}

/** "1h 52m" / "45m" from Jellyfin ticks (100ns units) — same breakdown as lib/format.ts's formatRuntime, kept local since this file only ever formats one specific thing (the item's own runtime, for the duration-match column). */
function formatRuntimeTicks(ticks: number | null | undefined): string | undefined {
  if (!ticks || ticks <= 0) return undefined;
  const totalMinutes = Math.round(ticks / 10_000_000 / 60);
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  if (h === 0) return `${m}m`;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

interface EditSubtitlesModalProps {
  api: Api;
  itemId: string;
  itemTitle: string;
  /** The item's current MediaStreams (video+audio+subtitle) — used to list existing subtitles and to default the search language. */
  mediaStreams: MediaStream[];
  /** The item's own runtime, for the search results' duration-match column. Omitted (no comparison shown) if the item carries no runtime. */
  runtimeTicks?: number | null;
  onClose: () => void;
  /** Called after any change (download or delete) that the caller should reflect — e.g. refetching the item to pick up the new/removed stream. */
  onChanged: () => void;
}

/**
 * Jellyfin's "Edit Subtitles" dialog: the item's current subtitle streams
 * (external ones removable) plus a language-scoped search against
 * /Items/{id}/RemoteSearch/Subtitles — served by whatever subtitle-fetcher
 * plugin (e.g. OpenSubtitles) the server has installed; this dialog is
 * plugin-agnostic and just renders whatever results come back. Picking a
 * result downloads it via /RemoteSearch/Subtitles/{subtitleId}/{itemId},
 * which Jellyfin saves server-side as a new external subtitle stream.
 */
export default function EditSubtitlesModal({
  api,
  itemId,
  itemTitle,
  mediaStreams,
  runtimeTicks,
  onClose: onCloseProp,
  onChanged,
}: EditSubtitlesModalProps) {
  const { close: onClose, modalProps } = useModalExit(onCloseProp);
  const subtitleStreams = useMemo(
    () => mediaStreams.filter((s) => s.Type === MediaStreamType.Subtitle),
    [mediaStreams],
  );
  const itemRuntimeLabel = formatRuntimeTicks(runtimeTicks);

  const [cultures, setCultures] = useState<CultureDto[] | null>(null);
  const [culturesError, setCulturesError] = useState<string | null>(null);
  const [language, setLanguage] = useState<string>(() => defaultLanguage(mediaStreams));

  const [results, setResults] = useState<RemoteSubtitleInfo[] | null>(null);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [searching, setSearching] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);

  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const [deletingIndex, setDeletingIndex] = useState<number | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    getCultures(api)
      .then((list) => {
        if (!cancelled) setCultures(list);
      })
      .catch((err) => {
        if (!cancelled) setCulturesError(err instanceof Error ? err.message : String(err));
      });
    return () => {
      cancelled = true;
    };
  }, [api]);

  async function runSearch() {
    if (!language) return;
    setHasSearched(true);
    setSearching(true);
    setSearchError(null);
    try {
      const data = await searchRemoteSubtitles(api, itemId, language);
      setResults(data);
    } catch (err) {
      setSearchError(err instanceof Error ? err.message : String(err));
      setResults(null);
    } finally {
      setSearching(false);
    }
  }

  async function handleDownload(result: RemoteSubtitleInfo) {
    if (!result.Id) return;
    setDownloadingId(result.Id);
    setDownloadError(null);
    try {
      await downloadRemoteSubtitle(api, itemId, result.Id);
      onChanged();
    } catch (err) {
      setDownloadError(err instanceof Error ? err.message : String(err));
    } finally {
      setDownloadingId(null);
    }
  }

  async function handleDelete(stream: MediaStream) {
    if (stream.Index == null) return;
    setDeletingIndex(stream.Index);
    setDeleteError(null);
    try {
      await deleteSubtitle(api, itemId, stream.Index);
      onChanged();
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : String(err));
    } finally {
      setDeletingIndex(null);
    }
  }

  return (
    <Modal {...modalProps}>
      <div
        className="flex max-h-[85vh] w-[56rem] flex-col gap-5 overflow-hidden rounded-xl border border-border bg-bg p-6 shadow-2xl"
      >
        <div className="flex items-center justify-between gap-4">
          <div className="min-w-0">
            <p className="font-serif text-lg font-medium text-text">Edit subtitles</p>
            <p className="truncate text-sm text-text-muted">{itemTitle}</p>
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

        <OverlayScrollbar className="h-full flex flex-col gap-5 pr-1">
          {/* Current subtitles */}
          <div className="flex flex-col gap-1.5">
            <span className="text-sm font-medium text-text-muted">Current subtitles</span>
            {subtitleStreams.length === 0 ? (
              <p className="text-sm text-text-faint">No subtitles on this item yet.</p>
            ) : (
              <div className="flex flex-col overflow-hidden rounded-lg border border-border">
                {subtitleStreams.map((stream) => {
                  const label =
                    stream.DisplayTitle || stream.Title || stream.Language || `Subtitle ${stream.Index}`;
                  const canDelete = Boolean(stream.IsExternal) && stream.Index != null;
                  return (
                    <div
                      key={stream.Index}
                      className="flex items-center justify-between gap-3 border-b border-border px-3 py-2 text-sm last:border-b-0"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-text">{label}</p>
                        <p className="text-xs text-text-faint">
                          {stream.IsExternal ? "External" : "Embedded"}
                          {stream.Codec ? ` · ${stream.Codec.toUpperCase()}` : ""}
                          {stream.IsForced ? " · Forced" : ""}
                        </p>
                      </div>
                      {canDelete && (
                        <button
                          onClick={() => handleDelete(stream)}
                          disabled={deletingIndex === stream.Index}
                          title="Delete subtitle"
                          aria-label={`Delete "${label}"`}
                          className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full text-text-muted transition-colors hover:bg-danger/10 hover:text-danger disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          {deletingIndex === stream.Index ? (
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="animate-spin">
                              <path d="M21 12a9 9 0 1 1-2.6-6.4" />
                            </svg>
                          ) : (
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                              <path d="M4 7h16M9 7V4h6v3m-8 0 1 13h8l1-13" />
                            </svg>
                          )}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
            {deleteError && <p className="text-sm text-danger">{deleteError}</p>}
          </div>

          {/* Search for new subtitles */}
          <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0 flex-shrink-0">
                {itemRuntimeLabel && (
                  <span className="text-xs text-text-faint">
                    This item's runtime: <span className="text-text-muted">{itemRuntimeLabel}</span>
                  </span>
                )}
              </div>
              <div className="flex min-w-0 items-center gap-2">
                {culturesError ? (
                  <span className="text-xs text-danger">Couldn't load languages</span>
                ) : (
                  <select
                    value={language}
                    onChange={(e) => setLanguage(e.currentTarget.value)}
                    disabled={!cultures}
                    className="min-w-0 rounded-lg border border-border bg-surface px-3 py-1.5 text-sm text-text outline-none transition-colors focus:border-accent disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {!cultures && <option>Loading…</option>}
                    {cultures?.map((c) => (
                      <option key={c.ThreeLetterISOLanguageName ?? c.Name} value={c.ThreeLetterISOLanguageName ?? c.Name}>
                        {c.DisplayName ?? c.Name}
                      </option>
                    ))}
                  </select>
                )}
                <Button variant="primary" onClick={runSearch} disabled={!language || searching} className="flex-shrink-0">
                  {searching ? "Searching…" : "Search"}
                </Button>
              </div>
            </div>

            {downloadError && <p className="text-sm text-danger">{downloadError}</p>}
            {searchError && <p className="text-sm text-danger">{searchError}</p>}
            {!hasSearched && !searching && (
              <p className="text-sm text-text-faint">Pick a language and search to find subtitles for this item.</p>
            )}
            {searching && <p className="text-sm text-text-muted">Searching…</p>}
            {!searching && !searchError && results && results.length === 0 && (
              <p className="text-sm text-text-muted">No subtitles found for this language.</p>
            )}

            {!searching && results && results.length > 0 && (
              <div className="flex flex-col overflow-hidden rounded-lg border border-border">
                <table className="w-full text-left text-xs">
                  <thead className="bg-white/[0.02] uppercase tracking-wide text-text-faint">
                    <tr>
                      <th className="px-3 py-2 font-medium">Name</th>
                      <th className="px-3 py-2 font-medium">Format</th>
                      <th className="px-3 py-2 font-medium">Perfect match</th>
                      <th className="px-3 py-2 font-medium">Downloads</th>
                      <th className="px-3 py-2 font-medium">Date</th>
                      <th className="px-2 py-2 font-medium" />
                    </tr>
                  </thead>
                  <tbody>
                    {results.map((result) => {
                      const key = result.Id ?? `${result.ProviderName}-${result.Name}`;
                      return (
                        <tr key={key} className="border-t border-border">
                          <td className="max-w-[16rem] px-3 py-2 text-text">
                            <span className="line-clamp-2 break-words" title={result.Name ?? undefined}>
                              {result.Name ?? "Untitled"}
                            </span>
                            {result.Comment && (
                              <p className="mt-0.5 line-clamp-2 whitespace-pre-line break-words text-[11px] text-text-faint" title={result.Comment}>
                                {result.Comment}
                              </p>
                            )}
                            {(result.Forced || result.HearingImpaired) && (
                              <span className="mt-0.5 flex flex-wrap gap-1">
                                {result.Forced && (
                                  <span className="rounded bg-white/10 px-1 py-0.5 text-[10px] font-medium text-text-muted">Forced</span>
                                )}
                                {result.HearingImpaired && (
                                  <span className="rounded bg-white/10 px-1 py-0.5 text-[10px] font-medium text-text-muted">HI</span>
                                )}
                              </span>
                            )}
                          </td>
                          <td className="whitespace-nowrap px-3 py-2 text-text-muted">{result.Format?.toUpperCase() ?? "—"}</td>
                          <td className="whitespace-nowrap px-3 py-2">
                            {result.IsHashMatch ? (
                              <span
                                className="inline-flex items-center gap-1 rounded bg-accent/15 px-1.5 py-0.5 text-[11px] font-medium text-accent"
                                title={
                                  itemRuntimeLabel
                                    ? `Hash match — OpenSubtitles computed this from your file's size and duration (${itemRuntimeLabel})`
                                    : "Hash match — OpenSubtitles computed this from your file's size and duration"
                                }
                              >
                                <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3">
                                  <path d="M5 13l4 4L19 7" />
                                </svg>
                                Match
                              </span>
                            ) : (
                              <span className="text-text-faint">—</span>
                            )}
                          </td>
                          <td className="whitespace-nowrap px-3 py-2 text-text-muted">
                            {result.DownloadCount != null ? result.DownloadCount.toLocaleString() : "—"}
                          </td>
                          <td className="whitespace-nowrap px-3 py-2 text-text-muted">{formatDate(result.DateCreated) ?? "—"}</td>
                          <td className="px-2 py-2 text-right">
                            <button
                              onClick={() => handleDownload(result)}
                              disabled={downloadingId !== null || !result.Id}
                              title="Download"
                              aria-label={`Download "${result.Name ?? "subtitle"}"`}
                              className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full text-text-muted transition-colors hover:bg-white/10 hover:text-accent disabled:cursor-not-allowed disabled:opacity-50"
                            >
                              {downloadingId === result.Id ? (
                                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="animate-spin">
                                  <path d="M21 12a9 9 0 1 1-2.6-6.4" />
                                </svg>
                              ) : (
                                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                  <path d="M12 4v12m0 0 5-5m-5 5-5-5" />
                                  <path d="M4 19.5h16" />
                                </svg>
                              )}
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </OverlayScrollbar>

        <div className="flex justify-end gap-2.5 pt-1">
          <Button variant="ghost" onClick={onClose}>
            Close
          </Button>
        </div>
      </div>
    </Modal>
  );
}
