"""Minimal first-call test for Sarvam AI Text-to-Speech (bulbul:v4-flash)."""

import base64
import os
from pathlib import Path

from sarvamai import SarvamAI

ENV_PATH = Path(__file__).parent / ".env"
OUT_PATH = Path(__file__).parent / "tts_test.wav"


def load_env(path: Path) -> None:
    if not path.exists():
        return
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        os.environ.setdefault(k.strip(), v.strip())


load_env(ENV_PATH)
api_key = os.getenv("SARVAM_API_KEY", "").strip()
if not api_key or api_key.startswith("your_"):
    raise SystemExit("Add your real SARVAM_API_KEY to backend/.env and re-run.")

client = SarvamAI(api_subscription_key=api_key)
response = client.text_to_speech.convert(
    text="Hello! Welcome to Aura Skincare. I am Aria, how can I help you today?",
    language_code="en-IN",
    model="bulbul:v4-flash",
    speaker="simran_en_customer",
    pace=1.0,
)

audio_bytes = base64.b64decode("".join(response.audios))
OUT_PATH.write_bytes(audio_bytes)
print(f"Saved {len(audio_bytes)} bytes to {OUT_PATH}")
