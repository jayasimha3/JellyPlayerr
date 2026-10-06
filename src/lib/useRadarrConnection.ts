import { useEffect, useState } from "react";
import { getRadarrConnection } from "./arrConfigStore";

export type RadarrConnection = { baseUrl: string; apiKey: string };

/**
 * Loads the configured Radarr connection once per mount. Mirrors
 * useSonarrConnection — every Radarr screen needs this same "is it
 * configured, and what do I call" check before doing anything else (see
 * RadarrNotConfigured for the shared empty state).
 */
export function useRadarrConnection(): { connection: RadarrConnection | null; loading: boolean } {
  const [connection, setConnection] = useState<RadarrConnection | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    getRadarrConnection()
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
