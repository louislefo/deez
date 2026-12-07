<p align="center">
  <img src="assets/deez_.png" alt="deez_" width="140" />
</p>

<h1 align="center">deez_</h1>

<p align="center">
  <strong>Modern retro terminal client (TUI) for Deezer Desktop.</strong>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/node-%3E%3D18-32ff9a?style=flat-square&logo=node.js&logoColor=white" alt="Node.js 18+" />
  <img src="https://img.shields.io/badge/platform-Windows-4ce8ff?style=flat-square" alt="Platform Windows" />
  <img src="https://img.shields.io/badge/graphics-SIXEL%20%7C%20OSC%201337-a838ff?style=flat-square" alt="SIXEL and OSC 1337" />
  <img src="https://img.shields.io/badge/license-MIT-ffbe3b?style=flat-square" alt="MIT License" />
</p>

<p align="center">
  <img src="assets/preview.jpg" alt="deez_ Terminal UI Preview" width="100%" />
</p>

---

## Overview

`deez_` brings your full Deezer library into a fast, responsive, retro-styled terminal interface without reimplementing DRM or private streaming protocols.

It pairs a lightweight Node.js TUI with a minimal localhost-only bridge (`127.0.0.1:47321`) inside your installed **Deezer Desktop** app. When you run `deez`, Deezer starts silently in the background as the official audio engine (full tracks, HiFi/FLAC, your account, playlists, Favorites, and Flow), and cleanly stops and exits when you close the terminal.

## Features

- **Full-Screen Adaptive TUI**: Locked alternate screen buffer (`\x1b[?1049h`) with synchronized rendering (`\x1b[?2026h`) for zero flicker, zero scrollback artifacts, and clean resizing at any terminal size.
- **High-Resolution Inline Artwork**: Renders album covers natively via **SIXEL** (Windows Terminal) or **OSC 1337** (VS Code / iTerm2 / WezTerm), with the pixel-art `deez_` logo on startup.
- **2-Column Dashboard**: Personal playlists sidebar + Now Playing hero card with animated retro equalizer and real-time progress bar.
- **Multi-Filter Search & Drill-Down**: Search across **Tracks**, **Albums**, **Artists**, and **Playlists**, open any album/artist/playlist, and load more results automatically as you scroll.
- **Progressive Favorites & Private Playlists**: Displays your total track count and loads tracks progressively as you scroll down.
- **Background Auto-Launch & Clean Exit**: Automatically starts Deezer hidden when needed and stops playback + closes Deezer when you quit (`q`, `Ctrl+C`, or closing the terminal).
- **One-Shot CLI Commands**: Control playback, search, or start Flow directly from scripts or your shell.

## Requirements

- **Node.js 18+**
- **Deezer Desktop** (standalone installer from [deezer.com](https://www.deezer.com/download), signed in to your account; the Microsoft Store sandboxed version is not supported)
- **Windows Terminal** (v1.22+ recommended for SIXEL cover art) or **VS Code Terminal**

## Quick Start

### One-Line Install (Windows PowerShell)

```powershell
irm https://raw.githubusercontent.com/louislefo/deez/main/install.ps1 | iex
```

Or via `npm` directly from GitHub:

```powershell
npm install -g github:louislefo/deez; deez setup
```

### From Source

```powershell
git clone https://github.com/louislefo/deez.git
cd deez
npm install
npm install -g .
deez setup
```

`deez setup` will automatically:
1. Locate your Deezer Desktop installation.
2. Back up your untouched original `app.asar` to `app.asar.bak`.
3. Install the minimal localhost bridge (`127.0.0.1:47321`).
4. Create `deez_` shortcuts on your Desktop and Start Menu (pass `--no-shortcuts` to skip).

Then launch `deez_` from any terminal:

```powershell
deez
```

## CLI Commands

| Command | Description |
| :--- | :--- |
| `deez` | Launch the full-screen interactive TUI |
| `deez setup` | Patch Deezer Desktop bridge and create Windows shortcuts |
| `deez setup --no-shortcuts` | Patch Deezer Desktop bridge without creating shortcuts |
| `deez restore` | Restore original stock Deezer Desktop from `app.asar.bak` |
| `deez status` | Print current track, playback state, and progress bar |
| `deez toggle` / `play` / `pause` | Control playback |
| `deez next` / `prev` | Skip to next or previous track |
| `deez vol-up` / `vol-down` | Adjust volume |
| `deez shuffle` / `repeat` | Toggle shuffle / cycle repeat mode |
| `deez flow` | Start Deezer Flow |
| `deez playlists` | List your playlists |
| `deez search "<query>"` | Search tracks from the public Deezer catalog |
| `deez play-id <trackId>` | Start playing a track by its Deezer ID |

## Keyboard Shortcuts (TUI)

| Key | Action |
| :--- | :--- |
| `Space` | Play / Pause |
| `n` or `Right` | Next track |
| `p` or `Left` | Previous track (or refresh playlists when sidebar is focused) |
| `+` / `-` | Volume up / down |
| `s` | Toggle Shuffle |
| `r` | Cycle Repeat (`OFF` / `ALL` / `ONE`) |
| `f` | Start Flow |
| `/` | Open search input |
| `Tab` | Switch search filter (`TRACKS` / `ALBUMS` / `ARTISTS` / `PLAYLISTS`) |
| `1` / `2` | Switch between Search and Playlists |
| `h` / `l` | Focus left sidebar / main pane |
| `Up` / `Down` / `PgUp` / `PgDn` | Navigate list (loads more items automatically) |
| `Enter` | Open album / artist / playlist or play selected track |
| `Shift + P` | Play entire selected playlist |
| `w` | Show / hide the background Deezer Desktop window |
| `q` or `Ctrl + C` | Quit `deez_` and stop Deezer |

## Configuration

| Environment Variable | Default | Description |
| :--- | :--- | :--- |
| `DEEZ_DEEZER_PATH` | Auto-detected | Custom path to your Deezer Desktop install directory or `Deezer.exe` |
| `DEEZ_PORT` | `47321` | Localhost port used by the bridge (`127.0.0.1`) |

## Project Structure

```text
deez/
├── assets/                  # Pixel-art logo (.png, .jpg, .ico) & README preview
├── bin/
│   └── deez.mjs             # CLI entry point
├── src/
│   ├── config/              # Constants & universal Deezer path discovery
│   ├── api/                 # Local bridge client & public Deezer API
│   ├── bridge/              # Minimal bridge snippet, patcher & restore
│   ├── ui/                  # Theme, layout, SIXEL/OSC1337 artwork, renderer & TUI app
│   └── commands/            # One-shot commands & universal setup
├── CONTRIBUTING.md
├── LICENSE
├── package.json
└── README.md
```

## Troubleshooting

- **Deezer Desktop not found during `deez setup`**: Install the standalone version of Deezer Desktop (not the Microsoft Store app), or set `DEEZ_DEEZER_PATH` to the folder containing `Deezer.exe`.
- **Cover art does not appear**: Make sure you are running Windows Terminal v1.22+ (SIXEL enabled) or VS Code's integrated terminal.
- **Deezer updated and `deez` cannot connect**: Re-run `deez setup` to re-apply the bridge to the new version.
- **Want stock Deezer back?**: Run `deez restore` at any time.

## License

MIT — see [LICENSE](LICENSE).
