"""Accounts (sign up, log in, log out), the person's own settings for hearing, eyesight and safety,
their contacts, and their data: download everything, or delete the account."""

import re
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, Header, HTTPException, Request
from pydantic import BaseModel, Field
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app import memory_store as store
from app import planner, proactive, users
from app.db import get_db
from app.models import Contact, FollowUp, LoginSession, Memory, Plan, PlanDay, Profile, SpokeUp, User

public = APIRouter(prefix="/auth", tags=["account"])  # no login needed
private = APIRouter(tags=["account"])  # login needed


# ---------------------------------------------------------------- sign up, log in, log out
class SignUpIn(BaseModel):
    username: str = Field(max_length=80)
    password: str = Field(max_length=200)
    name: str = Field(default="", max_length=60)
    stay_logged_in: bool = True


class LogInIn(BaseModel):
    username: str = Field(max_length=80)
    password: str = Field(max_length=200)
    stay_logged_in: bool = True


class LoggedIn(BaseModel):
    token: str
    username: str
    name: str
    stay_logged_in: bool


def _logged_in(db: Session, user: User, token: str, stay: bool) -> LoggedIn:
    users.current_user.set(user.id)
    return LoggedIn(token=token, username=user.username, name=store.get_profile(db).name, stay_logged_in=stay)


@public.post("/signup", response_model=LoggedIn)
def sign_up(body: SignUpIn, db: Session = Depends(get_db)):
    try:
        user = users.sign_up(db, body.username, body.password, body.name)
    except users.AccountProblem as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    token = users.start_session(db, user, body.stay_logged_in)
    return _logged_in(db, user, token, body.stay_logged_in)


@public.post("/login", response_model=LoggedIn)
def log_in(body: LogInIn, request: Request, db: Session = Depends(get_db)):
    where = request.client.host if request.client else ""
    try:
        user, token = users.log_in(db, body.username, body.password, body.stay_logged_in, where)
    except users.AccountProblem as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return _logged_in(db, user, token, body.stay_logged_in)


@public.get("/status")
def status(db: Session = Depends(get_db)):
    """Whether anyone has an account yet (the first screen says "Create your account" if not)."""
    return {"has_accounts": db.scalar(select(User.id).limit(1)) is not None}


@private.get("/auth/me")
def me(db: Session = Depends(get_db)):
    user = db.get(User, users.user_id())
    return {"username": user.username, "name": store.get_profile(db).name}


class LogOutIn(BaseModel):
    everywhere: bool = False


@private.post("/auth/logout")
def log_out(body: LogOutIn, authorization: str | None = Header(default=None), db: Session = Depends(get_db)):
    users.log_out(db, users.bearer(authorization), body.everywhere)
    return {"ok": True}


class PasswordIn(BaseModel):
    current: str = Field(max_length=200)
    new: str = Field(max_length=200)


@private.post("/auth/password")
def change_password(body: PasswordIn, db: Session = Depends(get_db)):
    try:
        users.change_password(db, db.get(User, users.user_id()), body.current, body.new)
    except users.AccountProblem as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return {"ok": True}


# ---------------------------------------------------------------- hearing, eyesight and safety
TEXT_SIZES = ("normal", "large", "largest")
PAUSES = (1.2, 1.6, 2.5, 3.5)


class Comfort(BaseModel):
    text_size: str = "large"
    high_contrast: bool = False
    captions: bool = True
    listen_pause: float = 1.6  # seconds of quiet before Milo decides you've finished
    emergency_number: str = "112"


class ComfortIn(BaseModel):
    text_size: str | None = None
    high_contrast: bool | None = None
    captions: bool | None = None
    listen_pause: float | None = Field(default=None, ge=0.8, le=5)
    emergency_number: str | None = Field(default=None, max_length=20)


def read_comfort(db: Session) -> Comfort:
    p = store.get_profile(db)
    d = Comfort()
    return Comfort(
        text_size=p.text_size if p.text_size in TEXT_SIZES else d.text_size,
        high_contrast=p.high_contrast if p.high_contrast is not None else d.high_contrast,
        captions=p.captions if p.captions is not None else d.captions,
        listen_pause=p.listen_pause or d.listen_pause,
        emergency_number=p.emergency_number or d.emergency_number,
    )


PHONE = re.compile(r"^\+?[0-9][0-9 ()-]{1,38}$")


@private.get("/comfort", response_model=Comfort)
def get_comfort(db: Session = Depends(get_db)):
    return read_comfort(db)


@private.put("/comfort", response_model=Comfort)
def change_comfort(body: ComfortIn, db: Session = Depends(get_db)):
    p = store.get_profile(db)
    if body.text_size is not None:
        if body.text_size not in TEXT_SIZES:
            raise HTTPException(status_code=400, detail="Text size: normal, large or largest.")
        p.text_size = body.text_size
    if body.emergency_number is not None:
        number = body.emergency_number.strip()
        if not PHONE.match(number):
            raise HTTPException(status_code=400, detail="That doesn't look like a phone number.")
        p.emergency_number = number
    for field in ("high_contrast", "captions", "listen_pause"):
        if getattr(body, field) is not None:
            setattr(p, field, getattr(body, field))
    db.commit()
    return read_comfort(db)


# ---------------------------------------------------------------- contacts
class ContactIn(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    relation: str = Field(default="", max_length=60)
    phone: str = Field(min_length=2, max_length=40)
    emergency: bool = False


class ContactOut(ContactIn):
    id: str


def _contact_out(c: Contact) -> ContactOut:
    return ContactOut(id=c.id, name=c.name, relation=c.relation, phone=c.phone, emergency=c.emergency)


def list_contacts(db: Session) -> list[Contact]:
    return list(db.scalars(select(Contact).where(Contact.user_id == users.user_id())
                           .order_by(Contact.emergency.desc(), Contact.created_at)))


def _check_phone(phone: str) -> str:
    phone = phone.strip()
    if not PHONE.match(phone):
        raise HTTPException(status_code=400, detail="That doesn't look like a phone number.")
    return phone


@private.get("/contacts", response_model=list[ContactOut])
def contacts(db: Session = Depends(get_db)):
    return [_contact_out(c) for c in list_contacts(db)]


@private.post("/contacts", response_model=ContactOut)
def add_contact(body: ContactIn, db: Session = Depends(get_db)):
    if len(list_contacts(db)) >= 50:
        raise HTTPException(status_code=400, detail="That's a lot of contacts! Remove one first.")
    c = Contact(user_id=users.user_id(), name=" ".join(body.name.split()), relation=" ".join(body.relation.split()),
                phone=_check_phone(body.phone), emergency=body.emergency)
    db.add(c)
    db.commit()
    return _contact_out(c)


def _own_contact(db: Session, contact_id: str) -> Contact:
    c = db.get(Contact, contact_id)
    if c is None or c.user_id != users.user_id():
        raise HTTPException(status_code=404, detail="That contact isn't there any more.")
    return c


@private.put("/contacts/{contact_id}", response_model=ContactOut)
def change_contact(contact_id: str, body: ContactIn, db: Session = Depends(get_db)):
    c = _own_contact(db, contact_id)
    c.name, c.relation = " ".join(body.name.split()), " ".join(body.relation.split())
    c.phone, c.emergency = _check_phone(body.phone), body.emergency
    db.commit()
    return _contact_out(c)


@private.delete("/contacts/{contact_id}")
def remove_contact(contact_id: str, db: Session = Depends(get_db)):
    db.delete(_own_contact(db, contact_id))
    db.commit()
    return {"ok": True}


# ---------------------------------------------------------------- your data
@private.get("/account/export")
def export_everything(db: Session = Depends(get_db)):
    """Everything Milo keeps about this account, as one file to download."""
    uid = users.user_id()
    user = db.get(User, uid)
    profile = store.get_profile(db)
    plans = db.scalars(select(Plan).where(Plan.user_id == uid)).all()

    def row(obj, skip=("user_id",)):
        return {c.name: (v.isoformat() if hasattr(v, "isoformat") else v)
                for c in obj.__table__.columns if c.name not in skip for v in [getattr(obj, c.name)]}

    return {
        "exported_at": datetime.now(timezone.utc).isoformat(),
        "account": {"username": user.username, "created_at": user.created_at.isoformat()},
        "profile": row(profile, skip=("user_id", "id")),
        "memories": [row(m) for m in store.list_memories(db)],
        "plans": [row(p) for p in plans],
        "plan_days": [row(d) for d in db.scalars(select(PlanDay).where(PlanDay.plan_id.in_([p.id for p in plans])))],
        "contacts": [row(c) for c in list_contacts(db)],
        "follow_ups": [row(f) for f in db.scalars(select(FollowUp).where(FollowUp.user_id == uid))],
        "conversations_started_by_milo": [row(s) for s in db.scalars(select(SpokeUp).where(SpokeUp.user_id == uid))],
    }


class DeleteIn(BaseModel):
    password: str = Field(max_length=200)


@private.post("/account/delete")
def delete_account(body: DeleteIn, db: Session = Depends(get_db)):
    """Delete the account and everything in it. Needs the password, so it can't happen by accident."""
    uid = users.user_id()
    user = db.get(User, uid)
    if not users.check_password(body.password, user.password_hash):
        raise HTTPException(status_code=400, detail="That password isn't right.")
    plan_ids = [p.id for p in db.scalars(select(Plan).where(Plan.user_id == uid))]
    db.execute(delete(PlanDay).where(PlanDay.plan_id.in_(plan_ids)))
    for table in (Plan, Memory, FollowUp, SpokeUp, Contact, Profile):
        db.execute(delete(table).where(table.user_id == uid))
    db.execute(delete(LoginSession).where(LoginSession.user_id == uid))
    db.delete(user)
    db.commit()
    return {"ok": True}


# re-exported for Milo's tools
__all__ = ["public", "private", "list_contacts", "read_comfort", "planner", "proactive"]
