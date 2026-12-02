"""Protection for when Milo is reachable by others (Phase 9).

- SafetyHeaders: standard browser protections on every answer (no framing by other sites, no guessing
  file types, the microphone only for Milo itself).
- FairUse: a limit per account on the expensive things (AI replies, speech, listening), so a stuck page
  or a stranger with a stolen login can't use up your free AI allowance. Generous for a person talking.
- serve_app: serves the built app (frontend/dist), so on the laptop a single program runs Milo.
"""

import hashlib
import threading
import time
from collections import defaultdict, deque
from pathlib import Path

from fastapi import FastAPI
from fastapi.responses import FileResponse, JSONResponse
from starlette.middleware.base import BaseHTTPMiddleware

# (path start, most requests, per seconds)
LIMITS = [
    ("/api/chat", 30, 60),
    ("/api/voice/listen", 40, 60),
    ("/api/voice/speak", 240, 60),
    ("/api/voice/prepare", 60, 60),
    ("/api/proactive/next", 60, 60),
    ("/api/auth/", 30, 60),
]


class SafetyHeaders(BaseHTTPMiddleware):
    async def dispatch(self, request, call_next):
        response = await call_next(request)
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("X-Frame-Options", "DENY")
        response.headers.setdefault("Referrer-Policy", "no-referrer")
        response.headers.setdefault("Permissions-Policy", "microphone=(self), camera=(), geolocation=()")
        if request.url.path.startswith("/api/"):
            response.headers.setdefault("Cache-Control", "no-store")
        return response


class FairUse(BaseHTTPMiddleware):
    def __init__(self, app):
        super().__init__(app)
        self._seen: dict[tuple, deque] = defaultdict(deque)
        self._lock = threading.Lock()

    async def dispatch(self, request, call_next):
        path = request.url.path
        rule = next((r for r in LIMITS if path.startswith(r[0])), None)
        if rule and request.method == "POST":
            who = request.headers.get("authorization") or (request.client.host if request.client else "")
            key = (rule[0], hashlib.sha256(who.encode()).hexdigest()[:16])
            now = time.monotonic()
            with self._lock:
                times = self._seen[key]
                while times and now - times[0] > rule[2]:
                    times.popleft()
                if len(times) >= rule[1]:
                    return JSONResponse(status_code=429, content={"detail": "That's a lot in a short time. Please wait a minute and try again."})
                times.append(now)
        return await call_next(request)


def serve_app(app: FastAPI) -> None:
    dist = Path(__file__).resolve().parents[2] / "frontend" / "dist"
    if not (dist / "index.html").exists():
        return  # not built: use the dev server (npm run dev) as before

    @app.get("/{path:path}", include_in_schema=False)
    def app_files(path: str):
        if path.startswith("api/"):
            return JSONResponse(status_code=404, content={"detail": "Not found."})
        file = (dist / path).resolve()
        if path and file.is_file() and dist in file.parents:
            return FileResponse(file)
        if "." in path.rsplit("/", 1)[-1]:
            return JSONResponse(status_code=404, content={"detail": "Not found."})  # a missing file, not a page
        return FileResponse(dist / "index.html")  # the app's own pages (/my-day, /settings ...)
