import { useEffect, useState, type MouseEvent } from "react";
import {
  getArrConfig,
  saveArrConfig,
  getSonarrApiKey,
  saveSonarrApiKey,
  deleteSonarrApiKey,
  getRadarrApiKey,
  saveRadarrApiKey,
  deleteRadarrApiKey,
  getSeerrApiKey,
  saveSeerrApiKey,
  deleteSeerrApiKey,
  getProwlarrApiKey,
  saveProwlarrApiKey,
  deleteProwlarrApiKey,
  splitAddressAndPort,
  composeBaseUrl,
  ARR_DEFAULT_PORTS,
  type ArrConfig,
  type ArrServerConfig,
} from "../../lib/arrConfigStore";
import {
  testConnection as testSonarrConnection,
  SonarrUnreachableError,
  SonarrUnauthorizedError,
} from "../../lib/sonarr";
import {
  testConnection as testRadarrConnection,
  RadarrUnreachableError,
  RadarrUnauthorizedError,
} from "../../lib/radarr";
import {
  testConnection as testSeerrConnection,
  SeerrUnreachableError,
  SeerrUnauthorizedError,
} from "../../lib/seerr";
import {
  testConnection as testProwlarrConnection,
  ProwlarrUnreachableError,
  ProwlarrUnauthorizedError,
} from "../../lib/prowlarr";
import Button from "../ui/Button";
import AniListSection from "./AniListSection";
import { SectionHeader, selectClass } from "./shared";

type ConnectionTestState =
  | { status: "idle" }
  | { status: "testing" }
  | { status: "success"; version: string }
  | { status: "error"; message: string };

/** Shared shape ArrConnectionAccordionItem needs to read/write one integration's slice of ArrConfig. */
interface ArrIntegrationAdapter {
  name: string;
  /** What enabling this integration actually turns on in the rest of the app — shown under the card's heading. */
  enabledDescription: string;
  /** Short form of the same fact, for the enable checkbox's own label. */
  enabledLabel: string;
  /** This service's conventional port — pre-fills the port field and composes the default base_url with the shared address. */
  defaultPort: number;
  apiKeyHint: string;
  readConfig: (config: ArrConfig) => ArrServerConfig | null;
  writeConfig: (config: ArrConfig, next: ArrServerConfig) => ArrConfig;
  getApiKey: () => Promise<string | null>;
  saveApiKey: (apiKey: string) => Promise<void>;
  deleteApiKey: () => Promise<void>;
  testConnection: (baseUrl: string, apiKey: string) => Promise<{ version: string }>;
  isUnreachableError: (err: unknown) => boolean;
  isUnauthorizedError: (err: unknown) => boolean;
  /** Integration-specific on/off options shown under the enable checkbox (only when enabled). Each defaults to on when never saved. */
  options?: Array<{ key: "show_ratings"; label: string }>;
}

const SONARR_ADAPTER: ArrIntegrationAdapter = {
  name: "Sonarr",
  enabledDescription: "The Sonarr tab stays hidden until this is configured and enabled.",
  enabledLabel: "Enable the Sonarr tab and show detail-page controls",
  defaultPort: ARR_DEFAULT_PORTS.sonarr,
  apiKeyHint: "Found in Sonarr under Settings → General → Security",
  readConfig: (config) => config.sonarr,
  writeConfig: (config, next) => ({ ...config, sonarr: next }),
  getApiKey: getSonarrApiKey,
  saveApiKey: saveSonarrApiKey,
  deleteApiKey: deleteSonarrApiKey,
  testConnection: testSonarrConnection,
  isUnreachableError: (err) => err instanceof SonarrUnreachableError,
  isUnauthorizedError: (err) => err instanceof SonarrUnauthorizedError,
};

const RADARR_ADAPTER: ArrIntegrationAdapter = {
  name: "Radarr",
  enabledDescription: "The Radarr tab stays hidden until this is configured and enabled.",
  enabledLabel: "Enable the Radarr tab and show detail-page controls",
  defaultPort: ARR_DEFAULT_PORTS.radarr,
  apiKeyHint: "Found in Radarr under Settings → General → Security",
  readConfig: (config) => config.radarr,
  writeConfig: (config, next) => ({ ...config, radarr: next }),
  getApiKey: getRadarrApiKey,
  saveApiKey: saveRadarrApiKey,
  deleteApiKey: deleteRadarrApiKey,
  testConnection: testRadarrConnection,
  isUnreachableError: (err) => err instanceof RadarrUnreachableError,
  isUnauthorizedError: (err) => err instanceof RadarrUnauthorizedError,
};

/**
 * Unlike Sonarr/Radarr, Seerr has no dedicated nav tab (see the search
 * integration) — enabling it only turns on the "Not in your
 * library" section of search results. enabledDescription says so instead
 * of ArrConnectionAccordionItem's generic "the {name} tab stays hidden" copy, which
 * would be wrong here.
 */
const SEERR_ADAPTER: ArrIntegrationAdapter = {
  name: "Seerr",
  enabledDescription: "Search results stay Jellyfin-only until this is configured and enabled.",
  enabledLabel: "Enable Seerr results and requests in search",
  defaultPort: ARR_DEFAULT_PORTS.seerr,
  apiKeyHint: "Found in Seerr under Settings → General → API Key",
  readConfig: (config) => config.seerr,
  writeConfig: (config, next) => ({ ...config, seerr: next }),
  getApiKey: getSeerrApiKey,
  saveApiKey: saveSeerrApiKey,
  deleteApiKey: deleteSeerrApiKey,
  testConnection: testSeerrConnection,
  isUnreachableError: (err) => err instanceof SeerrUnreachableError,
  isUnauthorizedError: (err) => err instanceof SeerrUnauthorizedError,
  options: [{ key: "show_ratings", label: "Show Rotten Tomatoes and IMDb ratings on detail pages" }],
};

/**
 * Prowlarr has no nav tab and no library-management workflow of its own —
 * enabling it only turns on the indexer status list on the Maintenance
 * page (see MaintenanceScreen), which is read-only (status + test button
 * per indexer, nothing to monitor/search/request). enabledDescription says
 * so instead of ArrConnectionAccordionItem's generic "the {name} tab" copy.
 */
const PROWLARR_ADAPTER: ArrIntegrationAdapter = {
  name: "Prowlarr",
  enabledDescription: "The Indexers list on the Maintenance page stays hidden until this is configured and enabled.",
  enabledLabel: "Enable the Indexers list on the Maintenance page",
  defaultPort: ARR_DEFAULT_PORTS.prowlarr,
  apiKeyHint: "Found in Prowlarr under Settings → General → Security",
  readConfig: (config) => config.prowlarr,
  writeConfig: (config, next) => ({ ...config, prowlarr: next }),
  getApiKey: getProwlarrApiKey,
  saveApiKey: saveProwlarrApiKey,
  deleteApiKey: deleteProwlarrApiKey,
  testConnection: testProwlarrConnection,
  isUnreachableError: (err) => err instanceof ProwlarrUnreachableError,
  isUnauthorizedError: (err) => err instanceof ProwlarrUnauthorizedError,
};

/**
 * One integration's connection accordion item — a collapsed single-line
 * header (icon-style initial badge, resolved address, enabled pill) that
 * expands to the full form (port, override toggle/address, API key,
 * enable toggle, test/save). Collapsed by default so four integrations
 * fit in far less space than one full card each; expanding is the only
 * way to reach the API key or override fields, matching the fact that
 * most visits here are "is this still on" glances rather than edits.
 *
 * Takes the currently-saved ArrConfig from the parent (which owns the
 * single shared load) and reports changes back up through onSaved, rather
 * than loading/saving the whole ArrConfig independently — that's what
 * caused the Sonarr/Radarr save-clobbers-the-other-one bug this component
 * replaces.
 *
 * The actual base_url saved is always composed from address + port (see
 * composeBaseUrl) — the address defaults to the shared one set above this
 * item, but a checkbox inside the expanded form lets it be overridden to a
 * different host for setups where a service doesn't live on the same box
 * as the rest of the arr stack.
 */
function ArrConnectionAccordionItem({
  adapter,
  config,
  sharedAddress,
  expanded,
  onToggle,
  onSaved,
}: {
  adapter: ArrIntegrationAdapter;
  config: ArrConfig;
  sharedAddress: string;
  expanded: boolean;
  onToggle: () => void;
  onSaved: (next: ArrConfig) => void;
}) {
  const saved = adapter.readConfig(config);
  const savedSplit = saved ? splitAddressAndPort(saved.base_url) : null;
  const initialOverridden = savedSplit !== null && savedSplit.address !== sharedAddress;

  const [loading, setLoading] = useState(true);
  const [overridden, setOverridden] = useState(initialOverridden);
  const [overrideAddress, setOverrideAddress] = useState(initialOverridden ? savedSplit!.address : "");
  const [port, setPort] = useState<number>(savedSplit?.port ?? adapter.defaultPort);
  const [apiKey, setApiKey] = useState("");
  const [apiKeyDirty, setApiKeyDirty] = useState(false);
  const [enabled, setEnabled] = useState(saved?.enabled ?? false);
  const [options, setOptions] = useState<Partial<Record<"show_ratings", boolean>>>(() =>
    Object.fromEntries((adapter.options ?? []).map(({ key }) => [key, saved?.[key] ?? true])),
  );
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [testState, setTestState] = useState<ConnectionTestState>({ status: "idle" });
  const [quickToggling, setQuickToggling] = useState(false);

  useEffect(() => {
    adapter
      .getApiKey()
      .then((key) => setApiKey(key ?? ""))
      .catch(() => setApiKey(""))
      .finally(() => setLoading(false));
    // Only on mount — the API key lives in the OS keychain, separate from
    // the `config` prop, and isn't re-fetched just because a sibling
    // item's save round-trips a new `config` object through this one too.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const effectiveAddress = overridden ? overrideAddress : sharedAddress;
  const baseUrl = composeBaseUrl(effectiveAddress, port);

  async function handleTestConnection() {
    if (!effectiveAddress.trim() || !apiKey.trim()) {
      setTestState({ status: "error", message: "Enter both an address and an API key first." });
      return;
    }
    setTestState({ status: "testing" });
    try {
      const status = await adapter.testConnection(baseUrl, apiKey.trim());
      setTestState({ status: "success", version: status.version });
    } catch (err) {
      if (adapter.isUnauthorizedError(err) || adapter.isUnreachableError(err)) {
        setTestState({ status: "error", message: (err as Error).message });
      } else {
        setTestState({ status: "error", message: err instanceof Error ? err.message : "Connection failed." });
      }
    }
  }

  async function handleSave() {
    setSaveState("saving");
    try {
      const nextConfig = adapter.writeConfig(config, { base_url: baseUrl, enabled, ...options });
      await saveArrConfig(nextConfig);
      if (apiKeyDirty) {
        if (apiKey.trim()) {
          await adapter.saveApiKey(apiKey.trim());
        } else {
          await adapter.deleteApiKey();
        }
        setApiKeyDirty(false);
      }
      onSaved(nextConfig);
      setSaveState("saved");
      setTimeout(() => setSaveState((s) => (s === "saved" ? "idle" : s)), 1500);
    } catch {
      setSaveState("error");
    }
  }

  const idPrefix = adapter.name.toLowerCase();
  const canQuickToggle = saved !== null && !loading;

  async function handleQuickToggle(e: MouseEvent) {
    e.stopPropagation();
    if (!canQuickToggle || quickToggling) return;
    const next = !enabled;
    setEnabled(next);
    setQuickToggling(true);
    try {
      const nextConfig = adapter.writeConfig(config, { ...saved!, enabled: next, ...options });
      await saveArrConfig(nextConfig);
      onSaved(nextConfig);
    } catch {
      setEnabled(!next);
    } finally {
      setQuickToggling(false);
    }
  }

  return (
    <div className="rounded-xl border border-border bg-surface">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={expanded}
        className="flex w-full items-center gap-3 px-4 py-3 text-left"
      >
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold text-text">{adapter.name}</span>
          <span className="block truncate font-mono text-xs text-text-faint">
            {baseUrl || "Not configured"}
            {overridden ? " · custom address" : ""}
          </span>
        </span>
        <span
          role="switch"
          aria-checked={enabled}
          aria-label={`${enabled ? "Disable" : "Enable"} ${adapter.name}`}
          title={!canQuickToggle ? "Configure this service first" : undefined}
          onClick={handleQuickToggle}
          className={`relative flex-shrink-0 h-5 w-9 rounded-full transition-colors ${
            enabled ? "bg-accent" : "bg-surface-raised"
          } ${!canQuickToggle ? "cursor-not-allowed opacity-40" : "cursor-pointer"}`}
        >
          <span
            className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform ${
              enabled ? "translate-x-[1.125rem]" : "translate-x-0.5"
            }`}
          />
        </span>
        <svg
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          className={`flex-shrink-0 text-text-faint transition-transform ${expanded ? "rotate-90" : ""}`}
        >
          <path d="M9 18l6-6-6-6" />
        </svg>
      </button>

      {expanded && (
        <div className="flex flex-col gap-4 border-t border-border px-4 py-4">
          <p className="text-xs text-text-faint">
            Connect JellyPlayerr to a {adapter.name} instance to manage monitoring and run searches
            without leaving the app. {adapter.enabledDescription}
          </p>

          <div className="flex flex-wrap items-end gap-4">
            <div className="flex flex-col gap-1.5">
              <label htmlFor={`${idPrefix}-port`} className="text-sm font-medium text-text-muted">
                Port
              </label>
              <input
                id={`${idPrefix}-port`}
                type="number"
                value={port}
                onChange={(e) => {
                  setPort(Number(e.currentTarget.value) || adapter.defaultPort);
                  setTestState({ status: "idle" });
                }}
                className={`${selectClass} w-28`}
              />
            </div>

            <div className="flex min-w-[220px] flex-1 flex-col gap-1.5">
              <label htmlFor={`${idPrefix}-api-key`} className="text-sm font-medium text-text-muted">
                API key
              </label>
              <input
                id={`${idPrefix}-api-key`}
                type="password"
                value={loading ? "" : apiKey}
                onChange={(e) => {
                  setApiKey(e.currentTarget.value);
                  setApiKeyDirty(true);
                  setTestState({ status: "idle" });
                }}
                placeholder={loading ? "Loading…" : adapter.apiKeyHint}
                disabled={loading}
                autoComplete="off"
                className={`${selectClass} disabled:opacity-50`}
              />
            </div>
          </div>

          <label className="flex items-center gap-2 text-sm text-text">
            <input
              type="checkbox"
              checked={overridden}
              onChange={(e) => {
                setOverridden(e.currentTarget.checked);
                setTestState({ status: "idle" });
              }}
            />
            Use a different address for {adapter.name}
          </label>

          {overridden && (
            <div className="flex flex-col gap-1.5">
              <label htmlFor={`${idPrefix}-url`} className="text-sm font-medium text-text-muted">
                {adapter.name} address
              </label>
              <input
                id={`${idPrefix}-url`}
                type="text"
                value={overrideAddress}
                onChange={(e) => {
                  setOverrideAddress(e.currentTarget.value);
                  setTestState({ status: "idle" });
                }}
                placeholder="http://192.168.1.50"
                className={selectClass}
              />
            </div>
          )}

          <label className="flex items-center gap-2 border-t border-border pt-4 text-sm text-text">
            <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.currentTarget.checked)} />
            {adapter.enabledLabel}
          </label>

          {enabled &&
            adapter.options?.map(({ key, label }) => (
              <label key={key} className="-mt-1 flex items-center gap-2 pl-6 text-sm text-text">
                <input
                  type="checkbox"
                  checked={options[key] ?? true}
                  onChange={(e) => {
                    const checked = e.currentTarget.checked;
                    setOptions((current) => ({ ...current, [key]: checked }));
                  }}
                />
                {label}
              </label>
            ))}

          <div className="flex flex-wrap items-center gap-3 border-t border-border pt-4">
            <Button variant="secondary" onClick={handleTestConnection} disabled={testState.status === "testing"}>
              {testState.status === "testing" ? "Testing…" : "Test connection"}
            </Button>
            <Button variant="primary" onClick={handleSave} disabled={saveState === "saving" || loading}>
              {saveState === "saving" ? "Saving…" : "Save"}
            </Button>
            {testState.status === "success" && (
              <p className="text-sm text-accent">
                Connected — {adapter.name} v{testState.version}.
              </p>
            )}
            {testState.status === "error" && <p className="text-sm text-danger">{testState.message}</p>}
          </div>

          <p className="text-xs text-text-faint" aria-live="polite">
            {saveState === "saving" && "Saving…"}
            {saveState === "saved" && "Saved."}
            {saveState === "error" && `Couldn't save ${adapter.name} settings.`}
          </p>
        </div>
      )}
    </div>
  );
}

const ARR_ADAPTERS = [SONARR_ADAPTER, RADARR_ADAPTER, SEERR_ADAPTER, PROWLARR_ADAPTER];

/**
 * Merged Sonarr + Radarr + Seerr + Prowlarr connection settings: base URL
 * (non-secret, plain JSON — see arr_config.rs) and API key (secret, OS
 * keychain — see credentials.rs's arr_* commands) for each, mirroring the
 * Jellyfin server/credential split. Unlike the Jellyfin/subtitle sections
 * above, there's no server-side counterpart here — this is purely local
 * app config for external services, shown as a collapsed-by-default
 * accordion list (one ArrConnectionAccordionItem per integration) rather
 * than a full card each, so glancing at which services are on/off doesn't
 * take a full page of scrolling.
 *
 * The ArrConfig load/save is owned here, once, and handed down to every
 * item — each item only ever patches its own slice (see
 * ArrIntegrationAdapter.writeConfig) off of the latest config this component
 * holds, so saving one integration can no longer clobber another's
 * already-saved settings. Expanded state is also owned here (rather than
 * each item's own local state) so only one accordion item opens at a time.
 */
export default function ServerConnectionsSection() {
  const [config, setConfig] = useState<ArrConfig | null>(null);
  const [sharedAddress, setSharedAddress] = useState("");
  const [sharedSaveState, setSharedSaveState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [expanded, setExpanded] = useState<string | null>(null);

  useEffect(() => {
    getArrConfig()
      .then((loaded) => {
        setConfig(loaded);
        setSharedAddress(loaded.shared_address ?? "");
      })
      .catch(() => {
        setConfig({ shared_address: null, sonarr: null, radarr: null, seerr: null, prowlarr: null });
      });
  }, []);

  async function persistSharedAddress() {
    if (!config) return;
    const trimmed = sharedAddress.trim();
    const nextConfig = { ...config, shared_address: trimmed || null };
    setConfig(nextConfig);
    setSharedSaveState("saving");
    try {
      await saveArrConfig(nextConfig);
      setSharedSaveState("saved");
      setTimeout(() => setSharedSaveState((s) => (s === "saved" ? "idle" : s)), 1500);
    } catch {
      setSharedSaveState("error");
    }
  }

  if (config === null) {
    return (
      <div className="flex flex-col gap-10">
        <SectionHeader title="Integrations" />
        <p className="text-text-muted">Loading…</p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-8">
      <SectionHeader title="Integrations" />
      <p className="-mt-4 text-xs text-text-faint">
        Connect Sonarr, Radarr, Seerr, and Prowlarr to manage monitoring, searches, requests, and
        indexers from JellyPlayerr, and AniList to track what you're watching. Tap a service below to
        configure it.
      </p>

      <div className="flex items-center gap-3 rounded-xl border border-border bg-surface px-4 py-3">
        <label htmlFor="shared-address" className="flex-shrink-0 text-sm font-medium text-text-muted">
          Shared address
        </label>
        <input
          id="shared-address"
          type="text"
          value={sharedAddress}
          onChange={(e) => setSharedAddress(e.currentTarget.value)}
          onBlur={persistSharedAddress}
          placeholder="http://localhost or http://192.168.1.50"
          className={`${selectClass} flex-1`}
        />
        <p className="w-14 flex-shrink-0 text-xs text-text-faint" aria-live="polite">
          {sharedSaveState === "saving" && "Saving…"}
          {sharedSaveState === "saved" && "Saved."}
          {sharedSaveState === "error" && "Error"}
        </p>
      </div>
      <p className="-mt-6 text-xs text-text-faint">
        Most setups run all four on the same machine, each on its own port — set that machine's
        address once here, and each service below only needs its port unless it's configured to
        use a different address.
      </p>

      <div className="flex flex-col gap-2">
        {ARR_ADAPTERS.map((adapter) => (
          <ArrConnectionAccordionItem
            key={adapter.name}
            adapter={adapter}
            config={config}
            sharedAddress={sharedAddress}
            expanded={expanded === adapter.name}
            onToggle={() => setExpanded((current) => (current === adapter.name ? null : adapter.name))}
            onSaved={setConfig}
          />
        ))}
      </div>

      <AniListSection />
    </div>
  );
}
