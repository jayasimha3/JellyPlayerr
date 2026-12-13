import { Link, useLocation, useNavigate } from "react-router-dom";
import type { Api } from "@jellyfin/sdk";
import type { BaseItemDto } from "@jellyfin/sdk/lib/generated-client/models";
import { BaseItemKind } from "@jellyfin/sdk/lib/generated-client/models/base-item-kind";
import { getBackdropUrl, heroImageWidth } from "../lib/images";
import { formatRuntime } from "../lib/format";
import FadeImage from "./ui/FadeImage";

interface HeroBannerProps {
  api: Api;
  /** Continue Watching, Next Up, and Recently Added shelves, in priority order for the hero pick. */
  resume: BaseItemDto[];
  nextUp: BaseItemDto[];
  latest: BaseItemDto[];
  /** Backdrop image height in rem (the home_hero_backdrop_height setting). */
  backdropHeightRem: number;
}

interface HeroPick {
  item: BaseItemDto;
  eyebrow: string;
  resumable: boolean;
}

/**
 * Picks what the hero shows, in priority order, so it is never blank:
 * 1. A Continue Watching item (the user is partway through something).
 * 2. Otherwise the first Next Up item (queued but unwatched).
 * 3. Otherwise the most recent library addition.
 * Returns undefined only when the library is genuinely empty.
 */
function pickHero(resume: BaseItemDto[], nextUp: BaseItemDto[], latest: BaseItemDto[]): HeroPick | undefined {
  if (resume[0]) return { item: resume[0], eyebrow: "Continue Watching", resumable: true };
  if (nextUp[0]) return { item: nextUp[0], eyebrow: "Next Up", resumable: false };
  if (latest[0]) return { item: latest[0], eyebrow: "Recently Added", resumable: false };
  return undefined;
}

function episodeTag(item: BaseItemDto): string | undefined {
  const season = item.ParentIndexNumber;
  const episode = item.IndexNumber;
  if (season == null || episode == null) return undefined;
  return `S${season} · E${episode}`;
}

/**
 * The backdrop URL the hero will render for these shelves, or undefined if
 * it has none — exported so HomeScreen's PageReveal can preload the exact
 * same URL (and so hit the cache when the banner's <img> asks for it).
 */
export function getHeroBackdropUrl(
  api: Api,
  resume: BaseItemDto[],
  nextUp: BaseItemDto[],
  latest: BaseItemDto[],
): string | undefined {
  const pick = pickHero(resume, nextUp, latest);
  if (!pick) return undefined;
  return getBackdropUrl(api, pick.item, heroImageWidth());
}

/** Large editorial hero for the Home screen: backdrop image, title, and a Resume/Play call to action. */
export default function HeroBanner({ api, resume, nextUp, latest, backdropHeightRem }: HeroBannerProps) {
  const navigate = useNavigate();
  const location = useLocation();
  const pick = pickHero(resume, nextUp, latest);

  if (!pick) {
    return (
      <div className="mx-8 mt-6 flex h-72 flex-col items-center justify-center gap-2 rounded-2xl border border-border bg-surface text-center">
        <p className="font-serif text-xl text-text">Your library is empty</p>
        <p className="text-sm text-text-muted">Add media on your Jellyfin server to see it here.</p>
      </div>
    );
  }

  const { item, eyebrow, resumable } = pick;
  const backdropUrl = getHeroBackdropUrl(api, resume, nextUp, latest);
  const title = item.Type === BaseItemKind.Episode ? item.SeriesName ?? item.Name : item.Name;
  // Episodes link through to their parent show's detail page, not their
  // own — mirrors the breadcrumb on ItemDetailScreen.
  const detailId = item.Type === BaseItemKind.Episode ? item.SeriesId ?? item.Id : item.Id;
  const tag = item.Type === BaseItemKind.Episode ? episodeTag(item) : undefined;
  // The big title is the show for episodes, so surface the episode's own
  // name underneath — skipped when it's missing or just repeats the show.
  const episodeTitle =
    item.Type === BaseItemKind.Episode && item.Name && item.Name !== title ? item.Name : undefined;
  const progress = item.UserData?.PlayedPercentage;
  const overview = item.Overview;

  const runtimeTicks = item.RunTimeTicks;
  const positionTicks = item.UserData?.PlaybackPositionTicks;
  const totalRuntime = formatRuntime(runtimeTicks);
  const remainingLabel =
    resumable && runtimeTicks ? formatRuntime(runtimeTicks - (positionTicks ?? 0)) : undefined;

  return (
    // overflow-clip, not -hidden, and the hero-backdrop/hero-content
    // classes: the same scroll-driven drift/dim/fade as the detail pages'
    // heroes (see App.css). The animated backdrop is its own GPU layer, and
    // the rounded corner clip anti-aliases it slightly differently from
    // plain-painted siblings, which left a light arc of undimmed image in
    // the top-left corner, where the left-edge gradient is darkest. Two
    // mitigations: rounded-t-[11px] (AppShell card's inner radius, rounded-xl
    // minus its 1px border) gives the hero its own matching clip, and the
    // left-edge gradient lives inside .hero-backdrop so it's clipped with
    // the image. The scroll dim looks the same either way (fading image +
    // gradient together over bg composites identically), and a horizontal
    // gradient is unaffected by the backdrop's vertical drift.
    <div className="relative h-[32rem]">
      {/* Can be taller than the hero itself (user setting, 32rem = flush
          with it): the art then runs on behind the content below and fades
          out there (see DetailHero). HomeScreen marks that content
          `relative` so it paints above this layer. */}
      <div
        className="absolute inset-x-0 top-0 overflow-clip rounded-t-[11px]"
        style={{ height: `${backdropHeightRem}rem` }}
      >
        <div className="hero-backdrop absolute inset-0">
          {backdropUrl ? (
            // object-top keeps the crop anchored to the top of the source image
            // (where the subject usually is) rather than center — this hero box
            // is much shorter than a 16:9 backdrop's natural height at this
            // width, so object-cover must discard a lot of vertical content,
            // and centering that crop was cutting into the top of the artwork.
            <FadeImage src={backdropUrl} alt="" className="absolute inset-0 h-full w-full object-cover object-top" />
          ) : (
            <div className="absolute inset-0 bg-surface-raised" />
          )}
          <div className="absolute inset-0 bg-gradient-to-r from-bg/95 via-bg/35 to-transparent" />
        </div>
        <div className="absolute inset-0 bg-gradient-to-t from-bg via-bg/35 to-bg/15" />
      </div>

      <div className="hero-content absolute bottom-11 left-14 flex max-w-xl flex-col gap-3.5">
        <div className="flex items-center gap-2.5 text-xs font-semibold uppercase tracking-[0.16em] text-accent">
          <span>{eyebrow}</span>
          {tag && (
            <>
              <span className="text-text-faint">·</span>
              <span className="font-medium text-text-muted">{tag}</span>
            </>
          )}
          {totalRuntime && (
            <>
              <span className="text-text-faint">·</span>
              <span className="font-medium text-text-muted">{totalRuntime}</span>
            </>
          )}
        </div>
        {detailId ? (
          <Link
            to={`/item/${detailId}`}
            className="font-serif text-[2.75rem] font-semibold leading-[1.05] tracking-tight text-text no-underline hover:underline"
          >
            {title}
          </Link>
        ) : (
          <h1 className="font-serif text-[2.75rem] font-semibold leading-[1.05] tracking-tight text-text">
            {title}
          </h1>
        )}
        {episodeTitle && (
          <Link
            to={`/item/${item.Id}`}
            className="-mt-2 font-serif text-xl font-medium leading-snug text-text/85 no-underline line-clamp-1 hover:underline"
          >
            {episodeTitle}
          </Link>
        )}
        {overview && (
          <p className="max-w-lg text-[15px] leading-relaxed text-text-muted/90 line-clamp-2">{overview}</p>
        )}
        <div className="mt-1.5 flex items-center gap-3.5">
          <button
            onClick={() =>
              // Sends the player back to Home (where this hero lives)
              // rather than always landing on the item's own detail page.
              navigate(`/play/${item.Id}?returnTo=${encodeURIComponent(location.pathname + location.search)}`)
            }
            // Hover swaps the cream fill for the accent, matching the
            // progress bar beside it; nothing moves until press.
            className="flex items-center gap-2.5 rounded-full bg-text px-6 py-3 text-sm font-semibold text-bg transition duration-200 hover:bg-accent active:scale-[.97] active:bg-accent-hover motion-reduce:transition-none"
          >
            <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor">
              <path d="M3 2.5v11l10-5.5-10-5.5z" />
            </svg>
            {resumable ? "Resume" : "Play"}
          </button>
          {resumable && typeof progress === "number" && (
            <>
              <div className="h-[3px] w-40 overflow-hidden rounded-full bg-white/15">
                <div className="h-full bg-accent" style={{ width: `${progress}%` }} />
              </div>
              {remainingLabel && <span className="text-xs text-text-muted">{remainingLabel} left</span>}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
