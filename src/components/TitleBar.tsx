import { useEffect, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";

/**
 * Custom titlebar, replacing the native one (`decorations: false` in
 * tauri.conf.json). Rendered once at the app root (see App.tsx), above
 * every screen including the pre-auth ones — not inside AppShell, since
 * several screens (server list, login, the full-window player) don't use
 * AppShell at all.
 *
 * The whole bar is a drag region (`data-tauri-drag-region`) except the
 * three window-control buttons themselves, matching the standard
 * Windows/Linux custom-titlebar pattern. Double-clicking the drag region
 * toggles maximize, also standard native-titlebar behavior that doesn't
 * come for free once decorations are off.
 */
export default function TitleBar() {
  const [isMaximized, setIsMaximized] = useState(false);

  useEffect(() => {
    const appWindow = getCurrentWindow();
    let cancelled = false;
    let unlisten: (() => void) | undefined;

    appWindow.isMaximized().then(setIsMaximized).catch(() => {});

    appWindow
      .onResized(() => {
        appWindow.isMaximized().then(setIsMaximized).catch(() => {});
      })
      .then((fn) => {
        // Unmounted before the listener finished registering — drop it now,
        // since the cleanup below already ran with nothing to unlisten.
        if (cancelled) fn();
        else unlisten = fn;
      })
      .catch(() => {});

    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, []);

  function handleDoubleClick() {
    getCurrentWindow().toggleMaximize().catch(() => {});
  }

  return (
    <div
      className="titlebar"
      data-tauri-drag-region
      onDoubleClick={handleDoubleClick}
    >
      <div className="titlebar-drag-area" data-tauri-drag-region>
        <span className="titlebar-title">JellyPlayerr</span>
      </div>
      <div className="titlebar-controls">
        <button
          className="titlebar-btn"
          aria-label="Minimize"
          title="Minimize"
          onClick={() => getCurrentWindow().minimize()}
        >
          <svg width="10" height="10" viewBox="0 0 10 10">
            <rect x="0" y="4.5" width="10" height="1" fill="currentColor" />
          </svg>
        </button>
        <button
          className="titlebar-btn"
          aria-label={isMaximized ? "Restore" : "Maximize"}
          title={isMaximized ? "Restore" : "Maximize"}
          onClick={() => getCurrentWindow().toggleMaximize()}
        >
          {isMaximized ? (
            // Standard "restore" glyph: two overlapping outlined squares,
            // the back one's hidden corner simply omitted (drawn as an
            // open path) rather than painted over — keeps this theme-proof,
            // unlike occluding it with a filled rect in the app's bg color.
            <svg width="10" height="10" viewBox="0 0 10 10">
              <path d="M2.5 0.5 H9.5 V7.5 H7.5" fill="none" stroke="currentColor" strokeWidth="1" />
              <rect x="0.5" y="2.5" width="7" height="7" fill="none" stroke="currentColor" strokeWidth="1" />
            </svg>
          ) : (
            <svg width="10" height="10" viewBox="0 0 10 10">
              <rect x="0.5" y="0.5" width="9" height="9" fill="none" stroke="currentColor" strokeWidth="1" />
            </svg>
          )}
        </button>
        <button
          className="titlebar-btn titlebar-btn-close"
          aria-label="Close"
          title="Close"
          onClick={() => getCurrentWindow().close()}
        >
          <svg width="10" height="10" viewBox="0 0 10 10">
            <path d="M0 0 L10 10 M10 0 L0 10" stroke="currentColor" strokeWidth="1.2" />
          </svg>
        </button>
      </div>
    </div>
  );
}
