"""Milo's voice: Kokoro, a free and natural-sounding voice that runs on this computer.

The voice files (about 350 MB) are downloaded once with:  python -m app.voice.get_voices
If they're missing, the app falls back to the browser's own voice and About me says how to fix it.
"""

import io
import logging
import threading
import time
from collections import OrderedDict
from dataclasses import dataclass
from pathlib import Path

from app.config import get_settings

log = logging.getLogger("milo.voice")

MODEL_FILE = "kokoro-v1.0.onnx"
VOICES_FILE = "voices-v1.0.bin"

# The voices offered on About me: the clearest and warmest of Kokoro's English voices.
# Order matters: the first is the default.
VOICES = [
    {"id": "af_heart", "name": "Heart", "about": "Warm and gentle. American woman.", "lang": "en-us"},
    {"id": "bf_emma", "name": "Emma", "about": "Calm and kind. British woman.", "lang": "en-gb"},
    {"id": "am_michael", "name": "Michael", "about": "Steady and friendly. American man.", "lang": "en-us"},
    {"id": "bm_george", "name": "George", "about": "Soft and reassuring. British man.", "lang": "en-gb"},
    {"id": "bf_isabella", "name": "Isabella", "about": "Clear and warm. British woman.", "lang": "en-gb"},
    {"id": "af_bella", "name": "Bella", "about": "Bright and cheerful. American woman.", "lang": "en-us"},
]
VOICE_IDS = {v["id"] for v in VOICES}
DEFAULT_VOICE = VOICES[0]["id"]
DEFAULT_SPEED = 0.9  # a little slower than normal: easier to follow
SPEEDS = (0.75, 1.25)  # slowest and fastest allowed

TAIL_SILENCE_SECONDS = 0.18  # a small pause after each sentence, like a person breathing
TARGET_PEAK = 0.89  # every voice and sentence equally loud
CACHE_SIZE = 300


@dataclass
class VoiceState:
    ready: bool
    problem: str = ""


class Speaker:
    def __init__(self):
        self._engine = None
        self._problem = ""
        self._loading = threading.Lock()
        self._speaking = threading.Lock()  # the engine makes one sentence at a time
        self._cache: OrderedDict[tuple, bytes] = OrderedDict()
        self._in_progress: dict[tuple, threading.Event] = {}
        self._guard = threading.Lock()
        # Sentences to make ahead of time, in order, so the next one is ready before the last one finishes.
        self._ahead: list[tuple] = []
        self._ahead_ready = threading.Condition(self._guard)
        self._worker: threading.Thread | None = None
        # How long making speech takes compared with saying it, measured on this computer as Milo talks.
        self.making_speed = 0.65

    # ---------------------------------------------------------------- loading
    def folder(self) -> Path:
        folder = Path(get_settings().voice_models_dir)
        return folder if folder.is_absolute() else Path(__file__).resolve().parents[2] / folder

    def state(self) -> VoiceState:
        if self._engine is not None:
            return VoiceState(True)
        if self._problem:
            return VoiceState(False, self._problem)
        missing = [f for f in (MODEL_FILE, VOICES_FILE) if not (self.folder() / f).exists()]
        if missing:
            return VoiceState(False, "Milo's voice isn't installed yet. In the backend terminal run: python -m app.voice.get_voices")
        return VoiceState(False, "")  # installed, not loaded yet

    def load(self):
        """Load the voice. Takes a second or two, so it's done once, at start-up, in the background."""
        with self._loading:
            if self._engine is not None or self._problem:
                return self._engine
            try:
                from kokoro_onnx import Kokoro
            except ImportError:
                self._problem = "The voice software isn't installed. In the backend terminal run: pip install -r requirements.txt"
                return None
            folder = self.folder()
            if not (folder / MODEL_FILE).exists() or not (folder / VOICES_FILE).exists():
                return None  # state() explains; checked again next time, so a download is picked up without restarting
            try:
                self._engine = Kokoro(str(folder / MODEL_FILE), str(folder / VOICES_FILE))
                log.info("Milo's voice is ready.")
            except Exception as exc:  # a damaged download, usually
                log.error("Couldn't load Milo's voice: %s", exc)
                self._problem = "Milo's voice files look damaged. Run python -m app.voice.get_voices again."
            return self._engine

    def warm_up(self):
        """Load and say one short word, so the first real sentence comes quickly."""
        try:
            if self.load() is not None:
                self.say("Hello.", DEFAULT_VOICE, DEFAULT_SPEED)
        except Exception as exc:
            log.warning("Voice warm-up failed: %s", exc)

    # ---------------------------------------------------------------- speaking
    def _key(self, text: str, voice: str, speed: float) -> tuple:
        voice = voice if voice in VOICE_IDS else DEFAULT_VOICE
        speed = round(min(max(speed, SPEEDS[0]), SPEEDS[1]), 2)
        return (text, voice, speed)

    def say(self, text: str, voice: str = DEFAULT_VOICE, speed: float = DEFAULT_SPEED) -> bytes | None:
        """One piece of speakable text as a WAV file. None if the voice isn't available."""
        key = self._key(text, voice, speed)
        while True:
            with self._guard:
                if key in self._cache:
                    self._cache.move_to_end(key)
                    return self._cache[key]
                waiting = self._in_progress.get(key)
                if waiting is None:
                    mine = self._in_progress[key] = threading.Event()
                    break
            waiting.wait(30)  # someone else is already making this one: use theirs
        try:
            engine = self.load()
            if engine is None:
                return None
            lang = next(v["lang"] for v in VOICES if v["id"] == key[1])
            with self._speaking:
                started = time.monotonic()
                samples, rate = engine.create(key[0], voice=key[1], speed=key[2], lang=lang)
                took = time.monotonic() - started
            seconds = len(samples) / rate if rate else 0
            if seconds > 0.8:  # learn this computer's speed (slowly, so one odd sentence doesn't matter)
                self.making_speed = min(1.5, max(0.1, 0.7 * self.making_speed + 0.3 * took / seconds))
            wav = _to_wav(samples, rate)
            with self._guard:
                self._cache[key] = wav
                if len(self._cache) > CACHE_SIZE:
                    self._cache.popitem(last=False)
            return wav
        finally:
            with self._guard:
                self._in_progress.pop(key, None)
            mine.set()

    def make_ahead(self, pieces: list[str], voice: str, speed: float) -> None:
        """Start making these sentences now, in order, in the background. A newer reply replaces older waiting ones."""
        if self.state().problem:
            return
        with self._guard:
            self._ahead = [self._key(p, voice, speed) for p in pieces]
            self._ahead_ready.notify()
            if self._worker is None or not self._worker.is_alive():
                self._worker = threading.Thread(target=self._work_ahead, daemon=True)
                self._worker.start()

    def forget_ahead(self) -> None:
        """The person stopped Milo: don't make the rest."""
        with self._guard:
            self._ahead = []

    def _work_ahead(self) -> None:
        while True:
            with self._guard:
                while not self._ahead:
                    self._ahead_ready.wait()
                key = self._ahead.pop(0)
            try:
                self.say(*key)
            except Exception as exc:
                log.warning("Couldn't make a sentence ahead: %s", exc)


def _to_wav(samples, rate: int) -> bytes:
    import numpy as np
    import soundfile as sf

    audio = np.asarray(samples, dtype="float32")
    peak = float(np.max(np.abs(audio))) if audio.size else 0.0
    if peak > 0:
        audio = audio * (TARGET_PEAK / peak)
    # Soft start and end, so there's no click.
    fade = min(int(rate * 0.01), audio.size // 2)
    if fade:
        ramp = np.linspace(0.0, 1.0, fade, dtype="float32")
        audio[:fade] *= ramp
        audio[-fade:] *= ramp[::-1]
    audio = np.concatenate([audio, np.zeros(int(rate * TAIL_SILENCE_SECONDS), dtype="float32")])
    out = io.BytesIO()
    sf.write(out, audio, rate, format="WAV", subtype="PCM_16")
    return out.getvalue()


speaker = Speaker()
