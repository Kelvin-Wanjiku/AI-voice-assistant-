"""Milo's ears: turns a recording of the person's voice into text with Whisper, on Groq (free key).

Whisper sometimes "hears" words in silence or background noise (often "Thank you." or "you"),
so anything it isn't sure was speech is thrown away. Older people often pause or speak softly,
so a short pause never cuts them off: the browser decides when they've finished (see useVoice.ts).
"""

import logging
import re
from dataclasses import dataclass

from openai import APIConnectionError, APIStatusError, AuthenticationError, OpenAI, RateLimitError

from app.config import get_settings

log = logging.getLogger("milo.voice")

GROQ_URL = "https://api.groq.com/openai/v1"
MODEL = "whisper-large-v3-turbo"
MAX_BYTES = 20 * 1024 * 1024

# What Whisper typically "hears" in silence. Dropped when it wasn't confident it was speech.
PHANTOMS = {
    "thank you", "thanks", "thank you very much", "thanks for watching", "thank you for watching", "you", "bye",
    "bye bye", "okay", "oh", "so", "uh", "um", "hmm", "music", "applause", "silence", "the end",
    "please subscribe", "subtitles by the amara.org community",
}


@dataclass
class Heard:
    text: str
    problem: str = ""


def listening_key() -> str:
    s = get_settings()
    if s.groq_api_key:
        return s.groq_api_key
    if s.llm_provider.lower() == "groq":
        return s.llm_api_key
    return ""


def get_client(api_key: str) -> OpenAI:
    return OpenAI(base_url=GROQ_URL, api_key=api_key, timeout=30, max_retries=1)


def _plain(text: str) -> str:
    return re.sub(r"[^a-z' ]", "", text.lower()).strip()


def _keep(segment) -> bool:
    get = segment.get if isinstance(segment, dict) else lambda k, d=None: getattr(segment, k, d)
    no_speech = get("no_speech_prob", 0.0) or 0.0
    logprob = get("avg_logprob", 0.0) or 0.0
    text = _plain(get("text", "") or "")
    if not text:
        return False
    if no_speech > 0.6 and logprob < -0.5:
        return False  # most likely noise
    if text in PHANTOMS and (no_speech > 0.2 or logprob < -0.6):
        return False  # a typical phantom phrase, and Whisper wasn't sure
    return True


def transcribe(audio: bytes, filename: str, content_type: str, hint: str = "") -> Heard:
    key = listening_key()
    if not key:
        return Heard("", "no_key")
    if not audio:
        return Heard("")
    if len(audio) > MAX_BYTES:
        return Heard("", "That was too long for me to listen to in one go. Could you say it in shorter parts?")
    settings = get_settings()
    try:
        result = get_client(key).audio.transcriptions.create(
            model=MODEL,
            file=(filename or "speech.webm", audio, content_type or "audio/webm"),
            language=settings.voice_language or None,
            prompt=hint[:800] or None,
            response_format="verbose_json",
            temperature=0,
        )
    except AuthenticationError:
        return Heard("", "The listening key isn't right. Check GROQ_API_KEY in backend/.env.")
    except RateLimitError:
        return Heard("", "I've done a lot of listening today and need a short break. Try again in a minute.")
    except APIConnectionError:
        return Heard("", "I can't reach the internet to listen right now.")
    except APIStatusError as exc:
        log.warning("Listening failed: %s", exc.status_code)
        return Heard("", "Something went wrong while I was listening. Please try again.")

    segments = getattr(result, "segments", None)
    if segments is None and isinstance(result, dict):
        segments = result.get("segments")
    if segments:
        text = " ".join((s.get("text") if isinstance(s, dict) else s.text).strip() for s in segments if _keep(s))
    else:
        text = getattr(result, "text", "") or ""
        if _plain(text) in PHANTOMS:
            text = ""
    return Heard(re.sub(r"\s+", " ", text).strip())
