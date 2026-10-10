import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { Navigate, useNavigate, useParams } from "react-router-dom";
import ServerSwitcher, { displayHost, StatusDot, type ServerStatus } from "../components/login/ServerSwitcher";
import { useAuth } from "../lib/AuthContext";
import {
  checkServerReachable,
  InvalidCredentialsError,
  normalizeServerUrl,
  ServerUnreachableError,
} from "../lib/jellyfin";
import { deleteServer, listServers, renameServer, saveServer, type SavedServer } from "../lib/serverStore";

/** Result of looking up the address typed into the connect step. */
type Lookup =
  | { state: "idle" }
  | { state: "checking" }
  | { state: "found"; url: string; name: string; version: string }
  | { state: "error"; message: string };

/** How long typing must pause before the connect step looks the address up. */
const LOOKUP_DEBOUNCE_MS = 500;

async function lookUp(raw: string): Promise<Lookup> {
  const url = normalizeServerUrl(raw);
  try {
    const info = await checkServerReachable(url);
    return { state: "found", url, name: info.serverName, version: info.version };
  } catch (err) {
    return {
      state: "error",
      message: err instanceof ServerUnreachableError ? err.message : "Something went wrong checking that server.",
    };
  }
}

/** Splits off the name's last word so the heading can set it in italic accent ("Living *Room*"). */
function splitName(name: string): [string, string] {
  const i = name.trimEnd().lastIndexOf(" ");
  return i > 0 ? [name.slice(0, i), name.slice(i + 1)] : [name, ""];
}

function Heading({ text }: { text: string }) {
  const [head, tail] = splitName(text);
  return (
    <h1 className="font-serif text-[64px] leading-none font-normal tracking-[-0.03em] break-words">
      {head}
      {tail && (
        <>
          {" "}
          <span className="text-accent italic">{tail}</span>
        </>
      )}
    </h1>
  );
}

function ServerStatusLine({ status, url }: { status: ServerStatus | undefined; url: string }) {
  return (
    <div className="flex items-center gap-2.5 text-xs text-text-muted">
      {status?.state === "online" ? (
        <span className="flex items-center gap-1.5 text-success">
          <StatusDot status={status} />
          Online
        </span>
      ) : status?.state === "offline" ? (
        <span className="flex items-center gap-1.5 text-danger">
          <StatusDot status={status} />
          Unreachable
        </span>
      ) : (
        <span className="flex items-center gap-1.5">
          <StatusDot status={status} />
          Checking…
        </span>
      )}
      <span className="text-border">/</span>
      <span className="truncate">{status?.state === "online" ? `Jellyfin ${status.version}` : displayHost(url)}</span>
    </div>
  );
}

function LookupLine({ lookup }: { lookup: Lookup }) {
  if (lookup.state === "idle") return null;
  if (lookup.state === "checking") {
    return (
      <p className="flex items-center gap-2 text-[13px] text-text-muted">
        <StatusDot status={{ state: "checking" }} />
        Looking for a server…
      </p>
    );
  }
  if (lookup.state === "error") {
    return <p className="text-[13px] text-danger">{lookup.message}</p>;
  }
  return (
    <p className="flex items-center gap-2 text-[13px] text-text-muted">
      <StatusDot status={{ state: "online", version: lookup.version }} />
      <span className="text-success">Found</span>
      <span className="text-text-faint">·</span>
      <span className="truncate font-serif text-[15px] text-text italic">{lookup.name}</span>
      <span className="text-text-faint">·</span>
      <span>Jellyfin {lookup.version}</span>
    </p>
  );
}

const LABEL_CLASSES = "text-[13px] font-medium text-text-muted";
const INPUT_CLASSES =
  "h-12 rounded-xl border border-border bg-surface px-4 text-[15px] text-text outline-none transition-colors placeholder:text-text-faint focus:border-accent disabled:opacity-50";
const PRIMARY_BUTTON_CLASSES =
  "h-12 cursor-pointer rounded-full bg-accent px-9 text-sm font-semibold text-bg transition-colors hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-50";
const TEXT_LINK_CLASSES = "cursor-pointer text-[13px] text-text-muted transition-colors hover:text-text";

/**
 * The whole signed-out flow on one screen. /login/:serverId signs in to a
 * saved server; /login (no id) is the connect step: type an address, it's
 * looked up live, and Continue saves the server it found and turns the
 * same column into sign-in for it. Saved servers are switched, renamed and
 * removed from the floating card under the chip at the top.
 */
export default function LoginScreen() {
  const { serverId } = useParams<{ serverId: string }>();
  const navigate = useNavigate();
  const { login } = useAuth();

  const [servers, setServers] = useState<SavedServer[] | null>(null);
  const [statuses, setStatuses] = useState<Record<string, ServerStatus>>({});

  const [address, setAddress] = useState("");
  const [lookup, setLookup] = useState<Lookup>({ state: "idle" });
  const [continuing, setContinuing] = useState(false);
  // Bumped per lookup so a slow, stale response never overwrites a newer one.
  const lookupSeq = useRef(0);

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const savedServer = serverId ? servers?.find((s) => s.id === serverId) ?? null : null;
  const connecting = !serverId;

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const list = await listServers();
      if (cancelled) return;
      setServers(list);
      // Probe every saved server once, in parallel: feeds both the sign-in
      // status line and the switcher's dots, so switching never waits.
      setStatuses(Object.fromEntries(list.map((s) => [s.id, { state: "checking" } as ServerStatus])));
      for (const s of list) {
        checkServerReachable(s.url)
          .then((info) => {
            if (!cancelled) setStatuses((prev) => ({ ...prev, [s.id]: { state: "online", version: info.version } }));
          })
          .catch(() => {
            if (!cancelled) setStatuses((prev) => ({ ...prev, [s.id]: { state: "offline" } }));
          });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Switching servers (or steps) starts with a clean password and no stale
  // error; the username is kept, as it's often the same person.
  useEffect(() => {
    setPassword("");
    setError(null);
  }, [serverId]);

  // Live lookup while typing an address in the connect step.
  useEffect(() => {
    if (!connecting) return;
    const raw = address.trim();
    const seq = ++lookupSeq.current;
    if (!raw) {
      setLookup({ state: "idle" });
      return;
    }
    setLookup({ state: "checking" });
    const timer = setTimeout(() => {
      lookUp(raw).then((result) => {
        if (seq === lookupSeq.current) setLookup(result);
      });
    }, LOOKUP_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [address, connecting]);

  async function handleContinue(e: FormEvent) {
    e.preventDefault();
    const raw = address.trim();
    if (!raw || continuing) return;

    setContinuing(true);
    try {
      await continueWith(raw);
    } finally {
      setContinuing(false);
    }
  }

  async function continueWith(raw: string) {
    let result = lookup;
    if (result.state !== "found") {
      // Enter pressed before the debounced lookup finished: look up now.
      const seq = ++lookupSeq.current;
      setLookup({ state: "checking" });
      result = await lookUp(raw);
      if (seq !== lookupSeq.current) return;
      setLookup(result);
    }
    if (result.state !== "found") return;
    const found = result;

    // Already saved under this address: just switch to it.
    const existing = servers?.find((s) => s.url === found.url);
    if (existing) {
      navigate(`/login/${existing.id}`, { replace: true });
      return;
    }
    let saved: SavedServer;
    try {
      saved = await saveServer(found.name, found.url);
    } catch {
      setLookup({ state: "error", message: "Couldn't save that server." });
      return;
    }
    setServers((prev) => [...(prev ?? []), saved]);
    // Just looked up, so there's no need to probe it again.
    setStatuses((prev) => ({ ...prev, [saved.id]: { state: "online", version: found.version } }));
    navigate(`/login/${saved.id}`, { replace: true });
  }

  async function handleSignIn(e: FormEvent) {
    e.preventDefault();
    if (!savedServer || !username.trim()) return;

    setSubmitting(true);
    setError(null);
    try {
      await login(savedServer, username, password);
      navigate("/", { replace: true });
    } catch (err) {
      if (err instanceof InvalidCredentialsError || err instanceof ServerUnreachableError) {
        setError(err.message);
      } else {
        setError("Something went wrong signing in.");
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRename(target: SavedServer, name: string) {
    await renameServer(target.id, name);
    setServers((prev) => prev?.map((s) => (s.id === target.id ? { ...s, name } : s)) ?? prev);
  }

  async function handleDelete(target: SavedServer) {
    await deleteServer(target.id);
    const remaining = (servers ?? []).filter((s) => s.id !== target.id);
    setServers(remaining);
    if (target.id === serverId) {
      navigate(remaining[0] ? `/login/${remaining[0].id}` : "/login", { replace: true });
    }
  }

  function startConnecting() {
    setAddress("");
    if (serverId) navigate("/login");
  }

  if (servers === null) return null;
  // The saved server this URL names is gone: let the gate pick another.
  if (serverId && !savedServer) return <Navigate to="/servers" replace />;

  return (
    <main
      className="flex h-full flex-col overflow-y-auto"
      style={{
        background:
          "radial-gradient(ellipse at 50% 45%, color-mix(in srgb, var(--color-accent) 6%, transparent), transparent 55%)",
      }}
    >
      <div className="flex h-[76px] shrink-0 items-end justify-center">
        {servers.length > 0 && (
          <ServerSwitcher
            servers={servers}
            current={savedServer}
            statuses={statuses}
            onSelect={(s) => navigate(`/login/${s.id}`, { replace: true })}
            onRename={handleRename}
            onDelete={handleDelete}
            onAdd={startConnecting}
          />
        )}
      </div>

      <div className="flex flex-1 items-center justify-center px-12 pb-20">
        <div className="w-full max-w-[440px]">
          {savedServer ? (
            <div key={`signin:${savedServer.url}`} className="animate-rise">
              <ServerStatusLine status={statuses[savedServer.id]} url={savedServer.url} />
              <div className="mt-3.5">
                <Heading text={savedServer.name} />
              </div>
              <p className="mt-3.5 text-[15px] text-text-muted">Sign in with your Jellyfin account.</p>

              <form className="mt-9 flex flex-col gap-4" onSubmit={handleSignIn}>
                <div className="flex flex-col gap-2">
                  <label htmlFor="username" className={LABEL_CLASSES}>
                    Username
                  </label>
                  <input
                    id="username"
                    autoFocus
                    autoComplete="username"
                    value={username}
                    onChange={(e) => setUsername(e.currentTarget.value)}
                    disabled={submitting}
                    className={INPUT_CLASSES}
                  />
                </div>
                <div className="flex flex-col gap-2">
                  <label htmlFor="password" className={LABEL_CLASSES}>
                    Password
                  </label>
                  <input
                    id="password"
                    type="password"
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.currentTarget.value)}
                    disabled={submitting}
                    className={INPUT_CLASSES}
                  />
                </div>
                {error && <p className="text-sm text-danger">{error}</p>}
                <div className="mt-2.5">
                  <button type="submit" disabled={submitting || !username.trim()} className={PRIMARY_BUTTON_CLASSES}>
                    {submitting ? "Signing in…" : "Sign in"}
                  </button>
                </div>
              </form>
            </div>
          ) : (
            <div key="connect" className="animate-rise">
              <Heading text="Add a server" />
              <p className="mt-3.5 text-[15px] text-text-muted">Enter the address of your Jellyfin server.</p>

              <form className="mt-9 flex flex-col gap-4" onSubmit={handleContinue}>
                <div className="flex flex-col gap-2">
                  <label htmlFor="server-address" className={LABEL_CLASSES}>
                    Server address
                  </label>
                  <input
                    id="server-address"
                    autoFocus
                    spellCheck={false}
                    placeholder="https://jellyfin.example.com:8096"
                    value={address}
                    onChange={(e) => setAddress(e.currentTarget.value)}
                    className={INPUT_CLASSES}
                  />
                </div>
                <div className="min-h-5">
                  <LookupLine lookup={lookup} />
                </div>
                <div className="mt-1 flex items-center gap-6">
                  <button
                    type="submit"
                    disabled={!address.trim() || continuing}
                    className={PRIMARY_BUTTON_CLASSES}
                  >
                    {continuing ? "Connecting…" : "Continue"}
                  </button>
                  {servers.length > 0 && (
                    <button
                      type="button"
                      onClick={() => navigate("/servers", { replace: true })}
                      className={TEXT_LINK_CLASSES}
                    >
                      Cancel
                    </button>
                  )}
                </div>
              </form>
            </div>
          )}
        </div>
      </div>
    </main>
  );
}
