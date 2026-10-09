import { useEffect, useState } from "react";
import Button from "../ui/Button";
import OverlayScrollbar from "../ui/OverlayScrollbar";

interface ManualImportFile {
  id: number;
  relativePath?: string;
  name?: string;
  path: string;
  size: number;
  quality?: { quality: { name: string } };
  languages?: { id: number; name: string }[];
  rejections?: { reason: string }[];
  [key: string]: unknown;
}

function formatSize(bytes: number): string {
  const gb = bytes / (1024 * 1024 * 1024);
  return gb >= 1 ? `${gb.toFixed(1)} GB` : `${(bytes / (1024 * 1024)).toFixed(0)} MB`;
}

interface ManualImportModalProps<TFile extends ManualImportFile> {
  title: string;
  downloadId: string;
  getItems: (downloadId: string) => Promise<TFile[]>;
  executeImport: (files: Record<string, unknown>[], importMode: "move" | "copy") => Promise<unknown>;
  /** Renders the series/episode or movie match for one file, e.g. "Show · S01E01" or "Movie Title". */
  renderMatch: (file: TFile) => string;
  /**
   * `GET /manualimport` returns display resources (nested `series`/`episodes`/
   * `movie` objects) — the `/command` ManualImport executor instead expects
   * flat id fields (`seriesId`/`episodeIds` or `movieId`) and 0/undefined
   * there reads as "series/movie with ID 0", which Sonarr/Radarr rejects.
   * This maps one displayed file to the shape the command actually wants.
   */
  toCommandFile: (file: TFile) => Record<string, unknown>;
  onClose: () => void;
  /** Fired right before `onClose` after a successful import so the activity screen can refresh its queue/history. */
  onImported?: () => void;
}

/**
 * Sonarr/Radarr's per-queue-item "Manual Import" action: lists the files
 * Sonarr/Radarr already found inside that download's folder along with
 * their auto-detected series/episode (or movie) and quality, and lets the
 * user pick which ones to commit. Scoped to this one download only — not
 * the full "override and import from any folder" wizard the main Sonarr/
 * Radarr UI also offers, and no per-file re-mapping of episode/quality:
 * just review Sonarr's own detection and confirm.
 */
export default function ManualImportModal<TFile extends ManualImportFile>({
  title,
  downloadId,
  getItems,
  executeImport,
  renderMatch,
  toCommandFile,
  onClose,
  onImported,
}: ManualImportModalProps<TFile>) {
  const [items, setItems] = useState<TFile[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    getItems(downloadId)
      .then((data) => {
        if (cancelled) return;
        setItems(data);
        setSelectedIds(new Set(data.map((f) => f.id)));
      })
      .catch((err) => {
        if (!cancelled) setLoadError(err instanceof Error ? err.message : String(err));
      });
    return () => {
      cancelled = true;
    };
  }, [downloadId, getItems]);

  function toggle(id: number) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function handleImport() {
    if (!items) return;
    const selected = items.filter((f) => selectedIds.has(f.id));
    if (selected.length === 0) return;
    setImporting(true);
    setImportError(null);
    try {
      await executeImport(selected.map(toCommandFile), "move");
      onImported?.();
      onClose();
    } catch (err) {
      setImportError(err instanceof Error ? err.message : String(err));
    } finally {
      setImporting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-6" onClick={onClose}>
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[85vh] w-[80vw] max-w-3xl flex-col gap-4 rounded-xl border border-border bg-bg p-6 shadow-2xl"
      >
        <div className="flex items-center justify-between gap-4">
          <div className="min-w-0">
            <p className="font-serif text-lg font-medium text-text">Manual import</p>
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
        {!items && !loadError && <p className="text-sm text-text-muted">Looking for files…</p>}
        {items && items.length === 0 && (
          <p className="text-sm text-text-muted">No importable files found for this download.</p>
        )}

        {items && items.length > 0 && (
          <OverlayScrollbar className="h-full" wrapperClassName="min-h-0 max-h-[55vh] flex-1">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-bg uppercase tracking-wide text-text-faint">
                <tr>
                  <th className="pb-2 pr-2 font-medium" />
                  <th className="pb-2 pr-3 font-medium">File</th>
                  <th className="pb-2 pr-3 font-medium">Matched</th>
                  <th className="pb-2 pr-3 font-medium">Quality</th>
                  <th className="pb-2 pr-3 font-medium">Languages</th>
                  <th className="pb-2 pr-3 font-medium">Size</th>
                  <th className="pb-2 pr-2 font-medium">Issues</th>
                </tr>
              </thead>
              <tbody>
                {items.map((file) => (
                  <tr key={file.id} className="border-t border-border">
                    <td className="py-2 pr-2">
                      <input
                        type="checkbox"
                        checked={selectedIds.has(file.id)}
                        onChange={() => toggle(file.id)}
                        className="h-3.5 w-3.5 accent-accent"
                      />
                    </td>
                    <td className="max-w-xs py-2 pr-3 text-text" title={file.path}>
                      <span className="line-clamp-2 break-all">{file.relativePath ?? file.name ?? file.path}</span>
                    </td>
                    <td className="max-w-[14rem] truncate py-2 pr-3 text-text-muted">{renderMatch(file)}</td>
                    <td className="whitespace-nowrap py-2 pr-3 text-text-muted">
                      {file.quality?.quality.name ?? "—"}
                    </td>
                    <td className="whitespace-nowrap py-2 pr-3 text-text-muted">
                      {file.languages && file.languages.length > 0
                        ? file.languages.map((l) => l.name).join(", ")
                        : "—"}
                    </td>
                    <td className="whitespace-nowrap py-2 pr-3 text-text-muted">{formatSize(file.size)}</td>
                    <td className="py-2 pr-2 text-center">
                      {file.rejections && file.rejections.length > 0 && (
                        <span
                          title={file.rejections.map((r) => r.reason).join("\n")}
                          className="inline-flex cursor-help text-danger"
                        >
                          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                            <path d="M12 9v4M12 17h.01" />
                            <path d="M10.3 3.9 2.6 17.5a1.5 1.5 0 0 0 1.3 2.25h16.2a1.5 1.5 0 0 0 1.3-2.25L13.7 3.9a1.5 1.5 0 0 0-2.6 0z" />
                          </svg>
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </OverlayScrollbar>
        )}

        {importError && <p className="text-sm text-danger">{importError}</p>}

        {items && items.length > 0 && (
          <div className="flex items-center justify-between gap-4 border-t border-border pt-4">
            <p className="text-xs text-text-faint">
              {selectedIds.size} of {items.length} selected
            </p>
            <div className="flex gap-2">
              <Button variant="ghost" onClick={onClose} disabled={importing}>
                Cancel
              </Button>
              <Button variant="primary" onClick={handleImport} disabled={importing || selectedIds.size === 0}>
                {importing ? "Importing…" : "Import"}
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
