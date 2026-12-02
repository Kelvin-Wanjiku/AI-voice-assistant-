// Milo's mouth. Says text out loud, one sentence at a time, so it starts talking quickly:
// while the first sentence plays, the next one is being made.
// It uses Milo's own voice from the backend (Kokoro). If that isn't available, the browser's voice speaks instead.

import { miloFetch } from "../auth/session";

export interface SpeakOptions {
  voice: string;
  speed: number; // 0.75 – 1.25
  volume: number; // 0.3 – 1.5
}

type Listener = (speaking: boolean, text: string) => void;

class Speaker {
  private ctx: AudioContext | null = null;
  private gain: GainNode | null = null;
  private current: AudioBufferSourceNode | null = null;
  private generation = 0; // goes up on stop(), so anything still on its way is dropped
  private chain: Promise<void> = Promise.resolve();
  private pending = 0;
  private listeners = new Set<Listener>();
  private useBrowserVoice = false;
  speaking = false;
  text = "";

  /** Browsers only allow sound after the person has clicked or pressed a key. Call this from a click. */
  unlock(): void {
    if (!this.ctx) {
      const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new Ctx();
      this.gain = this.ctx.createGain();
      this.gain.connect(this.ctx.destination);
    }
    void this.ctx.resume();
  }

  get unlocked(): boolean {
    return this.ctx?.state === "running";
  }

  onChange(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private set(speaking: boolean, text = "") {
    this.speaking = speaking;
    this.text = text;
    this.listeners.forEach((fn) => fn(speaking, text));
  }

  /** Say something. Things said one after another wait their turn. Resolves when it has been said (or stopped). */
  say(text: string, options: SpeakOptions): Promise<void> {
    const generation = this.generation;
    this.pending += 1;
    const run = this.chain.then(() => (generation === this.generation ? this.sayNow(text, options, generation) : undefined));
    this.chain = run.catch(() => undefined).finally(() => {
      this.pending -= 1;
      if (this.pending === 0 && generation === this.generation) this.set(false);
    });
    return this.chain;
  }

  /** Resolves once Milo has said everything it was going to say. */
  async whenQuiet(): Promise<void> {
    while (this.pending > 0) await this.chain;
  }

  /** Stop talking now, and forget anything waiting to be said. */
  stop(): void {
    this.generation += 1;
    const wasSpeaking = this.speaking;
    try {
      this.current?.stop();
    } catch {
      // already stopped
    }
    this.current = null;
    window.speechSynthesis?.cancel();
    if (wasSpeaking) void miloFetch("/api/voice/stop", { method: "POST" }).catch(() => {}); // don't make the rest
    this.set(false);
  }

  private async sayNow(text: string, options: SpeakOptions, generation: number): Promise<void> {
    if (!text.trim()) return;
    this.set(true, text);
    let pieces: string[];
    try {
      const res = await miloFetch("/api/voice/prepare", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        // The backend starts making every sentence straight away, so each is ready before the last one ends.
        body: JSON.stringify({ text, voice: options.voice, speed: options.speed }),
      });
      pieces = res.ok ? (await res.json()).pieces : [text];
    } catch {
      pieces = [text];
    }
    if (this.useBrowserVoice || !this.ctx) {
      for (const piece of pieces) {
        if (generation !== this.generation) return;
        await this.browserSay(piece, options);
      }
      return;
    }
    // Make the next sentence while this one plays (one at a time, so the first is ready as soon as possible).
    let next: Promise<AudioBuffer | null> | null = this.fetchAudio(pieces[0], options);
    for (let i = 0; i < pieces.length; i++) {
      const buffer: AudioBuffer | null = await next!;
      if (generation !== this.generation) return;
      next = i + 1 < pieces.length ? this.fetchAudio(pieces[i + 1], options) : null;
      if (buffer) await this.play(buffer, options.volume, generation);
      else await this.browserSay(pieces[i], options);
    }
  }

  private async fetchAudio(piece: string, options: SpeakOptions): Promise<AudioBuffer | null> {
    try {
      const res = await miloFetch("/api/voice/speak", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: piece, voice: options.voice, speed: options.speed, prepared: true }),
      });
      if (res.status === 503) {
        this.useBrowserVoice = true; // Milo's own voice isn't installed: don't keep asking
        return null;
      }
      if (!res.ok || !this.ctx) return null;
      return await this.ctx.decodeAudioData(await res.arrayBuffer());
    } catch {
      return null;
    }
  }

  private play(buffer: AudioBuffer, volume: number, generation: number): Promise<void> {
    return new Promise((resolve) => {
      if (!this.ctx || !this.gain || generation !== this.generation) return resolve();
      this.gain.gain.value = volume;
      const source = this.ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(this.gain);
      source.onended = () => {
        if (this.current === source) this.current = null;
        resolve();
      };
      this.current = source;
      source.start();
    });
  }

  /** The browser's own voice, as a stand-in. Picks the clearest English voice it has. */
  private browserSay(text: string, options: SpeakOptions): Promise<void> {
    const synth = window.speechSynthesis;
    if (!synth) return Promise.resolve();
    return new Promise((resolve) => {
      const utterance = new SpeechSynthesisUtterance(text);
      const voice = bestBrowserVoice(options.voice.startsWith("b") ? "en-GB" : "en-US");
      if (voice) utterance.voice = voice;
      utterance.lang = voice?.lang ?? "en-GB";
      utterance.rate = options.speed;
      utterance.volume = Math.min(1, options.volume);
      utterance.onend = () => resolve();
      utterance.onerror = () => resolve();
      synth.speak(utterance);
    });
  }

  /** Reset after the backend's voice has been installed. */
  tryMiloVoiceAgain(): void {
    this.useBrowserVoice = false;
  }
}

export function bestBrowserVoice(lang: string): SpeechSynthesisVoice | undefined {
  const voices = window.speechSynthesis?.getVoices() ?? [];
  const english = voices.filter((v) => v.lang.toLowerCase().startsWith("en"));
  const score = (v: SpeechSynthesisVoice) =>
    (/natural|neural|online/i.test(v.name) ? 4 : 0) + (v.lang === lang ? 2 : 0) + (/google/i.test(v.name) ? 1 : 0);
  return english.sort((a, b) => score(b) - score(a))[0];
}

export const speaker = new Speaker();
