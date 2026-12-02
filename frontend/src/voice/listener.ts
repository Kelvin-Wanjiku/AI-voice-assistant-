// Milo's ears. Records from the microphone until the person has finished speaking, then sends the
// recording to the backend (Whisper) to turn it into words.
//
// Older people often pause mid-sentence or speak softly, so:
//  - Milo waits for a long-ish pause (1.6 seconds) before deciding they've finished,
//  - the "is this speech?" level adapts to the room's own background noise,
//  - nothing is sent if no speech was heard at all (that's when Whisper tends to imagine words).
// Without a Groq key, the browser's own speech recognition is used instead (Chrome and Edge).

import { miloFetch } from "../auth/session";

export interface ListenOptions {
  waitForSpeechMs: number; // give up if nothing is said within this time
  endPauseMs?: number; // this much quiet = they've finished (Settings: "How long Milo waits")
  onLevel?: (level: number) => void; // 0–1, for the moving ring around the button
  onSpeechStart?: () => void;
  onRecorded?: () => void; // finished recording; now working out the words
  signal?: AbortSignal; // abort = "I've finished, use what you have"
  cancel?: AbortSignal; // cancel = throw it away
}

export interface Heard {
  text: string;
  problem?: string;
  nothing?: boolean; // no speech at all
}

const END_SILENCE_MS = 1600;
const MAX_SPEECH_MS = 45_000;
const FRAME_MS = 50;

let browserOnly = false; // set when the backend has no listening key

export function useBrowserListening(on: boolean) {
  browserOnly = on;
}

export function canListen(): boolean {
  if (browserOnly) return !!speechRecognitionClass();
  return !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== "undefined";
}

export async function listen(options: ListenOptions): Promise<Heard> {
  if (browserOnly) return browserListen(options);
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
    });
  } catch (err) {
    const denied = err instanceof DOMException && (err.name === "NotAllowedError" || err.name === "SecurityError");
    return {
      text: "",
      problem: denied
        ? "I'm not allowed to use the microphone. Click the microphone or lock sign next to the web address, and allow it."
        : "I can't find a microphone. Check that one is plugged in and switched on.",
    };
  }
  try {
    const recording = await record(stream, options);
    if (!recording) return { text: "", nothing: true };
    options.onRecorded?.();
    return await sendToWhisper(recording, options);
  } finally {
    stream.getTracks().forEach((t) => t.stop());
  }
}

/** Records until the person stops talking. Returns null if they never started. */
function record(stream: MediaStream, options: ListenOptions): Promise<Blob | null> {
  return new Promise((resolve) => {
    const ctx = new AudioContext();
    const source = ctx.createMediaStreamSource(stream);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 1024;
    source.connect(analyser);
    const samples = new Float32Array(analyser.fftSize);

    const type = ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus", "audio/mp4"].find((t) =>
      MediaRecorder.isTypeSupported(t),
    );
    const recorder = new MediaRecorder(stream, type ? { mimeType: type } : undefined);
    const chunks: Blob[] = [];
    recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);

    let noise = 0.01; // the room's background level, learned as we go
    let speechMs = 0;
    let silenceMs = 0;
    let started = false;
    let elapsed = 0;
    let finished = false;

    const finish = (keep: boolean) => {
      if (finished) return;
      finished = true;
      window.clearInterval(timer);
      options.signal?.removeEventListener("abort", onDone);
      options.cancel?.removeEventListener("abort", onCancel);
      recorder.onstop = () => {
        void ctx.close();
        resolve(keep && started ? new Blob(chunks, { type: recorder.mimeType || "audio/webm" }) : null);
      };
      if (recorder.state !== "inactive") recorder.stop();
      else recorder.onstop(new Event("stop"));
    };
    const onDone = () => finish(true);
    const onCancel = () => finish(false);
    options.signal?.addEventListener("abort", onDone);
    options.cancel?.addEventListener("abort", onCancel);

    const timer = window.setInterval(() => {
      analyser.getFloatTimeDomainData(samples);
      let sum = 0;
      for (const v of samples) sum += v * v;
      const level = Math.sqrt(sum / samples.length);
      elapsed += FRAME_MS;
      options.onLevel?.(Math.min(1, level / 0.12));

      if (elapsed <= 250) {
        noise = Math.max(noise, level); // the first moment: learn how noisy the room is
        return;
      }
      const speaking = level > Math.max(noise * 3, 0.012);
      if (!speaking) noise = noise * 0.95 + level * 0.05; // follow the background noise slowly
      if (!started) {
        speechMs = speaking ? speechMs + FRAME_MS : Math.max(0, speechMs - FRAME_MS);
        if (speechMs >= 200) {
          started = true;
          options.onSpeechStart?.();
        } else if (elapsed >= options.waitForSpeechMs) {
          finish(false);
        }
        return;
      }
      silenceMs = level > Math.max(noise * 2, 0.008) ? 0 : silenceMs + FRAME_MS;
      if (silenceMs >= (options.endPauseMs ?? END_SILENCE_MS) || elapsed >= MAX_SPEECH_MS) finish(true);
    }, FRAME_MS);

    recorder.start(250);
  });
}

async function sendToWhisper(recording: Blob, options: ListenOptions): Promise<Heard> {
  const form = new FormData();
  const ext = recording.type.includes("ogg") ? "ogg" : recording.type.includes("mp4") ? "m4a" : "webm";
  form.append("audio", recording, `speech.${ext}`);
  let res: Response;
  try {
    res = await miloFetch("/api/voice/listen", { method: "POST", body: form, signal: options.cancel });
  } catch {
    return { text: "", problem: "I can't reach Milo's backend. Is it running?" };
  }
  if (res.status === 409) {
    // No listening key on the backend: use the browser from now on.
    useBrowserListening(true);
    return { text: "", problem: "no_key" };
  }
  if (!res.ok) return { text: "", problem: "Something went wrong while I was listening. Please try again." };
  const body = await res.json();
  return { text: body.text ?? "", problem: body.problem || undefined, nothing: !body.text && !body.problem };
}

// ---------------------------------------------------------------- browser recognition (no key)
type RecognitionClass = new () => {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  start(): void;
  stop(): void;
  abort(): void;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  onspeechstart: (() => void) | null;
};

function speechRecognitionClass(): RecognitionClass | undefined {
  const w = window as unknown as { SpeechRecognition?: RecognitionClass; webkitSpeechRecognition?: RecognitionClass };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition;
}

function browserListen(options: ListenOptions): Promise<Heard> {
  const Recognition = speechRecognitionClass();
  if (!Recognition) {
    return Promise.resolve({
      text: "",
      problem: "To talk to Milo, please use Chrome or Edge, or add a Groq key to the backend.",
    });
  }
  return new Promise((resolve) => {
    const rec = new Recognition();
    rec.lang = navigator.language?.startsWith("en") ? navigator.language : "en-GB";
    rec.interimResults = false;
    rec.continuous = false;
    rec.maxAlternatives = 1;
    let text = "";
    let heardAnything = false;
    const giveUp = window.setTimeout(() => !heardAnything && rec.abort(), options.waitForSpeechMs);
    rec.onspeechstart = () => {
      heardAnything = true;
      options.onSpeechStart?.();
    };
    rec.onresult = (e) => {
      for (let i = 0; i < e.results.length; i++) if (e.results[i].isFinal) text += e.results[i][0].transcript;
    };
    let problem: string | undefined;
    rec.onerror = (e) => {
      if (e.error === "not-allowed" || e.error === "service-not-allowed")
        problem = "I'm not allowed to use the microphone. Click the lock sign next to the web address, and allow it.";
      else if (e.error === "network") problem = "I can't reach the internet to listen right now.";
    };
    rec.onend = () => {
      window.clearTimeout(giveUp);
      resolve({ text: text.trim(), problem, nothing: !text.trim() && !problem });
    };
    options.signal?.addEventListener("abort", () => rec.stop());
    options.cancel?.addEventListener("abort", () => rec.abort());
    rec.start();
  });
}

/** While Milo talks: notice when the person starts talking over it (used only if they switched that on). */
export async function waitForInterruption(stop: AbortSignal): Promise<boolean> {
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
  } catch {
    return false;
  }
  const ctx = new AudioContext();
  const analyser = ctx.createAnalyser();
  ctx.createMediaStreamSource(stream).connect(analyser);
  const samples = new Float32Array(analyser.fftSize);
  return new Promise((resolve) => {
    let loudMs = 0;
    const done = (interrupted: boolean) => {
      window.clearInterval(timer);
      stream.getTracks().forEach((t) => t.stop());
      void ctx.close();
      resolve(interrupted);
    };
    // Needs half a second of clearly loud speech, so Milo's own voice from the speakers doesn't trigger it.
    const timer = window.setInterval(() => {
      analyser.getFloatTimeDomainData(samples);
      let sum = 0;
      for (const v of samples) sum += v * v;
      loudMs = Math.sqrt(sum / samples.length) > 0.06 ? loudMs + FRAME_MS : 0;
      if (loudMs >= 500) done(true);
    }, FRAME_MS);
    stop.addEventListener("abort", () => done(false));
  });
}
