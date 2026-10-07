import { useEffect, useState } from "react";
import { getSeerrConnection } from "./arrConfigStore";

export type SeerrConnection = { baseUrl: string; apiKey: string };

/**
 * Loads the configured Seerr connection once per mount. Mirrors
 * useRadarrConnection/useSonarrConnection — every Seerr-aware screen
 * needs this same "is it configured, and what do I call" check before
 * doing anything else. Unlike Sonarr/Radarr there's no dedicated "not
 * configured" screen for this one (see the search integration plan) — a
 * null connection just means the search results page's Seerr section
 * doesn't render at all.
 */
export function useSeerrConnection(): { connection: SeerrConnection | null; loading: boolean } {
  const [connection, setConnection] = useState<SeerrConnection | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    getSeerrConnection()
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
