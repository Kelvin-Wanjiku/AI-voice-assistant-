// A big "Call Sara" button, when Milo was asked to ring someone, or in an emergency.
// Milo never phones by itself: the person presses the button. On a phone it opens the dialler;
// on a laptop the number is shown large, to dial on a phone.

import { useMilo } from "../data/MiloDataContext";
import { PhoneIcon } from "./Icons";

export function telLink(phone: string) {
  return `tel:${phone.replace(/[^\d+]/g, "")}`;
}

export default function CallCard() {
  const { callAction, setCallAction } = useMilo();
  if (!callAction) return null;
  const { name, phone, emergency } = callAction;
  return (
    <div className={`reminder call-card ${emergency ? "call-card--emergency" : ""}`} role="dialog" aria-labelledby="call-title">
      <p className="reminder__label">{emergency ? "Help" : "Call"}</p>
      <p id="call-title" className="reminder__title">{name}</p>
      <p className="call-card__number">{phone}</p>
      <div className="reminder__buttons">
        <a className={`button call-button ${emergency ? "button--danger" : ""}`} href={telLink(phone)} onClick={() => setCallAction(null)}>
          <PhoneIcon size={30} /> Call {name.split(" ")[0]}
        </a>
        <button className="button button--quiet" onClick={() => setCallAction(null)}>Not now</button>
      </div>
    </div>
  );
}
