import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  init,
  destroy,
  command,
  setProperty,
  getProperty,
  observeProperties,
  setVideoMarginRatio,
  type MpvConfig,
  type MpvObservableProperty,
} from "tauri-plugin-libmpv-api";

/**
 * Phase 3 throwaway spike: proves libmpv embeds into the Tauri window and
 * can load/play a URL, in isolation from any real player UI. Not part of
 * the app's normal navigation — load it manually (e.g. by temporarily
 * pointing HashRouter at "/mpv-spike") to validate the mechanism on this
 * machine before building PlayerScreen/playback controls on top of it.
 *
 * Validates: plugin init (native window embed via "wid", confirmed by the
 * video actually appearing), loadfile against an arbitrary URL (stand-in
 * for a Jellyfin stream URL), play/pause/seek via mpv commands, and
 * time-pos/duration/pause property observation (stand-in for the progress
 * reporting PlayerScreen will need).
 *
 * The default URL is mpv's own generated test pattern, so this works
 * offline (the original sample-video URL went 403).
 */

const OBSERVED = [
  ["pause", "flag"],
  ["time-pos", "double", "none"],
  ["duration", "double", "none"],
  ["filename", "string", "none"],
] as const satisfies MpvObservableProperty[];

export default function MpvSpikeScreen() {
  const [status, setStatus] = useState("not initialized");
  const [url, setUrl] = useState(
    "av://lavfi:testsrc2=size=1280x720:rate=30",
  );
  const [paused, setPaused] = useState(true);
  const [timePos, setTimePos] = useState<number | null>(null);
  const [duration, setDuration] = useState<number | null>(null);
  const videoRectRef = useRef<HTMLDivElement>(null);
  const initializedRef = useRef(false);

  // Same as PlayerScreen: body's opaque background would hide mpv's video.
  useLayoutEffect(() => {
    document.body.classList.add("player-active");
    return () => document.body.classList.remove("player-active");
  }, []);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    (async () => {
      try {
        await destroy().catch(() => {});
        const config: MpvConfig = {
          initialOptions: {
            vo: "gpu-next",
            hwdec: "auto-safe",
            "keep-open": "yes",
            "force-window": "yes",
            pause: "yes",
          },
          observedProperties: OBSERVED,
        };
        await init(config);
        initializedRef.current = true;
        setStatus("initialized");

        unlisten = await observeProperties(OBSERVED, ({ name, data }) => {
          switch (name) {
            case "pause":
              setPaused(Boolean(data));
              break;
            case "time-pos":
              setTimePos(data ?? null);
              break;
            case "duration":
              setDuration(data ?? null);
              break;
          }
        });
      } catch (err) {
        setStatus(`init failed: ${err instanceof Error ? err.message : String(err)}`);
      }
    })();

    return () => {
      unlisten?.();
      if (initializedRef.current) destroy().catch(() => {});
    };
  }, []);

  // Keep mpv's visible video region matched to the placeholder div's rect,
  // same mechanism PlayerScreen will use to leave room for chrome.
  useEffect(() => {
    const el = videoRectRef.current;
    if (!el) return;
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
    return () => observer.disconnect();
  }, []);

  async function handleLoad() {
    setStatus(`loading ${url}`);
    try {
      await command("loadfile", [url]);
      setStatus("load issued");
    } catch (err) {
      setStatus(`load failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  async function handleTogglePause() {
    await command("cycle", ["pause"]);
  }

  async function handleSeek(deltaSeconds: number) {
    await command("seek", [deltaSeconds, "relative"]);
  }

  async function handleLogVolume() {
    const volume = await getProperty("volume", "int64");
    setStatus(`volume: ${volume}`);
  }

  // KNOWN CRASH, confirmed: getProperty(..., "node") on "track-list"
  // reproducibly native-crashes the whole app (STATUS_ACCESS_VIOLATION) on
  // tauri-plugin-libmpv 0.3.2 / this machine. Not used anywhere in the real
  // player (see lib/trackSelection.ts — track info comes from Jellyfin's
  // own MediaStreams instead, never from querying mpv). Kept here only as
  // a regression probe: if a future plugin upgrade fixes the underlying
  // node-format decoding, this button clicking without crashing is the signal.
  async function handleGetTrackList() {
    setStatus("reading track-list (known crash risk)...");
    try {
      const tracks = await getProperty("track-list", "node");
      setStatus(`track-list ok — crash appears fixed: ${JSON.stringify(tracks)}`);
    } catch (err) {
      setStatus(`track-list failed (not a crash at least): ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  // Confirmed safe alternative — not used in the real player either (it
  // doesn't need runtime track introspection at all) but kept as a worked
  // example of the indexed-scalar-property pattern, in case some other
  // future feature needs to read mpv state this plugin can't safely
  // return as a single "node" value.
  async function handleGetTrackListIndexed() {
    setStatus("reading track-list via indexed properties...");
    try {
      const count = await getProperty("track-list/count", "int64");
      const tracks: Array<Record<string, unknown>> = [];
      for (let i = 0; i < (count ?? 0); i++) {
        const id = await getProperty(`track-list/${i}/id`, "int64").catch(() => null);
        const type = await getProperty(`track-list/${i}/type`, "string").catch(() => null);
        const lang = await getProperty(`track-list/${i}/lang`, "string").catch(() => null);
        const title = await getProperty(`track-list/${i}/title`, "string").catch(() => null);
        const selected = await getProperty(`track-list/${i}/selected`, "flag").catch(() => null);
        tracks.push({ id, type, lang, title, selected });
      }
      setStatus(`indexed track-list ok (count=${count}): ${JSON.stringify(tracks)}`);
    } catch (err) {
      setStatus(`indexed track-list failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        background: "transparent",
        display: "flex",
        flexDirection: "column",
        color: "#fff",
        fontFamily: "sans-serif",
      }}
    >
      <div
        style={{
          background: "rgba(10,10,14,0.85)",
          padding: "12px 16px",
          display: "flex",
          flexDirection: "column",
          gap: 8,
        }}
      >
        <strong>mpv embedding spike</strong>
        <div>status: {status}</div>
        <div>
          paused: {String(paused)} · time: {timePos?.toFixed(1) ?? "–"} / {duration?.toFixed(1) ?? "–"}
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <input
            value={url}
            onChange={(e) => setUrl(e.currentTarget.value)}
            style={{ flex: 1, padding: 4 }}
          />
          <button onClick={handleLoad}>Load</button>
          <button onClick={handleTogglePause}>Play/Pause</button>
          <button onClick={() => handleSeek(-10)}>-10s</button>
          <button onClick={() => handleSeek(10)}>+10s</button>
          <button onClick={() => setProperty("volume", 50)}>Vol 50</button>
          <button onClick={handleLogVolume}>Log volume</button>
          <button onClick={handleGetTrackList}>Get track-list</button>
          <button onClick={handleGetTrackListIndexed}>Get track-list (indexed)</button>
        </div>
      </div>
      {/* The actual video shows through here once mpv's margin ratio is set
          to match this box — it's a transparent placeholder, not a real
          embedded element; mpv draws into the whole window beneath it. */}
      <div ref={videoRectRef} style={{ flex: 1, background: "transparent" }} />
    </div>
  );
}
