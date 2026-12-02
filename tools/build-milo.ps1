# Installs what Milo needs and builds the app. Safe to run again at any time.
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot

Write-Host "1/3  Backend packages..." -ForegroundColor Cyan
Set-Location "$root\backend"
if (-not (Test-Path ".venv\Scripts\python.exe")) { python -m venv .venv }
& ".venv\Scripts\python.exe" -m pip install --quiet -r requirements.txt

Write-Host "2/3  Milo's voice (downloaded once, about 350 MB)..." -ForegroundColor Cyan
& ".venv\Scripts\python.exe" -m app.voice.get_voices

Write-Host "3/3  The app..." -ForegroundColor Cyan
Set-Location "$root\frontend"
npm install --no-audit --no-fund
npm run build

Write-Host ""
Write-Host "Done. Double-click 'Start Milo.bat' to start Milo." -ForegroundColor Green
