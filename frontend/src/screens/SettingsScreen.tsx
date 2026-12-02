// Settings: one page of big buttons, each opening one part. One thing at a time, so nothing gets lost.

import { Link, Navigate, useParams } from "react-router-dom";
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

  if (!section) {
    return (
      <>
        <h1 className="screen__title" tabIndex={-1}>Settings</h1>
        <p className="screen__lead">Make Milo suit you.</p>
        <ul className="settings-menu">
          {SECTIONS.map(({ id, title, about, Icon }) => (
            <li key={id}>
              <Link to={`/settings/${id}`} className="settings-tile">
                <span className="settings-tile__icon" aria-hidden="true"><Icon /></span>
                <span>
                  <span className="settings-tile__title">{title}</span>
                  <span className="settings-tile__about">{about}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </>
    );
  }

  const found = SECTIONS.find((s) => s.id === section);
  if (!found) return <Navigate to="/settings" replace />;
  return (
    <>
      <Link to="/settings" className="back-link">‹ All settings</Link>
      {section === "about-me" ? (
        <AboutMeScreen />
      ) : (
        <>
          <h1 className="screen__title" tabIndex={-1}>{found.title}</h1>
          <Section id={section} />
        </>
      )}
    </>
  );
}
