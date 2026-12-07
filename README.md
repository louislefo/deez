<p align="center">
  <img src="assets/deez_.png" alt="deez_" width="160" />
</p>

# deez_

Modern retro terminal client (**TUI**) and custom UI/UX theme engine for **Deezer Desktop** on Windows.

## Features

- **Adaptive Full-Screen Terminal UI (`deez`)**:
  - Responsive 2-column dashboard (*My Playlists* sidebar + *Now Playing* hero card & tracklist).
  - High-resolution cover art right in the terminal (**SIXEL** on Windows Terminal, **OSC 1337** on VS Code) with the `deez_` logo as default artwork.
  - Animated retro spectrum equalizer and real-time progress bar.
  - Multi-filter search (**Tracks**, **Albums**, **Artists**, **Playlists**) with drill-down into albums, artist top tracks, and playlists.
  - Progressive infinite pagination (loads more items automatically as you scroll).
  - Full access to your personal playlists and **Favorites** via the local bridge.
  - Auto-starts Deezer Desktop silently in the background and cleanly stops playback and exits Deezer when you close the terminal.
- **Custom Themes for Deezer Desktop (`src/`)**:
  - Native menu `≡ Deezer > Themes`: **Normal** (100% stock), **Hyper Light** (minimalist), **Terminal** (CLI/TUI), plus a live customizer drawer (`Alt + C`).

## Installation

```powershell
npm install
npm link
npm run patch
npm run build
```

## Usage

From any terminal:
```powershell
deez
```

Direct CLI commands:
```powershell
deez status
deez toggle
deez next
deez prev
deez flow
deez playlists
deez search "Daft Punk"
```

## Keyboard Shortcuts (TUI)

- `Space`: Play / Pause
- `n` / `p` (or Left/Right arrows): Next / Previous track
- `+` / `-`: Volume up / down
- `s`: Toggle Shuffle
- `r`: Cycle Repeat (Off / All / One)
- `f`: Start Flow
- `/`: Search (`Tab` to switch filter)
- `1` / `2` or `h` / `l`: Switch between Search and My Playlists
- `Up` / `Down` / `PgUp` / `PgDn`: Navigate list
- `Enter`: Open playlist / album / artist or play selected track
- `Shift + P`: Play entire selected playlist
- `w`: Show / hide Deezer Desktop window
- `q` or `Ctrl + C`: Quit `deez_` and stop Deezer

## Restore Stock Deezer

To restore Deezer Desktop to its untouched original state:
```powershell
npm run restore
```
