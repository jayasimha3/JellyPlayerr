// Jellyfin image URL building. Hand-rolled against the plain REST path
// (/Items/{id}/Images/{type}) rather than the SDK's image-urls helper —
// the path is small, stable, and documented, so a direct template avoids
// an extra layer of indirection for something this simple.
import type { Api } from "@jellyfin/sdk";
import type { BaseItemDto, BaseItemPerson } from "@jellyfin/sdk/lib/generated-client/models";
import { ImageType } from "@jellyfin/sdk/lib/generated-client/models/image-type";

export interface ImageOptions {
  type?: ImageType;
  /** Target rendered width in px; Jellyfin will downscale server-side. Omit to request the source's native size. */
  maxWidth?: number;
  quality?: number;
  tag?: string;
}

/** Builds an image URL for an item, or undefined if it has no image of that type. */
export function getImageUrl(
  api: Api,
  item: Pick<BaseItemDto, "Id" | "ImageTags" | "BackdropImageTags" | "SeriesId" | "SeriesPrimaryImageTag">,
  { type = ImageType.Primary, maxWidth, quality = 96, tag }: ImageOptions = {},
): string | undefined {
  let itemId = item.Id;
  let resolvedTag = tag ?? item.ImageTags?.[type];

  if (type === ImageType.Backdrop) {
    resolvedTag = tag ?? item.BackdropImageTags?.[0];
  }

  // Episodes often lack their own Primary image; fall back to the series' art.
  if (!resolvedTag && type === ImageType.Primary && item.SeriesPrimaryImageTag) {
    itemId = item.SeriesId ?? undefined;
    resolvedTag = item.SeriesPrimaryImageTag;
  }

  if (!itemId || !resolvedTag) return undefined;

  const params = new URLSearchParams({ tag: resolvedTag, quality: String(quality) });
  if (maxWidth) params.set("maxWidth", String(maxWidth));
  return `${api.basePath}/Items/${itemId}/Images/${type}?${params.toString()}`;
}

/**
 * maxWidth for full-width hero backdrops (Home's HeroBanner, the detail
 * page's DetailHero): the screen's physical pixel width, which is the
 * widest the hero can ever be drawn. Wide enough that object-cover never
 * has to upscale (and blur) it on a HiDPI display, but no wider — an
 * uncapped request pulls the source original (often 4K, ~33 MB once
 * decoded) even onto a 1080p screen. Jellyfin won't upscale past the
 * source's own resolution either way.
 */
export function heroImageWidth(): number {
  const dpr = window.devicePixelRatio || 1;
  return Math.round((window.screen.width || 1920) * dpr);
}

/**
 * Best-effort backdrop URL for hero/detail headers: the item's own backdrop,
 * then its series' backdrop (episodes usually don't have their own — only
 * the series does), then falls back to Primary art as a last resort.
 * No maxWidth by default — hero banners want the source's full resolution,
 * not a capped/re-encoded copy.
 */
export function getBackdropUrl(api: Api, item: BaseItemDto, maxWidth?: number): string | undefined {
  const ownBackdrop = getImageUrl(api, item, { type: ImageType.Backdrop, maxWidth });
  if (ownBackdrop) return ownBackdrop;

  const parentTag = item.ParentBackdropImageTags?.[0];
  if (parentTag && item.ParentBackdropItemId) {
    const params = new URLSearchParams({ tag: parentTag, quality: "96" });
    if (maxWidth) params.set("maxWidth", String(maxWidth));
    return `${api.basePath}/Items/${item.ParentBackdropItemId}/Images/${ImageType.Backdrop}?${params.toString()}`;
  }

  return getImageUrl(api, item, { type: ImageType.Primary, maxWidth });
}

/** Cast/crew photo URL for a BaseItemPerson (cast members are items in their own right), or undefined if none. */
export function getPersonImageUrl(api: Api, person: BaseItemPerson, maxWidth?: number): string | undefined {
  if (!person.Id || !person.PrimaryImageTag) return undefined;
  const params = new URLSearchParams({ tag: person.PrimaryImageTag, quality: "96" });
  if (maxWidth) params.set("maxWidth", String(maxWidth));
  return `${api.basePath}/Items/${person.Id}/Images/${ImageType.Primary}?${params.toString()}`;
}
