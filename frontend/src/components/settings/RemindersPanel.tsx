// Settings → Reminders: how long before a plan Milo reminds you (new plans, and plans that still use the default).

import { useState } from "react";
import { useMilo } from "../../data/MiloDataContext";
import { REMINDERS } from "../PlanForm";

export default function RemindersPanel() {
  const { profile, saveDefaultReminder } = useMilo();
  const [reminderMessage, setReminderMessage] = useState<{ text: string; bad: boolean } | null>(null);
  const onReminderChange = async (value: string) => {
    const minutes = value === "null" ? null : Number(value);
    const { error, plansUpdated } = await saveDefaultReminder(minutes);
    setReminderMessage(
      error
        ? { text: error, bad: true }
        : { text: `Saved.${plansUpdated ? ` ${plansUpdated} of your plans changed to match.` : ""}`, bad: false },
    );
  };


  return (
    <>
      <div className="panel name-form">
        <label htmlFor="default-reminder" className="panel__title">Reminders for my plans</label>
        <select
          id="default-reminder"
          value={String(profile.defaultReminder)}
          onChange={(e) => void onReminderChange(e.target.value)}
        >
          {REMINDERS.map((r) => (
            <option key={r.label} value={String(r.value)}>{r.label}</option>
          ))}
          {!REMINDERS.some((r) => r.value === profile.defaultReminder) && (
            <option value={String(profile.defaultReminder)}>{profile.defaultReminder} minutes before</option>
          )}
        </select>
        <p className="panel__note">For plans with a time. Plans whose reminder you set yourself keep their own. You can also just tell Milo.</p>
        {reminderMessage && (
          <p className={`form-message ${reminderMessage.bad ? "form-message--bad" : ""}`} role={reminderMessage.bad ? "alert" : "status"}>
            {reminderMessage.text}
          </p>
        )}
      </div>

      <p className="panel__note settings-note">
        Medicines are reminded at the time you take them, and Milo asks again half an hour later if you haven't
        pressed “Taken”. Add a medicine on My day, or just tell Milo.
      </p>
    </>
  );
}
