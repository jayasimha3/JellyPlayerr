import { useNavigate } from "react-router-dom";
import { useSubtitleAppearanceSettings } from "../../lib/useSubtitleAppearanceSettings";
import SubtitleAppearanceControls from "./SubtitleAppearanceControls";
import Button from "../ui/Button";
import { SectionHeader } from "./shared";

export default function SubtitleAppearanceSection() {
  const navigate = useNavigate();
  const { appearance, loading, saveState, persistAppearance } = useSubtitleAppearanceSettings();

  if (loading) {
    return (
      <div className="flex flex-col gap-10">
        <SectionHeader title="Subtitle appearance" />
        <p className="text-text-muted">Loading…</p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-10">
      <SectionHeader title="Subtitle appearance" />

      <section className="flex flex-col gap-4">
        <p className="text-xs text-text-faint">
          Styled subtitle tracks (ASS/SSA — common on anime releases) carry their own font, size,
          color, and position baked into the file. These settings can override that styling instead
          of just the language.
        </p>

        <div className="flex items-center justify-between gap-4 rounded-xl border border-border bg-surface px-5 py-4">
          <p className="text-sm text-text-muted">
            See your changes live in the player, with plain and styled sample subtitles.
          </p>
          <Button variant="primary" className="shrink-0" onClick={() => navigate("/subtitle-preview")}>
            Preview in player
          </Button>
        </div>

        <div className="flex flex-col gap-5 rounded-xl border border-border bg-surface p-5">
          <SubtitleAppearanceControls appearance={appearance} onChange={persistAppearance} />

          <p className="text-xs text-text-faint" aria-live="polite">
            {saveState === "saving" && "Saving…"}
            {saveState === "saved" && "Saved. Takes effect next time you start playback."}
            {saveState === "error" && "Couldn't save settings."}
          </p>
        </div>
      </section>
    </div>
  );
}
