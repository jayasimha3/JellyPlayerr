import { useState } from "react";
import Button from "../ui/Button";
import { deleteSeries, type SonarrSeries } from "../../lib/sonarr";
import Modal, { useModalExit } from "../ui/Modal";

interface DeleteSeriesModalProps {
  baseUrl: string;
  apiKey: string;
  series: SonarrSeries;
  onClose: () => void;
  onDeleted: () => void;
}

/**
 * Confirmation modal for removing a series from Sonarr. Modeled on Sonarr's
 * own delete dialog: always asks before an irreversible action, and keeps
 * "also delete the files on disk" as an explicit, off-by-default checkbox
 * rather than bundling it into one blanket confirm — the two are genuinely
 * different in how reversible they are (removing Sonarr's record is cheap
 * to undo by re-adding the series; deleting the on-disk files is not).
 */
export default function DeleteSeriesModal({ baseUrl, apiKey, series, onClose: onCloseProp, onDeleted }: DeleteSeriesModalProps) {
  const { close: onClose, modalProps } = useModalExit(onCloseProp);
  const [deleteFiles, setDeleteFiles] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleDelete() {
    setDeleting(true);
    setError(null);
    try {
      await deleteSeries(baseUrl, apiKey, series.id, deleteFiles);
      onDeleted();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setDeleting(false);
    }
  }

  return (
    <Modal {...modalProps}>
      <div
        className="flex w-[28rem] flex-col gap-4 rounded-xl border border-border bg-bg p-6 shadow-2xl"
      >
        <div className="flex items-center justify-between gap-4">
          <p className="font-serif text-lg font-medium text-text">Delete series</p>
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

        <p className="text-sm text-text-muted">
          Remove <span className="font-medium text-text">{series.title}</span> from Sonarr?
        </p>

        <label className="flex items-center gap-2.5 rounded-lg border border-danger/30 bg-danger/5 px-3 py-2.5">
          <input
            type="checkbox"
            checked={deleteFiles}
            onChange={(e) => setDeleteFiles(e.currentTarget.checked)}
            className="h-4 w-4 flex-shrink-0 accent-danger"
          />
          <span className="text-sm text-text">
            Also delete the series' files
            {series.statistics ? ` (${series.statistics.episodeFileCount} episode file(s) on disk)` : ""}
          </span>
        </label>

        {deleteFiles && (
          <p className="text-xs text-danger">
            This permanently deletes the downloaded files from disk and cannot be undone.
          </p>
        )}

        {error && <p className="text-sm text-danger">{error}</p>}

        <div className="flex justify-end gap-2.5 pt-1">
          <Button variant="ghost" onClick={onClose} disabled={deleting}>
            Cancel
          </Button>
          <Button variant="danger" onClick={handleDelete} disabled={deleting}>
            {deleting ? "Deleting…" : "Delete"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
