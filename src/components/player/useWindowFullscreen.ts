import { useCallback, useEffect, useRef, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";

/**
 * The main window's real fullscreen state plus a serialized toggle.
 * `isFullscreenRef` mirrors the state for cleanups and listeners that
 * can't read it (e.g. PlayerScreen's unmount teardown).
 */
export function useWindowFullscreen() {
  const [isFullscreen, setIsFullscreen] = useState(false);
  const isFullscreenRef = useRef(false);
  // Serializes fullscreen toggles so a held/rapid F key or a double-click
  // landing mid-transition can't queue overlapping window resizes.
  const fullscreenBusyRef = useRef(false);

  // Track real window fullscreen state, not just our own toggles, so the
  // titlebar and the button icon stay right however fullscreen changes.
  useEffect(() => {
    const win = getCurrentWindow();
    let cancelled = false;
    let unlisten: (() => void) | undefined;
    const sync = () => {
      win
        .isFullscreen()
        .then((fullscreen) => {
          if (cancelled) return;
          isFullscreenRef.current = fullscreen;
          setIsFullscreen(fullscreen);
        })
        .catch(() => {});
    };
    sync();
    win.onResized(sync).then((fn) => {
      if (cancelled) fn();
      else unlisten = fn;
    });
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, []);

  // Only ever called from user input (button, F/Esc, double-click) or the
  // ordered teardown — never raced against mpv init/destroy. The undecorated
  // window's fullscreen-while-maximized bug is fixed natively (see the
  // WM_NCCALCSIZE hook in src-tauri/src/fullscreen_fix.rs), so a plain
  // setFullscreen is all this needs.
  const toggleFullscreen = useCallback(async () => {
    if (fullscreenBusyRef.current) return;
    fullscreenBusyRef.current = true;
    try {
      const win = getCurrentWindow();
      const next = !(await win.isFullscreen());
      await win.setFullscreen(next);
      isFullscreenRef.current = next;
      setIsFullscreen(next);
    } catch {
      // Window API failure — leave state as the resize listener reports it.
    } finally {
      fullscreenBusyRef.current = false;
    }
  }, []);

  return { isFullscreen, isFullscreenRef, toggleFullscreen };
}
