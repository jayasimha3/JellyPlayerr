import { useEffect, useState } from "react";
import RadarrNotConfigured from "../components/radarr/RadarrNotConfigured";
import QueueStatusBadge from "../components/arr/QueueStatusBadge";
import ManualImportModal from "../components/arr/ManualImportModal";
import Button from "../components/ui/Button";
import { useRadarrConnection } from "../lib/useRadarrConnection";
import {
  getQueue,
  removeQueueItem,
  getHistory,
  getManualImportItems,
  executeManualImport,
  type RadarrQueueItem,
  type RadarrHistoryRecord,
  type RadarrManualImportItem,
} from "../lib/radarr";

function formatSize(bytes: number): string {
  const gb = bytes / (1024 * 1024 * 1024);
  return gb >= 1 ? `${gb.toFixed(1)} GB` : `${(bytes / (1024 * 1024)).toFixed(0)} MB`;
}

function movieLabel(item: { movie?: { title: string } }): string {
  return item.movie?.title ?? "Unknown movie";
}

function QueueTable({
  items,
  onRemove,
  removingId,
  onImport,
}: {
  items: RadarrQueueItem[];
  onRemove: (item: RadarrQueueItem) => void;
  removingId: number | null;
  onImport: (item: RadarrQueueItem) => void;
}) {
  if (items.length === 0) return <p className="text-sm text-text-muted">Nothing downloading right now.</p>;
  return (
    <table className="w-full text-left text-sm">
      <thead className="text-xs uppercase tracking-wide text-text-faint">
        <tr>
          <th className="pb-2 pr-3 font-medium">Movie</th>
          <th className="pb-2 pr-3 font-medium">Quality</th>
          <th className="pb-2 pr-3 font-medium">Progress</th>
          <th className="pb-2 pr-3 font-medium">Time left</th>
          <th className="pb-2 pr-3 font-medium">Status</th>
          <th className="pb-2 pr-3 font-medium" />
        </tr>
      </thead>
      <tbody>
        {items.map((item) => {
          const percent = item.size > 0 ? Math.round(((item.size - item.sizeleft) / item.size) * 100) : 0;
          return (
            <tr key={item.id} className="border-t border-border">
              <td className="max-w-xs truncate py-2.5 pr-3 text-text">{movieLabel(item)}</td>
              <td className="whitespace-nowrap py-2.5 pr-3 text-text-muted">{item.quality?.quality.name ?? "—"}</td>
              <td className="py-2.5 pr-3">
                <div className="flex items-center gap-2">
                  <div className="h-1.5 w-24 overflow-hidden rounded-full bg-white/10">
                    <div className="h-full bg-accent" style={{ width: `${percent}%` }} />
                  </div>
                  <span className="text-xs text-text-faint">{percent}%</span>
                </div>
                <p className="mt-0.5 text-xs text-text-faint">{formatSize(item.sizeleft)} left of {formatSize(item.size)}</p>
              </td>
              <td className="whitespace-nowrap py-2.5 pr-3 text-text-muted">{item.timeleft ?? "—"}</td>
              <td className="whitespace-nowrap py-2.5 pr-3">
                <QueueStatusBadge status={item.trackedDownloadStatus ?? item.status} statusMessages={item.statusMessages} />
              </td>
              <td className="py-2.5 pr-1 text-right">
                <div className="flex justify-end gap-2">
                  <Button variant="secondary" className="px-3 py-1 text-xs" onClick={() => onImport(item)}>
                    Import
                  </Button>
                  <Button
                    variant="danger"
                    className="px-3 py-1 text-xs"
                    disabled={removingId === item.id}
                    onClick={() => onRemove(item)}
                  >
                    {removingId === item.id ? "Removing…" : "Remove"}
                  </Button>
                </div>
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function HistoryTable({ records }: { records: RadarrHistoryRecord[] }) {
  if (records.length === 0) return <p className="text-sm text-text-muted">No history yet.</p>;
  return (
    <table className="w-full text-left text-sm">
      <thead className="text-xs uppercase tracking-wide text-text-faint">
        <tr>
          <th className="pb-2 pr-3 font-medium">Movie</th>
          <th className="pb-2 pr-3 font-medium">Event</th>
          <th className="pb-2 pr-3 font-medium">Source</th>
          <th className="pb-2 pr-3 font-medium">Date</th>
        </tr>
      </thead>
      <tbody>
        {records.map((record) => (
          <tr key={record.id} className="border-t border-border">
            <td className="max-w-xs truncate py-2.5 pr-3 text-text">{movieLabel(record)}</td>
            <td className="whitespace-nowrap py-2.5 pr-3 text-text-muted">{record.eventType}</td>
            <td className="max-w-xs truncate py-2.5 pr-3 text-text-muted" title={record.sourceTitle}>
              {record.sourceTitle}
            </td>
            <td className="whitespace-nowrap py-2.5 pr-3 text-text-faint">
              {new Date(record.date).toLocaleString()}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Queue + history — Radarr's "what's happening right now / what happened recently" view. Mirrors SonarrActivityScreen. */
export default function RadarrActivityScreen() {
  const { connection, loading: connectionLoading } = useRadarrConnection();
  const [tab, setTab] = useState<"queue" | "history">("queue");
  const [queue, setQueue] = useState<RadarrQueueItem[] | null>(null);
  const [history, setHistory] = useState<RadarrHistoryRecord[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [removingId, setRemovingId] = useState<number | null>(null);
  const [importItem, setImportItem] = useState<RadarrQueueItem | null>(null);

  useEffect(() => {
    if (!connection) return;
    let cancelled = false;
    getQueue(connection.baseUrl, connection.apiKey)
      .then((data) => {
        if (!cancelled) setQueue(data.records);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      });
    getHistory(connection.baseUrl, connection.apiKey)
      .then((data) => {
        if (!cancelled) setHistory(data.records);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      });
    return () => {
      cancelled = true;
    };
  }, [connection]);

  async function handleRemoveQueueItem(item: RadarrQueueItem) {
    if (!connection) return;
    setRemovingId(item.id);
    try {
      await removeQueueItem(connection.baseUrl, connection.apiKey, item.id, true);
      setQueue((prev) => prev?.filter((q) => q.id !== item.id) ?? prev);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setRemovingId(null);
    }
  }

  if (connectionLoading) {
    return <p className="text-text-muted">Loading…</p>;
  }
  if (!connection) {
    return <RadarrNotConfigured />;
  }

  return (
    <div className="flex flex-col gap-6">
      <h1 className="font-serif text-2xl font-medium tracking-tight">Activity</h1>

      <div className="flex items-center gap-2">
        {(["queue", "history"] as const).map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={`rounded-full px-3.5 py-1.5 text-sm font-medium capitalize transition-colors ${
              tab === t ? "bg-accent/15 text-accent" : "text-text-muted hover:bg-white/5 hover:text-text"
            }`}
          >
            {t}
          </button>
        ))}
      </div>

      {error && <p className="text-sm text-danger">{error}</p>}

      <div className="rounded-xl border border-border bg-surface p-5">
        {tab === "queue" &&
          (queue === null ? (
            <p className="text-sm text-text-muted">Loading…</p>
          ) : (
            <QueueTable
              items={queue}
              onRemove={handleRemoveQueueItem}
              removingId={removingId}
              onImport={setImportItem}
            />
          ))}
        {tab === "history" &&
          (history === null ? (
            <p className="text-sm text-text-muted">Loading…</p>
          ) : (
            <HistoryTable records={history} />
          ))}
      </div>

      {importItem && connection && importItem.downloadId && (
        <ManualImportModal<RadarrManualImportItem>
          title={movieLabel(importItem)}
          downloadId={importItem.downloadId}
          getItems={(downloadId) => getManualImportItems(connection.baseUrl, connection.apiKey, downloadId)}
          executeImport={(files, importMode) =>
            executeManualImport(connection.baseUrl, connection.apiKey, files, importMode)
          }
          renderMatch={(file) => file.movie?.title ?? "Unmatched"}
          toCommandFile={(file) => ({
            id: file.id,
            path: file.path,
            folderName: file.folderName,
            movieId: file.movie?.id,
            movieFileId: file.movieFileId,
            quality: file.quality,
            languages: file.languages,
            releaseGroup: file.releaseGroup,
            downloadId: file.downloadId,
            indexerFlags: file.indexerFlags,
          })}
          onClose={() => setImportItem(null)}
          onImported={() => {
            getQueue(connection.baseUrl, connection.apiKey)
              .then((data) => setQueue(data.records))
              .catch(() => {});
          }}
        />
      )}
    </div>
  );
}
