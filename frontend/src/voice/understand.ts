// Understanding short spoken answers, like the reply to a reminder. Anything else goes to Milo as normal.

export type ReminderAnswer = "ok" | "snooze" | "done" | "ask" | null;

const clean = (text: string) => text.toLowerCase().replace(/[^a-z' ]/g, " ").replace(/\s+/g, " ").trim();

export function reminderAnswer(heard: string, morning: boolean): ReminderAnswer {
  const t = clean(heard);
  if (!t) return null;
  if (morning && /\b(good time|best time|when should|suggest|what time|help me)\b/.test(t)) return "ask";
  if (morning && /^(yes|yeah|yep|please|go on|sure|go ahead|why not)\b/.test(t)) return "ask";
  if (morning && /^(no|nope|not really|no thanks|no thank you)\b/.test(t)) return "ok";
  if (/\b(later|snooze|again|not now|not yet|in (a|an|ten|10|five|5|half|twenty) |few minutes|give me)\b/.test(t)) return "snooze";
  if (/\b(done|did it|i've done|i have done|finished|already|taken|took them|took it|completed)\b/.test(t)) return "done";
  if (/^(ok|okay|alright|all right|right|yes|yeah|yep|sure|fine|got it|thanks|thank you|lovely|great|will do|i know|noted)\b/.test(t))
    return "ok";
  return null;
}

/** "Stop", "be quiet", "that's enough": the person wants Milo to stop talking. */
export function wantsQuiet(heard: string): boolean {
  return /^(stop|stop talking|be quiet|quiet|shush|shh|that's enough|enough|never mind|nevermind|cancel)\b/.test(clean(heard));
}

export type MedicineAnswer = "taken" | "later" | "skip" | null;

/** Answers to "time for your tablet" / "have you taken it?". */
export function medicineAnswer(heard: string): MedicineAnswer {
  const t = clean(heard);
  if (!t) return null;
  if (/\b(not yet|later|in a (minute|bit|while)|in (ten|10|five|5) |remind me|give me|hang on|soon)\b/.test(t)) return "later";
  if (/\b(skip|not today|no more today|leave it|i won't|i will not|don't need)\b/.test(t)) return "skip";
  if (/\b(taken|took|had it|had them|done|just did|yes|yeah|yep|i have|i did|all done|swallowed)\b/.test(t)) return "taken";
  if (/^(no|nope)\b/.test(t)) return "later";
  return null;
}
