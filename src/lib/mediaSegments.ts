// Jellyfin's built-in Media Segments feature (server 10.9+) — the modern,
// server-side successor to the third-party "Intro Skipper" plugin. Detection
// (audio fingerprinting across episodes, or chapter-name heuristics) happens
// entirely server-side via a provider; this client only ever asks
// GET /MediaSegments/{itemId} for the result and renders a skip button.
//
// If the server has no provider installed (or predates this endpoint), the
// call either 404s or returns an empty Items list — both are treated as
// "no segments", so the feature silently does nothing rather than erroring.
import type { Api } from "@jellyfin/sdk";
import { getMediaSegmentApi } from "@jellyfin/sdk/lib/utils/api/media-segment-api";
import type { MediaSegmentDto } from "@jellyfin/sdk/lib/generated-client/models/media-segment-dto";
import { MediaSegmentType } from "@jellyfin/sdk/lib/generated-client/models/media-segment-type";
import { ticksToSeconds } from "./playback";

export type { MediaSegmentDto };
export { MediaSegmentType };

/**
 * Fetches Intro/Outro segments for an item. Swallows any failure (older
 * server, no provider, network hiccup) and returns an empty array — same
 * resilience pattern as getUserConfiguration in jellyfinUserPrefs.ts.
 */
export async function getIntroOutroSegments(api: Api, itemId: string): Promise<MediaSegmentDto[]> {
  try {
    const res = await getMediaSegmentApi(api).getItemSegments({
      itemId,
      includeSegmentTypes: [MediaSegmentType.Intro, MediaSegmentType.Outro],
    });
    const items = dedupeIntroSegments(res.data.Items ?? []);
    console.log(
      `[mediaSegments] GET /MediaSegments/${itemId} -> ${items.length} segment(s)`,
      items.map((s) => ({
        type: s.Type,
        startSeconds: ticksToSeconds(s.StartTicks ?? 0),
        endSeconds: ticksToSeconds(s.EndTicks ?? 0),
      })),
    );
    return items;
  } catch (err) {
    // Most commonly a 404 — older server, or no segment provider plugin
    // installed, both of which are expected/benign. Logged (not just
    // swallowed) since it's otherwise indistinguishable from "server has
    // the feature but genuinely found nothing for this item".
    console.log(`[mediaSegments] GET /MediaSegments/${itemId} failed — treating as no segments`, err);
    return [];
  }
}

/**
 * The Chapter Segments Provider (the common no-fingerprinting-plugin case)
 * derives segments from chapter markers and has no "Recap"/cold-open concept
 * of its own — it just tags every chapter up to the real theme song as
 * "Intro". That shows up here as two or more back-to-back Intro segments,
 * e.g. [0s-39s cold open] [39s-129s actual intro]. Jellyfin's own clients
 * (jellyfin-web) special-case this by only ever skipping the *last* Intro
 * segment, which is the one immediately bordering the actual episode
 * content — so we collapse to that and drop the earlier cold-open chunk(s).
 */
function dedupeIntroSegments(items: MediaSegmentDto[]): MediaSegmentDto[] {
  const introIndices = items
    .map((item, index) => ({ item, index }))
    .filter(({ item }) => item.Type === MediaSegmentType.Intro);
  if (introIndices.length <= 1) return items;

  const lastIntroIndex = introIndices[introIndices.length - 1].index;
  return items.filter((item, index) => item.Type !== MediaSegmentType.Intro || index === lastIntroIndex);
}

/**
 * The segment (if any) whose [StartTicks, EndTicks) range contains the given
 * playback position (in seconds). At most one of each type is expected per
 * item, but this just returns whichever matches first.
 */
export function findActiveSegment(
  segments: MediaSegmentDto[],
  positionSeconds: number,
): MediaSegmentDto | null {
  for (const segment of segments) {
    const start = ticksToSeconds(segment.StartTicks ?? 0);
    const end = ticksToSeconds(segment.EndTicks ?? 0);
    if (positionSeconds >= start && positionSeconds < end) {
      return segment;
    }
  }
  return null;
}

/** Button/label copy for a given segment type — kept here so PlayerScreen stays presentation-only. */
export function skipLabelFor(type: MediaSegmentType | undefined): string {
  switch (type) {
    case MediaSegmentType.Intro:
      return "Skip Intro";
    case MediaSegmentType.Outro:
      return "Skip Credits";
    default:
      return "Skip";
  }
}
