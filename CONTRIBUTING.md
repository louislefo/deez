# Contributing to deez_

Thank you for your interest in improving `deez_`.

## Local Development

1. Clone the repository and install dependencies:
   ```powershell
   npm install
   npm link --force
   ```
2. Apply the local bridge to your Deezer Desktop installation:
   ```powershell
   deez setup
   ```
3. Run the TUI directly:
   ```powershell
   deez
   ```

## Project Layout

- `bin/deez.mjs`: CLI entry point.
- `src/config/`: Constants and cross-platform Deezer Desktop path discovery.
- `src/api/`: Local HTTP bridge client (`127.0.0.1:47321`) and public Deezer API client.
- `src/bridge/`: Minimal Electron `main.js` bridge snippet, patcher, and restore utility.
- `src/ui/`: Terminal theme, strict ANSI box layout (`fitVisible`), SIXEL/OSC 1337 artwork renderer, frame renderer, and interactive TUI controller.
- `src/commands/`: One-shot CLI commands and `deez setup` / `deez restore`.

## Before Submitting Changes

Run a syntax check across all modules:
```powershell
Get-ChildItem -Path .\bin, .\src -Filter *.mjs -Recurse | ForEach-Object { node --check $_.FullName }
```

Keep modules small, focused, and free of hardcoded user paths or external native dependencies.
