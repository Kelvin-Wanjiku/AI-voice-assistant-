"""Milo's diary tools: see, add, change, remove and tick off plans, by talking."""

from datetime import date

from app import memory_store as store
from app import planner
from app.db import get_session_factory
from app.planner import PlanProblem


def _today() -> date:
    return planner.now().date()


def _clash_text(clashes, today: date) -> str:
    if not clashes:
        return ""
    names = "; ".join(planner.describe(c, today, with_id=False) for c in clashes)
    return f" It clashes with: {names}. Tell the person and ask what they'd like to do."


def _int_or_none(value):
    if value in (None, "", "null"):
        return None
    try:
        return int(value)
    except (TypeError, ValueError):
        raise PlanProblem(f"\"{value}\" isn't a number of minutes.") from None


def see_plans(args: dict) -> tuple[str, str]:
    today = _today()
    first = planner.parse_day(args.get("day") or "today", today)
    days = max(1, min(_int_or_none(args.get("days")) or 1, 14))
    with get_session_factory()() as db:
        found = planner.plans_between(db, first, days)
    lines = []
    for day, views in found.items():
        label = planner.say_day(day, today).capitalize()
        lines.append(f"{label}:" if views else f"{label}: nothing planned.")
        lines += [f"- {planner.describe(v, today)}" for v in views]
    span = planner.say_day(first, today) + (f" and the {days - 1} days after" if days > 1 else "")
    return f"Looked at your plans for {span}", "\n".join(lines)


def add(args: dict) -> tuple[str, str]:
    today = _today()
    day = planner.parse_day(args.get("date"), today)
    time = planner.parse_time(args.get("time"))
    remind = args.get("remind_before", planner.USE_DEFAULT)
    if remind in (None, ""):
        remind = planner.USE_DEFAULT
    with get_session_factory()() as db:
        view, clashes = planner.add_plan(
            db, str(args.get("title") or ""), day, time, _int_or_none(args.get("duration_minutes")),
            args.get("note"), str(args.get("repeat") or "none"), _int_or_none(remind), source="chat", today=today,
            place=args.get("place"), kind=str(args.get("kind") or "plan"), dose=args.get("dose"),
        )
    if view.merged:
        text = f"{view.merged} Now (local time): {planner.describe(view, today)}.{_clash_text(clashes, today)}"
        return f"Updated your plans: {planner.describe(view, today, with_id=False)}", text
    text = f"Added (local time): {planner.describe(view, today)}.{_clash_text(clashes, today)}"
    if not view.time:
        text += " It has no time yet: Milo will remind them in the morning and can suggest a good time."
    return f"Added to your plans: {planner.describe(view, today, with_id=False)}", text


def change(args: dict) -> tuple[str, str]:
    today = _today()
    changes = {}
    if args.get("title"):
        changes["title"] = str(args["title"])
    if args.get("date"):
        changes["day"] = planner.parse_day(args["date"], today)
    if "time" in args:
        changes["time"] = planner.parse_time(args.get("time"))
    for key in ("duration_minutes", "remind_before"):
        if key in args:
            changes[key] = _int_or_none(args.get(key))
    if "note" in args:
        changes["note"] = args.get("note") or None
    if "dose" in args:
        changes["dose"] = args.get("dose") or None
    if "place" in args:
        changes["place"] = (args.get("place") or "").strip()[:120] or None
    if args.get("repeat"):
        changes["repeat"] = str(args["repeat"])
    with get_session_factory()() as db:
        view, clashes = planner.update_plan(db, str(args.get("plan_id") or ""), **changes)
    text = f"Changed. Now (local time): {planner.describe(view, today)}.{_clash_text(clashes, today)}"
    return f"Changed a plan: {planner.describe(view, today, with_id=False)}", text


def remove(args: dict) -> tuple[str, str]:
    today = _today()
    with get_session_factory()() as db:
        view = planner.delete_plan(db, str(args.get("plan_id") or ""))
    what = planner.describe(view, today, with_id=False)
    return f"Removed from your plans: {what}", f"Removed: {what}."


def mark_done(args: dict) -> tuple[str, str]:
    today = _today()
    day = planner.parse_day(args.get("date") or "today", today)
    with get_session_factory()() as db:
        view = planner.set_done(db, str(args.get("plan_id") or ""), day, True)
    return f"Ticked off: {view.title}", f"Marked as done: {planner.describe(view, today, with_id=False)}."


def set_default_reminder(args: dict) -> tuple[str, str]:
    raw = args.get("minutes_before")
    minutes = None if raw in (None, "", "none", -1) else _int_or_none(raw)
    update_existing = args.get("update_existing", True) not in (False, "false", "no")
    with get_session_factory()() as db:
        changed = planner.set_default_reminder(db, minutes, update_existing)
    setting = "no reminder" if minutes is None else "at the time" if minutes == 0 else f"{minutes} minutes before"
    text = f"Default reminder is now: {setting}. "
    text += f"{changed} existing plan(s) changed to match." if update_existing else "Existing plans were left as they were."
    return f"Default reminder: {setting}", text


def set_chat_times(args: dict) -> tuple[str, str]:
    """When Milo may start a conversation by itself."""
    from app import proactive

    changes = {}
    if args.get("when"):
        changes["initiative"] = args["when"]
    if args.get("start"):
        changes["initiative_from"] = args["start"]
    if args.get("end"):
        changes["initiative_until"] = args["end"]
    for arg, key in (("morning_checkin", "morning_time"), ("evening_chat", "evening_time")):
        if args.get(arg):
            changes[key] = None if str(args[arg]).lower() in ("off", "none", "no") else args[arg]
    for key in ("quiet_chat_hours", "weather_warnings", "follow_ups"):
        if args.get(key) is not None:
            changes[key] = args[key]
    with get_session_factory()() as db:
        try:
            settings = proactive.change_settings(db, **changes)
        except (proactive.SettingProblem, ValueError) as exc:
            raise PlanProblem(str(exc)) from exc
    return "Changed when Milo starts a chat", "Saved. Now: " + proactive.describe_settings(settings)


# ---------------------------------------------------------------- contacts (Phase 9)
def _find_contact(db, who: str):
    from app.routes.account import list_contacts

    wanted = " ".join(str(who or "").lower().split())
    contacts = list_contacts(db)
    if wanted in ("emergency", "help", "emergency contact"):
        return next((c for c in contacts if c.emergency), None), contacts
    for c in contacts:
        if wanted and (wanted in c.name.lower() or wanted == c.relation.lower() or c.relation.lower() in wanted.split()):
            return c, contacts
    return None, contacts


def see_contacts(args: dict) -> tuple[str, str]:
    from app.routes.account import list_contacts

    with get_session_factory()() as db:
        contacts = list_contacts(db)
        number = store.get_profile(db).emergency_number or "112"
    if not contacts:
        return "Checked your contacts", f"No contacts saved yet (they can add them in Settings). Emergency number: {number}."
    lines = [f"{c.name}" + (f" ({c.relation})" if c.relation else "") + (" [emergency contact]" if c.emergency else "") for c in contacts]
    return "Checked your contacts", "Contacts: " + "; ".join(lines) + f". Emergency number: {number}."


def call_contact(args: dict) -> tuple[str, str, dict | None]:
    """Offers a big "Call" button on screen. Milo never phones anyone by itself."""
    who = str(args.get("who") or "")
    with get_session_factory()() as db:
        if who.strip().lower() in ("112", "999", "911", "ambulance", "emergency services", "police", "fire"):
            number = store.get_profile(db).emergency_number or "112"
            return ("Ready to call the emergency number",
                    f"A big button to call {number} is now on the screen. Tell them to press it, or call {number} on any phone.",
                    {"type": "call", "name": "Emergency services", "phone": number, "emergency": True})
        contact, contacts = _find_contact(db, who)
    if contact is None:
        names = ", ".join(c.name for c in contacts) or "none saved yet"
        return "Looked for a contact", f"No contact matches '{who}'. Saved contacts: {names}. They can add contacts in Settings.", None
    return (f"Ready to call {contact.name}",
            f"A big button to call {contact.name} ({contact.phone}) is now on the screen. Tell them to press it.",
            {"type": "call", "name": contact.name, "phone": contact.phone, "emergency": False})
