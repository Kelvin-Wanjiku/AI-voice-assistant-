"""The tables in Milo's database."""

import uuid
from datetime import date, datetime, timezone

from sqlalchemy import Boolean, Date, DateTime, Float, ForeignKey, Integer, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base


def now() -> datetime:
    return datetime.now(timezone.utc)


def new_id() -> str:
    return uuid.uuid4().hex[:12]


class User(Base):
    """An account (Phase 9). Each person's memories, plans, contacts and settings belong to their account."""

    __tablename__ = "users"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=new_id)
    username: Mapped[str] = mapped_column(String(80), unique=True, index=True)  # stored in lower case
    password_hash: Mapped[str] = mapped_column(String(200))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class LoginSession(Base):
    """A device that's logged in. Only a fingerprint (hash) of the key is kept, never the key itself."""

    __tablename__ = "login_sessions"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=new_id)
    user_id: Mapped[str] = mapped_column(String(32), ForeignKey("users.id"), index=True)
    token_hash: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    stay_logged_in: Mapped[bool] = mapped_column(Boolean, default=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class Profile(Base):
    """Basic facts and choices about the person. One row per account (before Phase 9: one row, id 1)."""

    __tablename__ = "profile"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[str | None] = mapped_column(String(32), nullable=True, index=True)
    name: Mapped[str] = mapped_column(String(60), default="")
    memory_enabled: Mapped[bool] = mapped_column(Boolean, default=True)

    # Home town, for the weather (Phase 5). Empty until the person sets it on About me.
    # New columns must allow "empty" (nullable), so older databases can be upgraded automatically.
    town: Mapped[str | None] = mapped_column(String(120), nullable=True, default="")
    latitude: Mapped[float | None] = mapped_column(Float, nullable=True)
    longitude: Mapped[float | None] = mapped_column(Float, nullable=True)

    # Default reminder for new plans, in minutes before (Phase 6). -1 = no reminder; empty = 15.
    default_reminder: Mapped[int | None] = mapped_column(Integer, nullable=True)
    # When to remind about the day's plans that have no time: "HH:MM"; "off"; empty = 09:00.
    morning_time: Mapped[str | None] = mapped_column(String(5), nullable=True)

    # Milo's voice (Phase 7). Empty = the default. See app/voice/speaker.py for the voices.
    voice: Mapped[str | None] = mapped_column(String(40), nullable=True)
    voice_speed: Mapped[float | None] = mapped_column(Float, nullable=True)
    voice_volume: Mapped[float | None] = mapped_column(Float, nullable=True)
    voice_on: Mapped[bool | None] = mapped_column(Boolean, nullable=True)  # Milo speaks its answers
    keep_listening: Mapped[bool | None] = mapped_column(Boolean, nullable=True)  # listen again after answering
    talk_to_interrupt: Mapped[bool | None] = mapped_column(Boolean, nullable=True)  # talking stops Milo

    # When Milo may start a conversation by itself (Phase 8). Empty = the default (see app/proactive.py).
    initiative: Mapped[str | None] = mapped_column(String(10), nullable=True)  # "anytime", "between" or "off"
    initiative_from: Mapped[str | None] = mapped_column(String(5), nullable=True)  # "HH:MM"
    initiative_until: Mapped[str | None] = mapped_column(String(5), nullable=True)
    evening_time: Mapped[str | None] = mapped_column(String(5), nullable=True)  # "HH:MM" or "off"
    quiet_chat_hours: Mapped[int | None] = mapped_column(Integer, nullable=True)  # 0 = off
    weather_warnings: Mapped[bool | None] = mapped_column(Boolean, nullable=True)
    follow_ups: Mapped[bool | None] = mapped_column(Boolean, nullable=True)

    # Hearing, eyesight and safety (Phase 9). Empty = the default (see app/routes/settings.py).
    text_size: Mapped[str | None] = mapped_column(String(10), nullable=True)  # "normal", "large", "largest"
    high_contrast: Mapped[bool | None] = mapped_column(Boolean, nullable=True)
    captions: Mapped[bool | None] = mapped_column(Boolean, nullable=True)  # show Milo's words while it speaks
    listen_pause: Mapped[float | None] = mapped_column(Float, nullable=True)  # seconds of quiet = "I've finished"
    emergency_number: Mapped[str | None] = mapped_column(String(20), nullable=True)  # e.g. "112"


class Memory(Base):
    """One thing Milo remembers, like "Has a farm and likes working on it"."""

    __tablename__ = "memories"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=new_id)
    user_id: Mapped[str | None] = mapped_column(String(32), nullable=True, index=True)
    category: Mapped[str] = mapped_column(String(40))
    text: Mapped[str] = mapped_column(String(200))
    source: Mapped[str] = mapped_column(String(20), default="chat")  # "chat" or "added" (typed on About me)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now, onupdate=now)


class Plan(Base):
    """Something on the person's day: an appointment, an activity or a routine like morning tablets."""

    __tablename__ = "plans"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=new_id)
    user_id: Mapped[str | None] = mapped_column(String(32), nullable=True, index=True)
    title: Mapped[str] = mapped_column(String(120))
    day: Mapped[date] = mapped_column(Date)  # the date, or the first date for repeating plans
    time: Mapped[str | None] = mapped_column(String(5), nullable=True)  # "HH:MM", or empty for "any time"
    duration_minutes: Mapped[int | None] = mapped_column(Integer, nullable=True)
    note: Mapped[str | None] = mapped_column(String(200), nullable=True)
    place: Mapped[str | None] = mapped_column(String(120), nullable=True)
    kind: Mapped[str | None] = mapped_column(String(12), nullable=True)  # "medication", or empty for a plan (Phase 9)
    dose: Mapped[str | None] = mapped_column(String(80), nullable=True)  # e.g. "one tablet", for medication  # where, e.g. "Old Trafford" or "Anna's house"
    repeat: Mapped[str] = mapped_column(String(10), default="none")  # "none", "daily" or "weekly"
    remind_before: Mapped[int | None] = mapped_column(Integer, nullable=True)  # minutes; empty = no reminder
    source: Mapped[str] = mapped_column(String(20), default="added")  # "chat" or "added" (on My day)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class PlanDay(Base):
    """What happened to a plan on one particular day: done, reminded, or snoozed.

    Kept separately so a repeating plan ("tablets every morning") can be done on Monday but not yet on Tuesday.
    """

    __tablename__ = "plan_days"
    __table_args__ = (UniqueConstraint("plan_id", "day", name="one_row_per_plan_per_day"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    plan_id: Mapped[str] = mapped_column(String(32), ForeignKey("plans.id", ondelete="CASCADE"), index=True)
    day: Mapped[date] = mapped_column(Date)
    done: Mapped[bool] = mapped_column(Boolean, default=False)
    reminded: Mapped[bool] = mapped_column(Boolean, default=False)
    rechecked: Mapped[bool | None] = mapped_column(Boolean, nullable=True)  # medication: "have you taken it?" asked
    snooze_until: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)  # local time


class FollowUp(Base):
    """Something to ask about later, like "How's your back today?" (Phase 8). Found by the memory keeper."""

    __tablename__ = "follow_ups"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=new_id)
    user_id: Mapped[str | None] = mapped_column(String(32), nullable=True, index=True)
    about: Mapped[str] = mapped_column(String(120))  # e.g. "sore back"
    question: Mapped[str] = mapped_column(String(200))  # e.g. "How's your back feeling today?"
    ask_on: Mapped[date] = mapped_column(Date)
    asked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class SpokeUp(Base):
    """Each time Milo started a conversation by itself, so it doesn't repeat itself (Phase 8)."""

    __tablename__ = "spoke_up"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=new_id)
    user_id: Mapped[str | None] = mapped_column(String(32), nullable=True, index=True)
    kind: Mapped[str] = mapped_column(String(20))  # morning, evening, follow_up, weather, quiet
    day: Mapped[date] = mapped_column(Date)
    key: Mapped[str] = mapped_column(String(80), default="")  # e.g. the plan or follow-up it was about
    at: Mapped[datetime] = mapped_column(DateTime)  # local time
    text: Mapped[str] = mapped_column(String(1000), default="")


class Contact(Base):
    """Family, friends, the doctor: people to call quickly (Phase 9)."""

    __tablename__ = "contacts"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=new_id)
    user_id: Mapped[str | None] = mapped_column(String(32), nullable=True, index=True)
    name: Mapped[str] = mapped_column(String(80))
    relation: Mapped[str] = mapped_column(String(60), default="")  # "daughter", "doctor", "neighbour"
    phone: Mapped[str] = mapped_column(String(40))
    emergency: Mapped[bool] = mapped_column(Boolean, default=False)  # called by the help button
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
