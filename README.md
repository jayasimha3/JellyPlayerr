# JellyPlayerr

A native-feeling desktop client for [Jellyfin](https://jellyfin.org/), built from scratch with Tauri (Rust) + React/TypeScript.

This is a rebuild — an earlier attempt forked [FluentFin](https://github.com/insomniachi/FluentFin) (WinUI 3/C#) and ran into persistent WinUI/WindowsAppSDK version-compatibility issues. This version starts clean with a different stack chosen specifically to avoid that class of problem.

## Stack

- **Shell**: [Tauri 2](https://tauri.app/) — Rust backend, system webview frontend.
- **Frontend**: React + TypeScript, built with Vite.
- **Playback**: native video playback via libmpv, embedded from the Rust side (not browser `<video>`/HLS) — planned, not yet implemented.
- **Jellyfin API**: [`@jellyfin/sdk`](https://www.npmjs.com/package/@jellyfin/sdk), called directly from the frontend.

## Scope (v1)

Jellyfin server connection, browsing, and playback. Radarr/Sonarr/Prowlarr/Jellyseerr integration is intentionally deferred to a later phase.

## Development

### Prerequisites

- Node.js + npm
- Rust (via [rustup](https://rustup.rs/))
- Windows: a working MSVC toolchain (Visual Studio Build Tools with the "Desktop development with C++" workload) and the WebView2 runtime (preinstalled on Windows 11).

**Known machine-specific gotcha** (this dev machine only): if `cargo check`/`cargo build` fails with `LINK : fatal error LNK1104: cannot open file 'msvcrt.lib'` or a missing `excpt.h`, it's because an incomplete second Visual Studio install is shadowing the working one. Run `. .\src-tauri\dev-env.ps1` (PowerShell, dot-sourced) in your shell before building — see that script's comments for details.

### Running

```sh
npm install
npm run tauri dev
```

## Status

Phase 0 (project scaffold) — in progress. See the build plan for the full phased roadmap (connection/auth → library browsing → playback → polish → arr-stack integration).
