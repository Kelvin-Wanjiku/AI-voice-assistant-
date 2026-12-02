// Shows the login screen until someone is logged in, then the app. Logging out (or a login running out)
// comes back here. Each account gets a fresh app, so nothing from one person shows for another.

import { useEffect, useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import LoginScreen from "./LoginScreen";
import { currentLogin, type Login } from "./session";

export default function AuthGate({ children }: { children: ReactNode }) {
  const [login, setLogin] = useState<Login | null>(currentLogin);
  const navigate = useNavigate();

  useEffect(() => {
    const loggedOut = () => setLogin(null);
    window.addEventListener("milo:logged-out", loggedOut);
    return () => window.removeEventListener("milo:logged-out", loggedOut);
  }, []);

  // After logging in, start on Home.
  const loggedIn = (l: Login) => {
    navigate("/", { replace: true });
    setLogin(l);
  };

  if (!login) return <LoginScreen onLoggedIn={loggedIn} />;
  return <div key={login.username}>{children}</div>;
}
