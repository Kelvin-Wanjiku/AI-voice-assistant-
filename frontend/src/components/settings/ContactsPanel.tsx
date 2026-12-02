// Settings → Contacts and emergency: people to call with one press, and the emergency number.

import { useEffect, useState, type FormEvent } from "react";
import * as api from "../../api";
import { useComfort } from "../../data/Comfort";
import type { Contact } from "../../types";

const EMPTY = { name: "", relation: "", phone: "", emergency: false };

export default function ContactsPanel() {
  const { comfort, saveComfort } = useComfort();
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [editing, setEditing] = useState<string | "new" | null>(null);
  const [form, setForm] = useState(EMPTY);
  const [message, setMessage] = useState<{ text: string; bad: boolean } | null>(null);
  const [number, setNumber] = useState(comfort.emergency_number);
  useEffect(() => setNumber(comfort.emergency_number), [comfort.emergency_number]);

  const load = () => api.fetchContacts().then(setContacts).catch(() => setMessage({ text: "Couldn't load your contacts.", bad: true }));
  useEffect(() => void load(), []);

  const startEdit = (c: Contact | null) => {
    setEditing(c ? c.id : "new");
    setForm(c ? { name: c.name, relation: c.relation, phone: c.phone, emergency: c.emergency } : EMPTY);
    setMessage(null);
  };

  const save = async (e: FormEvent) => {
    e.preventDefault();
    try {
      if (editing === "new") await api.addContact(form);
      else if (editing) await api.changeContact(editing, form);
      setEditing(null);
      setMessage({ text: "Saved.", bad: false });
      await load();
    } catch (err) {
      setMessage({ text: err instanceof Error ? err.message : "Couldn't save that.", bad: true });
    }
  };

  const remove = async (c: Contact) => {
    if (!window.confirm(`Remove ${c.name} from your contacts?`)) return;
    await api.removeContact(c.id).catch(() => {});
    await load();
  };

  const saveNumber = async (e: FormEvent) => {
    e.preventDefault();
    const error = await saveComfort({ emergency_number: number.trim() });
    setMessage(error ? { text: error, bad: true } : { text: "Saved.", bad: false });
  };

  return (
    <>
      <section className="panel" aria-labelledby="contacts-title">
        <h2 id="contacts-title" className="panel__title">People to call</h2>
        <p className="panel__note">
          They appear on Home with a big call button. You can also say “Milo, call my daughter”. Your emergency
          contact also appears on the help button.
        </p>
        {contacts.length === 0 && editing !== "new" && <p className="empty-note">No contacts yet.</p>}
        <ul className="contacts">
          {contacts.map((c) =>
            editing === c.id ? null : (
              <li key={c.id} className="contact-row">
                <span>
                  <strong>{c.name}</strong>
                  {c.relation && <span className="contact-row__relation"> · {c.relation}</span>}
                  {c.emergency && <span className="badge">Emergency contact</span>}
                  <span className="contact-row__phone">{c.phone}</span>
                </span>
                <span className="contact-row__buttons">
                  <button className="button button--quiet" onClick={() => startEdit(c)} aria-label={`Change ${c.name}`}>Change</button>
                  <button className="link-button" onClick={() => void remove(c)} aria-label={`Remove ${c.name}`}>Remove</button>
                </span>
              </li>
            ),
          )}
        </ul>
        {editing ? (
          <form className="contact-form" onSubmit={save}>
            <label htmlFor="contact-name">Name</label>
            <input id="contact-name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required maxLength={80} />
            <label htmlFor="contact-relation">Who they are (optional)</label>
            <input id="contact-relation" value={form.relation} onChange={(e) => setForm({ ...form, relation: e.target.value })}
              placeholder="For example, daughter, neighbour, doctor" maxLength={60} />
            <label htmlFor="contact-phone">Phone number</label>
            <input id="contact-phone" type="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} required maxLength={40} />
            <label className="switch">
              <input type="checkbox" checked={form.emergency} onChange={(e) => setForm({ ...form, emergency: e.target.checked })} />
              <span>Emergency contact (on the help button)</span>
            </label>
            <div className="form-buttons">
              <button className="button" type="submit">Save</button>
              <button className="button button--quiet" type="button" onClick={() => setEditing(null)}>Cancel</button>
            </div>
          </form>
        ) : (
          <button className="button" onClick={() => startEdit(null)}>Add a contact</button>
        )}
      </section>

      <form className="panel" onSubmit={saveNumber} aria-labelledby="emergency-title">
        <h2 id="emergency-title" className="panel__title">Emergency number</h2>
        <label htmlFor="emergency-number" className="settings-label">The number for an ambulance, police or fire</label>
        <div className="composer__row">
          <input id="emergency-number" type="tel" value={number} onChange={(e) => setNumber(e.target.value)} maxLength={20} />
          <button className="button" type="submit" disabled={number.trim() === comfort.emergency_number}>Save</button>
        </div>
        <p className="panel__note">112 works across Europe. In the UK it's 999, in the US 911.</p>
      </form>
      {message && (
        <p className={`form-message ${message.bad ? "form-message--bad" : ""}`} role={message.bad ? "alert" : "status"}>
          {message.text}
        </p>
      )}
    </>
  );
}
