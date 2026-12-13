import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import type { Api } from "@jellyfin/sdk";
import { authenticate, createAuthenticatedApi, revokeSession } from "./jellyfin";
import {
  deleteToken,
  getLastServerId,
  getToken,
  listServers,
  saveServer,
  saveToken,
  setLastServerId,
  type SavedServer,
} from "./serverStore";

interface Session {
  server: SavedServer;
  userId: string;
  api: Api;
}

interface AuthContextValue {
  /** Undefined while the saved session is still being restored on launch. */
  session: Session | undefined;
  /** True until the initial restore-from-keychain attempt has finished. */
  restoring: boolean;
  login: (server: SavedServer, username: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  /** Registers a newly-connected server (not yet logged in). */
  rememberServer: (name: string, url: string) => Promise<SavedServer>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | undefined>(undefined);
  const [restoring, setRestoring] = useState(true);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const lastServerId = getLastServerId();
        if (!lastServerId) return;

        const servers = await listServers();
        const server = servers.find((s) => s.id === lastServerId);
        if (!server) return;

        const cred = await getToken(server.id);
        if (!cred) return;

        const api = createAuthenticatedApi(server.url, cred.access_token);
        if (!cancelled) {
          setSession({ server, userId: cred.user_id, api });
        }
      } catch {
        // No saved session, or the server/keychain entry vanished — fall through to login.
      } finally {
        if (!cancelled) setRestoring(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const login = useCallback(
    async (server: SavedServer, username: string, password: string) => {
      const { api, userId, accessToken } = await authenticate(server.url, username, password);
      await saveToken(server.id, userId, accessToken);
      setLastServerId(server.id);
      setSession({ server, userId, api });
    },
    [],
  );

  const logout = useCallback(async () => {
    if (session) {
      await revokeSession(session.api);
      await deleteToken(session.server.id);
    }
    // The last-server id is deliberately kept: with its token gone it can't
    // restore a session, but it still tells the login screen which server
    // to preselect next time.
    setSession(undefined);
  }, [session]);

  const rememberServer = useCallback((name: string, url: string) => saveServer(name, url), []);

  const value = useMemo(
    () => ({ session, restoring, login, logout, rememberServer }),
    [session, restoring, login, logout, rememberServer],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within an AuthProvider");
  return ctx;
}
