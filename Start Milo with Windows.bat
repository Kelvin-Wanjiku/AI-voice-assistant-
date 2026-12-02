@echo off
rem Makes Milo start by itself when you log in to Windows. Run it again to switch that off.
powershell -ExecutionPolicy Bypass -NoProfile -File "%~dp0tools\autostart.ps1"
pause
