// When Milo's voice is switched off and Milo has something to say by itself (a morning check-in, say),
// it shows here instead, with a way to reply.

import { useNavigate } from "react-router-dom";
import { useVoice } from "../voice/VoiceContext";

export default function MiloSays() {
  const { unheard, dismissUnheard } = useVoice();
  const navigate = useNavigate();
  if (!unheard) return null;
  return (
    <div className="reminder milo-says" role="dialog" aria-labelledby="milo-says-title">
      <p id="milo-says-title" className="reminder__label">Milo says</p>
      <p className="milo-says__text">{unheard}</p>
      <div className="reminder__buttons">
        <button
          className="button"
          onClick={() => {
            dismissUnheard();
            navigate("/chat");
            window.setTimeout(() => document.getElementById("message")?.focus(), 100);
          }}
        >
          Reply
        </button>
        <button className="button button--quiet" onClick={dismissUnheard}>OK</button>
      </div>
    </div>
  );
}
