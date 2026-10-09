import { useEffect, useState } from "react";
import { getProwlarrConnection } from "./arrConfigStore";

export type ProwlarrConnection = { baseUrl: string; apiKey: string };

/** Same pattern as useSonarrConnection/useRadarrConnection, for Prowlarr. */
export function useProwlarrConnection(): { connection: ProwlarrConnection | null; loading: boolean } {
  const [connection, setConnection] = useState<ProwlarrConnection | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    getProwlarrConnection()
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
