import { useEffect, useState } from "react";
import { getJellyseerrConnection } from "./arrConfigStore";

export type JellyseerrConnection = { baseUrl: string; apiKey: string };

/**
 * Loads the configured Jellyseerr connection once per mount. Mirrors
 * useRadarrConnection/useSonarrConnection — every Jellyseerr-aware screen
 * needs this same "is it configured, and what do I call" check before
 * doing anything else. Unlike Sonarr/Radarr there's no dedicated "not
 * configured" screen for this one (see the search integration plan) — a
 * null connection just means the search dropdown's Jellyseerr section
 * doesn't render at all.
 */
export function useJellyseerrConnection(): { connection: JellyseerrConnection | null; loading: boolean } {
  const [connection, setConnection] = useState<JellyseerrConnection | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    getJellyseerrConnection()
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
