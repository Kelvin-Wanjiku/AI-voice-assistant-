"""Starts Milo on this computer and opens it in the browser. Used by "Start Milo.bat".

Runs the backend, which also serves the app (built once with: npm run build, in the frontend folder).
Close this window to stop Milo.
"""

import os
import sys
import threading
import time
import urllib.request
import webbrowser
from pathlib import Path

HERE = Path(__file__).resolve().parent
ADDRESS = "http://localhost:8000"


def open_when_ready():
    for _ in range(120):
        try:
            urllib.request.urlopen(ADDRESS + "/api/health", timeout=2)
            webbrowser.open(ADDRESS)
            print(f"\nMilo is running at {ADDRESS}  (close this window to stop it)\n")
            return
        except OSError:
            time.sleep(0.5)
    print("Milo didn't start. Look above for the problem.")


def main():
    os.chdir(HERE)
    sys.path.insert(0, str(HERE))
    if not (HERE.parent / "frontend" / "dist" / "index.html").exists():
        print("The app hasn't been built yet. Run 'Build Milo.bat' once first (or: npm run build, in the frontend folder).")
        input("Press Enter to close.")
        return
    if "--no-browser" not in sys.argv:
        threading.Thread(target=open_when_ready, daemon=True).start()
    import uvicorn

    uvicorn.run("app.main:app", host="127.0.0.1", port=8000, log_level="warning")


if __name__ == "__main__":
    main()
