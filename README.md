# JellyPlayerr

A native-feeling desktop client for [Jellyfin](https://jellyfin.org/), built from scratch with Tauri (Rust) + React/TypeScript.

This is a rebuild — an earlier attempt forked [FluentFin](https://github.com/insomniachi/FluentFin) (WinUI 3/C#) and ran into persistent WinUI/WindowsAppSDK version-compatibility issues. This version starts clean with a different stack chosen specifically to avoid that class of problem.

## Stack

- **Shell**: [Tauri 2](https://tauri.app/) — Rust backend, system webview frontend.
- **Frontend**: React + TypeScript, built with Vite.
- **Playback**: native video playback via libmpv (`tauri-plugin-libmpv` crate on the Rust side), embedded as a native child window under the webview — not browser `<video>`/HLS.
- **Jellyfin API**: [`@jellyfin/sdk`](https://www.npmjs.com/package/@jellyfin/sdk), called directly from the frontend.

## Scope (v1)

Jellyfin server connection, browsing, and playback (direct play/stream/transcode, audio/subtitle track selection, resume), plus Sonarr/Radarr (own nav tabs) and Seerr (folded into the search bar) integration.

## Development

### Prerequisites

- Node.js + npm
- Rust (via [rustup](https://rustup.rs/))
- Windows: a working MSVC toolchain (Visual Studio Build Tools with the "Desktop development with C++" workload) and the WebView2 runtime (preinstalled on Windows 11).

**Known machine-specific gotcha** (this dev machine only): if `cargo check`/`cargo build` fails with `LINK : fatal error LNK1104: cannot open file 'msvcrt.lib'` or a missing `excpt.h`, it's because an incomplete second Visual Studio install is shadowing the working one. Run `. .\src-tauri\dev-env.ps1` (PowerShell, dot-sourced) in your shell before building — see that script's comments for details.

**libmpv runtime**: playback needs the libmpv DLLs under `src-tauri/lib/` (gitignored, ~100MB, not committed). Fetch them once per machine/clone with:

```sh
npx tauri-plugin-libmpv-api setup-lib
```

### Running

```sh
npm install
npm run tauri dev
```

### Building an installer

```sh
npm run tauri build
```

Produces an NSIS installer under `src-tauri/target/release/bundle/nsis/`.

## Status

Connection/auth, library browsing, and playback are implemented. Settings (playback language preferences, sign out/switch server) and installer packaging are in place. Sonarr, Radarr, and Seerr integration are also in. Remaining: a full UI/theming pass (planned separately), and a Prowlarr integration (deferred, out of v1 scope).
