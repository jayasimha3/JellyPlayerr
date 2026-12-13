// mpv lifecycle helpers for PlayerScreen — kept out of the component since
// neither touches React state.
import { getCurrentWindow } from "@tauri-apps/api/window";
import { destroy, listenEvents } from "tauri-plugin-libmpv-api";

/**
 * Ordered teardown: stop mpv, then leave fullscreen. Sequential on purpose
 * — an earlier version raced setFullscreen(false) against destroy() (both
 * touch the main window, which mpv renders into) and reproducibly crashed
 * the app natively.
 */
export async function teardownPlayer(exitFullscreen: boolean) {
  await destroy().catch(() => {});
  if (exitFullscreen) {
    await getCurrentWindow().setFullscreen(false).catch(() => {});
  }
}

/**
 * Watches for mpv's own "file-loaded" event for the file about to be
 * queued with loadfile (i.e. mpv has actually demuxed it and knows its
 * track list) — or "end-file" with an error. `wait()` resolves on either,
 * or after a generous timeout, whichever comes first, so a stream
 * type/situation that never fires either event can't hang playback
 * forever. loadfile's own promise only covers the IPC call being accepted,
 * not mpv finishing the open, so callers that need the track list to exist
 * (sid/aid) must wait on this first — see its call site for the "error
 * accessing property" failure this exists to avoid.
 *
 * Must be called BEFORE init(), not just before loadfile: subscribing after
 * loadfile can miss a fast "file-loaded", but subscribing in between init()
 * and loadfile is worse — with mpv sitting idle in the window, the event
 * listen IPC itself measurably stalls ~8s before resolving, which pushed
 * every playback start out to the full timeout. Before init() there's no
 * mpv instance yet and it resolves immediately. Call dispose() once done
 * (including on error/cancel) to drop the listener; it's idempotent and
 * also releases a pending wait() immediately, so a cancelled load doesn't
 * keep the listener alive for the rest of the timeout.
 */
export async function listenForFileLoaded(): Promise<{ wait: (timeoutMs?: number) => Promise<void>; dispose: () => void }> {
  let seen = false;
  let disposed = false;
  let notify: (() => void) | undefined;
  const unlisten = await listenEvents((event) => {
    if (event.event === "file-loaded" || (event.event === "end-file" && event.reason === "error")) {
      seen = true;
      notify?.();
    }
  });
  return {
    wait(timeoutMs = 8000) {
      return new Promise<void>((resolve) => {
        if (seen || disposed) return resolve();
        const timer = setTimeout(resolve, timeoutMs);
        notify = () => {
          clearTimeout(timer);
          resolve();
        };
      });
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      unlisten();
      notify?.();
    },
  };
}
