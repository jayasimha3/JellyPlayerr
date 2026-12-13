import { useContext, useLayoutEffect } from "react";
import { FullBleedContext } from "./FullBleedContext";

/**
 * Lets a screen tell the persistent AppShell layout (mounted once at the
 * router root — see App.tsx) whether its content should run flush to the
 * top/sides of the window (skipping main's default page padding) instead
 * of passing a `fullBleed` prop to a per-screen <AppShell> wrapper, which
 * no longer exists: AppShell used to be instantiated fresh by every
 * screen, which remounted the whole rail+search-bar chrome (and dropped
 * input focus/cursor position) on every navigation, including the
 * per-keystroke navigation the search bar now does. Lifting AppShell to
 * a single layout fixed that, but it means "is this screen fullBleed"
 * has to travel from screen to shell some other way — hence this.
 *
 * useLayoutEffect (not useEffect) so the padding mode flips before the
 * browser paints the new screen's content, avoiding a one-frame flash of
 * wrong padding during navigation.
 *
 * Defaults back to false on unmount so a screen that doesn't call this
 * at all (the common case) gets normal padding, and so navigating away
 * from a fullBleed screen to one that doesn't call this doesn't leave the
 * previous screen's fullBleed setting stuck on.
 */
export function useFullBleed(fullBleed: boolean): void {
  const setFullBleed = useContext(FullBleedContext);
  useLayoutEffect(() => {
    setFullBleed(fullBleed);
    return () => setFullBleed(false);
  }, [fullBleed, setFullBleed]);
}
