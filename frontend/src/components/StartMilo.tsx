// The welcome screen when Milo opens. One press starts Milo: browsers only allow sound
// (Milo's voice, the reminder chime) after the person has pressed something on the page.

import { useMilo } from "../data/MiloDataContext";
import { useVoice } from "../voice/VoiceContext";
import { greeting } from "../utils/time";

export default function StartMilo() {
  const { profile } = useMilo();
  const { started, start } = useVoice();
  if (started) return null;
  return (
    <div className="start" role="dialog" aria-modal="true" aria-labelledby="start-title">
      <div className="start__card">
        <p className="start__brand">Milo</p>
        <h1 id="start-title" className="start__title">
          {greeting()}
          {profile.name ? `, ${profile.name}` : ""}.
        </h1>
        <button className="button start__button" onClick={start} autoFocus>
          Start Milo
        </button>
        <p className="start__hint">Milo will say hello. Turn your sound up.</p>
      </div>
    </div>
  );
}
