import { FONT_FAMILY_OPTIONS, type SubtitleAppearance, type AssOverrideMode } from "../../lib/settingsStore";
import { InfoTooltip, selectClass } from "./shared";

/**
 * The subtitle appearance form fields themselves, minus loading/saving —
 * shared by the Settings section and the in-player SubtitlePreviewScreen,
 * which each own their own persistence (see useSubtitleAppearanceSettings).
 * `compact` stacks the fields in one column for a narrow side panel.
 */
export default function SubtitleAppearanceControls({
  appearance,
  onChange,
  compact = false,
}: {
  appearance: SubtitleAppearance;
  onChange: (patch: Partial<SubtitleAppearance>) => void;
  compact?: boolean;
}) {
  // background_color is stored/sent to mpv as "#AARRGGBB"; <input type="color">
  // only handles "#RRGGBB", so alpha is edited as a separate 0-100 slider.
  const backgroundHex = `#${appearance.background_color.slice(-6)}`;
  const backgroundAlphaPercent = Math.round(
    (parseInt(appearance.background_color.slice(1, 3) || "00", 16) / 255) * 100,
  );

  function setBackgroundHex(hex: string) {
    const alphaHex = appearance.background_color.slice(1, 3) || "00";
    onChange({ background_color: `#${alphaHex}${hex.replace("#", "")}` });
  }

  function setBackgroundAlphaPercent(percent: number) {
    const alphaHex = Math.round((percent / 100) * 255)
      .toString(16)
      .padStart(2, "0")
      .toUpperCase();
    onChange({ background_color: `#${alphaHex}${appearance.background_color.slice(-6)}` });
  }

  return (
    <>
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center gap-1.5">
          <label htmlFor="ass-override" className="text-sm font-medium text-text-muted">
            Styled (ASS/SSA) subtitle handling
          </label>
          <InfoTooltip label="What these options mean">
            <dl className="flex flex-col gap-2">
              <div>
                <dt className="font-semibold text-text">no (default)</dt>
                <dd>Respect the subtitle's own styling exactly as authored.</dd>
              </div>
              <div>
                <dt className="font-semibold text-text">scale</dt>
                <dd>Respect styling, but apply the font size/scale set below.</dd>
              </div>
              <div>
                <dt className="font-semibold text-text">yes</dt>
                <dd>Override font, size, and color below — but keep the subtitle's own on-screen positioning.</dd>
              </div>
              <div>
                <dt className="font-semibold text-text">force</dt>
                <dd>
                  Override everything below, including position. Most aggressive while still using the ASS
                  renderer — the track's own positioning tags are still active underneath, so this can
                  occasionally push a subtitle off-screen instead of just restyling it.
                </dd>
              </div>
              <div>
                <dt className="font-semibold text-text">strip</dt>
                <dd>
                  Discard the subtitle's ASS tags and styling entirely and render it as plain text. The most
                  reliable way to force styling onto a broken or unreadable track, since there's no ASS
                  positioning left to conflict with it.
                </dd>
              </div>
            </dl>
          </InfoTooltip>
        </div>
        <select
          id="ass-override"
          value={appearance.ass_override}
          onChange={(e) => onChange({ ass_override: e.currentTarget.value as AssOverrideMode })}
          className={selectClass}
        >
          <option value="no">no (default) — respect the subtitle's own styling</option>
          <option value="scale">scale — respect styling, apply my font size/scale</option>
          <option value="yes">yes — override font/size/color, keep positioning</option>
          <option value="force">force — override everything, including position</option>
          <option value="strip">strip — discard ASS styling, render as plain text</option>
        </select>
      </div>

      <div className={`grid ${compact ? "grid-cols-1" : "grid-cols-2"} gap-5 border-t border-border pt-5`}>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="sub-font" className="text-sm font-medium text-text-muted">
            Font
          </label>
          <input
            id="sub-font"
            list="sub-font-options"
            value={appearance.font_family ?? ""}
            onChange={(e) => onChange({ font_family: e.currentTarget.value || null })}
            placeholder="mpv default"
            className={selectClass}
          />
          <datalist id="sub-font-options">
            {FONT_FAMILY_OPTIONS.map((font) => (
              <option key={font} value={font} />
            ))}
          </datalist>
        </div>

        <div className="flex flex-col gap-1.5">
          <label htmlFor="sub-size" className="text-sm font-medium text-text-muted">
            Font size ({appearance.font_size}px)
          </label>
          <input
            id="sub-size"
            type="range"
            min={20}
            max={100}
            value={appearance.font_size}
            onChange={(e) => onChange({ font_size: Number(e.currentTarget.value) })}
            className="mt-2 accent-accent"
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <label htmlFor="sub-scale" className="text-sm font-medium text-text-muted">
            Scale ({appearance.scale.toFixed(1)}×)
          </label>
          <input
            id="sub-scale"
            type="range"
            min={0.5}
            max={2}
            step={0.1}
            value={appearance.scale}
            onChange={(e) => onChange({ scale: Number(e.currentTarget.value) })}
            className="mt-2 accent-accent"
          />
          <p className="text-xs text-text-faint">Also applies to styled subtitles mpv would otherwise leave alone.</p>
        </div>

        <div className="flex flex-col gap-1.5">
          <label htmlFor="sub-position" className="text-sm font-medium text-text-muted">
            Vertical position ({appearance.vertical_position}%)
          </label>
          <input
            id="sub-position"
            type="range"
            min={0}
            max={100}
            value={appearance.vertical_position}
            onChange={(e) => onChange({ vertical_position: Number(e.currentTarget.value) })}
            className="mt-2 accent-accent"
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <label htmlFor="sub-color" className="text-sm font-medium text-text-muted">
            Text color
          </label>
          <input
            id="sub-color"
            type="color"
            value={appearance.text_color}
            onChange={(e) => onChange({ text_color: e.currentTarget.value })}
            className="h-9 w-full rounded-lg border border-border bg-surface"
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <label htmlFor="sub-bg-color" className="text-sm font-medium text-text-muted">
            Background box ({backgroundAlphaPercent}% opacity)
          </label>
          <div className="flex gap-2">
            <input
              id="sub-bg-color"
              type="color"
              value={backgroundHex}
              onChange={(e) => setBackgroundHex(e.currentTarget.value)}
              className="h-9 w-16 rounded-lg border border-border bg-surface"
            />
            <input
              type="range"
              min={0}
              max={100}
              value={backgroundAlphaPercent}
              onChange={(e) => setBackgroundAlphaPercent(Number(e.currentTarget.value))}
              className="flex-1 accent-accent"
            />
          </div>
        </div>

        <div className="flex flex-col gap-1.5">
          <label htmlFor="sub-border-color" className="text-sm font-medium text-text-muted">
            Outline color
          </label>
          <input
            id="sub-border-color"
            type="color"
            value={appearance.border_color}
            onChange={(e) => onChange({ border_color: e.currentTarget.value })}
            className="h-9 w-full rounded-lg border border-border bg-surface"
          />
          <p className="text-xs text-text-faint">Ignored while the background box above has any opacity.</p>
        </div>

        <div className="flex flex-col gap-1.5">
          <label htmlFor="sub-border-size" className="text-sm font-medium text-text-muted">
            Outline size ({appearance.border_size}px)
          </label>
          <input
            id="sub-border-size"
            type="range"
            min={0}
            max={10}
            step={0.5}
            value={appearance.border_size}
            onChange={(e) => onChange({ border_size: Number(e.currentTarget.value) })}
            className="mt-2 accent-accent"
          />
          <p className="text-xs text-text-faint">0 removes the outline entirely.</p>
        </div>
      </div>

      <div className="flex flex-col gap-3 border-t border-border pt-4">
        <label className="flex items-center gap-2 text-sm text-text">
          <input
            type="checkbox"
            checked={appearance.bold}
            onChange={(e) => onChange({ bold: e.currentTarget.checked })}
          />
          Bold
        </label>

        <label className="flex items-center gap-2 text-sm text-text">
          <input
            type="checkbox"
            checked={appearance.ass_scale_border_and_shadow}
            onChange={(e) => onChange({ ass_scale_border_and_shadow: e.currentTarget.checked })}
          />
          Scale styled (ASS/SSA) subtitles' own outline/shadow along with Scale above
        </label>
        <p className="-mt-1 text-xs text-text-faint">
          Only matters when styled subtitle handling above is set to respect the subtitle's own styling —
          the override modes replace the outline with "Outline size" instead.
        </p>
      </div>
    </>
  );
}
