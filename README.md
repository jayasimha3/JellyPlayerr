<div align="center">

<img src="src-tauri/icons/128x128.png" width="96" alt="JellyPlayerr icon">

# JellyPlayerr

**A desktop client for [Jellyfin](https://jellyfin.org/) with native mpv playback, and your Sonarr, Radarr and Seerr alongside your library.**

![Platform: Windows](https://img.shields.io/badge/platform-Windows-0078D4)
![Built with Tauri 2](https://img.shields.io/badge/built%20with-Tauri%202-24C8DB)
![React + TypeScript](https://img.shields.io/badge/React-TypeScript-3178C6)
[![License: MIT](https://img.shields.io/badge/license-MIT-green)](LICENSE)

![Home screen](.github/screenshots/home.png)

</div>

> The screenshots show a demo library. Movie and series titles and artwork belong to their respective owners and appear only to illustrate the interface. JellyPlayerr includes no media.

## Features

### Watch

- **Native playback through libmpv**, not a browser `<video>` element, with direct play, direct stream and transcoding
- Audio and subtitle track selection, quality selection and a playback info panel
- Resume where you left off, with progress reported back to Jellyfin
- Skip intro and skip credits buttons, when your server detects those segments
- Subtitle styling (font, size, color, outline, position, ASS override) with a live preview
- Search for, download and delete subtitles from a title's detail page
- Playback progress on the Windows taskbar icon

### Browse

- Home with Continue Watching, Next Up, Recently Added and, with Seerr, Trending
- A ranked **watchlist** stored on your Jellyfin account, so it follows you between machines
- Detail pages with cast, media info (resolution, codec, HDR, tracks) and Rotten Tomatoes and IMDb ratings via Seerr
- Several saved servers, accent colors and options for what Home shows
- **Check for updates** in Settings, which installs the latest GitHub release and restarts the app

### Manage (all optional)

| Integration | What you get |
| --- | --- |
| **Sonarr** | Series library, calendar, download queue, automatic and interactive search, manual import |
| **Radarr** | The same for movies |
| **Seerr** | Request titles from the search bar, and approve, decline or retry requests |
| **Prowlarr** | Indexer status and testing, next to Sonarr and Radarr health on the Maintenance screen |
| **AniList** | Your watching list, episode logging, ratings and activity feed from Home |

An integration's tab only appears once you enable it in **Settings**.

## Screenshots

| Library | Movie details |
| :---: | :---: |
| ![Library grid](.github/screenshots/library.png) | ![Movie detail page](.github/screenshots/movie.png) |
| **Series details** | **Player** |
| ![Series detail page](.github/screenshots/series.png) | ![Video player controls](.github/screenshots/player.png) |
| **Sonarr** | **Coming Up, Recently Added and Trending** |
| ![Sonarr screen](.github/screenshots/sonarr.png) | ![Lower half of the Home screen](.github/screenshots/discover.png) |

## Keyboard shortcuts (player)

| Key | Action |
| --- | --- |
| <kbd>Space</kbd> / <kbd>K</kbd> | Play or pause |
| <kbd>←</kbd> / <kbd>→</kbd> | Seek 10 seconds |
| <kbd>↑</kbd> / <kbd>↓</kbd> | Volume |
| <kbd>M</kbd> | Mute |
| <kbd>F</kbd> | Fullscreen |
| <kbd>Esc</kbd> | Close menu or leave fullscreen |

## Getting started

JellyPlayerr is developed and tested on Windows. You need a Jellyfin server to connect to.

### Prerequisites

- [Node.js](https://nodejs.org/) and npm
- Rust, via [rustup](https://rustup.rs/)
- Visual Studio Build Tools with the **Desktop development with C++** workload
- The WebView2 runtime (preinstalled on Windows 11)

For Linux builds, follow the [documentation](https://v2.tauri.app/start/prerequisites/#linux) for your distribution. You should also make sure `npm`, `node`, and `libmpv-dev` (or `mpv` if not on Ubuntu) are installed in addition to what's listed.

### Run from source

```sh
git clone https://github.com/ankithj10/JellyPlayerr.git
cd JellyPlayerr
npm install

# Fetch the libmpv DLLs into src-tauri/lib/ (~100 MB, once per clone)
npx tauri-plugin-libmpv-api setup-lib

npm run tauri dev
```

On first launch, enter your server's address and sign in.

### Build

```sh
npm run tauri build                # NSIS installer in src-tauri/target/release/bundle/nsis/
.\src-tauri\build-portable.ps1     # portable folder in dist-portable/
```

<details>
<summary><b>Troubleshooting: <code>LNK1104: cannot open file 'msvcrt.lib'</code> or missing <code>excpt.h</code></b></summary>

*Windows Only*

This happens when an incomplete Visual Studio install shadows a working one. Repair or remove the incomplete install, or build from the **x64 Native Tools Command Prompt** of the working one.

You can also put your toolchain's `PATH`, `LIB`, `INCLUDE`, `CC` and `CXX` settings in `src-tauri/dev-env.ps1`. Git ignores that file, and `build-portable.ps1` runs it automatically unless `$env:CC` is already set.

</details>

## How it works

| Layer | Technology |
| --- | --- |
| Shell | [Tauri 2](https://tauri.app/): Rust backend and the system webview |
| Interface | React, TypeScript, Tailwind CSS and Vite |
| Playback | libmpv through `tauri-plugin-libmpv`, drawn in a native window beneath the transparent webview |
| Jellyfin API | [`@jellyfin/sdk`](https://www.npmjs.com/package/@jellyfin/sdk) |

Sign-in tokens and API keys are stored in the Windows Credential Manager, not in plain-text config files. Sonarr, Radarr, Seerr and Prowlarr requests go through the Rust backend.

## License

[MIT](LICENSE)

JellyPlayerr is an independent project, not affiliated with or endorsed by Jellyfin, Sonarr, Radarr, Seerr, Prowlarr or AniList.
