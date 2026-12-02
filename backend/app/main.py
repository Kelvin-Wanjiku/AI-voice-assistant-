import logging
from contextlib import asynccontextmanager

from fastapi import Depends, FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy.exc import SQLAlchemyError

from app.config import get_settings
from app.db import init_db
import threading

from app.routes import account, chat, health, live, memories, plans, proactive, voice
from app.users import require_user
from app.safety import FairUse, SafetyHeaders, serve_app
from app.voice.speaker import speaker

settings = get_settings()
log = logging.getLogger("milo")


@asynccontextmanager
async def lifespan(_app: FastAPI):
    try:
        init_db()  # make sure Milo's memory tables exist before the first request
    except SQLAlchemyError as exc:
        # Keep running, so the app can explain the problem instead of crashing.
        log.error("Milo's memory database isn't reachable: %s", exc.__class__.__name__)
    # Load Milo's voice in the background, so the first sentence comes quickly and start-up isn't held up.
    threading.Thread(target=speaker.warm_up, daemon=True).start()
    yield


app = FastAPI(
    title=f"{settings.app_name} API", version="0.9.0", lifespan=lifespan,
    docs_url="/docs" if settings.api_docs else None, redoc_url=None, openapi_url="/openapi.json" if settings.api_docs else None,
)

@app.exception_handler(SQLAlchemyError)
async def database_problem(_request: Request, exc: SQLAlchemyError):
    log.error("Database problem: %s", exc)
    return JSONResponse(
        status_code=503,
        content={"detail": "Milo can't reach its memory database. Check DATABASE_URL in backend/.env, or leave it empty to save memories on this computer."},
    )


app.add_middleware(
    CORSMiddleware,
    allow_origins=[o.strip() for o in settings.frontend_origin.split(",") if o.strip()],
    allow_methods=["GET", "POST", "PUT", "DELETE"],
    allow_headers=["Authorization", "Content-Type"],
)
app.add_middleware(SafetyHeaders)
app.add_middleware(FairUse)

# Every route lives under /api so the frontend dev server can proxy it easily.
# Only these work without logging in: the health check, and signing up / logging in.
app.include_router(health.router, prefix="/api")
app.include_router(account.public, prefix="/api")
logged_in = [Depends(require_user)]
for router in (account.private, chat.router, memories.router, live.router, plans.router, voice.router, proactive.router):
    app.include_router(router, prefix="/api", dependencies=logged_in)

# On the laptop (and online later): the backend also serves the built app, so one program runs everything.
serve_app(app)
