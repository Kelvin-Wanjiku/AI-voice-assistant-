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
