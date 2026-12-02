@echo off
rem Starts Milo and opens it in the browser. Close this window to stop Milo.
title Milo
cd /d "%~dp0backend"
if not exist ".venv\Scripts\python.exe" (
  echo Milo isn't set up yet on this computer. Run "Build Milo.bat" first.
  pause
  exit /b 1
)
".venv\Scripts\python.exe" run_milo.py
