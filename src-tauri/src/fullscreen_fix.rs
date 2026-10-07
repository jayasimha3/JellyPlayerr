//! Fixes fullscreen on the undecorated main window (Windows only).
//!
//! tao keeps `WS_CAPTION` on undecorated windows and strips the frame in its
//! own `WM_NCCALCSIZE` handler. That handler clamps any *maximized* window's
//! client area to the monitor's work area without checking for fullscreen,
//! so `setFullscreen(true)` while maximized left the taskbar strip uncovered
//! (still the case on tao's dev branch as of 2026-10). tao removes
//! `WS_CAPTION` (as part of `WS_OVERLAPPEDWINDOW`) for the duration of
//! fullscreen, so when the caption bit is gone we answer `WM_NCCALCSIZE`
//! ourselves with "client = whole window" before tao's handler sees it.
//! Every other message, and every non-fullscreen `WM_NCCALCSIZE`, falls
//! through to tao untouched.
//!
//! This is what lets the window stay undecorated (custom titlebar) at all
//! times, instead of PlayerScreen toggling native decorations back on.

use tauri::{AppHandle, Manager, Runtime};
use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, WPARAM};
use windows::Win32::UI::Shell::{DefSubclassProc, SetWindowSubclass};
use windows::Win32::UI::WindowsAndMessaging::{GetWindowLongW, GWL_STYLE, WM_NCCALCSIZE, WS_CAPTION};

const SUBCLASS_ID: usize = 0x4a50_4653; // "JPFS", arbitrary but unique per window

/// Subclasses the main window. Must run on the main (UI) thread — call from
/// Tauri's `setup`.
pub fn install<R: Runtime>(app: &AppHandle<R>) -> Result<(), String> {
    let window = app
        .get_webview_window("main")
        .ok_or_else(|| "main window not found".to_string())?;
    let hwnd = window.hwnd().map_err(|e| e.to_string())?;
    let installed = unsafe { SetWindowSubclass(hwnd, Some(subclass_proc), SUBCLASS_ID, 0) };
    if !installed.as_bool() {
        return Err("SetWindowSubclass failed on the main window".into());
    }
    Ok(())
}

unsafe extern "system" fn subclass_proc(
    hwnd: HWND,
    msg: u32,
    wparam: WPARAM,
    lparam: LPARAM,
    _id: usize,
    _data: usize,
) -> LRESULT {
    if msg == WM_NCCALCSIZE && wparam.0 != 0 {
        let style = GetWindowLongW(hwnd, GWL_STYLE) as u32;
        if style & WS_CAPTION.0 == 0 {
            // Fullscreen: returning 0 without touching rgrc[0] makes the
            // client area the full window rect, which tao has already sized
            // to the monitor.
            return LRESULT(0);
        }
    }
    DefSubclassProc(hwnd, msg, wparam, lparam)
}
