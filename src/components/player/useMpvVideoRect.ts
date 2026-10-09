import { useEffect, type RefObject } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { setVideoMarginRatio } from "tauri-plugin-libmpv-api";

// Keep mpv's visible video region matched to the full-bleed stage div.
//
// mpv is embedded directly into the main window's own HWND (tauri-plugin-
// libmpv's `wid` mode — see its desktop.rs), and resizes its render
// surface via its own internal win32 WM_SIZE handling, entirely outside
// this app's or the plugin's control. That internal handling has a known
// class of bug (upstream mpv's w32_common.c) where it caches a stale
// client rect across the *first* WM_SIZE delivered right after the
// embedded surface was just created — i.e. exactly "maximize right after
// loading a video" — so the video briefly renders at the old size until a
// second resize (minimize, then maximize again) gives mpv a WM_SIZE against
// an already-settled cache. Re-sending the current margin ratio shortly
// after detecting a maximize transition is a deliberate extra nudge that
// mimics that second resize, without needing a real one from the user.
export function useMpvVideoRect(ref: RefObject<HTMLDivElement | null>, active: boolean) {
  useEffect(() => {
    const el = ref.current;
    if (!el || !active) return;
    const update = () => {
      const rect = el.getBoundingClientRect();
      setVideoMarginRatio({
        left: rect.left / window.innerWidth,
        right: 1 - rect.right / window.innerWidth,
        top: rect.top / window.innerHeight,
        bottom: 1 - rect.bottom / window.innerHeight,
      }).catch(() => {});
    };
    const observer = new ResizeObserver(update);
    observer.observe(el);
    update();

    const win = getCurrentWindow();
    let cancelled = false;
    let wasMaximized = false;
    let nudgeTimer: ReturnType<typeof setTimeout> | undefined;
    win.isMaximized().then((m) => {
      wasMaximized = m;
    }).catch(() => {});
    const onResized = () => {
      win
        .isMaximized()
        .then((isMaximized) => {
          if (cancelled) return;
          if (isMaximized && !wasMaximized) {
            clearTimeout(nudgeTimer);
            nudgeTimer = setTimeout(update, 120);
          }
          wasMaximized = isMaximized;
        })
        .catch(() => {});
    };
    let unlistenResized: (() => void) | undefined;
    win.onResized(onResized).then((fn) => {
      if (cancelled) fn();
      else unlistenResized = fn;
    });

    return () => {
      cancelled = true;
      clearTimeout(nudgeTimer);
      unlistenResized?.();
      observer.disconnect();
    };
  }, [ref, active]);
}
