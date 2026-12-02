// The person's settings for hearing, eyesight and safety: text size, high contrast, captions,
// how long Milo waits while they're speaking, and their emergency number.
// Text size and contrast apply to the whole app straight away.

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { miloFetch } from "../auth/session";

export interface Comfort {
  text_size: "normal" | "large" | "largest";
  high_contrast: boolean;
  captions: boolean;
  listen_pause: number; // seconds
  emergency_number: string;
}

const DEFAULTS: Comfort = { text_size: "large", high_contrast: false, captions: true, listen_pause: 1.6, emergency_number: "112" };

interface ComfortData {
  comfort: Comfort;
  saveComfort: (change: Partial<Comfort>) => Promise<string | null>;
}

const ComfortContext = createContext<ComfortData>({ comfort: DEFAULTS, saveComfort: async () => null });

function apply(c: Comfort) {
  const root = document.documentElement;
  root.dataset.textSize = c.text_size;
  root.dataset.contrast = c.high_contrast ? "high" : "normal";
}

export function ComfortProvider({ children }: { children: ReactNode }) {
  const [comfort, setComfort] = useState<Comfort>(DEFAULTS);

  useEffect(() => {
    apply(DEFAULTS);
    miloFetch("/api/comfort")
      .then((r) => (r.ok ? r.json() : DEFAULTS))
      .then((c: Comfort) => {
        setComfort(c);
        apply(c);
      })
      .catch(() => {});
  }, []);

  const saveComfort = useCallback(async (change: Partial<Comfort>) => {
    setComfort((c) => {
      const next = { ...c, ...change };
      apply(next);
      return next;
    });
    try {
      const res = await miloFetch("/api/comfort", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(change),
      });
      const body = await res.json();
      if (!res.ok) return typeof body.detail === "string" ? body.detail : "Couldn't save that.";
      setComfort(body);
      apply(body);
      return null;
    } catch {
      return "Couldn't save that. Is Milo's backend running?";
    }
  }, []);

  return <ComfortContext.Provider value={{ comfort, saveComfort }}>{children}</ComfortContext.Provider>;
}

export function useComfort(): ComfortData {
  return useContext(ComfortContext);
}
