"""Milo starting conversations by itself: "anything to say now?", and when Milo is allowed to."""

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app import proactive
from app.db import get_db

router = APIRouter(prefix="/proactive", tags=["proactive"])


class InitiativeOut(BaseModel):
    initiative: str  # "anytime", "between" or "off"
    initiative_from: str
    initiative_until: str
    morning_time: str | None  # null = no morning check-in
    evening_time: str | None  # null = no evening chat
    quiet_chat_hours: int  # 0 = off
    weather_warnings: bool
    follow_ups: bool


class InitiativeIn(BaseModel):
    initiative: str | None = None
    initiative_from: str | None = None
    initiative_until: str | None = None
    morning_time: str | None = "unchanged"  # "HH:MM", or null for off
    evening_time: str | None = "unchanged"
    quiet_chat_hours: int | None = None
    weather_warnings: bool | None = None
    follow_ups: bool | None = None


def out(s: proactive.Initiative) -> InitiativeOut:
    return InitiativeOut(**s.__dict__)


@router.get("/settings", response_model=InitiativeOut)
def get_settings(db: Session = Depends(get_db)):
    return out(proactive.read_settings(db))


@router.put("/settings", response_model=InitiativeOut)
def change(body: InitiativeIn, db: Session = Depends(get_db)):
    changes = body.model_dump()
    for key in ("morning_time", "evening_time"):
        if changes[key] == "unchanged":
            changes.pop(key)
    try:
        return out(proactive.change_settings(db, **changes))
    except (proactive.SettingProblem, ValueError) as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


class NextIn(BaseModel):
    idle_minutes: float = Field(default=0, ge=0)  # how long since the person last talked or typed


@router.post("/next")
def next_thing(body: NextIn, db: Session = Depends(get_db)):
    """Anything Milo would like to say now? {"kind": null} when not."""
    found = proactive.what_to_say(db, body.idle_minutes)
    if not found:
        return {"kind": None, "text": ""}
    return {"kind": found.kind, "text": found.text}


# ---------------------------------------------------------------- things Milo will ask about later
class FollowUpOut(BaseModel):
    id: str
    about: str
    question: str
    ask_on: str


@router.get("/follow-ups", response_model=list[FollowUpOut])
def list_follow_ups(db: Session = Depends(get_db)):
    return [FollowUpOut(id=f.id, about=f.about, question=f.question, ask_on=f.ask_on.isoformat())
            for f in proactive.open_follow_ups(db)]


@router.delete("/follow-ups/{follow_up_id}")
def forget_follow_up(follow_up_id: str, db: Session = Depends(get_db)):
    from app.models import FollowUp

    from app.users import user_id

    f = db.get(FollowUp, follow_up_id)
    if f is None or f.user_id != user_id():
        raise HTTPException(status_code=404, detail="Already gone.")
    db.delete(f)
    db.commit()
    return {"ok": True}
