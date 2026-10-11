import { useState } from "react";
import Button from "../ui/Button";
import { deleteMovie, type RadarrMovie } from "../../lib/radarr";
import Modal, { useModalExit } from "../ui/Modal";

interface DeleteMovieModalProps {
  baseUrl: string;
  apiKey: string;
  movie: RadarrMovie;
  onClose: () => void;
  onDeleted: () => void;
}

/** Confirmation modal for removing a movie from Radarr. Mirrors Sonarr's DeleteSeriesModal exactly. */
export default function DeleteMovieModal({ baseUrl, apiKey, movie, onClose: onCloseProp, onDeleted }: DeleteMovieModalProps) {
  const { close: onClose, modalProps } = useModalExit(onCloseProp);
  const [deleteFiles, setDeleteFiles] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleDelete() {
    setDeleting(true);
    setError(null);
    try {
      await deleteMovie(baseUrl, apiKey, movie.id, deleteFiles);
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
          <p className="font-serif text-lg font-medium text-text">Delete movie</p>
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
          Remove <span className="font-medium text-text">{movie.title}</span> from Radarr?
        </p>

        <label className="flex items-center gap-2.5 rounded-lg border border-danger/30 bg-danger/5 px-3 py-2.5">
          <input
            type="checkbox"
            checked={deleteFiles}
            onChange={(e) => setDeleteFiles(e.currentTarget.checked)}
            className="h-4 w-4 flex-shrink-0 accent-danger"
          />
          <span className="text-sm text-text">
            Also delete the movie's file{movie.movieFile ? ` (${(movie.movieFile.size / (1024 * 1024 * 1024)).toFixed(1)} GB on disk)` : ""}
          </span>
        </label>

        {deleteFiles && (
          <p className="text-xs text-danger">
            This permanently deletes the downloaded file from disk and cannot be undone.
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
