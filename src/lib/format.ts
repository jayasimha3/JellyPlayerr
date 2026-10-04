// Small presentation helpers shared by shelves, grids, and detail pages.

const TICKS_PER_MINUTE = 10_000_000 * 60;

/** Jellyfin RunTimeTicks (100ns units) → "1h 42m" / "48m". */
export function formatRuntime(ticks?: number | null): string | undefined {
  if (!ticks || ticks <= 0) return undefined;
  const totalMinutes = Math.round(ticks / TICKS_PER_MINUTE);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours <= 0) return `${minutes}m`;
  if (minutes === 0) return `${hours}h`;
  return `${hours}h ${minutes}m`;
}

/** Joins truthy parts with a middot separator, e.g. "2024 · 1h 42m · Movie". */
export function joinMeta(...parts: Array<string | number | undefined | null>): string {
  return parts.filter((p) => p !== undefined && p !== null && p !== "").join(" · ");
}
