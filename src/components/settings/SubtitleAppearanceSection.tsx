import { useEffect, useRef, useState } from "react";
import {
  getSettings,
  saveSettings,
  DEFAULT_SETTINGS,
  FONT_FAMILY_OPTIONS,
  type AppSettings,
  type SubtitleAppearance,
  type AssOverrideMode,
} from "../../lib/settingsStore";
import { SectionHeader, InfoTooltip, selectClass } from "./shared";

/**
 * Fakes a text outline of the given size/color as a ring of 8 text-shadows
 * (N/S/E/W plus the 4 diagonals) — not CSS `-webkit-text-stroke`, which
 * clips glyphs oddly at the font sizes subtitles use.
 */
function textStrokeShadow(sizePx: number, color: string): string {
  const offsets = [
    [0, -sizePx],
    [0, sizePx],
    [-sizePx, 0],
    [sizePx, 0],
    [-sizePx, -sizePx],
    [sizePx, -sizePx],
    [-sizePx, sizePx],
    [sizePx, sizePx],
  ];
  return offsets.map(([dx, dy]) => `${dx}px ${dy}px 0 ${color}`).join(", ");
}

/** Common video frame shapes, so the preview can match the user's actual content instead of an arbitrary box. */
const PREVIEW_ASPECT_RATIOS: Array<{ label: string; ratio: number }> = [
  { label: "16:9 (most TV/web video)", ratio: 16 / 9 },
  { label: "21:9 (ultrawide/cinematic)", ratio: 21 / 9 },
  { label: "4:3 (older TV)", ratio: 4 / 3 },
  { label: "1:1 (square)", ratio: 1 },
];

/**
 * Mock "video frame" with a live-rendered sample subtitle line, styled from
 * the same SubtitleAppearance the form below edits — so changes are visible
 * immediately instead of only after the next time playback starts. The
 * frame's own shape is adjustable (see PREVIEW_ASPECT_RATIOS) since mpv's
 * window — and therefore the subtitle's apparent size/position — looks
 * different at 16:9 vs. ultrawide vs. 4:3 content.
 *
 * Mirrors mpv's own geometry, not just the colors: mpv's sub-font-size is
 * in pixels against a reference OSD height of 720 (its default
 * sub-osd-height), and sub-pos is "distance from the top, as a % of frame
 * height" (0 = top, 100 = baseline sits at the very bottom). Scaling
 * font-size and bottom-offset by this frame's actual rendered pixel height
 * (tracked via ResizeObserver, since CSS aspect-ratio derives that height
 * from the available width rather than a fixed number) against that same
 * 720 reference keeps the preview's proportions matching what mpv will
 * actually draw during playback, not just a rough approximation.
 */
function SubtitlePreview({ appearance }: { appearance: SubtitleAppearance }) {
  const MPV_REFERENCE_HEIGHT = 720;
  const [aspectRatio, setAspectRatio] = useState(PREVIEW_ASPECT_RATIOS[0].ratio);
  const frameRef = useRef<HTMLDivElement>(null);
  const [frameHeight, setFrameHeight] = useState(220);

  useEffect(() => {
    const frame = frameRef.current;
    if (!frame) return;
    const observer = new ResizeObserver(([entry]) => setFrameHeight(entry.contentRect.height));
    observer.observe(frame);
    return () => observer.disconnect();
  }, []);

  const pxScale = frameHeight / MPV_REFERENCE_HEIGHT;
  const fontSizePx = appearance.font_size * appearance.scale * pxScale;
  // sub-pos is "% down from the top of the frame"; 100 sits at the very
  // bottom edge, so convert to a CSS bottom-offset for a bottom-anchored box.
  const bottomPercent = Math.max(0, 100 - appearance.vertical_position);

  const ass = appearance.ass_override;
  const showsOwnAssStyling = ass === "no" || ass === "scale";

  // Matches mpv's own sub-border-color behavior (per its manual): the
  // outline is ignored whenever the background box isn't fully
  // transparent, since a solid box behind the text makes an outline
  // redundant.
  const backgroundIsTransparent = appearance.background_color.slice(1, 3).toUpperCase() === "00";
  const borderSizePx = appearance.border_size * pxScale;
  const textOutline =
    backgroundIsTransparent && borderSizePx > 0
      ? textStrokeShadow(borderSizePx, appearance.border_color)
      : "0 1px 3px rgba(0,0,0,0.6)";

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm font-medium text-text-muted">Live preview</p>
        <select
          aria-label="Preview frame aspect ratio"
          value={aspectRatio}
          onChange={(e) => setAspectRatio(Number(e.currentTarget.value))}
          className={`${selectClass} py-1 text-sm`}
        >
          {PREVIEW_ASPECT_RATIOS.map(({ label, ratio }) => (
            <option key={label} value={ratio}>
              {label}
            </option>
          ))}
        </select>
      </div>
      <div
        ref={frameRef}
        className="relative mx-auto w-full overflow-hidden rounded-xl border border-border bg-black"
        style={{ aspectRatio, maxHeight: "60vh" }}
      >
        {/* Faint gradient stands in for a paused video frame. */}
        <div className="absolute inset-0 bg-gradient-to-br from-neutral-800/80 via-neutral-900 to-black" />

        <div
          className="absolute inset-x-0 flex justify-center px-6 text-center"
          style={{ bottom: `${bottomPercent}%`, transform: "translateY(50%)" }}
        >
          <span
            style={{
              fontFamily: appearance.font_family ?? "inherit",
              fontSize: `${fontSizePx}px`,
              fontWeight: appearance.bold ? 700 : 400,
              color: appearance.text_color,
              backgroundColor: appearance.background_color,
              padding: "0.1em 0.35em",
              borderRadius: "0.15em",
              lineHeight: 1.25,
              textShadow: textOutline,
              whiteSpace: "pre-line",
            }}
          >
            {showsOwnAssStyling
              ? "Styled (ASS) subtitles keep their own look —\nthis previews plain-text tracks only."
              : "Like this, the dog ran across the yard."}
          </span>
        </div>
      </div>
      {showsOwnAssStyling && (
        <p className="text-xs text-text-faint">
          With “{ass}” selected, styled (ASS/SSA) tracks won't actually look like this — only plain-text formats
          (SRT, etc.) do. Choose an override mode above (yes/force/strip) to preview styled tracks too.
        </p>
      )}
    </div>
  );
}

export default function SubtitleAppearanceSection() {
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [loading, setLoading] = useState(true);
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "error">("idle");

  useEffect(() => {
    getSettings()
      .then(setSettings)
      .catch(() => setSettings(DEFAULT_SETTINGS))
      .finally(() => setLoading(false));
  }, []);

  async function persist(next: AppSettings) {
    setSettings(next);
    setSaveState("saving");
    try {
      await saveSettings(next);
      setSaveState("saved");
      setTimeout(() => setSaveState((s) => (s === "saved" ? "idle" : s)), 1500);
    } catch {
      setSaveState("error");
    }
  }

  function persistAppearance(patch: Partial<SubtitleAppearance>) {
    persist({ ...settings, subtitle_appearance: { ...settings.subtitle_appearance, ...patch } });
  }

  if (loading) {
    return (
      <div className="flex flex-col gap-10">
        <SectionHeader title="Subtitle appearance" />
        <p className="text-text-muted">Loading…</p>
      </div>
    );
  }

  const appearance = settings.subtitle_appearance;
  // background_color is stored/sent to mpv as "#AARRGGBB"; <input type="color">
  // only handles "#RRGGBB", so alpha is edited as a separate 0-100 slider.
  const backgroundHex = `#${appearance.background_color.slice(-6)}`;
  const backgroundAlphaPercent = Math.round(
    (parseInt(appearance.background_color.slice(1, 3) || "00", 16) / 255) * 100,
  );

  function setBackgroundHex(hex: string) {
    const alphaHex = appearance.background_color.slice(1, 3) || "00";
    persistAppearance({ background_color: `#${alphaHex}${hex.replace("#", "")}` });
  }

  function setBackgroundAlphaPercent(percent: number) {
    const alphaHex = Math.round((percent / 100) * 255)
      .toString(16)
      .padStart(2, "0")
      .toUpperCase();
    persistAppearance({ background_color: `#${alphaHex}${appearance.background_color.slice(-6)}` });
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

        <SubtitlePreview appearance={appearance} />

        <div className="flex flex-col gap-5 rounded-xl border border-border bg-surface p-5">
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
              onChange={(e) => persistAppearance({ ass_override: e.currentTarget.value as AssOverrideMode })}
              className={selectClass}
            >
              <option value="no">no (default) — respect the subtitle's own styling</option>
              <option value="scale">scale — respect styling, apply my font size/scale</option>
              <option value="yes">yes — override font/size/color, keep positioning</option>
              <option value="force">force — override everything, including position</option>
              <option value="strip">strip — discard ASS styling, render as plain text</option>
            </select>
          </div>

          <div className="grid grid-cols-2 gap-5 border-t border-border pt-5">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="sub-font" className="text-sm font-medium text-text-muted">
                Font
              </label>
              <input
                id="sub-font"
                list="sub-font-options"
                value={appearance.font_family ?? ""}
                onChange={(e) => persistAppearance({ font_family: e.currentTarget.value || null })}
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
                onChange={(e) => persistAppearance({ font_size: Number(e.currentTarget.value) })}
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
                onChange={(e) => persistAppearance({ scale: Number(e.currentTarget.value) })}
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
                onChange={(e) => persistAppearance({ vertical_position: Number(e.currentTarget.value) })}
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
                onChange={(e) => persistAppearance({ text_color: e.currentTarget.value })}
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
                onChange={(e) => persistAppearance({ border_color: e.currentTarget.value })}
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
                onChange={(e) => persistAppearance({ border_size: Number(e.currentTarget.value) })}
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
                onChange={(e) => persistAppearance({ bold: e.currentTarget.checked })}
              />
              Bold
            </label>

            <label className="flex items-center gap-2 text-sm text-text">
              <input
                type="checkbox"
                checked={appearance.ass_scale_border_and_shadow}
                onChange={(e) => persistAppearance({ ass_scale_border_and_shadow: e.currentTarget.checked })}
              />
              Scale styled (ASS/SSA) subtitles' own outline/shadow along with Scale above
            </label>
            <p className="-mt-1 text-xs text-text-faint">
              Only matters when styled subtitle handling above is set to respect the subtitle's own styling —
              the override modes replace the outline with "Outline size" instead.
            </p>
          </div>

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
