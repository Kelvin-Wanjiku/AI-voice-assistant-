import { useEffect, useRef } from "react";
import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import NavBar from "./components/NavBar";
import MiloSays from "./components/MiloSays";
import ReminderBanner from "./components/ReminderBanner";
import StartMilo from "./components/StartMilo";
import TalkButton from "./components/TalkButton";
import SettingsScreen from "./screens/SettingsScreen";
import CallCard from "./components/CallCard";
import ChatScreen from "./screens/ChatScreen";
import HomeScreen from "./screens/HomeScreen";
import MyDayScreen from "./screens/MyDayScreen";

const TITLES: Record<string, string> = {
  "/": "Home",
  "/chat": "Chat",
  "/my-day": "My day",
  "/settings": "Settings",
};

export default function App() {
  const { pathname } = useLocation();
  const previousPath = useRef(pathname);

  // When the screen changes: update the browser tab title, go back to the top,
  // and move keyboard/screen-reader focus to the new screen's heading.
  // (Not on the very first load, so the first Tab press still reaches the menu.)
  useEffect(() => {
    document.title = `${TITLES[pathname] ?? (pathname.startsWith("/settings") ? "Settings" : "Milo")} · Milo`;
    if (previousPath.current === pathname) return;
    previousPath.current = pathname;
    window.scrollTo(0, 0);
    document.querySelector<HTMLElement>("main h1")?.focus();
  }, [pathname]);

  return (
    <div className="app">
      <NavBar />
      <ReminderBanner />
      <MiloSays />
      <CallCard />
      <main className="screen">
        <Routes>
          <Route path="/" element={<HomeScreen />} />
          <Route path="/chat" element={<ChatScreen />} />
          <Route path="/my-day" element={<MyDayScreen />} />
          <Route path="/settings" element={<SettingsScreen />} />
          <Route path="/settings/:section" element={<SettingsScreen />} />
          {/* The old address, from before Settings existed */}
          <Route path="/about-me" element={<Navigate to="/settings/about-me" replace />} />
          {/* Any unknown address goes back to Home */}
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
      {/* Home has its own big talk button; every other screen gets one at the bottom */}
      {pathname !== "/" && <TalkButton />}
      <StartMilo />
    </div>
  );
}
