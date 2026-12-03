import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { fetchNews, fetchUpcoming, fetchWeather } from "../api";
import HelpPanel from "../components/HelpPanel";
import { BellIcon, DayIcon, HeartIcon, PillIcon, SunIcon } from "../components/Icons";
import { useVoice } from "../voice/VoiceContext";
import TalkButton from "../components/TalkButton";
import { useMilo } from "../data/MiloDataContext";
import type { Headline, Plan, Weather } from "../types";
import { dayLabel, displayTime, greeting, longDate } from "../utils/time";

type Load<T> = { state: "loading" } | { state: "ready"; data: T } | { state: "error"; message: string };

export default function HomeScreen() {
  const { profile, memories, plansVersion, sendMessage } = useMilo();
  const { settings } = useVoice();
  const navigate = useNavigate();
  // A quick tile asks Milo something; the answer is spoken (or shown in Chat if Milo's voice is off).
  const ask = (question: string) => {
    sendMessage(question);
    if (!settings.voice_on) navigate("/chat");
  };
  const [coming, setComing] = useState<Load<Plan[]>>({ state: "loading" });
  const [weather, setWeather] = useState<Load<Weather>>({ state: "loading" });
  const [news, setNews] = useState<Load<Headline[]>>({ state: "loading" });

  // Fetch the weather again whenever the town changes.
  useEffect(() => {
    if (!profile.town) {
      setWeather({ state: "error", message: "" });
      return;
    }
    let cancelled = false;
    setWeather({ state: "loading" });
    fetchWeather()
      .then((data) => !cancelled && setWeather({ state: "ready", data }))
      .catch((err: Error) => !cancelled && setWeather({ state: "error", message: err.message }));
    return () => {
      cancelled = true;
    };
  }, [profile.town]);

  // Headlines follow what Milo remembers you enjoy, so fetch again when memories change.
  const memoryKey = memories.map((m) => m.text).join("|");
  useEffect(() => {
    let cancelled = false;
    fetchNews(4)
      .then((data) => !cancelled && setNews({ state: "ready", data }))
      .catch((err: Error) => !cancelled && setNews({ state: "error", message: err.message }));
    return () => {
      cancelled = true;
    };
  }, [memoryKey]);

  // What's next: today's and tomorrow's plans that haven't passed or been done.
  useEffect(() => {
    let cancelled = false;
    fetchUpcoming(2)
      .then((data) => !cancelled && setComing({ state: "ready", data }))
      .catch((err: Error) => !cancelled && setComing({ state: "error", message: err.message }));
    return () => {
      cancelled = true;
    };
  }, [plansVersion]);

  return (
    <>
      <section className="hero">
        <div className="hero__text">
          <h1 className="hero__title" tabIndex={-1}>
            {greeting()}
            {profile.name ? "," : "."}
            {profile.name && (
              <>
                <br />
                <span className="hero__name">{profile.name}.</span>
              </>
            )}
          </h1>
          <p className="hero__lead">Your voice assistant, always here.</p>
          <p className="hero__date">{longDate()}</p>
          {/* The main action: press and talk. */}
          <TalkButton big />
        </div>
        <div className="hero__art" aria-hidden="true">
          <svg viewBox="0 0 320 240" className="hero__waves">
            {[0, 1, 2, 3, 4].map((i) => (
              <circle key={i} cx="200" cy="120" r={40 + i * 26} fill="none" stroke="currentColor" strokeOpacity={0.5 - i * 0.09} strokeWidth="2" />
            ))}
            {[18, 40, 66, 44, 74, 50, 30, 56, 22].map((h, i) => (
              <rect key={i} x={146 + i * 12} y={120 - h / 2} width="7" height={h} rx="3.5" fill="currentColor" opacity="0.9" />
            ))}
          </svg>
          <p className="hero__bubble">How can I help you today?</p>
        </div>
      </section>

      {/* Quick things to do with one press */}
      <ul className="tiles" aria-label="Quick things to do">
        <li>
          <button className="tile" onClick={() => ask("What's the weather like today?")}>
            <SunIcon /> <span>Check the weather</span>
          </button>
        </li>
        <li>
          <Link className="tile" to="/my-day">
            <DayIcon /> <span>My day</span>
          </Link>
        </li>
        <li>
          <Link className="tile" to="/my-day">
            <BellIcon /> <span>Reminders</span>
          </Link>
        </li>
        <li>
          <button className="tile" onClick={() => ask("Could you give me one gentle tip for staying well today?")}>
            <HeartIcon /> <span>Health tips</span>
          </button>
        </li>
      </ul>

      {/* Get help, and one-press calls to family */}
      <HelpPanel />

      <div className="cards">
      <section className="panel" aria-labelledby="weather-heading" aria-live="polite">
        <h2 id="weather-heading" className="panel__title">
          {weather.state === "ready" ? `Weather in ${weather.data.place}` : "Weather"}
        </h2>
        {!profile.town ? (
          <p>
            <Link to="/settings/about-me" className="text-link">Add your town</Link> to see the weather here.
          </p>
        ) : weather.state === "loading" ? (
          <p>Checking the weather…</p>
        ) : weather.state === "error" ? (
          <p className="form-message--bad">{weather.message}</p>
        ) : (
          <>
            <p className="panel__big">
              {weather.data.temperature}°, {weather.data.description}
            </p>
            <p>
              Today {weather.data.low}° to {weather.data.high}°
              {weather.data.rain_chance !== null ? `, ${weather.data.rain_chance}% chance of rain` : ""}.
            </p>
          </>
        )}
      </section>

      <section className="panel" aria-labelledby="next-heading">
        <h2 id="next-heading" className="panel__title">Coming up</h2>
        {coming.state === "loading" ? (
          <p>Loading your plans…</p>
        ) : coming.state === "error" ? (
          <p className="form-message--bad">{coming.message}</p>
        ) : coming.data.length === 0 ? (
          <p className="panel__big">Nothing planned for today or tomorrow.</p>
        ) : (
          <ul className="coming">
            {coming.data.slice(0, 3).map((p) => (
              <li key={`${p.id}-${p.date}`}>
                <span className="coming__when">
                  {dayLabel(p.date)}
                  {p.time ? `, ${displayTime(p.time)}` : ""}
                </span>
                <span className="coming__what">
                  {p.kind === "medication" && <PillIcon />} {p.title}
                  {p.dose ? ` (${p.dose})` : ""}
                </span>
              </li>
            ))}
          </ul>
        )}
        <Link to="/my-day" className="text-link">See my day</Link>
      </section>

      <section className="panel" aria-labelledby="news-heading">
        <h2 id="news-heading" className="panel__title">In the news</h2>
        {news.state === "loading" ? (
          <p>Loading headlines…</p>
        ) : news.state === "error" ? (
          <p className="form-message--bad">{news.message}</p>
        ) : (
          <ul className="headlines">
            {news.data.map((h) => (
              <li key={h.url}>
                <span className="headline__topic">{h.topic}</span>
                <a href={h.url} target="_blank" rel="noreferrer" className="headline__link">
                  {h.title}
                </a>
              </li>
            ))}
          </ul>
        )}
        <Link to="/chat" className="text-link">Ask Milo about the news</Link>
      </section>
      </div>

      <section className="band" aria-label="About Milo">
        <h2>A simpler, kinder way to stay connected.</h2>
        <p>Milo helps you with everyday tasks, answers your questions, and keeps you company.</p>
      </section>
    </>
  );
}
