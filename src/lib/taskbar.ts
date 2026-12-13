// Thin wrapper around the Rust-side taskbar commands (src-tauri/src/taskbar.rs).
//
// Windows-only native taskbar feedback: a progress strip under the app's
// taskbar icon (playback position).
import { invoke } from "@tauri-apps/api/core";

/** 0-100. Silently ignored on failure — this is cosmetic, never worth surfacing an error for. */
export function setPlaybackProgress(progress: number): void {
  invoke("set_playback_progress", { progress: Math.round(Math.min(100, Math.max(0, progress))) }).catch(() => {});
}

export function clearPlaybackProgress(): void {
  invoke("clear_playback_progress").catch(() => {});
}
