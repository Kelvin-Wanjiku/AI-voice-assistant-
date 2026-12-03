// Settings: one page of big buttons, each opening one part. One thing at a time, so nothing gets lost.

import { Link, Navigate, NavLink, useParams } from "react-router-dom";
import AppStatus from "../components/AppStatus";
import InitiativePanel from "../components/InitiativePanel";
import AccountPanel from "../components/settings/AccountPanel";
import ComfortPanel from "../components/settings/ComfortPanel";
import ContactsPanel from "../components/settings/ContactsPanel";
import RemindersPanel from "../components/settings/RemindersPanel";
import VoicePanel from "../components/VoicePanel";
import { BellIcon, ChatIcon, EyeIcon, HeartIcon, KeyIcon, PersonIcon, PhoneIcon, SpeakerIcon } from "../components/Icons";
import AboutMeScreen from "./AboutMeScreen";

const SECTIONS = [
  { id: "about-me", title: "About me", about: "Your name, town, and what Milo remembers", Icon: PersonIcon },
  { id: "voice", title: "Milo's voice", about: "Which voice, how fast, how loud", Icon: SpeakerIcon },
  { id: "comfort", title: "Hearing and eyesight", about: "Text size, contrast, captions, pauses", Icon: EyeIcon },
  { id: "contacts", title: "Contacts and emergency", about: "People to call, and the emergency number", Icon: PhoneIcon },
  { id: "reminders", title: "Reminders", about: "How early Milo reminds you", Icon: BellIcon },
  { id: "chats", title: "When Milo starts a chat", about: "Good morning, evening chats, and when", Icon: ChatIcon },
  { id: "account", title: "Account", about: "Log out, password, your information", Icon: KeyIcon },
  { id: "status", title: "Is everything working?", about: "For helpers", Icon: HeartIcon },
] as const;

function Section({ id }: { id: string }) {
  switch (id) {
    case "voice":
      return <VoicePanel />;
    case "comfort":
      return <ComfortPanel />;
    case "contacts":
      return <ContactsPanel />;
    case "reminders":
      return <RemindersPanel />;
    case "chats":
      return <InitiativePanel />;
    case "account":
      return <AccountPanel />;
    case "status":
      return <AppStatus />;
    default:
      return null;
  }
}

export default function SettingsScreen() {
  const { section } = useParams();
  const found = section ? SECTIONS.find((s) => s.id === section) : null;
  if (section && !found) return <Navigate to="/settings" replace />;

  // Wide screens: the list of sections on the left, the chosen one on the right.
  // Phones: the list, then one section at a time with "All settings" to go back.
  const menu = (
    <ul className="settings-menu">
      {SECTIONS.map(({ id, title, about, Icon }) => (
        <li key={id}>
          <NavLink to={`/settings/${id}`} className="settings-tile">
            <span className="settings-tile__icon" aria-hidden="true"><Icon /></span>
            <span>
              <span className="settings-tile__title">{title}</span>
              <span className="settings-tile__about">{about}</span>
            </span>
          </NavLink>
        </li>
      ))}
    </ul>
  );

  return (
    <div className={`settings ${found ? "settings--section" : "settings--home"}`}>
      <div className="settings__side">
        {/* One main heading per page: when a section is open, its own title is the heading. */}
        {found ? <p className="screen__title">Settings</p> : <h1 className="screen__title" tabIndex={-1}>Settings</h1>}
        <p className="screen__lead">Adjust Milo to your needs.</p>
        <nav aria-label="Settings">{menu}</nav>
      </div>
      <div className="settings__main">
        {found ? (
          <>
            <Link to="/settings" className="back-link">‹ All settings</Link>
            {found.id === "about-me" ? (
              <AboutMeScreen />
            ) : (
              <>
                <h1 className="screen__title" tabIndex={-1}>{found.title}</h1>
                <Section id={found.id} />
              </>
            )}
          </>
        ) : (
          <div className="settings__welcome">
            <p>Choose what you'd like to change.</p>
          </div>
        )}
      </div>
    </div>
  );
}
