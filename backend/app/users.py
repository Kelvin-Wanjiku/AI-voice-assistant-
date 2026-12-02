"""Accounts (Phase 9): sign up, log in, "stay logged in", log out.

- Passwords are never stored, only a scrypt fingerprint (hash) of them, salted, so even someone with the
  database can't read them.
- Logging in gives the device a long random key. Only a fingerprint of the key is stored, so a copy of the
  database can't be used to log in either. "Stay logged in" keeps the key for 90 days (renewed with use);
  otherwise it lasts 12 hours.
- Every request says which account it is for (the key, in the Authorization header). The account is kept in
  `current_user`, and every read or write of personal data uses it, so nobody sees anyone else's data.
- The first account made on a Milo that was used before accounts existed takes over its memories and plans.
- Too many wrong passwords: a short wait before trying again, longer each time.
"""

import base64
import hashlib
import hmac
import re
import secrets
import threading
import time
from contextvars import ContextVar
from datetime import datetime, timedelta, timezone

from fastapi import Header, HTTPException
from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from app.db import get_session_factory
from app.models import Contact, FollowUp, LoginSession, Memory, Plan, Profile, SpokeUp, User

STAY_LOGGED_IN = timedelta(days=90)
SHORT_LOGIN = timedelta(hours=12)
USERNAME = re.compile(r"^[a-z0-9._@+-]{3,80}$")
MIN_PASSWORD = 8

current_user: ContextVar[str | None] = ContextVar("current_user", default=None)


class AccountProblem(ValueError):
    """Something the person can fix, in plain words."""


def user_id() -> str:
    """The account this request is for. Every personal query uses this."""
    uid = current_user.get()
    if uid is None:
        raise RuntimeError("No account for this request.")  # a bug: a route forgot to require login
    return uid


# ---------------------------------------------------------------- passwords
def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    digest = hashlib.scrypt(password.encode(), salt=salt, n=2**14, r=8, p=1, dklen=32)
    return "scrypt$" + base64.b64encode(salt).decode() + "$" + base64.b64encode(digest).decode()


def check_password(password: str, stored: str) -> bool:
    try:
        _, salt, digest = stored.split("$")
        expected = base64.b64decode(digest)
        actual = hashlib.scrypt(password.encode(), salt=base64.b64decode(salt), n=2**14, r=8, p=1, dklen=len(expected))
    except (ValueError, TypeError):
        return False
    return hmac.compare_digest(actual, expected)


def _fingerprint(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


# ---------------------------------------------------------------- too many wrong passwords
_failures: dict[str, tuple[int, float]] = {}
_failures_lock = threading.Lock()


def _wait_needed(key: str) -> int:
    with _failures_lock:
        count, last = _failures.get(key, (0, 0.0))
    if count < 5:
        return 0
    wait = min(15 * 60, 30 * 2 ** (count - 5))  # 30 s, 1 min, 2 min ... up to 15 min
    return max(0, int(last + wait - time.monotonic()))


def _failed(key: str) -> None:
    with _failures_lock:
        count, _ = _failures.get(key, (0, 0.0))
        _failures[key] = (count + 1, time.monotonic())


def _succeeded(key: str) -> None:
    with _failures_lock:
        _failures.pop(key, None)


# ---------------------------------------------------------------- accounts
def clean_username(username: str) -> str:
    name = (username or "").strip().lower()
    if not USERNAME.match(name):
        raise AccountProblem("Use 3 or more letters or numbers for your username (an email address works too).")
    return name


def sign_up(db: Session, username: str, password: str, name: str = "") -> User:
    username = clean_username(username)
    if len(password or "") < MIN_PASSWORD:
        raise AccountProblem(f"Please choose a password with at least {MIN_PASSWORD} characters.")
    if db.scalar(select(User).where(User.username == username)):
        raise AccountProblem("That username is already taken. Try another, or log in.")
    first = db.scalar(select(func.count()).select_from(User)) == 0
    user = User(username=username, password_hash=hash_password(password))
    db.add(user)
    db.flush()
    if first:
        _take_over_earlier_data(db, user.id)
    profile = db.scalar(select(Profile).where(Profile.user_id == user.id))
    if profile is None:
        profile = Profile(id=_next_profile_id(db), user_id=user.id, name="", memory_enabled=True)
        db.add(profile)
    if name.strip():
        profile.name = name.strip()[:60]
    db.commit()
    return user


def _next_profile_id(db: Session) -> int:
    return (db.scalar(select(func.max(Profile.id))) or 0) + 1


def _take_over_earlier_data(db: Session, uid: str) -> None:
    """Milo was used before accounts existed: that data now belongs to the first account."""
    for table in (Profile, Memory, Plan, FollowUp, SpokeUp, Contact):
        db.execute(update(table).where(table.user_id.is_(None)).values(user_id=uid))


def log_in(db: Session, username: str, password: str, stay_logged_in: bool, where: str = "") -> tuple[User, str]:
    key = f"{(username or '').strip().lower()}|{where}"
    if wait := _wait_needed(key):
        raise AccountProblem(f"Too many tries. Please wait {wait if wait < 60 else wait // 60} "
                             f"{'seconds' if wait < 60 else 'minutes'} and try again.")
    user = db.scalar(select(User).where(User.username == (username or "").strip().lower()))
    if user is None or not check_password(password or "", user.password_hash):
        if user is None:
            check_password(password or "", hash_password("x"))  # take the same time, so usernames can't be guessed
        _failed(key)
        raise AccountProblem("That username and password don't match. Please try again.")
    _succeeded(key)
    return user, start_session(db, user, stay_logged_in)


def start_session(db: Session, user: User, stay_logged_in: bool) -> str:
    token = secrets.token_urlsafe(32)
    db.add(LoginSession(
        user_id=user.id, token_hash=_fingerprint(token), stay_logged_in=stay_logged_in,
        expires_at=datetime.now(timezone.utc) + (STAY_LOGGED_IN if stay_logged_in else SHORT_LOGIN),
    ))
    db.commit()
    return token


def _as_utc(moment: datetime) -> datetime:
    return moment if moment.tzinfo else moment.replace(tzinfo=timezone.utc)  # SQLite forgets the time zone


def user_for_token(db: Session, token: str) -> User | None:
    if not token:
        return None
    session = db.scalar(select(LoginSession).where(LoginSession.token_hash == _fingerprint(token)))
    if session is None:
        return None
    now = datetime.now(timezone.utc)
    if _as_utc(session.expires_at) <= now:
        db.delete(session)
        db.commit()
        return None
    if session.stay_logged_in and _as_utc(session.expires_at) - now < STAY_LOGGED_IN - timedelta(days=1):
        session.expires_at = now + STAY_LOGGED_IN  # used again: keep it going
        db.commit()
    return db.get(User, session.user_id)


def log_out(db: Session, token: str, everywhere: bool = False) -> None:
    session = db.scalar(select(LoginSession).where(LoginSession.token_hash == _fingerprint(token)))
    if session is None:
        return
    if everywhere:
        for s in db.scalars(select(LoginSession).where(LoginSession.user_id == session.user_id)):
            db.delete(s)
    else:
        db.delete(session)
    db.commit()


def change_password(db: Session, user: User, old: str, new: str) -> None:
    if not check_password(old or "", user.password_hash):
        raise AccountProblem("Your current password isn't right.")
    if len(new or "") < MIN_PASSWORD:
        raise AccountProblem(f"Please choose a password with at least {MIN_PASSWORD} characters.")
    user.password_hash = hash_password(new)
    db.commit()


def bearer(authorization: str | None) -> str:
    if authorization and authorization.lower().startswith("bearer "):
        return authorization[7:].strip()
    return ""


async def require_user(authorization: str | None = Header(default=None)) -> str:
    """Every personal address uses this. It's async on purpose: then the account it sets is seen by the
    whole request, including the parts that run in other threads."""
    token = bearer(authorization)
    with get_session_factory()() as db:
        user = user_for_token(db, token)
        if user is None:
            raise HTTPException(status_code=401, detail="Please log in.")
        current_user.set(user.id)
        return user.id
