import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import SonarrIcon from "../components/sonarr/SonarrIcon";
import RadarrIcon from "../components/radarr/RadarrIcon";
import Button from "../components/ui/Button";
import { useSonarrConnection } from "../lib/useSonarrConnection";
import { useRadarrConnection } from "../lib/useRadarrConnection";
import { useProwlarrConnection } from "../lib/useProwlarrConnection";
import { getHealth as getSonarrHealth, type SonarrHealthCheck } from "../lib/sonarr";
import { getHealth as getRadarrHealth, type RadarrHealthCheck } from "../lib/radarr";
import {
  getIndexers,
  getIndexerStatus,
  testIndexer,
  testAllIndexers,
  type ProwlarrIndexer,
  type ProwlarrIndexerStatus,
} from "../lib/prowlarr";

// Health/indexer status are polled rather than pushed — none of these
// services has a push notification stream, just snapshot endpoints — so
// the screen re-checks periodically while mounted to catch issues that
// appear/clear without a manual refresh.
const POLL_INTERVAL_MS = 60_000;

type Source = "sonarr" | "radarr";
type HealthCheck = (SonarrHealthCheck | RadarrHealthCheck) & { source_app: Source };

const TYPE_ORDER: Record<string, number> = { error: 0, warning: 1, notice: 2, ok: 3 };

const TYPE_BADGE: Record<string, string> = {
  error: "bg-danger/15 text-danger border-danger/30",
  warning: "bg-amber-400/15 text-amber-400 border-amber-400/30",
  notice: "bg-accent/15 text-accent border-accent/30",
  ok: "bg-white/5 text-text-muted border-border",
};

function IntegrationIcon({ source }: { source: Source }) {
  return source === "sonarr" ? <SonarrIcon size={16} /> : <RadarrIcon size={16} />;
}

function HealthRow({ check }: { check: HealthCheck }) {
  return (
    <div className="flex items-start gap-3 border-t border-border py-3.5 first:border-t-0">
      <div className="mt-0.5 flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full bg-surface-raised text-text-muted">
        <IntegrationIcon source={check.source_app} />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`rounded-full border px-2 py-0.5 text-xs font-medium capitalize ${TYPE_BADGE[check.type] ?? TYPE_BADGE.ok}`}
          >
            {check.type}
          </span>
          <span className="text-xs uppercase tracking-wide text-text-faint">{check.source}</span>
        </div>
        <p className="mt-1 text-sm text-text">{check.message}</p>
        {check.wikiUrl && (
          <a
            href={check.wikiUrl}
            target="_blank"
            rel="noreferrer"
            className="mt-1 inline-block text-xs text-accent hover:underline"
          >
            Learn more
          </a>
        )}
      </div>
    </div>
  );
}

function NotConfiguredRow({ label, icon }: { label: string; icon: React.ReactNode }) {
  const navigate = useNavigate();
  return (
    <div className="flex items-center justify-between gap-3 border-t border-border py-3.5 first:border-t-0">
      <div className="flex items-center gap-3 text-sm text-text-muted">
        <div className="flex h-7 w-7 items-center justify-center rounded-full bg-surface-raised text-text-faint">
          {icon}
        </div>
        {label} isn't connected.
      </div>
      <Button variant="ghost" className="px-3 py-1 text-xs" onClick={() => navigate("/settings?section=connections")}>
        Connect
      </Button>
    </div>
  );
}

/** System health messages from Sonarr and Radarr, merged into one feed. */
function NotificationsPanel() {
  const { connection: sonarrConnection, loading: sonarrConnectionLoading } = useSonarrConnection();
  const { connection: radarrConnection, loading: radarrConnectionLoading } = useRadarrConnection();
  const [sonarrHealth, setSonarrHealth] = useState<SonarrHealthCheck[] | null>(null);
  const [radarrHealth, setRadarrHealth] = useState<RadarrHealthCheck[] | null>(null);
  const [sonarrError, setSonarrError] = useState<string | null>(null);
  const [radarrError, setRadarrError] = useState<string | null>(null);

  useEffect(() => {
    if (!sonarrConnection) return;
    let cancelled = false;
    function fetchHealth() {
      getSonarrHealth(sonarrConnection!.baseUrl, sonarrConnection!.apiKey)
        .then((data) => {
          if (!cancelled) {
            setSonarrHealth(data);
            setSonarrError(null);
          }
        })
        .catch((err) => {
          if (!cancelled) setSonarrError(err instanceof Error ? err.message : String(err));
        });
    }
    fetchHealth();
    const interval = setInterval(fetchHealth, POLL_INTERVAL_MS);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [sonarrConnection]);

  useEffect(() => {
    if (!radarrConnection) return;
    let cancelled = false;
    function fetchHealth() {
      getRadarrHealth(radarrConnection!.baseUrl, radarrConnection!.apiKey)
        .then((data) => {
          if (!cancelled) {
            setRadarrHealth(data);
            setRadarrError(null);
          }
        })
        .catch((err) => {
          if (!cancelled) setRadarrError(err instanceof Error ? err.message : String(err));
        });
    }
    fetchHealth();
    const interval = setInterval(fetchHealth, POLL_INTERVAL_MS);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [radarrConnection]);

  const connectionLoading = sonarrConnectionLoading || radarrConnectionLoading;
  const neitherConfigured = !sonarrConnection && !radarrConnection;

  const checks: HealthCheck[] = [
    ...(sonarrHealth ?? []).map((c) => ({ ...c, source_app: "sonarr" as const })),
    ...(radarrHealth ?? []).map((c) => ({ ...c, source_app: "radarr" as const })),
  ].sort((a, b) => (TYPE_ORDER[a.type] ?? 9) - (TYPE_ORDER[b.type] ?? 9));

  const stillLoading =
    (sonarrConnection && sonarrHealth === null && !sonarrError) ||
    (radarrConnection && radarrHealth === null && !radarrError);

  if (connectionLoading) {
    return <p className="text-sm text-text-muted">Loading…</p>;
  }

  return (
    <div className="rounded-xl border border-border bg-surface p-5">
      {!sonarrConnection && <NotConfiguredRow label="Sonarr" icon={<SonarrIcon size={16} />} />}
      {!radarrConnection && <NotConfiguredRow label="Radarr" icon={<RadarrIcon size={16} />} />}

      {sonarrError && (
        <p className="border-t border-border py-3.5 text-sm text-danger first:border-t-0">Sonarr: {sonarrError}</p>
      )}
      {radarrError && (
        <p className="border-t border-border py-3.5 text-sm text-danger first:border-t-0">Radarr: {radarrError}</p>
      )}

      {stillLoading && <p className="border-t border-border py-3.5 text-sm text-text-muted first:border-t-0">Loading…</p>}

      {!stillLoading && checks.length === 0 && !neitherConfigured && (
        <p className="border-t border-border py-3.5 text-sm text-text-muted first:border-t-0">
          All clear — no issues reported.
        </p>
      )}

      {checks.map((check, i) => (
        <HealthRow key={`${check.source_app}-${check.source}-${i}`} check={check} />
      ))}
    </div>
  );
}

type IndexerRowState = "healthy" | "disabled" | "failed" | "testing";

function statusForIndexer(
  indexer: ProwlarrIndexer,
  status: ProwlarrIndexerStatus | undefined,
): { state: IndexerRowState; reason?: string } {
  if (!indexer.enable) return { state: "disabled" };
  // disabledTill in the future means Prowlarr is currently backing this
  // indexer off after repeated failures — that's the closest thing Prowlarr
  // has to a live "unhealthy" flag for an indexer it hasn't been told to
  // test just now.
  if (status?.disabledTill && new Date(status.disabledTill).getTime() > Date.now()) {
    return { state: "failed", reason: "Prowlarr has temporarily disabled this indexer after repeated failures." };
  }
  return { state: "healthy" };
}

const STATE_BADGE: Record<IndexerRowState, string> = {
  healthy: "border-success/30 bg-success/10 text-success",
  disabled: "border-border bg-white/[0.03] text-text-faint",
  failed: "border-danger/30 bg-danger/10 text-danger",
  testing: "border-border bg-white/[0.03] text-text-faint",
};

const STATE_LABEL: Record<IndexerRowState, string> = {
  healthy: "Healthy",
  disabled: "Disabled",
  failed: "Failed",
  testing: "Testing…",
};

const STATE_DOT: Record<IndexerRowState, string> = {
  healthy: "bg-success shadow-[0_0_0_3px_rgba(61,214,140,0.15)]",
  disabled: "bg-text-faint shadow-[0_0_0_3px_rgba(107,98,89,0.15)]",
  failed: "bg-danger shadow-[0_0_0_3px_rgba(229,72,77,0.18)]",
  testing: "bg-text-faint shadow-[0_0_0_3px_rgba(107,98,89,0.15)]",
};

function IndexerRow({
  indexer,
  status,
  connection,
  onTested,
}: {
  indexer: ProwlarrIndexer;
  status: ProwlarrIndexerStatus | undefined;
  connection: { baseUrl: string; apiKey: string };
  onTested: () => void;
}) {
  const [testing, setTesting] = useState(false);
  const [testError, setTestError] = useState<string | null>(null);

  const base = statusForIndexer(indexer, status);
  const state: IndexerRowState = testing ? "testing" : base.state;
  const reason = testing ? undefined : testError ?? base.reason;

  async function handleTest() {
    if (!indexer.enable) return;
    setTesting(true);
    setTestError(null);
    try {
      await testIndexer(connection.baseUrl, connection.apiKey, indexer.id);
      onTested();
    } catch (err) {
      setTestError(err instanceof Error ? err.message : "Test failed.");
    } finally {
      setTesting(false);
    }
  }

  return (
    <div className="border-t border-border px-5 py-3.5 first:border-t-0">
      <div className="flex items-center gap-3.5">
        <span className={`h-1.5 w-1.5 flex-shrink-0 rounded-full ${STATE_DOT[state]}`} />
        <p className={`min-w-0 flex-1 truncate text-sm ${indexer.enable ? "text-text" : "text-text-muted"}`}>
          {indexer.name}
        </p>
        <span
          className={`w-20 flex-shrink-0 rounded-full border px-2.5 py-0.5 text-center text-xs font-medium ${STATE_BADGE[state]}`}
        >
          {STATE_LABEL[state]}
        </span>
        <Button
          variant="ghost"
          className="w-16 flex-shrink-0 justify-center px-3 py-1 text-xs"
          disabled={!indexer.enable || testing}
          onClick={handleTest}
        >
          {state === "failed" ? "Retest" : "Test"}
        </Button>
      </div>
      {reason && <p className="mt-2 pl-5 text-xs text-text-muted">{reason}</p>}
    </div>
  );
}

/** Per-indexer connection status + test button, for the Prowlarr maintenance list. */
function IndexersPanel() {
  const { connection, loading: connectionLoading } = useProwlarrConnection();
  const [indexers, setIndexers] = useState<ProwlarrIndexer[] | null>(null);
  const [statuses, setStatuses] = useState<ProwlarrIndexerStatus[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [testingAll, setTestingAll] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    if (!connection) return;
    let cancelled = false;
    function fetchIndexers() {
      Promise.all([getIndexers(connection!.baseUrl, connection!.apiKey), getIndexerStatus(connection!.baseUrl, connection!.apiKey)])
        .then(([idx, status]) => {
          if (!cancelled) {
            setIndexers(idx);
            setStatuses(status);
            setError(null);
          }
        })
        .catch((err) => {
          if (!cancelled) setError(err instanceof Error ? err.message : String(err));
        });
    }
    fetchIndexers();
    const interval = setInterval(fetchIndexers, POLL_INTERVAL_MS);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [connection, refreshKey]);

  function refetch() {
    setRefreshKey((k) => k + 1);
  }

  async function handleTestAll() {
    if (!connection) return;
    setTestingAll(true);
    try {
      await testAllIndexers(connection.baseUrl, connection.apiKey);
    } catch {
      // Per-indexer rows already surface their own failures via /indexerstatus
      // on the refetch below — testall itself failing outright (e.g. the
      // whole request timing out) isn't worth a separate banner here.
    } finally {
      setTestingAll(false);
      refetch();
    }
  }

  if (connectionLoading) {
    return <p className="text-sm text-text-muted">Loading…</p>;
  }

  if (!connection) {
    return (
      <div className="rounded-xl border border-border bg-surface p-5">
        <NotConfiguredRow
          label="Prowlarr"
          icon={
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
              <circle cx="11" cy="11" r="7" />
              <path d="M21 21l-4.3-4.3" />
            </svg>
          }
        />
      </div>
    );
  }

  const statusById = new Map(statuses.map((s) => [s.indexerId, s]));

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-end">
        <Button variant="secondary" className="px-3 py-1.5 text-xs" onClick={handleTestAll} disabled={testingAll || !indexers?.length}>
          {testingAll ? "Testing…" : "Test all"}
        </Button>
      </div>

      <div className="rounded-xl border border-border bg-surface">
        {error && <p className="px-5 py-3.5 text-sm text-danger">{error}</p>}
        {!error && indexers === null && <p className="px-5 py-3.5 text-sm text-text-muted">Loading…</p>}
        {!error && indexers?.length === 0 && <p className="px-5 py-3.5 text-sm text-text-muted">No indexers configured in Prowlarr.</p>}
        {indexers?.map((indexer) => (
          <IndexerRow
            key={indexer.id}
            indexer={indexer}
            status={statusById.get(indexer.id)}
            connection={connection}
            onTested={refetch}
          />
        ))}
      </div>

      {indexers && indexers.length > 0 && (
        <p className="px-0.5 text-xs text-text-faint">{indexers.length} indexer{indexers.length === 1 ? "" : "s"}</p>
      )}
    </div>
  );
}

/** System health (Sonarr/Radarr) plus Prowlarr indexer status — the app's maintenance hub. */
export default function MaintenanceScreen() {
  return (
    <div className="flex flex-col gap-10">
      <div>
        <h1 className="font-serif text-2xl font-medium tracking-tight">Maintenance</h1>
        <p className="mt-1 text-sm text-text-faint">System health and indexer status for your connected services.</p>
      </div>

      <div className="flex flex-col gap-4">
        <h2 className="font-serif text-lg font-medium">Notifications</h2>
        <NotificationsPanel />
      </div>

      <div className="flex flex-col gap-4">
        <h2 className="font-serif text-lg font-medium">Indexers</h2>
        <IndexersPanel />
      </div>
    </div>
  );
}
