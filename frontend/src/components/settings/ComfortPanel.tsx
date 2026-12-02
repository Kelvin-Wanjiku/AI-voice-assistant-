// Settings → Hearing and eyesight: text size, high contrast, captions, and how long Milo waits while you speak.

import { useState } from "react";
import { Link } from "react-router-dom";
import { useComfort, type Comfort } from "../../data/Comfort";

const SIZES: { value: Comfort["text_size"]; label: string }[] = [
  { value: "normal", label: "Normal" },
  { value: "large", label: "Large" },
  { value: "largest", label: "Largest" },
];
const PAUSES = [
  { value: 1.2, label: "A short pause (I talk quickly)" },
  { value: 1.6, label: "A normal pause" },
  { value: 2.5, label: "A longer pause (I take my time)" },
  { value: 3.5, label: "A long pause" },
];

export default function ComfortPanel() {
  const { comfort, saveComfort } = useComfort();
  const [message, setMessage] = useState<{ text: string; bad: boolean } | null>(null);
  const save = async (change: Partial<Comfort>) => {
    const error = await saveComfort(change);
    setMessage(error ? { text: error, bad: true } : { text: "Saved.", bad: false });
  };

  return (
    <>
      <section className="panel" aria-labelledby="eyes-title">
        <h2 id="eyes-title" className="panel__title">Eyesight</h2>
        <fieldset className="choice-list choice-list--row">
          <legend className="settings-legend">Text size</legend>
          {SIZES.map((s) => (
            <label key={s.value} className={`choice choice--size choice--${s.value} ${comfort.text_size === s.value ? "choice--on" : ""}`}>
              <input type="radio" name="text-size" checked={comfort.text_size === s.value} onChange={() => void save({ text_size: s.value })} />
              <span><strong>{s.label}</strong></span>
            </label>
          ))}
        </fieldset>
        <label className="switch">
          <input type="checkbox" checked={comfort.high_contrast} onChange={(e) => void save({ high_contrast: e.target.checked })} />
          <span>Extra contrast (darker text, stronger lines)</span>
        </label>
      </section>

      <section className="panel" aria-labelledby="ears-title">
        <h2 id="ears-title" className="panel__title">Hearing</h2>
        <label className="switch">
          <input type="checkbox" checked={comfort.captions} onChange={(e) => void save({ captions: e.target.checked })} />
          <span>Show Milo's words on screen while it talks</span>
        </label>
        <p className="panel__note">
          Milo's loudness, speed and voice are under <Link to="/settings/voice" className="text-link">Milo's voice</Link>.
        </p>
      </section>

      <section className="panel" aria-labelledby="speaking-title">
        <h2 id="speaking-title" className="panel__title">When I'm speaking</h2>
        <label htmlFor="listen-pause" className="settings-label">How long Milo waits before answering</label>
        <select id="listen-pause" value={comfort.listen_pause} onChange={(e) => void save({ listen_pause: Number(e.target.value) })}>
          {PAUSES.map((p) => (
            <option key={p.value} value={p.value}>{p.label}</option>
          ))}
        </select>
        <p className="panel__note">If Milo answers before you've finished, choose a longer pause.</p>
      </section>
      {message && (
        <p className={`form-message ${message.bad ? "form-message--bad" : ""}`} role={message.bad ? "alert" : "status"}>
          {message.text}
        </p>
      )}
    </>
  );
}
