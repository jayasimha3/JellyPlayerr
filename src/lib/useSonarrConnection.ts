import { useEffect, useState } from "react";
import { getSonarrConnection } from "./arrConfigStore";

export type SonarrConnection = { baseUrl: string; apiKey: string };

/**
 * Loads the configured Sonarr connection once per mount. Every Sonarr
 * screen needs this same "is it configured, and what do I call" check
 * before doing anything else — see SonarrNotConfigured for the shared
 * empty state shown while `connection` is null and loading is false.
 */
export function useSonarrConnection(): { connection: SonarrConnection | null; loading: boolean } {
  const [connection, setConnection] = useState<SonarrConnection | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    getSonarrConnection()
      .then((conn) => {
        if (!cancelled) setConnection(conn);
      })
      .catch(() => {
        if (!cancelled) setConnection(null);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return { connection, loading };
}
