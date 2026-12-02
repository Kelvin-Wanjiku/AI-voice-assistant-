"""Milo starting a conversation by itself (Phase 8).

The app asks every minute or so, while Milo is open and quiet: "Is there anything to say now?" This file decides.
In order of importance:
  1. weather warning: an outing in the next few hours and the forecast says ice, rain, snow, storms or strong wind
  2. morning check-in: good morning, how did you sleep, the weather, today's plans, one bit of news they'd like
  3. follow-up: something to ask about from an earlier chat ("How's your back today?")
  4. evening chat: how the day went, and what's on tomorrow
  5. quiet-time chat: after a long quiet spell, a gentle "fancy a chat?" with an idea that suits them

Milo only does this when the person allows it: any time, only between two times, or never (About me, or just
tell Milo). Each kind happens at most once a day (follow-ups once each), so Milo never nags.
Reminders for plans are separate: they come whatever this setting says.
"""

import logging
import re
from dataclasses import dataclass
from datetime import date, datetime, timedelta

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app import memory_store as store
from app import planner
from app.llm import complete
from app.models import FollowUp, Profile, SpokeUp
from app.personality import PERSONA
from app.tools import news, weather
from app.tools.http import LookupFailed
from app.users import user_id

log = logging.getLogger("milo.proactive")

DEFAULTS = {
    "initiative": "between",
    "initiative_from": "08:00",
    "initiative_until": "21:00",
    "evening_time": "19:00",
    "quiet_chat_hours": 3,
    "weather_warnings": True,
    "follow_ups": True,
}
MORNING_WINDOW = timedelta(hours=4)  # if Milo is opened late, the check-in can still happen until then
EVENING_WINDOW = timedelta(hours=3)
WARN_BEFORE = (timedelta(minutes=30), timedelta(hours=3))  # warn about outings starting in this window
GAP_BETWEEN = timedelta(minutes=20)  # at least this long between things Milo brings up by itself
FOLLOW_UP_AFTER_IDLE = 2  # minutes the person has been quiet before Milo asks a follow-up
MAX_QUIET_CHATS = 2  # per day
FOLLOW_UPS_EXPIRE = 3  # days: after that, an unasked follow-up is dropped

# Plans that probably mean going out, for weather warnings (plans with a place count too).
OUTDOOR_WORDS = re.compile(
    r"\b(walk|garden|park|match|game|football|golf|market|shop|shopping|church|bus|train|station|visit|visiting|"
    r"doctor|dentist|hospital|clinic|appointment|pharmacy|chemist|bank|post office|outing|trip|drive|fishing|"
    r"farm|field|cows|sheep|horses|hike|swim|run|bike|cycle|concert|theatre|cinema|restaurant|lunch out|dinner out|"
    r"fair|festival|funeral|wedding|party|club|library|hairdresser|barber|meeting)\b",
    re.I,
)
HHMM = re.compile(r"^([01]\d|2[0-3]):[0-5]\d$")


class SettingProblem(ValueError):
    pass


# ---------------------------------------------------------------- settings
@dataclass
class Initiative:
    initiative: str  # anytime, between, off
    initiative_from: str
    initiative_until: str
    morning_time: str | None  # None = no morning check-in
    evening_time: str | None  # None = no evening chat
    quiet_chat_hours: int  # 0 = off
    weather_warnings: bool
    follow_ups: bool


def read_settings(db: Session) -> Initiative:
    p = store.get_profile(db)
    evening = p.evening_time or DEFAULTS["evening_time"]
    return Initiative(
        initiative=p.initiative if p.initiative in ("anytime", "between", "off") else DEFAULTS["initiative"],
        initiative_from=p.initiative_from or DEFAULTS["initiative_from"],
        initiative_until=p.initiative_until or DEFAULTS["initiative_until"],
        morning_time=planner.morning_time(db),
        evening_time=None if evening == "off" else evening,
        quiet_chat_hours=p.quiet_chat_hours if p.quiet_chat_hours is not None else DEFAULTS["quiet_chat_hours"],
        weather_warnings=p.weather_warnings if p.weather_warnings is not None else DEFAULTS["weather_warnings"],
        follow_ups=p.follow_ups if p.follow_ups is not None else DEFAULTS["follow_ups"],
    )


def _time(value, label: str) -> str:
    try:
        text = planner.parse_time(str(value)) if value not in (None, "") else None
    except planner.PlanProblem:
        text = None
    if not text or not HHMM.match(text):
        raise SettingProblem(f"{label} should be a time like 08:00.")
    return text


def change_settings(db: Session, **changes) -> Initiative:
    """Change any of: initiative, initiative_from, initiative_until, morning_time, evening_time,
    quiet_chat_hours, weather_warnings, follow_ups. morning_time/evening_time None = off."""
    p: Profile = store.get_profile(db)
    if "initiative" in changes and changes["initiative"] is not None:
        mode = str(changes["initiative"]).lower().replace(" ", "")
        mode = {"always": "anytime", "any": "anytime", "never": "off", "none": "off"}.get(mode, mode)
        if mode not in ("anytime", "between", "off"):
            raise SettingProblem("Choose any time, between two times, or off.")
        p.initiative = mode
    if changes.get("initiative_from") is not None:
        p.initiative_from = _time(changes["initiative_from"], "The start time")
    if changes.get("initiative_until") is not None:
        p.initiative_until = _time(changes["initiative_until"], "The end time")
    if "morning_time" in changes:
        planner.set_morning_time(db, None if changes["morning_time"] in (None, "off") else _time(changes["morning_time"], "The morning time"))
    if "evening_time" in changes:
        p.evening_time = "off" if changes["evening_time"] in (None, "off") else _time(changes["evening_time"], "The evening time")
    if changes.get("quiet_chat_hours") is not None:
        hours = int(changes["quiet_chat_hours"])
        if not 0 <= hours <= 12:
            raise SettingProblem("Quiet-time chats: between 1 and 12 hours, or 0 for off.")
        p.quiet_chat_hours = hours
    for flag in ("weather_warnings", "follow_ups"):
        if changes.get(flag) is not None:
            setattr(p, flag, bool(changes[flag]))
    db.commit()
    return read_settings(db)


def allowed_now(s: Initiative, clock: str) -> bool:
    if s.initiative == "off":
        return False
    if s.initiative == "anytime":
        return True
    start, end = s.initiative_from, s.initiative_until
    return start <= clock < end if start <= end else (clock >= start or clock < end)  # e.g. 22:00 to 02:00


def describe_settings(s: Initiative) -> str:
    if s.initiative == "off":
        return "Milo only talks when the person talks first (reminders for plans still come)."
    when = "at any time" if s.initiative == "anytime" else f"between {s.initiative_from} and {s.initiative_until}"
    parts = [f"Milo may start a chat {when}"]
    parts.append(f"morning check-in at {s.morning_time}" if s.morning_time else "no morning check-in")
    parts.append(f"evening chat at {s.evening_time}" if s.evening_time else "no evening chat")
    parts.append(f"a gentle chat after {s.quiet_chat_hours} quiet hours" if s.quiet_chat_hours else "no quiet-time chats")
    return "; ".join(parts) + "."


# ---------------------------------------------------------------- follow-ups
def add_follow_up(db: Session, about: str, question: str, ask_on: date) -> FollowUp | None:
    about, question = " ".join(about.split())[:120], " ".join(question.split())[:200]
    if not about or not question:
        return None
    same = db.scalars(select(FollowUp).where(FollowUp.user_id == user_id(), FollowUp.asked_at.is_(None))).all()
    for f in same:  # one open follow-up per subject
        if f.about.lower() == about.lower() or planner.similar_titles(f.about, about):
            f.question, f.ask_on = question, ask_on
            db.commit()
            return f
    f = FollowUp(user_id=user_id(), about=about, question=question, ask_on=ask_on)
    db.add(f)
    db.commit()
    return f


def open_follow_ups(db: Session) -> list[FollowUp]:
    return list(db.scalars(select(FollowUp).where(FollowUp.user_id == user_id(), FollowUp.asked_at.is_(None)).order_by(FollowUp.ask_on)))


# ---------------------------------------------------------------- deciding
@dataclass
class SpeakUp:
    kind: str
    text: str
    key: str = ""


def _done_today(db: Session, kind: str, day: date, key: str | None = None) -> int:
    q = select(SpokeUp).where(SpokeUp.user_id == user_id(), SpokeUp.kind == kind, SpokeUp.day == day)
    if key is not None:
        q = q.where(SpokeUp.key == key)
    return len(db.scalars(q).all())


def _last_spoke(db: Session) -> datetime | None:
    last = db.scalars(select(SpokeUp).where(SpokeUp.user_id == user_id()).order_by(SpokeUp.at.desc()).limit(1)).first()
    return last.at if last else None


def _within(clock_time: datetime, start: str | None, window: timedelta) -> bool:
    if not start:
        return False
    begin = datetime.combine(clock_time.date(), datetime.strptime(start, "%H:%M").time())
    return begin <= clock_time < begin + window


def _goes_out(view) -> bool:
    return bool(view.place) or bool(OUTDOOR_WORDS.search(view.title or "")) or bool(OUTDOOR_WORDS.search(view.note or ""))


def _place(profile: Profile) -> weather.Place | None:
    if profile.town and profile.latitude is not None and profile.longitude is not None:
        return weather.Place(profile.town, profile.latitude, profile.longitude, "auto")
    return None


def what_to_say(db: Session, idle_minutes: float, at: datetime | None = None) -> SpeakUp | None:
    """Whether Milo should start talking now, and what about. Records it, so it isn't said twice."""
    at = at or planner.now()
    s = read_settings(db)
    clock = at.strftime("%H:%M")
    if not allowed_now(s, clock):
        return None
    today = at.date()
    last = _last_spoke(db)
    rested = last is None or at - last >= GAP_BETWEEN
    profile = store.get_profile(db)

    found = None
    # 1. Weather warning before going out (comes even soon after something else: it's useful).
    if s.weather_warnings and (place := _place(profile)):
        found = _weather_warning(db, place, at)
    # 2. Morning check-in.
    if not found and rested and _within(at, s.morning_time, MORNING_WINDOW) and not _done_today(db, "morning", today):
        found = SpeakUp("morning", _morning(db, profile, at))
    # 3. A follow-up, once the person has been quiet for a moment (after the morning check-in, if there is one).
    if not found and rested and s.follow_ups and idle_minutes >= FOLLOW_UP_AFTER_IDLE:
        morning_first = s.morning_time and clock >= s.morning_time and _within(at, s.morning_time, MORNING_WINDOW)
        if not (morning_first and not _done_today(db, "morning", today)):
            found = _follow_up(db, profile, at)
    # 4. Evening chat.
    if not found and rested and _within(at, s.evening_time, EVENING_WINDOW) and not _done_today(db, "evening", today):
        found = SpeakUp("evening", _evening(db, profile, at))
    # 5. A chat after a long quiet spell.
    if (not found and s.quiet_chat_hours and idle_minutes >= s.quiet_chat_hours * 60
            and (last is None or at - last >= timedelta(hours=s.quiet_chat_hours))
            and _done_today(db, "quiet", today) < MAX_QUIET_CHATS):
        found = SpeakUp("quiet", _quiet(db, profile, at))

    if found:
        db.add(SpokeUp(user_id=user_id(), kind=found.kind, day=today, key=found.key, at=at, text=found.text[:1000]))
        if found.kind == "morning":
            _morning_covers_untimed_plans(db, today)
        db.commit()
    return found


def _weather_warning(db: Session, place, at: datetime) -> SpeakUp | None:
    for view in planner.plans_on(db, at.date()):
        if view.done or not view.time or not _goes_out(view):
            continue
        starts = datetime.combine(at.date(), datetime.strptime(view.time, "%H:%M").time())
        if not (WARN_BEFORE[0] <= starts - at <= WARN_BEFORE[1]):
            continue
        if _done_today(db, "weather", at.date(), key=view.id):
            continue
        try:
            forecast = weather.weather_at(place, starts)
        except LookupFailed:
            return None
        if not forecast or not (worries := weather.concerns(forecast)):
            continue
        facts = (
            f"The person's plan: {view.title} at {view.time}" + (f", at {view.place}" if view.place else "") + ". "
            f"Forecast for then in {place.name}: {forecast['description']}, {round(forecast['temperature'] or 0)}°C"
            + (f", {forecast['rain_chance']}% chance of rain" if forecast.get("rain_chance") is not None else "")
            + (f", wind {round(forecast['wind'])} km/h" if forecast.get("wind") is not None else "")
            + f". Worth mentioning: {', '.join(worries)}."
        )
        text = _write(
            db, "weather",
            f"{facts}\nGently give them a heads-up about the weather for this outing, with one practical tip "
            "(good shoes for ice, an umbrella, a warm coat, leaving a little earlier, or asking for a lift). "
            "Don't tell them not to go. Two short sentences.",
            fallback=f"Just a heads-up about {view.title} at {view.time}: the forecast says {', '.join(worries)}. Take care when you go out.",
        )
        return SpeakUp("weather", text, key=view.id)
    return None


def _morning(db: Session, profile: Profile, at: datetime) -> str:
    facts = [planner.summary_for_milo(db, at.date(), days=1)]
    untimed = [v.title for v in planner.plans_on(db, at.date()) if not v.time and not v.done]
    if untimed:
        facts.append("Plans for today with no time yet: " + ", ".join(untimed) + ". Suggest a good time, considering the weather and their other plans.")
    if place := _place(profile):
        try:
            facts.append(weather.summary_for_milo(place))
        except LookupFailed:
            pass
    memories = [m.text for m in store.list_memories(db)]
    try:
        text, items = news.news_for_milo(None, memories)
        interest = [h for h in items if h.topic.lower() != "world"] or items
        if interest:
            facts.append(f"One headline they might like: [{interest[0].topic}] {interest[0].title}")
    except LookupFailed:
        pass
    name = profile.name or "there"
    return _write(
        db, "morning",
        "\n".join(facts) + "\n\nIt's the morning. Start the day with them: greet them by name, then in a few short spoken "
        "sentences mention the weather and what it means for them today, today's plans (if any), and the one headline "
        "if it suits them. End by asking how they slept or how they're feeling. At most five short sentences.",
        fallback=f"Good morning, {name}! I hope you slept well. How are you feeling today?",
    )


def _follow_up(db: Session, profile: Profile, at: datetime) -> SpeakUp | None:
    today = at.date()
    db.execute(delete(FollowUp).where(FollowUp.user_id == user_id(), FollowUp.asked_at.is_(None), FollowUp.ask_on < today - timedelta(days=FOLLOW_UPS_EXPIRE)))
    due = [f for f in open_follow_ups(db) if f.ask_on <= today]
    if not due:
        return None
    f = due[0]
    f.asked_at = at
    text = _write(
        db, "follow_up",
        f"Earlier, the person mentioned: {f.about}. You wanted to ask: \"{f.question}\"\n"
        "Ask about it now, warmly and naturally, as a friend who remembered. One or two short sentences.",
        fallback=f.question,
    )
    return SpeakUp("follow_up", text, key=f.id)


def _evening(db: Session, profile: Profile, at: datetime) -> str:
    today, tomorrow = at.date(), at.date() + timedelta(days=1)
    done = [v.title for v in planner.plans_on(db, today) if v.done]
    not_done = [v.title for v in planner.plans_on(db, today) if not v.done]
    plans_tomorrow = [planner.describe(v, today, with_id=False) for v in planner.plans_on(db, tomorrow)]
    facts = ["Tomorrow's plans: " + "; ".join(plans_tomorrow) + "." if plans_tomorrow else "Nothing is planned for tomorrow."]
    if done:
        facts.append("Done today: " + ", ".join(done) + ".")
    if not_done:
        facts.append("Today's plans not ticked off yet: " + ", ".join(not_done) + ".")
    return _write(
        db, "evening",
        "\n".join(facts) + "\n\nIt's the evening. Check in gently: ask how their day went (mention one of today's plans "
        "if there was one), and briefly say what's on tomorrow, if anything. If a plan isn't ticked off, you may ask "
        "whether they managed it. Three short sentences at most, ending with one question.",
        fallback="Good evening! How has your day been?",
    )


def _quiet(db: Session, profile: Profile, at: datetime) -> str:
    return _write(
        db, "quiet",
        "It's been quiet for a few hours. Gently offer a little company: suggest ONE concrete thing to chat about or do, "
        "based on what you know they enjoy (or the weather, or their plans). Make it easy to say no. Two short sentences.",
        fallback="It's been a quiet while. Would you like a little chat?",
    )


def _morning_covers_untimed_plans(db: Session, today: date) -> None:
    """The check-in talks about today's plans with no time, so the separate morning pop-up isn't needed."""
    for view in planner.plans_on(db, today):
        if not view.time and not view.done:
            planner.answer_reminder(db, view.id, today, "ok")


def _write(db: Session, kind: str, task: str, fallback: str) -> str:
    """Ask Milo's AI to say it in Milo's warm voice. If that fails, a plain sentence still works."""
    profile = store.get_profile(db)
    memories = [m.text for m in store.list_memories(db)] if profile.memory_enabled else []
    now = planner.now()
    system = (
        PERSONA
        + f"\nIt is {now.strftime('%A %d %B %Y, %H:%M')} (the person's local time)."
        + (f"\nThe person's name is {profile.name}." if profile.name else "")
        + ("\nWhat you remember about them:\n" + "\n".join(f"- {m}" for m in memories) if memories else "")
        + "\n\nYou are starting this conversation yourself; the person hasn't said anything yet. "
        "Write only what you'll say out loud: warm, natural and short. No lists, no symbols."
    )
    try:
        text = complete(system, [{"role": "user", "content": task}], max_tokens=400)
    except Exception as exc:  # the AI being busy must never stop Milo being friendly
        log.warning("Couldn't write the %s message (%s); using a simple one.", kind, exc.__class__.__name__)
        return fallback
    text = re.sub(r"\[[^\]]*\]", "", text or "").strip().strip('"')
    return text or fallback
