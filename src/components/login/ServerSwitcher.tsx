import { useEffect, useRef, useState } from "react";
import type { SavedServer } from "../../lib/serverStore";

export type ServerStatus = { state: "checking" } | { state: "online"; version: string } | { state: "offline" };

interface ServerSwitcherProps {
  servers: SavedServer[];
  /** The saved server being signed in to, or null while connecting a new one. */
  current: SavedServer | null;
  statuses: Record<string, ServerStatus>;
  onSelect: (server: SavedServer) => void;
  onRename: (server: SavedServer, name: string) => Promise<void>;
  onDelete: (server: SavedServer) => Promise<void>;
  onAdd: () => void;
}

/** Up to two initials from the server's name, for its monogram tile. */
function monogram(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");
}

/** The URL without its scheme: "http://" is noise in a compact label. */
export function displayHost(url: string): string {
  return url.replace(/^https?:\/\//i, "");
}

export function StatusDot({ status }: { status: ServerStatus | undefined }) {
  if (status?.state === "online") {
    return <span className="size-[7px] shrink-0 rounded-full bg-success" title="Online" />;
  }
  if (status?.state === "offline") {
    return <span className="size-[7px] shrink-0 rounded-full border-[1.5px] border-text-faint" title="Unreachable" />;
  }
  return <span className="size-[7px] shrink-0 animate-pulse rounded-full bg-text-faint" title="Checking…" />;
}

/**
 * The login screen's server picker: a chip naming the current server that
 * opens a floating card of every saved server, with inline rename/remove
 * and an "Add a server" entry. Owns only its open and inline-rename state;
 * the server list itself lives in LoginScreen.
 */
export default function ServerSwitcher({
  servers,
  current,
  statuses,
  onSelect,
  onRename,
  onDelete,
  onAdd,
}: ServerSwitcherProps) {
  const [open, setOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState("");
  // The row asking "Remove …?" in place of the native confirm() dialog.
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const chipRef = useRef<HTMLButtonElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  // Set once a rename is committed or cancelled, so the input's blur (which
  // can fire as it unmounts) doesn't commit it a second time.
  const renameSettledRef = useRef(false);

  useEffect(() => {
    if (!open) {
      setEditingId(null);
      setConfirmingId(null);
      return;
    }
    // Lands keyboard focus on the current server (else the first one) so the
    // card is usable without the mouse the moment it opens.
    const target =
      cardRef.current?.querySelector<HTMLButtonElement>("button[aria-current='true']") ??
      cardRef.current?.querySelector<HTMLButtonElement>("button[data-server]");
    target?.focus();

    function handlePointer(e: MouseEvent) {
      if (!wrapperRef.current?.contains(e.target as Node)) setOpen(false);
    }
    function handleKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setOpen(false);
        chipRef.current?.focus();
      }
    }
    document.addEventListener("mousedown", handlePointer);
    window.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handlePointer);
      window.removeEventListener("keydown", handleKey);
    };
  }, [open]);

  function startRename(server: SavedServer) {
    renameSettledRef.current = false;
    setEditingId(server.id);
    setEditingName(server.name);
  }

  async function confirmRemove(server: SavedServer) {
    setRemoving(true);
    try {
      await onDelete(server);
    } finally {
      setRemoving(false);
      setConfirmingId(null);
    }
  }

  async function submitRename(server: SavedServer) {
    if (renameSettledRef.current) return;
    renameSettledRef.current = true;
    const name = editingName.trim();
    if (name && name !== server.name) await onRename(server, name);
    setEditingId(null);
  }

  return (
    <div ref={wrapperRef} className="relative">
      <button
        ref={chipRef}
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-haspopup="true"
        className="flex h-9 max-w-[420px] cursor-pointer items-center gap-2.5 rounded-full border border-border bg-surface pr-3.5 pl-4 text-[13px] text-text transition-colors hover:border-text-faint"
      >
        {current ? (
          <>
            <StatusDot status={statuses[current.id]} />
            <span className="truncate">{current.name}</span>
            <span className="text-text-faint">·</span>
            <span className="truncate text-text-muted">{displayHost(current.url)}</span>
          </>
        ) : (
          <span className="text-text-muted">Saved servers</span>
        )}
        <svg
          width="10"
          height="10"
          viewBox="0 0 10 10"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          aria-hidden="true"
          className={`shrink-0 text-text-muted transition-transform ${open ? "rotate-180" : ""}`}
        >
          <path d="M2 3.5l3 3 3-3" />
        </svg>
      </button>

      <div
        ref={cardRef}
        inert={!open}
        className={`absolute top-full left-1/2 z-20 mt-2 w-[340px] -translate-x-1/2 rounded-2xl border border-border bg-surface p-2 shadow-[0_24px_48px_rgba(0,0,0,0.45)] transition duration-200 ease-out ${
          open ? "translate-y-0 opacity-100" : "pointer-events-none -translate-y-1 opacity-0"
        }`}
      >
        <p className="px-2.5 pt-1.5 pb-2 text-[10px] font-semibold tracking-[0.18em] text-text-faint uppercase">Servers</p>
        <ul className="flex max-h-[320px] flex-col gap-0.5 overflow-y-auto">
          {servers.map((server) => {
            const isCurrent = server.id === current?.id;
            if (confirmingId === server.id) {
              return (
                <li
                  key={server.id}
                  className="rounded-xl border border-danger/40 bg-danger/5 p-3"
                  onKeyDown={(e) => {
                    if (e.key === "Escape") {
                      // Backs out of the removal rather than closing the whole card.
                      e.stopPropagation();
                      setConfirmingId(null);
                    }
                  }}
                >
                  <p className="text-sm text-text">
                    Remove <span className="font-semibold">{server.name}</span>?
                  </p>
                  <p className="mt-1 text-xs text-text-muted">Its saved login on this PC is deleted too.</p>
                  <div className="mt-3 flex justify-end gap-2">
                    <button
                      type="button"
                      autoFocus
                      disabled={removing}
                      onClick={() => setConfirmingId(null)}
                      className="h-8 cursor-pointer rounded-full px-3.5 text-[13px] text-text-muted transition-colors hover:bg-surface-raised hover:text-text disabled:opacity-50"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={removing}
                      onClick={() => confirmRemove(server)}
                      className="h-8 cursor-pointer rounded-full bg-danger px-3.5 text-[13px] font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-50"
                    >
                      {removing ? "Removing…" : "Remove"}
                    </button>
                  </div>
                </li>
              );
            }
            if (editingId === server.id) {
              return (
                <li key={server.id}>
                  <form
                    className="flex items-center rounded-xl border border-accent bg-surface-raised p-2"
                    onSubmit={(e) => {
                      e.preventDefault();
                      submitRename(server);
                    }}
                  >
                    <input
                      autoFocus
                      aria-label="Server name"
                      value={editingName}
                      onChange={(e) => setEditingName(e.currentTarget.value)}
                      onBlur={() => submitRename(server)}
                      onKeyDown={(e) => {
                        if (e.key === "Escape") {
                          // Cancels the rename rather than closing the whole card.
                          e.stopPropagation();
                          renameSettledRef.current = true;
                          setEditingId(null);
                        }
                      }}
                      className="min-w-0 flex-1 bg-transparent px-1.5 py-1.5 text-sm text-text outline-none"
                    />
                  </form>
                </li>
              );
            }
            return (
              <li key={server.id} className="group relative">
                <button
                  type="button"
                  data-server
                  aria-current={isCurrent ? "true" : undefined}
                  onClick={() => {
                    setOpen(false);
                    onSelect(server);
                  }}
                  className={`flex w-full cursor-pointer items-center gap-3 rounded-xl p-2 text-left transition-colors ${
                    isCurrent ? "bg-surface-raised" : "hover:bg-surface-raised/60"
                  }`}
                >
                  <span
                    className={`flex size-9 shrink-0 items-center justify-center rounded-[10px] font-serif text-base font-semibold ${
                      isCurrent ? "bg-border text-accent" : "bg-surface-raised text-text-muted"
                    }`}
                  >
                    {monogram(server.name)}
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className={`truncate text-sm ${isCurrent ? "font-semibold" : "font-medium text-text/80"}`}>
                      {server.name}
                    </span>
                    <span className="truncate text-xs text-text-faint">{displayHost(server.url)}</span>
                  </span>
                  <StatusDot status={statuses[server.id]} />
                </button>
                <div className="absolute top-1/2 right-2 hidden -translate-y-1/2 gap-0.5 rounded-lg bg-surface-raised p-0.5 group-focus-within:flex group-hover:flex">
                  <button
                    type="button"
                    aria-label={`Rename ${server.name}`}
                    title="Rename"
                    onClick={() => startRename(server)}
                    className="flex size-7 cursor-pointer items-center justify-center rounded-md text-text-muted hover:bg-border hover:text-text"
                  >
                    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round">
                      <path d="M11 2.5l2.5 2.5L6 12.5H3.5V10z" />
                    </svg>
                  </button>
                  <button
                    type="button"
                    aria-label={`Remove ${server.name}`}
                    title="Remove"
                    onClick={() => {
                      setEditingId(null);
                      setConfirmingId(server.id);
                    }}
                    className="flex size-7 cursor-pointer items-center justify-center rounded-md text-text-muted hover:bg-danger/15 hover:text-danger"
                  >
                    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
                      <path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8.5h5.8l.6-8.5" />
                    </svg>
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
        <div className="mt-1.5 border-t border-border pt-1.5">
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              onAdd();
            }}
            className="flex w-full cursor-pointer items-center gap-3 rounded-xl p-2 text-sm text-text-muted transition-colors hover:bg-surface-raised/60 hover:text-text"
          >
            <span className="flex size-9 items-center justify-center rounded-[10px] border border-dashed border-border">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6">
                <path d="M12 5v14M5 12h14" />
              </svg>
            </span>
            Add a server
          </button>
        </div>
      </div>
    </div>
  );
}
