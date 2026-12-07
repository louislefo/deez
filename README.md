<p align="center">
  <img src="assets/deez_.png" alt="deez_" width="160" />
</p>

# deez_

Modern retro terminal client (**TUI**) for **Deezer Desktop**.

`deez_` runs entirely in your terminal while using your installed **Deezer Desktop** app silently in the background as the official audio engine (full tracks, HiFi/FLAC, your account, playlists, Favorites, and Flow).

<p align="center">
  <img src="assets/preview.jpg" alt="deez_ Terminal UI Preview" width="100%" />
</p>

## Features

- **Full-Screen Adaptive TUI (`deez`)**:
  - Locked Alternate Screen Buffer (`\x1b[?1049h`) with synchronized rendering (zero flicker, zero scrollback artifacts, adapts to any terminal size).
  - 2-column layout (*My Playlists* sidebar + *Now Playing* hero card & tracklist).
  - High-resolution inline cover art (**SIXEL** on Windows Terminal, **OSC 1337** on VS Code) with the `deez_` logo as default artwork.
  - Animated retro equalizer and real-time progress bar.
  - Multi-filter search (**Tracks**, **Albums**, **Artists**, **Playlists**) with drill-down and progressive infinite pagination.
  - Progressive scroll loading for **Favorites** and personal playlists.
  - Auto-starts your Deezer Desktop silently in the background and cleanly stops playback and closes Deezer when you quit the terminal.

## Requirements

- **Node.js 18+**
- **Deezer Desktop** (standalone installer, signed in to your account)
- **Windows Terminal** (recommended for SIXEL cover art) or VS Code Terminal

## Installation

```powershell
git clone <your-repo-url> deez
cd deez
npm install
npm install -g .
deez setup
```

`deez setup` automatically locates your Deezer Desktop installation (or set `DEEZ_DEEZER_PATH` for custom paths), backs up `app.asar` to `app.asar.bak`, installs the minimal local bridge (`127.0.0.1:47321`), and creates `deez_` shortcuts on your Desktop and Start Menu.

## Usage

Launch the interactive TUI from any terminal:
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
- `1` / `2` or `h` / `l`: Switch focus between Search and My Playlists
- `Up` / `Down` / `PgUp` / `PgDn`: Navigate list (loads more automatically)
- `Enter`: Open playlist / album / artist or play selected track
- `Shift + P`: Play entire selected playlist
- `w`: Show / hide Deezer Desktop window
- `q` or `Ctrl + C`: Quit `deez_` and stop Deezer

## Project Structure

```text
bin/deez.mjs                 # CLI entry point
src/
  config/                    # Constants & universal Deezer path discovery
  api/                       # Local bridge client & public Deezer API
  bridge/                    # Minimal Deezer Desktop bridge patcher & restore
  ui/                        # Theme, layout, SIXEL/OSC1337 artwork, renderer, TUI controller
  commands/                  # One-shot CLI commands & universal setup
assets/                      # deez_ icon and logo files
```

## Restore Stock Deezer

```powershell
deez restore
```
