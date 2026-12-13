import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { usePageLoading } from "../../lib/PageLoadingContext";

/** Longest a reveal will wait on its hero image — a slow image server shouldn't hold the whole page back. */
const HERO_WAIT_MS = 400;

/**
 * Resolves once `url` is downloaded and decoded (so the <img> that renders
 * it next paints from cache in one go, instead of streaming in top to
 * bottom), or after `HERO_WAIT_MS`, whichever comes first. Never rejects —
 * a broken image just means the page reveals without it.
 */
function preloadImage(url: string): Promise<void> {
  const img = new Image();
  img.src = url;
  const decoded = img.decode().catch(() => {});
  const timeout = new Promise<void>((resolve) => setTimeout(resolve, HERO_WAIT_MS));
  return Promise.race([decoded, timeout]);
}

/**
 * Holds a screen's content back until it's actually ready, then fades it
 * in as one piece — instead of a "Loading…" line, then the layout
 * snapping in, then the hero backdrop popping in on top of that.
 *
 * `ready` is the screen's own "data has arrived" flag. `heroImage`, if
 * given, is also waited on (capped, see HERO_WAIT_MS), since a hero
 * backdrop landing a beat after its text is the most visible pop of all.
 * While waiting, AppShell's top loading bar is driven via usePageLoading.
 *
 * Error states should render outside this (or pass ready once the error
 * is known) so a failed fetch doesn't leave the page blank with the bar
 * running forever.
 */
export default function PageReveal({
  ready,
  busy = false,
  heroImage,
  onShown,
  className = "",
  children,
}: {
  ready: boolean;
  /** Already-revealed content is reloading in place (e.g. a re-sort) — keeps it shown but runs the loading bar. */
  busy?: boolean;
  heroImage?: string;
  /** Fires once the content (and its hero image) is actually revealed. */
  onShown?: () => void;
  className?: string;
  children: ReactNode;
}) {
  // Which hero URL has finished preloading — compared against the current
  // one so a heroImage change (e.g. /item/a → /item/b reusing this
  // component) waits on the new image rather than reusing the old result.
  const [settledImage, setSettledImage] = useState<string | undefined>(undefined);

  useEffect(() => {
    if (!ready || !heroImage) return;
    let cancelled = false;
    preloadImage(heroImage).then(() => {
      if (!cancelled) setSettledImage(heroImage);
    });
    return () => {
      cancelled = true;
    };
  }, [ready, heroImage]);

  const shown = ready && (!heroImage || settledImage === heroImage);
  usePageLoading(!shown || busy);

  useEffect(() => {
    if (shown) onShown?.();
  }, [shown, onShown]);

  if (!shown) return null;
  return <div className={`page-reveal ${className}`}>{children}</div>;
}
