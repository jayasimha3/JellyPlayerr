import { createContext, useContext, useLayoutEffect } from "react";

/** The setter half of AppShell's page-loading state — same shape and reasoning as FullBleedContext. */
export const PageLoadingContext = createContext<(loading: boolean) => void>(() => {});

/**
 * Tells AppShell to show its thin loading bar along the top of the content
 * column while this screen's content isn't ready yet. The bar itself waits
 * a beat before appearing (see .page-loading-bar in App.css), so a fast
 * load never flashes it at all.
 *
 * Resets to false on unmount for the same reason useFullBleed does: a
 * screen navigated away from mid-load must not leave the bar stuck on.
 */
export function usePageLoading(loading: boolean): void {
  const setLoading = useContext(PageLoadingContext);
  useLayoutEffect(() => {
    setLoading(loading);
    return () => setLoading(false);
  }, [loading, setLoading]);
}
