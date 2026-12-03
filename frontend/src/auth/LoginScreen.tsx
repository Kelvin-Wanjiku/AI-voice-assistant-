// The first screen: log in, or create an account. Big, simple, two tabs.

import { useEffect, useState, type FormEvent } from "react";
import Logo from "../components/Logo";
import { speaker } from "../voice/speaker";
import { miloFetch, saveLogin, type Login } from "./session";

type Tab = "login" | "signup";

export default function LoginScreen({ onLoggedIn }: { onLoggedIn: (login: Login) => void }) {
  const [tab, setTab] = useState<Tab>("login");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [stay, setStay] = useState(true);
  const [showPassword, setShowPassword] = useState(false);
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);

  // Nobody has an account yet (first time on this Milo): start on "Create account".
  useEffect(() => {
    miloFetch("/api/auth/status")
      .then((r) => r.json())
      .then((s) => !s.has_accounts && setTab("signup"))
      .catch(() => {});
  }, []);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    speaker.unlock(); // this press also lets Milo speak straight away
    setBusy(true);
    setProblem("");
    try {
      const res = await miloFetch(tab === "login" ? "/api/auth/login" : "/api/auth/signup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password, name, stay_logged_in: stay }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setProblem(typeof body.detail === "string" ? body.detail : "That didn't work. Please try again.");
        return;
      }
      const login: Login = { token: body.token, username: body.username, name: body.name };
      saveLogin(login, stay);
      try {
        sessionStorage.setItem("milo.autostart", "1"); // no need to press "Start Milo" as well
      } catch {
        // fine
      }
      onLoggedIn(login);
    } catch {
      setProblem("Milo's backend isn't answering. Is it running?");
    } finally {
      setBusy(false);
    }
  };

  const switchTo = (t: Tab) => {
    setTab(t);
    setProblem("");
  };

  return (
    <main className="login">
      <div className="login__card">
        <p className="login__brand"><Logo /></p>
        <h1 className="login__title">{tab === "login" ? "Welcome back" : "Welcome to Milo"}</h1>
        <p className="login__lead">
          {tab === "login" ? "Log in to carry on where you left off." : "Make your own account. Your chats and plans stay private to you."}
        </p>

        <div className="tabs" role="tablist" aria-label="Log in or create an account">
          <button role="tab" aria-selected={tab === "login"} className={`tab ${tab === "login" ? "tab--on" : ""}`} onClick={() => switchTo("login")}>
            Log in
          </button>
          <button role="tab" aria-selected={tab === "signup"} className={`tab ${tab === "signup" ? "tab--on" : ""}`} onClick={() => switchTo("signup")}>
            Create account
          </button>
        </div>

        <form onSubmit={submit} className="login__form">
          {tab === "signup" && (
            <>
              <label htmlFor="login-name">What should Milo call you?</label>
              <input id="login-name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="given-name" maxLength={60} />
            </>
          )}
          <label htmlFor="login-username">Username or email</label>
          <input
            id="login-username"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            required
            autoFocus
          />
          <label htmlFor="login-password">Password</label>
          <div className="password">
            <input
              id="login-password"
              type={showPassword ? "text" : "password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete={tab === "login" ? "current-password" : "new-password"}
              required
              minLength={tab === "signup" ? 8 : undefined}
            />
            <button type="button" className="button button--quiet password__show" onClick={() => setShowPassword((s) => !s)}>
              {showPassword ? "Hide" : "Show"}
            </button>
          </div>
          {tab === "signup" && <p className="form-hint">At least 8 characters. A few words together is easy to remember.</p>}

          <label className="switch login__stay">
            <input type="checkbox" checked={stay} onChange={(e) => setStay(e.target.checked)} />
            <span>Stay logged in on this device</span>
          </label>

          {problem && <p className="form-message form-message--bad" role="alert">{problem}</p>}
          <button className="button login__submit" type="submit" disabled={busy}>
            {busy ? "One moment…" : tab === "login" ? "Log in" : "Create my account"}
          </button>
        </form>
      </div>
    </main>
  );
}
