// Grid-sized poster URLs for Sonarr/Radarr's `images[].remoteUrl`.
//
// remoteUrl is the source CDN's full original (Radarr: TMDB `/t/p/original/`,
// ~2000×3000; Sonarr: TVDB's full-size artwork), which the library grids
// were loading for every card on a ~160px-wide poster. Both CDNs also serve
// smaller renditions at a predictable URL, so this rewrites to those.
// Anything that doesn't match a known pattern is returned unchanged, and
// callers pass the original as FadeImage's fallbackSrc so a thumbnail that
// turns out not to exist still falls back to the full image rather than
// leaving the card blank.

const TMDB_ORIGINAL = /^(https?:\/\/image\.tmdb\.org\/t\/p\/)original\//;
// TVDB v4 artwork: .../banners/v4/<kind>/<id>/posters/<hash>.jpg → <hash>_t.jpg
const TVDB_V4 = /^(https?:\/\/artworks\.thetvdb\.com\/banners\/v4\/.+)\.(jpe?g|png)$/i;
// Legacy TVDB artwork: .../banners/posters/<file> → .../banners/_cache/posters/<file>
const TVDB_LEGACY = /^(https?:\/\/artworks\.thetvdb\.com\/banners\/)(?!_cache\/|v4\/)/;

export function arrPosterThumbnailUrl(remoteUrl: string | undefined): string | undefined {
  if (!remoteUrl) return undefined;
  if (TMDB_ORIGINAL.test(remoteUrl)) return remoteUrl.replace(TMDB_ORIGINAL, "$1w342/");
  if (TVDB_V4.test(remoteUrl)) return remoteUrl.replace(TVDB_V4, "$1_t.$2");
  if (TVDB_LEGACY.test(remoteUrl)) return remoteUrl.replace(TVDB_LEGACY, "$1_cache/");
  return remoteUrl;
}
