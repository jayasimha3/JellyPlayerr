import { useLayoutEffect, useRef, useState } from "react";
import type { ImgHTMLAttributes } from "react";

/**
 * Drop-in <img> that stays transparent until it has loaded, then fades in
 * over whatever placeholder sits behind it (usually the card's own
 * bg-surface-raised), rather than popping in or painting progressively.
 *
 * An image that's already in the cache (e.g. preloaded by PageReveal, or
 * seen earlier this session) is detected before first paint and shown
 * immediately — no pointless fade on something that's already there.
 * A failed load stays hidden, leaving the placeholder instead of a broken
 * image icon — unless `fallbackSrc` is given, in which case that is tried
 * once instead (e.g. a guessed thumbnail URL falling back to the original).
 */
export default function FadeImage({
  src,
  fallbackSrc,
  className = "",
  onLoad,
  onError,
  ...rest
}: ImgHTMLAttributes<HTMLImageElement> & { fallbackSrc?: string }) {
  const ref = useRef<HTMLImageElement>(null);
  // Which src failed to load — only that exact src swaps to the fallback,
  // so a later src change starts over from the new primary URL.
  const [failedSrc, setFailedSrc] = useState<string | undefined>(undefined);
  const shownSrc = fallbackSrc && failedSrc === src ? fallbackSrc : src;
  // Tracks which src has loaded rather than a plain boolean, so a src
  // change on a reused element fades the new image in instead of showing
  // it mid-load.
  const [loadedSrc, setLoadedSrc] = useState<string | undefined>(undefined);

  useLayoutEffect(() => {
    const img = ref.current;
    if (img?.complete && img.naturalWidth > 0) setLoadedSrc(shownSrc);
  }, [shownSrc]);

  return (
    <img
      ref={ref}
      src={shownSrc}
      onLoad={(e) => {
        setLoadedSrc(shownSrc);
        onLoad?.(e);
      }}
      onError={(e) => {
        if (fallbackSrc && shownSrc === src && fallbackSrc !== src) setFailedSrc(src);
        onError?.(e);
      }}
      className={`fade-image ${loadedSrc === shownSrc ? "opacity-100" : "opacity-0"} ${className}`}
      {...rest}
    />
  );
}
