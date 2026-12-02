// The reminder pop-up. It checks every 30 seconds whether anything is due, on every screen.
// Two kinds:
//   - a plan with a time, shortly before it starts ("Doctor at 10:00, in 10 minutes")
//   - in the morning, the day's plans that have no time yet, with a button to ask Milo for a good time
// In Phase 7 Milo will also say reminders out loud.

import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import * as api from "../api";
import { useMilo } from "../data/MiloDataContext";
import type { Reminder } from "../types";
import { chime } from "../utils/chime";
import { displayTime } from "../utils/time";
import { medicineAnswer, reminderAnswer } from "../voice/understand";
import { PillIcon } from "./Icons";
import { useVoice } from "../voice/VoiceContext";

const CHECK_EVERY_MS = 30_000;

function whenText(r: Reminder): string {
  if (r.minutes_until > 1) return `in ${r.minutes_until} minutes`;
  if (r.minutes_until === 1) return "in 1 minute";
  if (r.minutes_until >= -1) return "now";
  return `started ${-r.minutes_until} minutes ago`;
}

function listText(items: string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

const keyOf = (r: Reminder) => `${r.plan_id}|${r.date}|${r.time ?? "morning"}`;

export default function ReminderBanner() {
  const { plansVersion, plansChanged, sendMessage, profile } = useMilo();
  const { announce, phase, started, stopTalking } = useVoice();
  const announced = useRef(new Set<string>());
  const navigate = useNavigate();
  const [due, setDue] = useState<Reminder[]>([]);
  const [busy, setBusy] = useState(false);
  const chimed = useRef(new Set<string>());

  const check = useCallback(async () => {
    try {
      const found = await api.fetchReminders();
      setDue(found);
      const fresh = found.filter((r) => !chimed.current.has(keyOf(r)));
      if (fresh.length) {
        fresh.forEach((r) => chimed.current.add(keyOf(r)));
        chime();
      }
    } catch {
      // Backend not running: nothing to show. The other screens explain that.
    }
  }, []);

  useEffect(() => {
    void check();
    const timer = window.setInterval(() => void check(), CHECK_EVERY_MS);
    const onFocus = () => void check();
    window.addEventListener("focus", onFocus);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
    };
  }, [check, plansVersion]);

  // Medicines first, then timed reminders; the morning ones are shown together in one card.
  const timed = [
    ...due.filter((r) => r.kind === "medication" || r.kind === "medication_check"),
    ...due.filter((r) => r.kind === "timed"),
  ];
  const morning = due.filter((r) => r.kind === "morning");
  const showing: Reminder[] = timed.length ? [timed[0]] : morning;
  const answer = async (action: "ok" | "snooze" | "done", minutes = 10, byVoice = false) => {
    if (!byVoice) stopTalking(); // pressed a button: no need to finish reading the reminder out
    setBusy(true);
    try {
      await Promise.all(showing.map((r) => api.answerReminder(r, action, minutes)));
      if (action === "snooze") {
        showing.forEach((r) => chimed.current.delete(keyOf(r)));
        announced.current.delete(showing.map(keyOf).join(","));
      }
      if (action === "done") plansChanged();
      await check();
    } finally {
      setBusy(false);
    }
  };

  const askForATime = async () => {
    const titles = showing.map((r) => r.title);
    await answer("ok");
    navigate("/chat");
    sendMessage(`When would be a good time today for ${listText(titles)}?`);
  };

  // Say the reminder out loud once, when Milo isn't busy, and listen for "okay", "later" or "done".
  const showingKey = showing.map(keyOf).join(",");
  useEffect(() => {
    if (!showing.length || !started || phase !== "idle" || announced.current.has(showingKey)) return;
    const name = profile.name ? `, ${profile.name}` : "";
    const first = showing[0];
    const medicine = `${first.title}${first.dose ? `, ${first.dose}` : ""}`;
    const text =
      first.kind === "medication"
        ? `${profile.name ? `${profile.name}, it's` : "It's"} time for your ${medicine}. Say taken when you've had it, or later.`
        : first.kind === "medication_check"
          ? `${profile.name ? `${profile.name}, have` : "Have"} you taken your ${first.title} yet? Say yes, not yet, or skip it today.`
          : first.kind === "morning"
        ? `Good morning${name}. Today you've got ${listText(showing.map((r) => r.title))}, with no time set yet. ` +
          `Would you like me to suggest a good time?`
        : `Just a reminder${name}. ${first.title} is at ${first.time}, ${whenText(first)}` +
          `${first.place ? `, at ${first.place}` : ""}. You can say okay, later, or done.`;
    void announce(text, (heard) => {
      if (first.kind === "medication" || first.kind === "medication_check") {
        const med = medicineAnswer(heard);
        if (med === "taken") void answer("done", 10, true);
        else if (med === "later") void answer("snooze", 10, true);
        else if (med === "skip") void answer("ok", 10, true);
        return med !== null;
      }
      const said = reminderAnswer(heard, first.kind === "morning");
      if (said === "ask") void askForATime();
      else if (said === "snooze") void answer("snooze", first.kind === "morning" ? 60 : 10, true);
      else if (said) void answer(said, 10, true);
      return said !== null; // anything else goes to Milo as a normal question
    }).then((done) => done && announced.current.add(showingKey));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showingKey, started, phase]);

  if (!showing.length) return null;

  const r0 = showing[0];
  if (r0.kind === "medication" || r0.kind === "medication_check") {
    const check = r0.kind === "medication_check";
    return (
      <div className="reminder reminder--medicine" role="alertdialog" aria-labelledby="reminder-title" aria-describedby="reminder-when">
        <p className="reminder__label"><PillIcon /> {check ? "Did you take it?" : "Time for your medicine"}</p>
        <p id="reminder-title" className="reminder__title">
          {r0.title}
          {r0.dose && <span className="reminder__dose"> · {r0.dose}</span>}
        </p>
        <p id="reminder-when" className="reminder__when">
          {check ? `It was due at ${displayTime(r0.time!)}.` : `At ${displayTime(r0.time!)}.`}
        </p>
        <div className="reminder__buttons">
          <button className="button" onClick={() => answer("done")} disabled={busy}>Taken</button>
          <button className="button button--quiet" onClick={() => answer("snooze", 10)} disabled={busy}>Remind me in 10 minutes</button>
          <button className="button button--quiet" onClick={() => answer("ok")} disabled={busy}>{check ? "Skip today" : "OK"}</button>
        </div>
        {due.length > 1 && <p className="reminder__more">{due.length - 1} more after this</p>}
      </div>
    );
  }

  if (showing[0].kind === "morning") {
    return (
      <div className="reminder" role="alertdialog" aria-labelledby="reminder-title" aria-describedby="reminder-when">
        <p className="reminder__label">Today</p>
        <p id="reminder-title" className="reminder__title">{listText(showing.map((r) => r.title))}</p>
        <p id="reminder-when" className="reminder__when">
          {showing.length === 1 ? "There's no time set for this yet." : "There's no time set for these yet."}
        </p>
        <div className="reminder__buttons">
          <button className="button" onClick={askForATime} disabled={busy}>Ask Milo for a good time</button>
          <button className="button button--quiet" onClick={() => answer("ok")} disabled={busy}>OK</button>
          <button className="button button--quiet" onClick={() => answer("snooze", 60)} disabled={busy}>Remind me in an hour</button>
        </div>
      </div>
    );
  }

  const r = showing[0];
  return (
    <div className="reminder" role="alertdialog" aria-labelledby="reminder-title" aria-describedby="reminder-when">
      <p className="reminder__label">Reminder</p>
      <p id="reminder-title" className="reminder__title">
        {r.title} at {displayTime(r.time!)}
      </p>
      <p id="reminder-when" className="reminder__when">
        {whenText(r)}
        {r.place ? `, at ${r.place}` : ""}
      </p>
      <div className="reminder__buttons">
        <button className="button" onClick={() => answer("ok")} disabled={busy}>OK</button>
        <button className="button button--quiet" onClick={() => answer("snooze")} disabled={busy}>Remind me in 10 minutes</button>
        <button className="button button--quiet" onClick={() => answer("done")} disabled={busy}>Done</button>
      </div>
      {due.length > 1 && <p className="reminder__more">{due.length - 1} more after this</p>}
    </div>
  );
}
