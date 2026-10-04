// Jellyfin image URL building. Hand-rolled against the plain REST path
// (/Items/{id}/Images/{type}) rather than the SDK's image-urls helper —
// the path is small, stable, and documented, so a direct template avoids
// an extra layer of indirection for something this simple.
import type { Api } from "@jellyfin/sdk";
import type { BaseItemDto } from "@jellyfin/sdk/lib/generated-client/models";
import { ImageType } from "@jellyfin/sdk/lib/generated-client/models/image-type";

export interface ImageOptions {
  type?: ImageType;
  /** Target rendered width in px; Jellyfin will downscale server-side. */
  maxWidth?: number;
  quality?: number;
  tag?: string;
}

/** Builds an image URL for an item, or undefined if it has no image of that type. */
export function getImageUrl(
  api: Api,
  item: Pick<BaseItemDto, "Id" | "ImageTags" | "BackdropImageTags" | "SeriesId" | "SeriesPrimaryImageTag">,
  { type = ImageType.Primary, maxWidth = 400, quality = 90, tag }: ImageOptions = {},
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

  const params = new URLSearchParams({
    tag: resolvedTag,
    quality: String(quality),
    maxWidth: String(maxWidth),
  });
  return `${api.basePath}/Items/${itemId}/Images/${type}?${params.toString()}`;
}

/** Best-effort backdrop URL for hero/detail headers, falling back to Primary. */
export function getBackdropUrl(api: Api, item: BaseItemDto, maxWidth = 1280): string | undefined {
  return (
    getImageUrl(api, item, { type: ImageType.Backdrop, maxWidth }) ??
    getImageUrl(api, item, { type: ImageType.Primary, maxWidth })
  );
}
