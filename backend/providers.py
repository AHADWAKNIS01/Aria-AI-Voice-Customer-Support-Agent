"""Async REST clients for Sarvam AI (STT saaras:v4, TTS bulbul:v4-flash, LLM fallback) & Groq LLM."""

from __future__ import annotations

import json
import logging
import os
from typing import Any

import httpx

from policies import KEYTERMS, clamp_speed, normalize_lang_code, resolve_speaker

logger = logging.getLogger(__name__)
SARVAM_TTS_MAX_CHARS = 2500

SARVAM_STT_URL = "https://api.sarvam.ai/speech-to-text"
SARVAM_TTS_URL = "https://api.sarvam.ai/text-to-speech"
SARVAM_CHAT_URL = "https://api.sarvam.ai/v1/chat/completions"
GROQ_CHAT_URL = "https://api.groq.com/openai/v1/chat/completions"


async def sarvam_stt(
    audio_bytes: bytes,
    filename: str = "audio.webm",
    content_type: str = "audio/webm",
    language: str | None = None,
) -> str:
    api_key = os.getenv("SARVAM_API_KEY", "").strip()
    if not api_key:
        raise RuntimeError("SARVAM_API_KEY is missing in backend/.env")

    data: dict[str, Any] = {
        "model": "saaras:v4",
        "mode": "codemix",
        "language_code": "unknown" if not language or language.lower().startswith("auto") else normalize_lang_code(language),
        "keyterms": json.dumps(KEYTERMS),
    }
    clean_ct = (content_type or "audio/webm").split(";", 1)[0].strip().lower() or "audio/webm"
    files = {"file": (filename or "audio.webm", audio_bytes, clean_ct)}
    headers = {"api-subscription-key": api_key}

    async with httpx.AsyncClient(timeout=20.0) as client:
        resp = await client.post(SARVAM_STT_URL, headers=headers, data=data, files=files)
        if resp.status_code == 400 and "keyterms" in resp.text.lower():
            # Fallback in case account/endpoint expects prompt string instead of keyterms
            data.pop("keyterms", None)
            data["prompt"] = ", ".join(KEYTERMS)
            resp = await client.post(SARVAM_STT_URL, headers=headers, data=data, files=files)
        if resp.status_code >= 400:
            raise RuntimeError(f"Sarvam STT error ({resp.status_code}): {resp.text[:240]}")
        payload = resp.json()
        return str(payload.get("transcript") or "").strip()


async def call_llm(
    messages: list[dict[str, Any]],
    tools: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    provider = os.getenv("LLM_PROVIDER", "groq").strip().lower()
    groq_key = os.getenv("GROQ_API_KEY", "").strip()
    sarvam_key = os.getenv("SARVAM_API_KEY", "").strip()

    use_sarvam = provider == "sarvam" or not groq_key
    if use_sarvam:
        if not sarvam_key:
            raise RuntimeError("Neither GROQ_API_KEY nor SARVAM_API_KEY is set in backend/.env")
        url = SARVAM_CHAT_URL
        headers = {"api-subscription-key": sarvam_key, "Content-Type": "application/json"}
        body: dict[str, Any] = {
            "model": os.getenv("SARVAM_LLM_MODEL", "sarvam-105b"),
            "messages": messages,
            "temperature": 0.3,
            "max_tokens": 700,
        }
        if tools:
            body["tools"] = tools
            body["tool_choice"] = "auto"
    else:
        url = GROQ_CHAT_URL
        headers = {"Authorization": f"Bearer {groq_key}", "Content-Type": "application/json"}
        body = {
            "model": os.getenv("GROQ_MODEL", "openai/gpt-oss-120b"),
            "messages": messages,
            "temperature": 0.3,
            "max_tokens": 700,
        }
        if tools:
            body["tools"] = tools
            body["tool_choice"] = "auto"

    async with httpx.AsyncClient(timeout=25.0) as client:
        resp = await client.post(url, headers=headers, json=body)
        if resp.status_code >= 400 and not use_sarvam and sarvam_key:
            # Graceful provider fallback to sarvam-105b if Groq errors out
            fb_body = {**body, "model": os.getenv("SARVAM_LLM_MODEL", "sarvam-105b")}
            fb_resp = await client.post(
                SARVAM_CHAT_URL,
                headers={"api-subscription-key": sarvam_key, "Content-Type": "application/json"},
                json=fb_body,
            )
            if fb_resp.status_code < 400:
                return fb_resp.json()["choices"][0]["message"]
        if resp.status_code >= 400:
            raise RuntimeError(f"LLM error ({resp.status_code}): {resp.text[:260]}")
        return resp.json()["choices"][0]["message"]


async def sarvam_tts(
    text: str,
    speaker: str | None = None,
    speed: Any = 1.0,
    language: str | None = None,
) -> str:
    api_key = os.getenv("SARVAM_API_KEY", "").strip()
    if not api_key:
        raise RuntimeError("SARVAM_API_KEY is missing in backend/.env")

    clean_text = (text or "").strip()
    if not clean_text:
        return ""

    if len(clean_text) > SARVAM_TTS_MAX_CHARS:
        logger.warning("Truncating Sarvam TTS input from %d to %d chars", len(clean_text), SARVAM_TTS_MAX_CHARS)
        clean_text = clean_text[:SARVAM_TTS_MAX_CHARS]

    payload = {
        "text": clean_text,
        "language_code": normalize_lang_code(language),
        "model": "bulbul:v4-flash",
        "speaker": resolve_speaker(speaker),
        "pace": clamp_speed(speed),
        "speech_sample_rate": 24000,
    }
    headers = {"api-subscription-key": api_key, "Content-Type": "application/json"}

    async with httpx.AsyncClient(timeout=20.0) as client:
        resp = await client.post(SARVAM_TTS_URL, headers=headers, json=payload)
        if resp.status_code >= 400:
            raise RuntimeError(f"Sarvam TTS error ({resp.status_code}): {resp.text[:240]}")
        audios = resp.json().get("audios") or []
        return str(audios[0]) if audios else ""
