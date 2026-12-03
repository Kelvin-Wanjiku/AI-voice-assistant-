import { Link, NavLink } from "react-router-dom";
import { useMilo } from "../data/MiloDataContext";
import { ChatIcon, DayIcon, GearIcon, HomeIcon } from "./Icons";
import Logo from "./Logo";

const LINKS = [
  { to: "/", label: "Home", Icon: HomeIcon },
  { to: "/chat", label: "Chat", Icon: ChatIcon },
  { to: "/my-day", label: "My day", Icon: DayIcon },
  { to: "/settings", label: "Settings", Icon: GearIcon },
];

export default function NavBar() {
  const { profile } = useMilo();
  const initial = (profile.name || "?").trim().charAt(0).toUpperCase();
  return (
    <nav className="nav" aria-label="Main">
      <Link to="/" className="nav__brand" aria-label="Milo, home">
        <Logo />
      </Link>
      <ul className="nav__list">
        {LINKS.map(({ to, label, Icon }) => (
          <li key={to}>
            {/* NavLink marks the current screen, so it can be highlighted */}
            <NavLink to={to} end={to !== "/settings"} className="nav__link">
              <Icon />
              <span>{label}</span>
            </NavLink>
          </li>
        ))}
      </ul>
      <Link to="/settings/account" className="avatar" aria-label="Your account">
        {initial}
      </Link>
    </nav>
  );
}
