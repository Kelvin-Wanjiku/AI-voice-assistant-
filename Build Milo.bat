@echo off
rem Run once after copying a new version of Milo: installs what's needed and builds the app.
rem Uses PowerShell, because that's where Node (npm) is set up on this computer.
powershell -ExecutionPolicy Bypass -File "%~dp0tools\build-milo.ps1"
pause
