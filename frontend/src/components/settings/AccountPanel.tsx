// Settings → Account: who's logged in, change password, log out, download everything, delete the account.

import { useState, type FormEvent } from "react";
import { clearLogin, currentLogin, miloFetch } from "../../auth/session";
import HelperSwitch from "./HelperSwitch";

async function post(path: string, body: unknown): Promise<string | null> {
  try {
    const res = await miloFetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    if (res.ok) return null;
    const data = await res.json().catch(() => ({}));
    return typeof data.detail === "string" ? data.detail : "That didn't work.";
  } catch {
    return "Milo's backend isn't answering. Is it running?";
  }
}

function loggedOut() {
  clearLogin();
  window.dispatchEvent(new Event("milo:logged-out"));
}

export default function AccountPanel() {
  const login = currentLogin();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [passwordMessage, setPasswordMessage] = useState<{ text: string; bad: boolean } | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deletePassword, setDeletePassword] = useState("");
  const [deleteError, setDeleteError] = useState("");

  const changePassword = async (e: FormEvent) => {
    e.preventDefault();
    const error = await post("/api/auth/password", { current, new: next });
    setPasswordMessage(error ? { text: error, bad: true } : { text: "Password changed.", bad: false });
    if (!error) {
      setCurrent("");
      setNext("");
    }
  };

  const logOut = async (everywhere: boolean) => {
    await post("/api/auth/logout", { everywhere });
    loggedOut();
  };

  const download = async () => {
    const res = await miloFetch("/api/account/export");
    const blob = new Blob([JSON.stringify(await res.json(), null, 2)], { type: "application/json" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = `milo-${login?.username ?? "data"}.json`;
    link.click();
    URL.revokeObjectURL(link.href);
  };

  const deleteAccount = async (e: FormEvent) => {
    e.preventDefault();
    const error = await post("/api/account/delete", { password: deletePassword });
    if (error) setDeleteError(error);
    else loggedOut();
  };

  return (
    <>
      <section className="panel" aria-labelledby="who-title">
        <h2 id="who-title" className="panel__title">Logged in as {login?.username}</h2>
        <div className="form-buttons">
          <button className="button" onClick={() => void logOut(false)}>Log out</button>
          <button className="button button--quiet" onClick={() => void logOut(true)}>Log out on all devices</button>
        </div>
      </section>

      <form className="panel" onSubmit={changePassword} aria-labelledby="password-title">
        <h2 id="password-title" className="panel__title">Change password</h2>
        <label htmlFor="pw-current">Current password</label>
        <input id="pw-current" type="password" value={current} onChange={(e) => setCurrent(e.target.value)} autoComplete="current-password" required />
        <label htmlFor="pw-new">New password (at least 8 characters)</label>
        <input id="pw-new" type="password" value={next} onChange={(e) => setNext(e.target.value)} autoComplete="new-password" minLength={8} required />
        <button className="button" type="submit">Change password</button>
        {passwordMessage && (
          <p className={`form-message ${passwordMessage.bad ? "form-message--bad" : ""}`} role={passwordMessage.bad ? "alert" : "status"}>
            {passwordMessage.text}
          </p>
        )}
      </form>

      <section className="panel" aria-labelledby="data-title">
        <h2 id="data-title" className="panel__title">Your information</h2>
        <p className="panel__note">Everything Milo keeps about you: memories, plans, contacts and settings. Never your password.</p>
        <button className="button button--quiet" onClick={() => void download()}>Download my information</button>
        {!deleting ? (
          <button className="link-button danger-link" onClick={() => setDeleting(true)}>Delete my account…</button>
        ) : (
          <form className="danger-box" onSubmit={deleteAccount}>
            <p><strong>This deletes your account and everything in it, for good.</strong> Type your password to confirm.</p>
            <label htmlFor="delete-password">Password</label>
            <input id="delete-password" type="password" value={deletePassword} onChange={(e) => setDeletePassword(e.target.value)} required />
            {deleteError && <p className="form-message form-message--bad" role="alert">{deleteError}</p>}
            <div className="form-buttons">
              <button className="button button--danger" type="submit">Delete everything</button>
              <button className="button button--quiet" type="button" onClick={() => setDeleting(false)}>Keep my account</button>
            </div>
          </form>
        )}
      </section>

      <HelperSwitch />
    </>
  );
}
