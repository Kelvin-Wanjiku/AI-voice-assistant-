// The big button for talking to Milo. On Home it's large, in the middle of the screen;
// everywhere else it floats at the bottom, so it can always be found in the same place.
// Next to it, in large letters: what Milo heard and what Milo is saying (handy for the hard of hearing).

import { useEffect } from "react";
import { useVoice, type Phase } from "../voice/VoiceContext";
import { MicIcon } from "./Icons";
import { useComfort } from "../data/Comfort";

const LABELS: Record<Phase, { main: string; hint: string }> = {
  idle: { main: "Talk to Milo", hint: "" },
  listening: { main: "I'm listening…", hint: "Go ahead, I'm listening" },
  hearing: { main: "I'm listening…", hint: "Tap when you've finished" },
  understanding: { main: "Just a moment…", hint: "" },
  thinking: { main: "Thinking…", hint: "" },
  speaking: { main: "Milo is talking", hint: "Tap to stop and talk" },
};

export default function TalkButton({ big = false }: { big?: boolean }) {
  const { phase, level, heard, saying, notice, talk, stopTalking } = useVoice();
  const label = LABELS[phase];
  const { comfort } = useComfort();
  const active = phase !== "idle";

  // The Escape key stops Milo talking or listening.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && stopTalking();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [stopTalking]);

  const caption =
    phase === "speaking" && saying && comfort.captions
      ? { who: "Milo", text: saying }
      : (phase === "understanding" || phase === "thinking") && heard
        ? { who: "You said", text: heard }
        : null;

  return (
    <div className={`voice ${big ? "voice--big" : "voice--dock"} voice--${phase}`}>
      {(caption || notice) && (
        <div className="voice__caption" aria-live="polite">
          {caption && (
            <p>
              <span className="voice__who">{caption.who}:</span> {caption.text}
            </p>
          )}
          {notice && !active && <p className="voice__notice">{notice}</p>}
        </div>
      )}
      <button
        type="button"
        className="voice__button"
        onClick={talk}
        aria-label={label.hint ? `${label.main} ${label.hint}` : label.main}
        style={{ ["--level" as string]: String(phase === "hearing" || phase === "listening" ? level : 0) }}
      >
        <span className="voice__circle" aria-hidden="true">
          <span className="voice__ring" />
          <MicIcon size={big ? 52 : 36} />
        </span>
        <span className="voice__label">
          <span className="voice__main">{label.main}</span>
          {label.hint && <span className="voice__hint">{label.hint}</span>}
        </span>
      </button>
    </div>
  );
}
