// "When Milo starts a chat" on About me. The person decides whether Milo may speak up by itself:
// any time, only between two times, or only when they talk first. Plus what Milo may bring up.

import { useEffect, useState } from "react";
import * as api from "../api";
import { useMilo } from "../data/MiloDataContext";
import type { FollowUp, Initiative } from "../types";
import { dayLabel } from "../utils/time";

const HOURS = Array.from({ length: 24 }, (_, h) => `${String(h).padStart(2, "0")}:00`);
const MORNINGS = ["06:00", "07:00", "07:30", "08:00", "08:30", "09:00", "09:30", "10:00", "11:00"];
const EVENINGS = ["17:00", "18:00", "19:00", "19:30", "20:00", "21:00"];
const withValue = (list: string[], v: string | null) => (v && !list.includes(v) ? [...list, v].sort() : list);

export default function InitiativePanel() {
  const { plansVersion } = useMilo();
  const [s, setS] = useState<Initiative | null>(null);
  const [message, setMessage] = useState<{ text: string; bad: boolean } | null>(null);
  const [followUps, setFollowUps] = useState<FollowUp[]>([]);

  useEffect(() => {
    api.fetchInitiative().then(setS).catch(() => setMessage({ text: "Couldn't load this. Is Milo's backend running?", bad: true }));
    api.fetchFollowUps().then(setFollowUps).catch(() => {});
  }, [plansVersion]);

  const save = async (change: Partial<Initiative>) => {
    if (s) setS({ ...s, ...change });
    try {
      setS(await api.saveInitiative(change));
      setMessage({ text: "Saved.", bad: false });
    } catch (err) {
      setMessage({ text: err instanceof Error ? err.message : "Couldn't save that.", bad: true });
    }
  };

  const forget = async (f: FollowUp) => {
    setFollowUps((all) => all.filter((x) => x.id !== f.id));
    await api.forgetFollowUp(f.id).catch(() => {});
  };

  if (!s) {
    return (
      <section className="panel" aria-labelledby="initiative-title">
        <h2 id="initiative-title" className="panel__title">When Milo starts a chat</h2>
        {message && <p className="form-message form-message--bad" role="alert">{message.text}</p>}
      </section>
    );
  }
  const on = s.initiative !== "off";

  return (
    <section className="panel initiative" aria-labelledby="initiative-title">
      <h2 id="initiative-title" className="panel__title">When Milo starts a chat</h2>
      <p className="panel__note">
        Milo can say good morning, ask how things went, warn you about the weather before you go out, or offer a chat.
        You decide when. You can also just tell Milo, like “don't start chatting after eight”.
      </p>

      <fieldset className="choice-list">
        <legend className="visually-hidden">When Milo may start talking</legend>
        <label className={`choice ${s.initiative === "anytime" ? "choice--on" : ""}`}>
          <input type="radio" name="initiative" checked={s.initiative === "anytime"} onChange={() => void save({ initiative: "anytime" })} />
          <span><strong>Any time</strong><span className="choice__about">Whenever Milo is open.</span></span>
        </label>
        <label className={`choice ${s.initiative === "between" ? "choice--on" : ""}`}>
          <input type="radio" name="initiative" checked={s.initiative === "between"} onChange={() => void save({ initiative: "between" })} />
          <span><strong>Only between certain times</strong><span className="choice__about">Choose the times below.</span></span>
        </label>
        {s.initiative === "between" && (
          <div className="initiative__times">
            <label htmlFor="initiative-from">From</label>
            <select id="initiative-from" value={s.initiative_from} onChange={(e) => void save({ initiative_from: e.target.value })}>
              {withValue(HOURS, s.initiative_from).map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
            <label htmlFor="initiative-until">until</label>
            <select id="initiative-until" value={s.initiative_until} onChange={(e) => void save({ initiative_until: e.target.value })}>
              {withValue(HOURS, s.initiative_until).map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          </div>
        )}
        <label className={`choice ${s.initiative === "off" ? "choice--on" : ""}`}>
          <input type="radio" name="initiative" checked={s.initiative === "off"} onChange={() => void save({ initiative: "off" })} />
          <span>
            <strong>Only when I talk first</strong>
            <span className="choice__about">Milo stays quiet until you talk to it. Reminders for your plans still come.</span>
          </span>
        </label>
      </fieldset>

      {on && (
        <>
          <div className="voice-panel__row">
            <label htmlFor="morning-checkin">Morning check-in</label>
            <select id="morning-checkin" value={s.morning_time ?? "off"} onChange={(e) => void save({ morning_time: e.target.value === "off" ? null : e.target.value })}>
              {withValue(MORNINGS, s.morning_time).map((t) => <option key={t} value={t}>At {t}</option>)}
              <option value="off">No morning check-in</option>
            </select>
            <p className="panel__note">Good morning, the weather, today's plans (and a good time for ones with no time), and some news you'd like.</p>
          </div>
          <div className="voice-panel__row">
            <label htmlFor="evening-chat">Evening chat</label>
            <select id="evening-chat" value={s.evening_time ?? "off"} onChange={(e) => void save({ evening_time: e.target.value === "off" ? null : e.target.value })}>
              {withValue(EVENINGS, s.evening_time).map((t) => <option key={t} value={t}>At {t}</option>)}
              <option value="off">No evening chat</option>
            </select>
          </div>
          <div className="voice-panel__row">
            <label htmlFor="quiet-chat">When it's been quiet</label>
            <select id="quiet-chat" value={s.quiet_chat_hours} onChange={(e) => void save({ quiet_chat_hours: Number(e.target.value) })}>
              <option value={0}>Don't offer a chat</option>
              {[2, 3, 4, 6].map((h) => <option key={h} value={h}>Offer a chat after {h} quiet hours</option>)}
            </select>
          </div>
          <label className="switch">
            <input type="checkbox" checked={s.weather_warnings} onChange={(e) => void save({ weather_warnings: e.target.checked })} />
            <span>Warn me about the weather before I go out</span>
          </label>
          <label className="switch">
            <input type="checkbox" checked={s.follow_ups} onChange={(e) => void save({ follow_ups: e.target.checked })} />
            <span>Ask me later how things went</span>
          </label>
          {s.follow_ups && followUps.length > 0 && (
            <div className="follow-ups">
              <p className="panel__note">Milo plans to ask:</p>
              <ul>
                {followUps.map((f) => (
                  <li key={f.id}>
                    <span>
                      “{f.question}” <span className="follow-ups__when">{dayLabel(f.ask_on)}</span>
                    </span>
                    <button className="link-button" onClick={() => void forget(f)} aria-label={`Don't ask: ${f.question}`}>
                      Don't ask
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
      {!on && (
        <div className="voice-panel__row">
          <label htmlFor="morning-checkin">Plans with no time</label>
          <select id="morning-checkin" value={s.morning_time ?? "off"} onChange={(e) => void save({ morning_time: e.target.value === "off" ? null : e.target.value })}>
            {withValue(MORNINGS, s.morning_time).map((t) => <option key={t} value={t}>Remind me at {t}</option>)}
            <option value="off">Don't remind me</option>
          </select>
        </div>
      )}
      {message && (
        <p className={`form-message ${message.bad ? "form-message--bad" : ""}`} role={message.bad ? "alert" : "status"}>
          {message.text}
        </p>
      )}
    </section>
  );
}
