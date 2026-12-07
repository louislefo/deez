$ErrorActionPreference = "Stop"

Write-Host "Installing deez_ globally from GitHub..." -ForegroundColor Cyan

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
  Write-Error "Node.js 18+ is required. Install it from https://nodejs.org/ and re-run this command."
  exit 1
}

npm install -g deez-tui 2>$null
if ($LASTEXITCODE -ne 0) {
  Write-Host "Falling back to GitHub install..." -ForegroundColor Yellow
  npm install -g github:louislefo/deez
  if ($LASTEXITCODE -ne 0) {
    Write-Error "Failed to install deez via npm."
    exit $LASTEXITCODE
  }
}

Write-Host "Running deez setup..." -ForegroundColor Cyan
deez setup
if ($LASTEXITCODE -ne 0) {
  Write-Error "deez setup failed."
  exit $LASTEXITCODE
}

Write-Host "`nDone! Run 'deez' from any terminal to launch deez_." -ForegroundColor Green
