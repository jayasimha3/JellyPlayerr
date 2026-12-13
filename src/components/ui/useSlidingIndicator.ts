import { useLayoutEffect, useRef } from "react";
import type { RefObject } from "react";

/**
 * Positions one shared indicator element (a nav highlight, a tab underline)
 * over whichever item inside `containerRef` currently matches `selector`
 * (e.g. `[aria-current="page"]`), so changing the active item slides the
 * indicator across instead of each item toggling its own background.
 *
 * The target's box is written to the indicator as --ind-x/--ind-y/--ind-w/
 * --ind-h (px, relative to the container, which must be the target's
 * offsetParent — i.e. positioned, with no positioned element in between);
 * the indicator's own CSS decides which of those it uses and transitions
 * them. Whether any item matches is written as data-shown="true"/"false",
 * and the CSS decides how showing/hiding looks (a fade, a grow/shrink).
 * With no matching item the indicator hides where it is, and the next time
 * one matches it appears there directly rather than sliding in from its
 * stale spot. Layout changes that move the target (window resize, fonts
 * loading, items added/removed) re-place it without animating.
 *
 * `activeKey` is whatever identifies the active item (route, tab key) — the
 * hook re-measures whenever it changes.
 */
export function useSlidingIndicator(
  containerRef: RefObject<HTMLElement | null>,
  indicatorRef: RefObject<HTMLElement | null>,
  selector: string,
  activeKey: unknown,
) {
  // Whether the indicator is currently shown at a real position — sliding
  // only makes sense from one of those.
  const placedRef = useRef(false);
  // The last box written, as "x,y,w,h".
  const boxRef = useRef("");

  useLayoutEffect(() => {
    const container = containerRef.current;
    const indicator = indicatorRef.current;
    if (!container || !indicator) return;

    function place(slide: boolean) {
      if (!container || !indicator) return;
      const target = container.querySelector<HTMLElement>(selector);
      if (!target) {
        indicator.dataset.shown = "false";
        placedRef.current = false;
        return;
      }
      const box = `${target.offsetLeft},${target.offsetTop},${target.offsetWidth},${target.offsetHeight}`;
      // Nothing moved — also what keeps ResizeObserver's initial callback
      // (fired right after observe()) from cutting a just-started slide short.
      if (placedRef.current && box === boxRef.current) return;
      boxRef.current = box;
      const animate = slide && placedRef.current;
      // Position/size jump straight to the new box; showing still animates.
      if (!animate) indicator.style.transitionProperty = "opacity, scale";
      indicator.style.setProperty("--ind-x", `${target.offsetLeft}px`);
      indicator.style.setProperty("--ind-y", `${target.offsetTop}px`);
      indicator.style.setProperty("--ind-w", `${target.offsetWidth}px`);
      indicator.style.setProperty("--ind-h", `${target.offsetHeight}px`);
      indicator.dataset.shown = "true";
      if (!animate) {
        // Flush the jump before restoring the stylesheet's transitions, or
        // the browser would batch both and animate the jump anyway.
        void indicator.offsetWidth;
        indicator.style.transitionProperty = "";
      }
      placedRef.current = true;
    }

    place(true);
    const observer = new ResizeObserver(() => place(false));
    observer.observe(container);
    for (const child of container.children) observer.observe(child);
    return () => observer.disconnect();
  }, [containerRef, indicatorRef, selector, activeKey]);
}
