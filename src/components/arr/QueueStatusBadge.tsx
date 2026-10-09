import { useState } from "react";

interface StatusMessage {
  title: string;
  messages: string[];
}

interface QueueStatusBadgeProps {
  status: string;
  statusMessages?: StatusMessage[];
}

/**
 * Status cell for Sonarr/Radarr queue tables. A plain status string renders as-is,
 * but "warning" (and "error") statuses carry a `statusMessages` array with the actual
 * reason (e.g. "no files found are eligible for import") that the API never puts
 * anywhere else — so when present, the status becomes a button that opens a small
 * popover with the full message list. Shared between SonarrActivityScreen and
 * RadarrActivityScreen since the queue shape (and this problem) is identical.
 */
export default function QueueStatusBadge({ status, statusMessages }: QueueStatusBadgeProps) {
  const [open, setOpen] = useState(false);
  const hasMessages = !!statusMessages && statusMessages.length > 0;
  const isWarningOrError = status.toLowerCase() === "warning" || status.toLowerCase() === "error";

  if (!hasMessages || !isWarningOrError) {
    return <span className="whitespace-nowrap text-text-muted">{status}</span>;
  }

  return (
    <div className="relative inline-block">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={`flex items-center gap-1 whitespace-nowrap rounded-md px-1.5 py-0.5 text-sm font-medium underline decoration-dotted ${
          status.toLowerCase() === "error" ? "text-danger" : "text-amber-400"
        } hover:bg-white/5`}
      >
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="flex-shrink-0">
          <path d="M12 9v4M12 17h.01M10.3 3.9 1.8 18a1.5 1.5 0 0 0 1.3 2.2h17.8a1.5 1.5 0 0 0 1.3-2.2L13.7 3.9a1.5 1.5 0 0 0-2.6 0Z" />
        </svg>
        {status}
      </button>

      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
          <div className="absolute right-0 top-full z-50 mt-1.5 w-max max-w-[22rem] whitespace-normal rounded-lg border border-border bg-bg p-3 text-left shadow-2xl">
            {statusMessages!.map((sm, i) => (
              <div key={i} className={i > 0 ? "mt-2" : ""}>
                {sm.title && <p className="[overflow-wrap:anywhere] text-xs font-medium text-text">{sm.title}</p>}
                <ul className="mt-0.5 list-disc pl-4">
                  {sm.messages.map((m, j) => (
                    <li key={j} className="[overflow-wrap:anywhere] text-xs text-text-muted">{m}</li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
