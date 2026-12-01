"""Downloads Milo's voice (Kokoro) once. Run from the backend folder, with the venv active:

    python -m app.voice.get_voices

About 350 MB. It's saved in backend/voice-models (ignored by git), and the backend picks it up by itself.
"""

import sys

import httpx

from app.voice.speaker import MODEL_FILE, VOICES_FILE, speaker

SOURCE = "https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/"
SIZES = {MODEL_FILE: 325_532_387, VOICES_FILE: 28_214_398}


def download(name: str) -> None:
    target = speaker.folder() / name
    if target.exists() and target.stat().st_size == SIZES[name]:
        print(f"{name}: already here.")
        return
    part = target.with_suffix(target.suffix + ".part")
    print(f"Downloading {name} ...")
    with httpx.stream("GET", SOURCE + name, follow_redirects=True, timeout=60) as response:
        response.raise_for_status()
        total = int(response.headers.get("content-length", SIZES[name]))
        done = 0
        with part.open("wb") as file:
            for chunk in response.iter_bytes(1 << 20):
                file.write(chunk)
                done += len(chunk)
                print(f"\r  {done * 100 // total:3d}%  ({done // 1_000_000} of {total // 1_000_000} MB)", end="", flush=True)
    print()
    if part.stat().st_size != SIZES[name]:
        part.unlink()
        sys.exit(f"{name} didn't download completely. Please run this again.")
    part.replace(target)


def main() -> None:
    speaker.folder().mkdir(parents=True, exist_ok=True)
    try:
        for name in (MODEL_FILE, VOICES_FILE):
            download(name)
    except httpx.HTTPError as exc:
        sys.exit(f"Download failed ({exc.__class__.__name__}). Check the internet connection and run this again.")
    print("Trying the voice ...")
    if speaker.say("Hello, I'm Milo.") is None:
        sys.exit(speaker.state().problem or "The voice didn't load.")
    print(f"Done. Milo's voice is ready in {speaker.folder()}. Restart the backend if it's running.")


if __name__ == "__main__":
    main()
