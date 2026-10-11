import { useEffect, useMemo, useState } from "react";
import Button from "../ui/Button";
import OverlayScrollbar from "../ui/OverlayScrollbar";
import {
  createTag,
  getQualityProfiles,
  getRootFolders,
  getTags,
  updateSeries,
  type SonarrQualityProfile,
  type SonarrRootFolder,
  type SonarrSeries,
  type SonarrSeriesType,
  type SonarrTag,
} from "../../lib/sonarr";
import Modal, { useModalExit } from "../ui/Modal";

const SERIES_TYPES: Array<{ id: SonarrSeriesType; label: string }> = [
  { id: "standard", label: "Standard" },
  { id: "daily", label: "Daily" },
  { id: "anime", label: "Anime" },
];

/** Splits a path like `/data/tv/Show Name` into its root folder and leaf folder name. */
function splitPath(path: string): { root: string; leaf: string } {
  const normalized = path.replace(/[/\\]+$/, "");
  const idx = Math.max(normalized.lastIndexOf("/"), normalized.lastIndexOf("\\"));
  if (idx === -1) return { root: "", leaf: normalized };
  return { root: normalized.slice(0, idx), leaf: normalized.slice(idx + 1) };
}

function joinPath(root: string, leaf: string): string {
  const sep = root.includes("\\") && !root.includes("/") ? "\\" : "/";
  return `${root.replace(/[/\\]+$/, "")}${sep}${leaf}`;
}

interface EditSeriesModalProps {
  baseUrl: string;
  apiKey: string;
  series: SonarrSeries;
  onClose: () => void;
  onSaved: (series: SonarrSeries) => void;
}

/**
 * Sonarr's "Edit Series" dialog — quality profile, series type, season
 * folder, monitoring, root folder (move), and tags. A modal rather than a
 * route for the same reason InteractiveSearchModal is: a short-lived edit
 * on the series the user is already looking at, not its own destination.
 *
 * PUT /series expects the whole series resource back (see
 * sonarr_update_series's doc comment), so this builds off the `series` prop
 * it's handed rather than fetching its own copy.
 */
export default function EditSeriesModal({ baseUrl, apiKey, series, onClose: onCloseProp, onSaved }: EditSeriesModalProps) {
  const { close: onClose, modalProps } = useModalExit(onCloseProp);
  const [qualityProfiles, setQualityProfiles] = useState<SonarrQualityProfile[] | null>(null);
  const [rootFolders, setRootFolders] = useState<SonarrRootFolder[] | null>(null);
  const [tags, setTags] = useState<SonarrTag[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const initialPath = splitPath(series.path ?? "");
  const [qualityProfileId, setQualityProfileId] = useState(series.qualityProfileId);
  const [seriesType, setSeriesType] = useState<SonarrSeriesType>(series.seriesType ?? "standard");
  const [seasonFolder, setSeasonFolder] = useState(series.seasonFolder);
  const [monitored, setMonitored] = useState(series.monitored);
  const [monitorNewItems, setMonitorNewItems] = useState<"all" | "none">(series.monitorNewItems ?? "all");
  const [rootFolderPath, setRootFolderPath] = useState(series.rootFolderPath ?? initialPath.root);
  const [selectedTagIds, setSelectedTagIds] = useState<number[]>(series.tags ?? []);
  const [tagInput, setTagInput] = useState("");
  const [creatingTag, setCreatingTag] = useState(false);

  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    Promise.all([getQualityProfiles(baseUrl, apiKey), getRootFolders(baseUrl, apiKey), getTags(baseUrl, apiKey)])
      .then(([profiles, folders, allTags]) => {
        if (cancelled) return;
        setQualityProfiles(profiles);
        setRootFolders(folders);
        setTags(allTags);
      })
      .catch((err) => {
        if (!cancelled) setLoadError(err instanceof Error ? err.message : String(err));
      });
    return () => {
      cancelled = true;
    };
  }, [baseUrl, apiKey]);

  const selectedTags = useMemo(
    () => selectedTagIds.map((id) => tags?.find((t) => t.id === id)).filter((t): t is SonarrTag => !!t),
    [selectedTagIds, tags],
  );

  const tagSuggestions = useMemo(() => {
    const term = tagInput.trim().toLowerCase();
    if (!term || !tags) return [];
    return tags.filter((t) => !selectedTagIds.includes(t.id) && t.label.toLowerCase().includes(term)).slice(0, 6);
  }, [tagInput, tags, selectedTagIds]);

  function addTag(tag: SonarrTag) {
    setSelectedTagIds((prev) => (prev.includes(tag.id) ? prev : [...prev, tag.id]));
    setTagInput("");
  }

  function removeTag(tagId: number) {
    setSelectedTagIds((prev) => prev.filter((id) => id !== tagId));
  }

  async function handleCreateTag() {
    const label = tagInput.trim();
    if (!label) return;
    setCreatingTag(true);
    try {
      const existing = tags?.find((t) => t.label.toLowerCase() === label.toLowerCase());
      const tag = existing ?? (await createTag(baseUrl, apiKey, label));
      if (!existing) setTags((prev) => (prev ? [...prev, tag] : [tag]));
      addTag(tag);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : String(err));
    } finally {
      setCreatingTag(false);
    }
  }

  async function handleSave() {
    setSaving(true);
    setSaveError(null);
    try {
      const nextPath = joinPath(rootFolderPath, initialPath.leaf || series.title);
      const updated = await updateSeries(baseUrl, apiKey, {
        ...series,
        qualityProfileId,
        seriesType,
        seasonFolder,
        monitored,
        monitorNewItems,
        rootFolderPath,
        path: nextPath,
        tags: selectedTagIds,
      });
      onSaved(updated);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }

  const loading = !qualityProfiles || !rootFolders || !tags;

  return (
    <Modal {...modalProps}>
      <OverlayScrollbar
        wrapperClassName="max-h-[85vh] w-[32rem]"
        className="max-h-[85vh] flex flex-col gap-5 rounded-xl border border-border bg-bg p-6 shadow-2xl"
      >
        <div className="flex items-center justify-between gap-4">
          <div className="min-w-0">
            <p className="font-serif text-lg font-medium text-text">Edit series</p>
            <p className="truncate text-sm text-text-muted">{series.title}</p>
          </div>
          <button
            onClick={onClose}
            aria-label="Close"
            className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full text-text-muted hover:bg-white/10 hover:text-text"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>

        {loadError && <p className="text-sm text-danger">{loadError}</p>}
        {loading && !loadError && <p className="text-sm text-text-muted">Loading…</p>}

        {!loading && (
          <div className="flex flex-col gap-4">
            <div className="flex items-center justify-between gap-3">
              <span className="text-sm font-medium text-text-muted">Monitored</span>
              <button
                onClick={() => setMonitored((m) => !m)}
                aria-pressed={monitored}
                className={`flex h-8 w-14 flex-shrink-0 items-center rounded-full border transition-colors ${
                  monitored ? "border-accent/50 bg-accent/20" : "border-white/15 bg-white/[0.04]"
                }`}
              >
                <span
                  className={`h-6 w-6 rounded-full bg-white transition-transform ${
                    monitored ? "translate-x-7" : "translate-x-1"
                  }`}
                />
              </button>
            </div>

            <label className="flex flex-col gap-1.5">
              <span className="text-sm font-medium text-text-muted">Monitor new seasons</span>
              <select
                value={monitorNewItems}
                onChange={(e) => setMonitorNewItems(e.currentTarget.value as "all" | "none")}
                className="rounded-lg border border-border bg-surface px-3 py-2 text-sm text-text outline-none transition-colors focus:border-accent"
              >
                <option value="all">All seasons</option>
                <option value="none">None</option>
              </select>
            </label>

            <label className="flex flex-col gap-1.5">
              <span className="text-sm font-medium text-text-muted">Quality profile</span>
              <select
                value={qualityProfileId}
                onChange={(e) => setQualityProfileId(Number(e.currentTarget.value))}
                className="rounded-lg border border-border bg-surface px-3 py-2 text-sm text-text outline-none transition-colors focus:border-accent"
              >
                {qualityProfiles!.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex flex-col gap-1.5">
              <span className="text-sm font-medium text-text-muted">Series type</span>
              <select
                value={seriesType}
                onChange={(e) => setSeriesType(e.currentTarget.value as SonarrSeriesType)}
                className="rounded-lg border border-border bg-surface px-3 py-2 text-sm text-text outline-none transition-colors focus:border-accent"
              >
                {SERIES_TYPES.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex flex-col gap-1.5">
              <span className="text-sm font-medium text-text-muted">Root folder</span>
              <select
                value={rootFolderPath}
                onChange={(e) => setRootFolderPath(e.currentTarget.value)}
                className="rounded-lg border border-border bg-surface px-3 py-2 text-sm text-text outline-none transition-colors focus:border-accent"
              >
                {!rootFolders!.some((f) => f.path === rootFolderPath) && rootFolderPath && (
                  <option value={rootFolderPath}>{rootFolderPath}</option>
                )}
                {rootFolders!.map((f) => (
                  <option key={f.id} value={f.path}>
                    {f.path}
                  </option>
                ))}
              </select>
              <span className="text-xs text-text-faint">
                Series folder: {joinPath(rootFolderPath, initialPath.leaf || series.title)}
              </span>
            </label>

            <div className="flex items-center justify-between gap-3">
              <span className="text-sm font-medium text-text-muted">Season folder</span>
              <button
                onClick={() => setSeasonFolder((v) => !v)}
                aria-pressed={seasonFolder}
                className={`flex h-8 w-14 flex-shrink-0 items-center rounded-full border transition-colors ${
                  seasonFolder ? "border-accent/50 bg-accent/20" : "border-white/15 bg-white/[0.04]"
                }`}
              >
                <span
                  className={`h-6 w-6 rounded-full bg-white transition-transform ${
                    seasonFolder ? "translate-x-7" : "translate-x-1"
                  }`}
                />
              </button>
            </div>

            <div className="flex flex-col gap-1.5">
              <span className="text-sm font-medium text-text-muted">Tags</span>
              {selectedTags.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {selectedTags.map((tag) => (
                    <span
                      key={tag.id}
                      className="flex items-center gap-1 rounded-full bg-accent/15 px-2.5 py-1 text-xs font-medium text-accent"
                    >
                      {tag.label}
                      <button
                        onClick={() => removeTag(tag.id)}
                        aria-label={`Remove tag ${tag.label}`}
                        className="text-accent/70 hover:text-accent"
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
              )}
              <div className="relative">
                <input
                  value={tagInput}
                  onChange={(e) => setTagInput(e.currentTarget.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      const exact = tags?.find((t) => t.label.toLowerCase() === tagInput.trim().toLowerCase());
                      if (exact) addTag(exact);
                      else void handleCreateTag();
                    }
                  }}
                  placeholder="Add a tag…"
                  disabled={creatingTag}
                  className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-text outline-none transition-colors placeholder:text-text-faint focus:border-accent disabled:opacity-50"
                />
                {tagSuggestions.length > 0 && (
                  <div className="absolute left-0 right-0 top-full z-10 mt-1 overflow-hidden rounded-lg border border-border bg-surface-raised shadow-xl">
                    {tagSuggestions.map((tag) => (
                      <button
                        key={tag.id}
                        onClick={() => addTag(tag)}
                        className="block w-full px-3 py-2 text-left text-sm text-text hover:bg-white/5"
                      >
                        {tag.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {saveError && <p className="text-sm text-danger">{saveError}</p>}

            <div className="flex justify-end gap-2.5 pt-1">
              <Button variant="ghost" onClick={onClose} disabled={saving}>
                Cancel
              </Button>
              <Button variant="primary" onClick={handleSave} disabled={saving}>
                {saving ? "Saving…" : "Save"}
              </Button>
            </div>
          </div>
        )}
      </OverlayScrollbar>
    </Modal>
  );
}
