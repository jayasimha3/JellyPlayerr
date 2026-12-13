import { useEffect, useState } from "react";
import { getArrConnection, type ArrConnection, type ArrIntegration } from "./arrConfigStore";

/**
 * Loads an integration's configured connection once per mount. Every
 * Sonarr/Radarr/Seerr/Prowlarr screen needs this same "is it configured,
 * and what do I call" check before doing anything else — see
 * SonarrNotConfigured/RadarrNotConfigured for the shared empty state shown
 * while `connection` is null and loading is false. Seerr has no dedicated
 * "not configured" screen: a null connection just means its search
 * section doesn't render at all.
 */
export function useArrConnection(integration: ArrIntegration): {
  connection: ArrConnection | null;
  loading: boolean;
} {
  const [connection, setConnection] = useState<ArrConnection | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    getArrConnection(integration)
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
  }, [integration]);

  return { connection, loading };
}
