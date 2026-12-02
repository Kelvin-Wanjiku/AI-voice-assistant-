// On Home: a "Get help" button and quick call buttons for the person's contacts.
// "Get help" shows the emergency number and their emergency contact(s), each one press away.

import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import * as api from "../api";
import { useComfort } from "../data/Comfort";
import type { Contact } from "../types";
import { telLink } from "./CallCard";
import { HelpIcon, PhoneIcon } from "./Icons";

export default function HelpPanel() {
  const { comfort } = useComfort();
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    api.fetchContacts().then(setContacts).catch(() => {});
  }, []);
  const emergency = contacts.filter((c) => c.emergency);

  return (
    <section className="help" aria-labelledby="help-title">
      <h2 id="help-title" className="visually-hidden">Calls and help</h2>
      <button className="button button--danger help__button" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        <HelpIcon size={30} /> Get help
      </button>
      {open && (
        <div className="help__sheet" role="region" aria-label="Get help">
          <a className="button button--danger call-button" href={telLink(comfort.emergency_number)}>
            <PhoneIcon size={30} /> Call {comfort.emergency_number} (emergency)
          </a>
          {emergency.map((c) => (
            <a key={c.id} className="button call-button" href={telLink(c.phone)}>
              <PhoneIcon size={30} /> Call {c.name}
              {c.relation ? ` (${c.relation})` : ""}
            </a>
          ))}
          {emergency.length === 0 && (
            <p className="panel__note">
              Add a family member as your emergency contact in <Link to="/settings/contacts" className="text-link">Settings</Link>.
            </p>
          )}
          <p className="panel__note">On a computer, dial the number on your phone.</p>
        </div>
      )}
      {contacts.length > 0 && (
        <ul className="quick-calls" aria-label="Call someone">
          {contacts.slice(0, 4).map((c) => (
            <li key={c.id}>
              <a className="quick-call" href={telLink(c.phone)}>
                <span className="quick-call__icon" aria-hidden="true"><PhoneIcon size={24} /></span>
                <span>
                  <span className="quick-call__name">{c.name}</span>
                  <span className="quick-call__phone">{c.phone}</span>
                </span>
              </a>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
