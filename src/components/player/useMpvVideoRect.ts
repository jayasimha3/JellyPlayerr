import { useEffect, type RefObject } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { setVideoMarginRatio } from "tauri-plugin-libmpv-api";

type MarginRatio = { left: number; right: number; top: number; bottom: number };

// Keep mpv's visible video region matched to the full-bleed stage div.
//
// Updates are serialized, latest-wins: at most one setVideoMarginRatio is in
// flight, and anything measured meanwhile replaces a single pending slot that
// is sent once the in-flight call settles. This is load-bearing. The plugin
// runs each call on tokio's blocking pool (no ordering between calls) and
// applies it as four separate set_property calls, so two overlapping calls —
// which a maximize, restore or fullscreen toggle produces, since the
// ResizeObserver fires as the webview steps through sizes — could land out of
// order or interleave. mpv would then keep a stale video-margin-ratio-top
// (32px of an older, shorter window height), shrinking the video area: a
// thicker band at the top and, from the aspect fit, at the sides, until the
// next resize re-sent a correct ratio.
//
// The delayed re-send after a maximize transition is a separate, older
// safeguard: mpv resizes its embedded render surface via its own win32
// WM_SIZE handling, outside this app's control, and a second update shortly
// after maximizing costs nothing.
export function useMpvVideoRect(ref: RefObject<HTMLDivElement | null>, active: boolean) {
  useEffect(() => {
    const el = ref.current;
    if (!el || !active) return;

    let cancelled = false;
    let inFlight = false;
    let pending: MarginRatio | null = null;
    const send = (ratio: MarginRatio) => {
      inFlight = true;
      setVideoMarginRatio(ratio)
        .catch(() => {})
        .finally(() => {
          inFlight = false;
          if (cancelled || !pending) return;
          const next = pending;
          pending = null;
          send(next);
        });
    };
    const update = () => {
      const rect = el.getBoundingClientRect();
      const ratio = {
        left: rect.left / window.innerWidth,
        right: 1 - rect.right / window.innerWidth,
        top: rect.top / window.innerHeight,
        bottom: 1 - rect.bottom / window.innerHeight,
      };
      if (inFlight) pending = ratio;
      else send(ratio);
    };
    const observer = new ResizeObserver(update);
    observer.observe(el);
    update();

    const win = getCurrentWindow();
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
