// "Milo's voice" on About me: hear each voice and pick one, and choose how fast and how loud Milo talks.

import { useState } from "react";
import { useVoice } from "../voice/VoiceContext";

const SPEEDS = [
  { value: 0.8, label: "Slower" },
  { value: 0.9, label: "A little slower" },
  { value: 1.0, label: "Normal" },
  { value: 1.1, label: "A little faster" },
];
const VOLUMES = [
  { value: 0.6, label: "Quieter" },
  { value: 1.0, label: "Normal" },
  { value: 1.3, label: "Louder" },
  { value: 1.5, label: "Loudest" },
];

const nearest = (list: { value: number }[], v: number) =>
  list.reduce((best, o) => (Math.abs(o.value - v) < Math.abs(best.value - v) ? o : best)).value;

export default function VoicePanel() {
  const { settings, status, saveSettings, preview, say } = useVoice();
  const [message, setMessage] = useState<{ text: string; bad: boolean } | null>(null);

  const save = async (change: Parameters<typeof saveSettings>[0]) => {
    const error = await saveSettings(change);
    setMessage(error ? { text: error, bad: true } : { text: "Saved.", bad: false });
    return error;
  };

  const voices = status?.voices ?? [];
  const ownVoice = status?.speaking.engine === "milo";

  return (
    <section className="panel voice-panel" aria-labelledby="voice-title">
      <h2 id="voice-title" className="panel__title">Milo's voice</h2>

      {status && !ownVoice && (
        <p className="panel__note voice-panel__warning">
          Milo is using this computer's voice for now. {status.speaking.problem}
        </p>
      )}

      {ownVoice && voices.length > 0 && (
        <fieldset className="voice-choices">
          <legend>Choose a voice. Press “Hear it” to listen first.</legend>
          {voices.map((v) => (
            <div key={v.id} className={`voice-choice ${settings.voice === v.id ? "voice-choice--on" : ""}`}>
              <label className="voice-choice__pick">
                <input
                  type="radio"
                  name="voice"
                  value={v.id}
                  checked={settings.voice === v.id}
                  onChange={() => {
                    void save({ voice: v.id });
                    preview(v.id);
                  }}
                />
                <span>
                  <strong>{v.name}</strong>
                  <span className="voice-choice__about">{v.about}</span>
                </span>
              </label>
              <button type="button" className="button button--quiet" onClick={() => preview(v.id)} aria-label={`Hear ${v.name}`}>
                Hear it
              </button>
            </div>
          ))}
        </fieldset>
      )}

      <div className="voice-panel__row">
        <label htmlFor="voice-speed">How fast Milo talks</label>
        <select
          id="voice-speed"
          value={nearest(SPEEDS, settings.speed)}
          onChange={(e) => {
            const speed = Number(e.target.value);
            void save({ speed });
            preview(settings.voice, speed);
          }}
        >
          {SPEEDS.map((s) => (
            <option key={s.value} value={s.value}>{s.label}</option>
          ))}
        </select>
      </div>

      <div className="voice-panel__row">
        <label htmlFor="voice-volume">How loud</label>
        <select
          id="voice-volume"
          value={nearest(VOLUMES, settings.volume)}
          onChange={async (e) => {
            await save({ volume: Number(e.target.value) });
            preview(settings.voice);
          }}
        >
          {VOLUMES.map((s) => (
            <option key={s.value} value={s.value}>{s.label}</option>
          ))}
        </select>
      </div>

      <label className="switch">
        <input
          type="checkbox"
          checked={settings.voice_on}
          onChange={async (e) => {
            const on = e.target.checked;
            await save({ voice_on: on });
            if (on) void say("Okay, I'll talk out loud again.");
          }}
        />
        <span>Milo speaks its answers out loud</span>
      </label>
      <label className="switch">
        <input type="checkbox" checked={settings.keep_listening} onChange={(e) => void save({ keep_listening: e.target.checked })} />
        <span>After answering, Milo listens for your reply</span>
      </label>
      <label className="switch">
        <input
          type="checkbox"
          checked={settings.talk_to_interrupt}
          onChange={(e) => void save({ talk_to_interrupt: e.target.checked })}
        />
        <span>I can stop Milo by talking over it</span>
      </label>
      <p className="panel__note">
        Works best with headphones. With loud speakers, Milo might stop itself. You can always press the button to stop Milo.
      </p>

      {status && (
        <p className="panel__note">
          {status.listening.engine === "whisper"
            ? "Listening: Whisper, which is very good with all kinds of voices."
            : `Listening: this browser's own speech recognition. ${status.listening.problem}`}
        </p>
      )}
      {message && (
        <p className={`form-message ${message.bad ? "form-message--bad" : ""}`} role={message.bad ? "alert" : "status"}>
          {message.text}
        </p>
      )}
    </section>
  );
}
