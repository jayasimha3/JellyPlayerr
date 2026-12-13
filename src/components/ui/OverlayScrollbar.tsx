import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ReactNode } from "react";

/**
 * Drop-in replacement for `overflow-y-auto`/`overflow-auto` that keeps the
 * native scrollbar from reserving a gutter (which shifts content left when
 * a scrollbar appears/disappears). The real scroll container still scrolls
 * normally — wheel, drag, keyboard, touch all work as-is — its native
 * scrollbar is just hidden (via .scrollbar-none in App.css) and a thin pill
 * thumb is drawn on top in an absolutely-positioned layer that doesn't
 * participate in layout.
 *
 * Renders two nested elements where the call site used to have one: an
 * outer, non-scrolling wrapper (`wrapperClassName`, sized by layout) that
 * the thumb track is positioned against, and the inner scroll container
 * (`className`, same classes the original overflow div had minus the
 * overflow-* utility itself). Which of the two carries height/max-height
 * depends on the original div's sizing role:
 *  - filled by a flex ancestor (`flex-1 overflow-y-auto`) — height lives on
 *    the wrapper (default: `min-h-0 min-w-0 flex-1`), and `className` needs
 *    its own `h-full` to actually fill that.
 *  - sized to content up to a cap (`max-h-[85vh] overflow-auto`) — put the
 *    same max-h on *both* wrapperClassName (so the thumb track matches) and
 *    className (so the div itself still clamps/scrolls — the wrapper alone
 *    doesn't constrain an in-flow child's rendered height).
 */
export default function OverlayScrollbar({
  children,
  className = "",
  wrapperClassName = "min-h-0 min-w-0 flex-1",
  as: Wrapper = "div",
  onClick,
  onScrollChange,
  resetScrollKey,
  initialScrollTop,
}: {
  children: ReactNode;
  className?: string;
  /** Layout classes for the outer (non-scrolling, positioning-only) wrapper. Defaults to filling a flex parent, same as the overflow-y-auto div it replaces; pass e.g. "max-h-[85vh] w-[32rem]" for a self-sized modal panel instead. "relative" is always included. */
  wrapperClassName?: string;
  /** Element the outer wrapper renders as — e.g. "main" for AppShell's page content. */
  as?: "div" | "main";
  /** Forwarded to the actual scroll container (e.g. a modal panel's stopPropagation guard against its backdrop's onClick). */
  onClick?: React.MouseEventHandler<HTMLDivElement>;
  /** Fired on every scroll event with the current scrollTop — e.g. AppShell uses this to remember each page's offset for back/forward restoration. */
  onScrollChange?: (scrollTop: number) => void;
  /** Resets scroll to `initialScrollTop` (default 0) whenever this value changes — e.g. AppShell passes the route path so each page starts at the right offset. */
  resetScrollKey?: string;
  /** Scroll offset to apply when resetScrollKey changes, instead of 0 — e.g. AppShell passes a remembered offset when navigating back. */
  initialScrollTop?: number;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  // Ref (not a dep) so a new onScrollChange identity each render doesn't
  // tear down and reattach the scroll listener below.
  const onScrollChangeRef = useRef(onScrollChange);
  onScrollChangeRef.current = onScrollChange;
  // A restore (from resetScrollKey changing) that hasn't "stuck" yet — the
  // target page's content often isn't there yet at the moment of the route
  // change (e.g. PageReveal holds children back until its own async data
  // arrives), so the content's scrollHeight may still be too short to
  // actually hold the offset we want. Re-applied on every recompute (which
  // already runs off a ResizeObserver/MutationObserver covering exactly
  // this kind of async content arriving) until it fits, then cleared so
  // normal scrolling takes back over.
  const pendingRestoreRef = useRef<number | null>(null);
  const [thumb, setThumb] = useState<{ top: number; height: number } | null>(null);
  const [flashing, setFlashing] = useState(false);
  const [hovering, setHovering] = useState(false);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const dragRef = useRef<{ startY: number; startScrollTop: number } | null>(null);
  // Visible while actively scrolling/dragging (flashing) OR while the
  // pointer is near the thumb's edge (hovering, see handleWrapperPointerMove)
  // — hover keeps it up without a timer so moving toward the thumb to grab
  // it never races the flash's own fade-out.
  const visible = flashing || hovering;

  const recompute = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const pending = pendingRestoreRef.current;
    if (pending !== null) {
      const maxScrollTop = el.scrollHeight - el.clientHeight;
      // Apply as much of it as currently fits — content still arriving in
      // pieces (e.g. a grid streaming in more cards) means maxScrollTop
      // grows across several recompute calls, so keep nudging scrollTop
      // up to match rather than waiting for one call where it all fits.
      el.scrollTop = Math.min(pending, Math.max(maxScrollTop, 0));
      // Only stop chasing once there's enough room for the full target —
      // otherwise a user scroll that arrives mid-load would get overwritten
      // by the next recompute still holding a stale, now-smaller pending
      // value.
      if (maxScrollTop >= pending) pendingRestoreRef.current = null;
    }
    const { scrollTop, scrollHeight, clientHeight } = el;
    if (scrollHeight <= clientHeight) {
      setThumb((prev) => (prev === null ? prev : null));
      return;
    }
    const trackHeight = trackRef.current?.clientHeight ?? clientHeight;
    const thumbHeight = Math.max((clientHeight / scrollHeight) * trackHeight, 28);
    const maxThumbTop = trackHeight - thumbHeight;
    const scrollRatio = scrollTop / (scrollHeight - clientHeight);
    const next = { top: maxThumbTop * scrollRatio, height: thumbHeight };
    // MutationObserver fires often on content-heavy screens (grids
    // re-rendering), so skip the state update (and the re-render it'd
    // trigger) when nothing actually moved.
    setThumb((prev) => (prev && prev.top === next.top && prev.height === next.height ? prev : next));
  }, []);

  const flash = useCallback(() => {
    setFlashing(true);
    clearTimeout(hideTimer.current);
    hideTimer.current = setTimeout(() => setFlashing(false), 900);
  }, []);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    recompute();

    const onScroll = () => {
      recompute();
      flash();
      onScrollChangeRef.current?.(el.scrollTop);
    };
    el.addEventListener("scroll", onScroll);

    // MutationObserver (not just ResizeObserver on the mount-time
    // firstElementChild) because content that loads in asynchronously
    // — e.g. a screen's data fetch resolving after mount — can swap or add
    // DOM nodes entirely rather than just resizing the one element observed
    // at mount, which a ResizeObserver attached only to that now-stale
    // reference would never see. Without this, the thumb stayed absent
    // until the first manual scroll event happened to call recompute().
    const resizeObserver = new ResizeObserver(recompute);
    resizeObserver.observe(el);
    const mutationObserver = new MutationObserver(recompute);
    mutationObserver.observe(el, { childList: true, subtree: true });

    return () => {
      el.removeEventListener("scroll", onScroll);
      resizeObserver.disconnect();
      mutationObserver.disconnect();
      clearTimeout(hideTimer.current);
    };
  }, [recompute, flash]);

  // Layout effect so the reset/restore lands before the new content's
  // first paint, not one frame after it. Sets the pending target (chased
  // by recompute, above, as content keeps arriving) rather than just
  // stamping scrollTop once — at this exact moment the new page's content
  // frequently isn't mounted yet (see recompute's own comment).
  useLayoutEffect(() => {
    const target = initialScrollTop ?? 0;
    pendingRestoreRef.current = target;
    if (scrollRef.current) scrollRef.current.scrollTop = target;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- intentionally ignores initialScrollTop changes outside a resetScrollKey change (see AppShell, which only updates it alongside the path)
  }, [resetScrollKey]);

  function handleThumbPointerDown(e: React.PointerEvent) {
    const el = scrollRef.current;
    if (!el) return;
    e.preventDefault();
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    dragRef.current = { startY: e.clientY, startScrollTop: el.scrollTop };
    setFlashing(true);
    clearTimeout(hideTimer.current);
  }

  function handleThumbPointerMove(e: React.PointerEvent) {
    const el = scrollRef.current;
    const drag = dragRef.current;
    const track = trackRef.current;
    if (!el || !drag || !track) return;
    const { scrollHeight, clientHeight } = el;
    const trackHeight = track.clientHeight;
    const thumbHeight = thumb?.height ?? 28;
    const maxThumbTop = trackHeight - thumbHeight;
    if (maxThumbTop <= 0) return;
    const deltaY = e.clientY - drag.startY;
    const scrollRange = scrollHeight - clientHeight;
    const deltaScroll = (deltaY / maxThumbTop) * scrollRange;
    el.scrollTop = drag.startScrollTop + deltaScroll;
  }

  function handleThumbPointerUp(e: React.PointerEvent) {
    dragRef.current = null;
    (e.target as HTMLElement).releasePointerCapture(e.pointerId);
    flash();
  }

  function handleTrackPointerDown(e: React.PointerEvent) {
    // Clicking empty track space (not the thumb itself) pages toward the
    // click, like a native scrollbar track click.
    const el = scrollRef.current;
    const track = trackRef.current;
    if (!el || !track || e.target !== track) return;
    const rect = track.getBoundingClientRect();
    const clickRatio = (e.clientY - rect.top) / rect.height;
    el.scrollTop = clickRatio * (el.scrollHeight - el.clientHeight);
  }

  // Hovering means "near the thumb's edge strip", not "anywhere over the
  // (often page-sized) scroll area" — otherwise the thumb would stay
  // visible while the pointer sits in the middle of the content, far from
  // where it's actually grabbable. 24px catches the track (which is ~10px
  // from the edge) with a little slack to approach it.
  const HOVER_ZONE_PX = 24;

  function handleWrapperPointerMove(e: React.PointerEvent) {
    const rect = e.currentTarget.getBoundingClientRect();
    setHovering(rect.right - e.clientX <= HOVER_ZONE_PX);
  }

  return (
    <Wrapper
      className={`relative ${wrapperClassName}`}
      onPointerMove={handleWrapperPointerMove}
      onPointerLeave={() => {
        // Dragging the thumb past the wrapper's edge fires this even
        // though pointer capture (see handleThumbPointerDown) keeps the
        // drag live — don't drop the thumb out from under an active drag.
        if (!dragRef.current) setHovering(false);
      }}
    >
      <div ref={scrollRef} onClick={onClick} className={`scrollbar-none ${className}`}>
        {children}
      </div>
      <div
        ref={trackRef}
        onPointerDown={handleTrackPointerDown}
        className="pointer-events-none absolute bottom-1 right-1 top-1 w-2.5"
      >
        {thumb && (
          <div
            onPointerDown={handleThumbPointerDown}
            onPointerMove={handleThumbPointerMove}
            onPointerUp={handleThumbPointerUp}
            className={`pointer-events-auto absolute right-0 w-1.5 cursor-pointer rounded-full bg-text-muted/50 transition-[opacity,background-color] duration-150 hover:bg-text-muted/80 active:bg-accent/70 ${
              visible ? "opacity-100" : "opacity-0"
            }`}
            style={{ top: thumb.top, height: thumb.height }}
          />
        )}
      </div>
    </Wrapper>
  );
}
