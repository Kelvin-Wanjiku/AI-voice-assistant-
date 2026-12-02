// The voice conversation: press the button, speak, Milo answers out loud, and then listens for a moment
// in case you want to reply, so a conversation can go back and forth without pressing anything.
//
// Every answer from Milo is spoken (if "Milo speaks" is on), whether you talked or typed.

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useMilo } from "../data/MiloDataContext";
import { canListen, listen, useBrowserListening, waitForInterruption, type Heard } from "./listener";
import { speaker } from "./speaker";
import { wantsQuiet } from "./understand";
import { chime } from "../utils/chime";
import { useComfort } from "../data/Comfort";
import * as api from "../api";
import { miloFetch } from "../auth/session";

export type Phase = "idle" | "listening" | "hearing" | "understanding" | "thinking" | "speaking";

export interface VoiceSettings {
  voice: string;
  speed: number;
  volume: number;
  voice_on: boolean;
  keep_listening: boolean;
  talk_to_interrupt: boolean;
}

export interface VoiceInfo {
  id: string;
  name: string;
  about: string;
}

export interface VoiceStatus {
  speaking: { engine: "milo" | "browser"; ready: boolean; problem: string };
  listening: { engine: "whisper" | "browser"; problem: string };
  voices: VoiceInfo[];
}

const DEFAULTS: VoiceSettings = {
  voice: "af_heart",
  speed: 0.9,
  volume: 1,
  voice_on: true,
  keep_listening: true,
  talk_to_interrupt: false,
};

const FIRST_WAIT_MS = 9000; // after pressing the button: time to start speaking
const FOLLOW_UP_WAIT_MS = 7000; // after Milo answers: time to reply before Milo stops listening
const CHECK_EVERY_MS = 60_000; // how often Milo checks whether there's something to bring up

type AnswerHandler = (heard: string) => boolean;

interface VoiceData {
  started: boolean;
  start: () => void;
  phase: Phase;
  level: number;
  heard: string; // what Milo heard you say last
  saying: string; // what Milo is saying now
  notice: string; // a problem to show (and say)
  settings: VoiceSettings;
  status: VoiceStatus | null;
  talk: () => void;
  stopTalking: () => void;
  say: (text: string) => Promise<void>;
  announce: (text: string, onAnswer: AnswerHandler) => Promise<boolean>;
  saveSettings: (change: Partial<VoiceSettings>) => Promise<string | null>;
  preview: (voice: string, speed?: number) => void;
  unheard: string; // something Milo said by itself while its voice was off
  dismissUnheard: () => void;
}

const VoiceContext = createContext<VoiceData | null>(null);

export function VoiceProvider({ children }: { children: ReactNode }) {
  const { messages, thinking, chatError, sendMessage, profile, addMiloMessage } = useMilo();
  const [unheard, setUnheard] = useState(""); // something Milo said by itself while its voice is off: shown instead
  const lastActivity = useRef(Date.now());
  const { comfort } = useComfort();
  const pauseRef = useRef(comfort.listen_pause);
  pauseRef.current = comfort.listen_pause;
  const [started, setStarted] = useState(false);
  const [listenPhase, setListenPhase] = useState<"idle" | "listening" | "hearing" | "understanding">("idle");
  const [speaking, setSpeaking] = useState(false);
  const [saying, setSaying] = useState("");
  const [level, setLevel] = useState(0);
  const [heard, setHeard] = useState("");
  const [notice, setNotice] = useState("");
  const [settings, setSettings] = useState<VoiceSettings>(DEFAULTS);
  const [status, setStatus] = useState<VoiceStatus | null>(null);

  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const finishRef = useRef<AbortController | null>(null); // "I've finished speaking"
  const cancelRef = useRef<AbortController | null>(null); // "never mind"
  const voiceTurn = useRef(false); // the current question was spoken, so listen again after answering
  const answerHandler = useRef<AnswerHandler | null>(null);
  const spokenUpTo = useRef(messages.length); // the greeting on screen isn't read out
  const busy = useRef(false);

  // ---------------------------------------------------------------- settings and what's available
  useEffect(() => {
    miloFetch("/api/voice/settings")
      .then((r) => (r.ok ? r.json() : DEFAULTS))
      .then(setSettings)
      .catch(() => {});
    miloFetch("/api/voice/status")
      .then((r) => (r.ok ? r.json() : null))
      .then((s: VoiceStatus | null) => {
        setStatus(s);
        if (s?.listening.engine === "browser") useBrowserListening(true);
      })
      .catch(() => {});
    return speaker.onChange((on, text) => {
      setSpeaking(on);
      setSaying(on ? text : "");
    });
  }, []);

  const saveSettings = async (change: Partial<VoiceSettings>) => {
    setSettings((s) => ({ ...s, ...change }));
    try {
      const res = await miloFetch("/api/voice/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(change),
      });
      if (!res.ok) return "Couldn't save that. Is Milo's backend running?";
      setSettings(await res.json());
      return null;
    } catch {
      return "Couldn't save that. Is Milo's backend running?";
    }
  };

  const options = () => ({ voice: settingsRef.current.voice, speed: settingsRef.current.speed, volume: settingsRef.current.volume });

  const say = useCallback((text: string) => {
    if (!settingsRef.current.voice_on) return Promise.resolve();
    speaker.unlock();
    return speaker.say(text, options());
  }, []);

  // ---------------------------------------------------------------- listening
  const startListening = useCallback(
    async (waitMs: number, followUp: boolean) => {
      if (busy.current) return;
      busy.current = true;
      setNotice("");
      setLevel(0);
      setListenPhase("listening");
      finishRef.current = new AbortController();
      cancelRef.current = new AbortController();
      let result: Heard;
      try {
        result = await listen({
          waitForSpeechMs: waitMs,
          endPauseMs: pauseRef.current * 1000,
          onLevel: setLevel,
          onSpeechStart: () => setListenPhase("hearing"),
          onRecorded: () => setListenPhase("understanding"),
          signal: finishRef.current.signal,
          cancel: cancelRef.current.signal,
        });
        if (result.problem === "no_key") {
          // The backend has no listening key: the browser listens instead. Ask again straight away.
          setListenPhase("listening");
          result = await listen({ waitForSpeechMs: waitMs, onLevel: setLevel, signal: finishRef.current.signal });
        }
      } finally {
        busy.current = false;
        setListenPhase("idle");
        setLevel(0);
      }
      if (cancelRef.current?.signal.aborted) return;

      const handler = answerHandler.current;
      answerHandler.current = null;
      if (result.problem) {
        setNotice(result.problem);
        void say(result.problem);
        return;
      }
      if (!result.text) {
        if (!followUp && !handler) void say("Sorry, I didn't catch anything. Press the button whenever you're ready to talk.");
        return;
      }
      setHeard(result.text);
      if (wantsQuiet(result.text)) return;
      if (handler && handler(result.text)) return;
      voiceTurn.current = true;
      sendMessage(result.text);
    },
    [say, sendMessage],
  );

  // ---------------------------------------------------------------- speaking Milo's answers
  useEffect(() => {
    const fresh = messages.slice(spokenUpTo.current);
    spokenUpTo.current = messages.length;
    for (const m of fresh) {
      if (m.role !== "assistant") continue;
      const canSpeak = settingsRef.current.voice_on && speaker.unlocked;
      // When Milo starts talking by itself, a soft chime first, so it doesn't startle anyone.
      const spoken = !canSpeak ? Promise.resolve() : m.spokeUp && m.spokeUp !== "greeting" ? chime().then(() => say(m.content)) : say(m.content);
      if (m.spokeUp && canSpeak) voiceTurn.current = true; // listen for their answer afterwards
      if (m.spokeUp && !canSpeak) setUnheard(m.content);
      if (!m.holding && voiceTurn.current) {
        voiceTurn.current = false;
        void spoken.then(() => {
          // Listen for a reply, unless the person stopped Milo or something else started.
          if (settingsRef.current.keep_listening && !speaker.speaking && !busy.current && speaker.unlocked) {
            void startListening(FOLLOW_UP_WAIT_MS, true);
          }
        });
      }
    }
  }, [messages, say, startListening]);

  useEffect(() => {
    if (chatError && voiceTurn.current) {
      voiceTurn.current = false;
      void say("Sorry, something went wrong on my side. Please try again in a moment.");
    }
  }, [chatError, say]);

  // Talking over Milo stops it (only if switched on: loud speakers can set it off by mistake).
  useEffect(() => {
    if (!speaking || !settings.talk_to_interrupt) return;
    const stop = new AbortController();
    void waitForInterruption(stop.signal).then((interrupted) => {
      if (interrupted && speaker.speaking) {
        speaker.stop();
        void startListening(FIRST_WAIT_MS, false);
      }
    });
    return () => stop.abort();
  }, [speaking, settings.talk_to_interrupt, startListening]);

  // ---------------------------------------------------------------- the big button
  const talk = useCallback(() => {
    speaker.unlock();
    if (!started) setStarted(true);
    if (listenPhase === "listening" || listenPhase === "hearing") {
      finishRef.current?.abort(); // "I've finished"
      if (listenPhase === "listening") setListenPhase("understanding");
      return;
    }
    if (listenPhase === "understanding" || thinking) return;
    if (speaker.speaking) speaker.stop(); // tapping while Milo talks: stop and listen
    if (!canListen()) {
      const problem = "To talk to Milo, please use Chrome or Edge.";
      setNotice(problem);
      void say(problem);
      return;
    }
    void startListening(FIRST_WAIT_MS, false);
  }, [listenPhase, thinking, started, say, startListening]);

  const stopTalking = useCallback(() => {
    speaker.stop();
    cancelRef.current?.abort();
    voiceTurn.current = false;
  }, []);

  /** Say something (a reminder) and listen briefly for the answer. False if Milo is busy right now. */
  const announce = useCallback(
    async (text: string, onAnswer: AnswerHandler) => {
      if (!settingsRef.current.voice_on || !speaker.unlocked || busy.current || speaker.speaking || thinking) return false;
      await say(text);
      await speaker.whenQuiet(); // something else may have been said straight after (the greeting, say)
      if (busy.current) return true;
      answerHandler.current = onAnswer;
      void startListening(FOLLOW_UP_WAIT_MS, true);
      return true;
    },
    [say, startListening, thinking],
  );

  const preview = useCallback((voice: string, speed?: number) => {
    speaker.unlock();
    speaker.stop();
    const name = profile.name ? `, ${profile.name}` : "";
    void speaker.say(`Hello${name}! This is how I sound. It's a lovely day for a cup of tea.`, {
      ...options(),
      voice,
      speed: speed ?? settingsRef.current.speed,
    });
  }, [profile.name]);

  const start = useCallback(() => {
    speaker.unlock();
    setStarted(true);
    lastActivity.current = Date.now();
    const today = new Date().toDateString();
    let greetedToday = false;
    try {
      greetedToday = localStorage.getItem("milo.greeted") === today;
      localStorage.setItem("milo.greeted", today);
    } catch {
      // private window: greet anyway
    }
    const name = profile.name ? `, ${profile.name}` : "";
    const greet = () =>
      void say(
        greetedToday
          ? `Hello again${name}.`
          : `Hello${name}! I'm here whenever you'd like a chat. Just press the big button and talk to me.`,
      );
    // If it's time for the morning check-in (or something else Milo wanted to say), that's the greeting.
    api
      .whatToSay(0)
      .then((found) => (found.kind ? addMiloMessage(found.text, "greeting") : greet()))
      .catch(greet);
  }, [profile.name, say, addMiloMessage]);

  // ---------------------------------------------------------------- Milo speaking up by itself
  // Notice when the person is around (any click, key or message), so Milo knows how long it's been quiet.
  useEffect(() => {
    const active = () => (lastActivity.current = Date.now());
    window.addEventListener("pointerdown", active);
    window.addEventListener("keydown", active);
    return () => {
      window.removeEventListener("pointerdown", active);
      window.removeEventListener("keydown", active);
    };
  }, []);
  useEffect(() => {
    if (messages[messages.length - 1]?.role === "user") lastActivity.current = Date.now();
  }, [messages]);

  const quiet = !busy.current && !speaker.speaking && !thinking;
  const quietRef = useRef(quiet);
  quietRef.current = quiet && listenPhase === "idle";
  useEffect(() => {
    if (!started) return;
    const check = async () => {
      // Not while talking, listening or thinking, and not over a reminder that's showing.
      if (!quietRef.current || document.querySelector(".reminder") || document.hidden) return;
      try {
        const found = await api.whatToSay((Date.now() - lastActivity.current) / 60000);
        if (found.kind && quietRef.current) addMiloMessage(found.text, found.kind);
      } catch {
        // backend not running: try again next time
      }
    };
    const timer = window.setInterval(() => void check(), CHECK_EVERY_MS);
    return () => window.clearInterval(timer);
  }, [started, addMiloMessage]);

  // Just logged in: that press already allowed sound, so start Milo without the extra "Start Milo" screen.
  const startRef = useRef(start);
  startRef.current = start;
  useEffect(() => {
    let auto = false;
    try {
      auto = sessionStorage.getItem("milo.autostart") === "1";
      sessionStorage.removeItem("milo.autostart");
    } catch {
      // fine
    }
    if (!auto) return;
    window.setTimeout(() => startRef.current(), 900); // a moment for the name to load
  }, []);

  const phase: Phase =
    listenPhase !== "idle" ? listenPhase : thinking ? "thinking" : speaking ? "speaking" : "idle";

  return (
    <VoiceContext.Provider
      value={{
        started,
        start,
        phase,
        level,
        heard,
        saying,
        notice,
        settings,
        status,
        talk,
        stopTalking,
        say,
        announce,
        saveSettings,
        preview,
        unheard,
        dismissUnheard: () => setUnheard(""),
      }}
    >
      {children}
    </VoiceContext.Provider>
  );
}

export function useVoice(): VoiceData {
  const data = useContext(VoiceContext);
  if (!data) throw new Error("useVoice must be used inside VoiceProvider");
  return data;
}
