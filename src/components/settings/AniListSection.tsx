import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import {
  aniListLoginUrl,
  deleteAniListToken,
  getViewer,
  notifyAniListChanged,
  saveAniListToken,
  type AniListViewer,
} from "../../lib/anilist";
import { useAniList } from "../../lib/AniListContext";
import { DEFAULT_SETTINGS, getSettings, saveSettings, type AppSettings } from "../../lib/settingsStore";
import Button from "../ui/Button";
import { openExternal } from "../anilist/shared";

const REDIRECT_URL = "https://anilist.co/api/v2/oauth/pin";
const DEVELOPER_URL = "https://anilist.co/settings/developer";

const inputClass =
  "w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-text outline-none transition-colors placeholder:text-text-faint focus:border-accent";

const SCORE_FORMAT_LABELS: Record<AniListViewer["scoreFormat"], string> = {
  POINT_100: "100 point",
  POINT_10_DECIMAL: "10 point decimal",
  POINT_10: "10 point",
  POINT_5: "5 star",
  POINT_3: "3 point smiley",
};

function Step({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return (
    <div className="flex gap-3">
      <span className="mt-0.5 flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-full bg-accent/15 text-[11px] font-semibold text-accent">
        {n}
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <p className="text-sm font-medium text-text">{title}</p>
        {children}
      </div>
    </div>
  );
}

/**
 * Settings → AniList: turn the Home button on, and log in. AniList has no
 * username/password API, so login is its OAuth "pin" flow: the user makes an
 * API client of their own (free, one-time), opens the login page it links to,
 * and pastes back the token AniList displays. The token goes straight to the
 * OS keychain; only the client id (not a secret) is kept in settings.
 */
export default function AniListSection() {
  const { status, viewer } = useAniList();
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [loaded, setLoaded] = useState(false);
  const [clientId, setClientId] = useState("");
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    getSettings()
      .then((s) => {
        setSettings(s);
        setClientId(s.anilist_client_id);
      })
      .catch(() => {})
      .finally(() => setLoaded(true));
  }, []);

  async function persist(next: AppSettings) {
    setSettings(next);
    try {
      await saveSettings(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      return;
    }
    notifyAniListChanged();
  }

  async function connect() {
    setBusy(true);
    setError(null);
    try {
      await saveAniListToken(token);
      const v = await getViewer();
      if (!v) {
        await deleteAniListToken();
        setError("AniList did not accept that token. Copy it again from the login page and paste the whole thing.");
        return;
      }
      setToken("");
      notifyAniListChanged();
    } catch (err) {
      await deleteAniListToken().catch(() => {});
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function disconnect() {
    setBusy(true);
    setError(null);
    try {
      await deleteAniListToken();
      notifyAniListChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  const connected = status === "ready" || (viewer !== null && status !== "disconnected");
  const trimmedId = clientId.trim();

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h2 className="font-serif text-lg font-medium tracking-tight text-text">AniList</h2>
        <p className="text-xs text-text-faint">
          See what you're watching, log episodes, rate finished series, and read your activity feed from a button on Home.
        </p>
      </div>

      <div className="flex flex-col gap-2.5 rounded-xl border border-border bg-surface p-5">
        <label className="flex items-start gap-2 text-sm text-text">
          <input
            type="checkbox"
            className="mt-1"
            disabled={!loaded}
            checked={settings.anilist_enabled}
            onChange={(e) => void persist({ ...settings, anilist_enabled: e.currentTarget.checked })}
          />
          <span>
            Show the AniList button on Home
            <span className="block text-xs text-text-faint">Nothing is requested from AniList while this is off.</span>
          </span>
        </label>
      </div>

      {settings.anilist_enabled && (
        <div className="flex flex-col gap-4 rounded-xl border border-border bg-surface p-5">
          {connected && viewer ? (
            <div className="flex items-center gap-3">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-text">Logged in as {viewer.name}</p>
                <p className="text-xs text-text-faint">Scores use your AniList format: {SCORE_FORMAT_LABELS[viewer.scoreFormat]}.</p>
              </div>
              <Button variant="danger" disabled={busy} onClick={() => void disconnect()}>
                Log out
              </Button>
            </div>
          ) : (
            <>
              <Step n={1} title="Create an AniList API client">
                <p className="text-xs text-text-muted">
                  On AniList's developer page choose Create New Client, name it anything, and set the Redirect URL to{" "}
                  <code className="rounded bg-surface-raised px-1 py-0.5 text-text">{REDIRECT_URL}</code>. Then paste the client ID it
                  shows you.
                </p>
                <div className="flex gap-2">
                  <input
                    className={inputClass}
                    inputMode="numeric"
                    placeholder="Client ID"
                    value={clientId}
                    onChange={(e) => setClientId(e.currentTarget.value)}
                    onBlur={() => {
                      if (trimmedId !== settings.anilist_client_id) void persist({ ...settings, anilist_client_id: trimmedId });
                    }}
                  />
                  <Button onClick={() => openExternal(DEVELOPER_URL)}>Open developer page</Button>
                </div>
              </Step>
              <Step n={2} title="Log in and copy your token">
                <div>
                  <Button
                    disabled={!trimmedId}
                    onClick={() => {
                      if (trimmedId !== settings.anilist_client_id) void persist({ ...settings, anilist_client_id: trimmedId });
                      openExternal(aniListLoginUrl(trimmedId));
                    }}
                  >
                    Open AniList login
                  </Button>
                </div>
                <p className="text-xs text-text-faint">Approve the request, and AniList shows a long token to copy.</p>
              </Step>
              <Step n={3} title="Paste the token">
                <div className="flex gap-2">
                  <input
                    className={inputClass}
                    type="password"
                    autoComplete="off"
                    placeholder="Token"
                    value={token}
                    onChange={(e) => setToken(e.currentTarget.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && token.trim() && !busy) void connect();
                    }}
                  />
                  <Button variant="primary" disabled={!token.trim() || busy} onClick={() => void connect()}>
                    {busy ? "Connecting…" : "Connect"}
                  </Button>
                </div>
                <p className="text-xs text-text-faint">
                  The token is stored in your system keychain. It stays valid for about a year, after which you log in again.
                </p>
              </Step>
            </>
          )}
          {error && <p className="text-sm text-danger">{error}</p>}
        </div>
      )}
    </div>
  );
}
