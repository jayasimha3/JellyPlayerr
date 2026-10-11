import { useState } from "react";
import Button from "../ui/Button";
import { deleteMedia } from "../../lib/seerr";
import Modal, { useModalExit } from "../ui/Modal";

interface DeleteMediaModalProps {
  baseUrl: string;
  apiKey: string;
  mediaId: number;
  is4k: boolean;
  title: string;
  targetLabel: "Radarr" | "Sonarr";
  onClose: () => void;
  onDeleted: () => void;
}

/**
 * Confirmation modal for Seerr's "Delete Media" — removes the title from
 * Radarr/Sonarr entirely, deleting its downloaded files on disk (see
 * deleteMedia's doc comment; Seerr's own removeMovie/removeSeries always
 * pass deleteFiles=true, with no opt-out, unlike Radarr/Sonarr's own
 * DeleteMovieModal/DeleteSeriesModal which offer a checkbox). Distinct from
 * just deleting the Seerr request record, which leaves already-downloaded
 * media untouched — this modal exists specifically for the stronger action.
 */
export default function DeleteMediaModal({
  baseUrl,
  apiKey,
  mediaId,
  is4k,
  title,
  targetLabel,
  onClose: onCloseProp,
  onDeleted,
}: DeleteMediaModalProps) {
  const { close: onClose, modalProps } = useModalExit(onCloseProp);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleDelete() {
    setDeleting(true);
    setError(null);
    try {
      await deleteMedia(baseUrl, apiKey, mediaId, is4k);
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
          <p className="font-serif text-lg font-medium text-text">Remove from {targetLabel}</p>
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
          Remove <span className="font-medium text-text">{title}</span> from {targetLabel}?
        </p>

        <p className="rounded-lg border border-danger/30 bg-danger/5 px-3 py-2.5 text-xs text-danger">
          This permanently deletes the downloaded file(s) from disk via {targetLabel} and cannot be undone. Seerr's
          request record for this title is left as-is — use "Delete request" separately if you want that removed too.
        </p>

        {error && <p className="text-sm text-danger">{error}</p>}

        <div className="flex justify-end gap-2.5 pt-1">
          <Button variant="ghost" onClick={onClose} disabled={deleting}>
            Cancel
          </Button>
          <Button variant="danger" onClick={handleDelete} disabled={deleting}>
            {deleting ? "Removing…" : "Remove"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
