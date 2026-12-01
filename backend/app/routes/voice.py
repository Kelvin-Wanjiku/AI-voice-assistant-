"""The addresses for talking with Milo: listening, speaking, and the voice settings."""

import asyncio

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from fastapi.responses import Response
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app import memory_store as store
from app import planner
from app.db import get_db
from app.voice import listener
from app.voice.speaker import DEFAULT_SPEED, DEFAULT_VOICE, SPEEDS, VOICE_IDS, VOICES, speaker
from app.voice.speech_text import sentences, speakable

router = APIRouter(prefix="/voice", tags=["voice"])

DEFAULT_VOLUME = 1.0


# ---------------------------------------------------------------- settings
class VoiceSettings(BaseModel):
    voice: str = DEFAULT_VOICE
    speed: float = DEFAULT_SPEED
    volume: float = DEFAULT_VOLUME  # 0.3 to 1.5 (above 1 = louder than the voice file)
    voice_on: bool = True  # Milo speaks its answers
    keep_listening: bool = True  # after answering, Milo listens for a moment for a reply
    talk_to_interrupt: bool = False  # talking while Milo speaks stops it (can misfire with loud speakers)


class VoiceSettingsIn(BaseModel):
    voice: str | None = None
    speed: float | None = Field(default=None, ge=SPEEDS[0], le=SPEEDS[1])
    volume: float | None = Field(default=None, ge=0.3, le=1.5)
    voice_on: bool | None = None
    keep_listening: bool | None = None
    talk_to_interrupt: bool | None = None


def read_settings(db: Session) -> VoiceSettings:
    p = store.get_profile(db)
    s = VoiceSettings()
    return VoiceSettings(
        voice=p.voice if p.voice in VOICE_IDS else s.voice,
        speed=p.voice_speed if p.voice_speed is not None else s.speed,
        volume=p.voice_volume if p.voice_volume is not None else s.volume,
        voice_on=p.voice_on if p.voice_on is not None else s.voice_on,
        keep_listening=p.keep_listening if p.keep_listening is not None else s.keep_listening,
        talk_to_interrupt=p.talk_to_interrupt if p.talk_to_interrupt is not None else s.talk_to_interrupt,
    )


@router.get("/settings", response_model=VoiceSettings)
def get_voice_settings(db: Session = Depends(get_db)):
    return read_settings(db)


@router.put("/settings", response_model=VoiceSettings)
def change_voice_settings(body: VoiceSettingsIn, db: Session = Depends(get_db)):
    if body.voice is not None and body.voice not in VOICE_IDS:
        raise HTTPException(status_code=400, detail="I don't know that voice.")
    p = store.get_profile(db)
    for field, column in (("voice", "voice"), ("speed", "voice_speed"), ("volume", "voice_volume"),
                          ("voice_on", "voice_on"), ("keep_listening", "keep_listening"),
                          ("talk_to_interrupt", "talk_to_interrupt")):
        value = getattr(body, field)
        if value is not None:
            setattr(p, column, value)
    db.commit()
    return read_settings(db)


# ---------------------------------------------------------------- what's available
@router.get("/status")
def voice_status():
    state = speaker.state()
    has_key = bool(listener.listening_key())
    return {
        "speaking": {"engine": "milo" if state.ready or not state.problem else "browser", "ready": state.ready,
                     "problem": state.problem},
        "listening": {"engine": "whisper" if has_key else "browser",
                      "problem": "" if has_key else "For the best listening, add a free Groq key as GROQ_API_KEY in backend/.env."},
        "voices": VOICES,
    }


# ---------------------------------------------------------------- speaking
class PrepareIn(BaseModel):
    text: str = Field(max_length=6000)
    voice: str | None = None
    speed: float | None = None


@router.post("/prepare")
def prepare(body: PrepareIn, db: Session = Depends(get_db)):
    """A reply, rewritten to be said out loud and split into pieces. Milo starts making the audio straight away,
    in order, so each sentence is ready before the one before it has finished playing."""
    pieces = sentences(body.text, speaker.making_speed)  # sized to how fast this computer makes speech
    settings = read_settings(db)
    speaker.make_ahead(pieces, body.voice or settings.voice, body.speed or settings.speed)
    return {"pieces": pieces}


@router.post("/stop")
def stop_speaking():
    """The person stopped Milo: don't make the rest of what it was going to say."""
    speaker.forget_ahead()
    return {"ok": True}


class SpeakIn(BaseModel):
    text: str = Field(min_length=1, max_length=600)
    voice: str | None = None
    speed: float | None = None
    prepared: bool = False  # True when the text came from /prepare already


@router.post("/speak")
async def speak(body: SpeakIn, db: Session = Depends(get_db)):
    """One piece of speech as a WAV file. 503 when Milo's own voice isn't available (the browser speaks instead)."""
    settings = read_settings(db)
    text = body.text if body.prepared else speakable(body.text)
    if not text:
        raise HTTPException(status_code=400, detail="Nothing to say.")
    voice = body.voice or settings.voice
    speed = body.speed or settings.speed
    try:
        wav = await asyncio.to_thread(speaker.say, text, voice, speed)
    except Exception as exc:  # the voice engine choked on something: let the browser say it instead
        raise HTTPException(status_code=503, detail="Milo's voice couldn't say that.") from exc
    if wav is None:
        raise HTTPException(status_code=503, detail=speaker.state().problem or "Milo's voice isn't ready yet.")
    return Response(content=wav, media_type="audio/wav", headers={"Cache-Control": "no-store"})


# ---------------------------------------------------------------- listening
def listening_hint(db: Session) -> str:
    """Names and words Whisper should expect, so it spells them right ("Brentford", "Uppsala", "Anna")."""
    profile = store.get_profile(db)
    name = profile.name or "The person"
    words: list[str] = []
    if profile.town:
        words.append(profile.town.split(",")[0])
    today = planner.now().date()
    for day_plans in planner.plans_between(db, today, 7).values():
        words += [p.title for p in day_plans]
    words += [m.text for m in store.list_memories(db)[:15]] if profile.memory_enabled else []
    seen, unique = set(), []
    for w in words:
        if w.lower() not in seen:
            seen.add(w.lower())
            unique.append(w)
    hint = f"{name} is talking to Milo, a friendly assistant."
    if unique:
        hint += " Things they might mention: " + "; ".join(unique) + "."
    return hint[:800]


@router.post("/listen")
async def listen(audio: UploadFile = File(...), db: Session = Depends(get_db)):
    data = await audio.read()
    heard = await asyncio.to_thread(
        listener.transcribe, data, audio.filename or "speech.webm", audio.content_type or "audio/webm", listening_hint(db)
    )
    if heard.problem == "no_key":
        raise HTTPException(status_code=409, detail="no_key")  # the browser listens instead
    return {"text": heard.text, "problem": heard.problem}
