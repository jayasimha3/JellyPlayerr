// Matches a Jellyfin library item (series or movie) to its Sonarr/Radarr
// counterpart, so the item detail page can offer a "View in Sonarr/Radarr"
// link and search actions without the user having to go find it themselves.
//
// The match key is the provider id Jellyfin and Sonarr/Radarr both agree
// on: TheTVDB for series, TMDB for movies — the same ids Sonarr/Radarr
// themselves use to identify a title (sonarr.ts's SonarrSeries.tvdbId,
// radarr.ts's RadarrMovie.tmdbId) and that Jellyfin exposes per-item via
// ItemFields.ProviderIds (fetched automatically on a single-item getItem
// call — see library.ts's getItemDetail). No Seerr/TMDB-search round trip
// needed: this is a plain lookup against the already-imported Sonarr/Radarr
// library.
import { useEffect, useState } from "react";
import type { BaseItemDto } from "@jellyfin/sdk/lib/generated-client/models";
import { BaseItemKind } from "@jellyfin/sdk/lib/generated-client/models/base-item-kind";
import type { ArrConnection } from "./arrConfigStore";
import { useArrConnection } from "./useArrConnection";
import { findSeriesByTvdbId, getEpisodes, type SonarrEpisode, type SonarrSeries } from "./sonarr";
import { findMovieByTmdbId, type RadarrMovie } from "./radarr";

/** Jellyfin's ProviderIds keys are case-insensitive-ish in practice (different plugins have used different casings historically) — check both. */
export function providerId(item: BaseItemDto, key: "Tvdb" | "Tmdb"): number | undefined {
  const ids = item.ProviderIds;
  if (!ids) return undefined;
  const raw = ids[key] ?? ids[key.toLowerCase()] ?? ids[key.toUpperCase()];
  if (!raw) return undefined;
  const n = Number(raw);
  return Number.isFinite(n) ? n : undefined;
}

export interface SonarrMatch {
  connection: ArrConnection;
  series: SonarrSeries;
  episodes: SonarrEpisode[];
}

/**
 * Looks up the Sonarr series matching a Jellyfin Series/Season/Episode item
 * by TVDB id (read off the series itself — a season/episode's own
 * ProviderIds aren't reliably populated, but its parent series' almost
 * always is). Also fetches that series' episodes in the same pass, so
 * per-episode interactive search can match by season/episode number without
 * a second round trip per row.
 */
export function useSonarrMatch(
  seriesItem: BaseItemDto | null | undefined,
): { match: SonarrMatch | null; loading: boolean } {
  const { connection, loading: connectionLoading } = useArrConnection("sonarr");
  const [match, setMatch] = useState<SonarrMatch | null>(null);
  const [loading, setLoading] = useState(true);

  const tvdbId = seriesItem && seriesItem.Type === BaseItemKind.Series ? providerId(seriesItem, "Tvdb") : undefined;

  useEffect(() => {
    setMatch(null);
    if (connectionLoading) return;
    if (!connection || !tvdbId) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    findSeriesByTvdbId(connection.baseUrl, connection.apiKey, tvdbId)
      .then(async (series) => {
        if (cancelled) return;
        if (!series) {
          setMatch(null);
          return;
        }
        const episodes = await getEpisodes(connection.baseUrl, connection.apiKey, series.id);
        if (cancelled) return;
        setMatch({ connection, series, episodes });
      })
      .catch(() => {
        if (!cancelled) setMatch(null);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [connection, connectionLoading, tvdbId]);

  return { match, loading: connectionLoading || loading };
}

/** The Sonarr episode (if any) matching a Jellyfin episode item's season/episode numbers. */
export function findSonarrEpisode(match: SonarrMatch | null, episodeItem: BaseItemDto | null | undefined): SonarrEpisode | undefined {
  if (!match || !episodeItem) return undefined;
  const season = episodeItem.ParentIndexNumber;
  const num = episodeItem.IndexNumber;
  if (season == null || num == null) return undefined;
  return match.episodes.find((e) => e.seasonNumber === season && e.episodeNumber === num);
}

export interface RadarrMatch {
  connection: ArrConnection;
  movie: RadarrMovie;
}

/** Looks up the Radarr movie matching a Jellyfin Movie item by TMDB id. */
export function useRadarrMatch(movieItem: BaseItemDto | null | undefined): { match: RadarrMatch | null; loading: boolean } {
  const { connection, loading: connectionLoading } = useArrConnection("radarr");
  const [match, setMatch] = useState<RadarrMatch | null>(null);
  const [loading, setLoading] = useState(true);

  const tmdbId = movieItem && movieItem.Type === BaseItemKind.Movie ? providerId(movieItem, "Tmdb") : undefined;

  useEffect(() => {
    setMatch(null);
    if (connectionLoading) return;
    if (!connection || !tmdbId) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    findMovieByTmdbId(connection.baseUrl, connection.apiKey, tmdbId)
      .then((movie) => {
        if (cancelled) return;
        setMatch(movie ? { connection, movie } : null);
      })
      .catch(() => {
        if (!cancelled) setMatch(null);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [connection, connectionLoading, tmdbId]);

  return { match, loading: connectionLoading || loading };
}
