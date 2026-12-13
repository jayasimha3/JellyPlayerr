import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { getMedia, type AniListMedia } from "../../lib/anilist";
import FadeImage from "../ui/FadeImage";
import { Poster, labelClass } from "./shared";

export interface DetailSeed {
  title: string;
  cover: string | null;
  color: string | null;
  banner: string | null;
}

/** Full series info, fetched once per series and cached; null while loading or if it fails (the seed covers the header). */
function useMedia(mediaId: number): AniListMedia | null {
  const [media, setMedia] = useState<AniListMedia | null>(null);
  useEffect(() => {
    let cancelled = false;
    setMedia(null);
    getMedia(mediaId)
      .then((m) => !cancelled && setMedia(m))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [mediaId]);
  return media;
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <span className={labelClass}>{label}</span>
      <span className="truncate text-[13px] text-text">{value}</span>
    </div>
  );
}

function Synopsis({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  const long = text.length > 280;
  return (
    <div className="flex flex-col items-start gap-1">
      <p className={`whitespace-pre-line text-[13px] leading-relaxed text-text-muted ${long && !open ? "line-clamp-4" : ""}`}>{text}</p>
      {long && (
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          className="cursor-pointer text-xs text-text-faint transition-colors hover:text-accent"
        >
          {open ? "Less" : "More"}
        </button>
      )}
    </div>
  );
}

/**
 * A series' details page: banner, poster, title, the few facts worth glancing
 * at (format, year, episodes, score, studio, genres) and a synopsis. `subline`
 * sits under the title and `children` below the info — callers put their list
 * controls there.
 */
export default function SeriesDetail({
  mediaId,
  seed,
  subline,
  children,
}: {
  mediaId: number;
  seed: DetailSeed;
  subline?: ReactNode;
  children?: ReactNode;
}) {
  const media = useMedia(mediaId);
  const banner = media?.banner ?? seed.banner;
  const color = media?.color ?? seed.color;

  const season = media?.season && media.year ? `${media.season} ${media.year}` : media?.year ? String(media.year) : null;
  const length = media
    ? [media.episodes !== null ? `${media.episodes} ep${media.episodes === 1 ? "" : "s"}` : null, media.duration ? `${media.duration} min` : null]
        .filter(Boolean)
        .join(" · ")
    : "";
  const facts: Array<[string, string]> = media
    ? ([
        ["Format", media.format],
        ["Status", media.airing],
        ["Season", season],
        ["Length", length || null],
        ["Score", media.averageScore ? `${(media.averageScore / 10).toFixed(1)} / 10` : null],
        ["Studio", media.studio],
      ].filter(([, v]) => v) as Array<[string, string]>)
    : [];

  return (
    <div className="flex flex-col">
      <div className="relative h-28 overflow-hidden bg-surface-raised">
        {banner ? (
          <FadeImage src={banner} alt="" draggable={false} className="h-full w-full object-cover" />
        ) : (
          <div className="absolute inset-0 opacity-35" style={{ backgroundColor: color ?? undefined }} />
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-surface to-transparent" />
      </div>
      {/* relative z-10 so the banner's fade overlay (positioned) doesn't paint over the poster. */}
      <div className="relative z-10 -mt-12 flex items-end gap-4 px-5">
        <Poster src={media?.cover ?? seed.cover} color={color} className="h-[7.5rem] w-[5.25rem] shadow-lg shadow-black/40" />
        <div className="flex min-w-0 flex-col gap-1.5 pb-1">
          <h3 className="font-serif text-xl font-medium leading-tight tracking-tight text-text">{seed.title}</h3>
          {subline}
        </div>
      </div>
      <div className="flex flex-col gap-5 px-5 pb-6 pt-5">
        {facts.length > 0 && <div className="grid grid-cols-3 gap-x-4 gap-y-3">{facts.map(([l, v]) => <Fact key={l} label={l} value={v} />)}</div>}
        {media && media.genres.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {media.genres.slice(0, 6).map((g) => (
              <span key={g} className="rounded-full border border-border px-2.5 py-0.5 text-[11px] text-text-muted">
                {g}
              </span>
            ))}
          </div>
        )}
        {media?.description && <Synopsis text={media.description} />}
        {children}
      </div>
    </div>
  );
}
