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

_HTTP_CLIENT: httpx.AsyncClient | None = None


def get_http_client() -> httpx.AsyncClient:
    global _HTTP_CLIENT
    if _HTTP_CLIENT is None or _HTTP_CLIENT.is_closed:
        _HTTP_CLIENT = httpx.AsyncClient(
            timeout=httpx.Timeout(25.0, connect=5.0),
            limits=httpx.Limits(max_keepalive_connections=20, max_connections=40, keepalive_expiry=60.0),
        )
    return _HTTP_CLIENT


async def close_http_client() -> None:
    global _HTTP_CLIENT
    if _HTTP_CLIENT is not None and not _HTTP_CLIENT.is_closed:
        await _HTTP_CLIENT.aclose()
    _HTTP_CLIENT = None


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

    client = get_http_client()
    resp = await client.post(SARVAM_STT_URL, headers=headers, data=data, files=files, timeout=20.0)
    if resp.status_code == 400 and "keyterms" in resp.text.lower():
        # Fallback in case account/endpoint expects prompt string instead of keyterms
        data.pop("keyterms", None)
        data["prompt"] = ", ".join(KEYTERMS)
        resp = await client.post(SARVAM_STT_URL, headers=headers, data=data, files=files, timeout=20.0)
    if resp.status_code >= 400:
        raise RuntimeError(f"Sarvam STT error ({resp.status_code}): {resp.text[:240]}")
    payload = resp.json()
    return str(payload.get("transcript") or "").strip()


async def call_llm(
    messages: list[dict[str, Any]],
    tools: list[dict[str, Any]] | None = None,
    reply_length: str = "Short",
) -> dict[str, Any]:
    provider = os.getenv("LLM_PROVIDER", "groq").strip().lower()
    groq_key = os.getenv("GROQ_API_KEY", "").strip()
    sarvam_key = os.getenv("SARVAM_API_KEY", "").strip()
    rl = (reply_length or "").strip().lower()
    max_tok = 500 if rl == "detailed" else 320 if rl == "balanced" else 220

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
            "max_tokens": max_tok,
        }
        if tools:
            body["tools"] = tools
            body["tool_choice"] = "auto"
    else:
        url = GROQ_CHAT_URL
        model = os.getenv("GROQ_MODEL", "openai/gpt-oss-120b")
        headers = {"Authorization": f"Bearer {groq_key}", "Content-Type": "application/json"}
        body = {
            "model": model,
            "messages": messages,
            "temperature": 0.3,
            "max_completion_tokens": max_tok,
        }
        if "gpt-oss" in model.lower():
            body["reasoning_effort"] = "low"
            body["reasoning_format"] = "hidden"
        if tools:
            body["tools"] = tools
            body["tool_choice"] = "auto"

    client = get_http_client()
    resp = await client.post(url, headers=headers, json=body, timeout=25.0)
    if resp.status_code == 400 and not use_sarvam:
        err_low = resp.text.lower()
        retry_body = dict(body)
        changed = False
        if "reasoning_format" in err_low and "reasoning_format" in retry_body:
            retry_body.pop("reasoning_format", None)
            changed = True
        if "reasoning_effort" in err_low and "reasoning_effort" in retry_body:
            retry_body.pop("reasoning_effort", None)
            changed = True
        if "max_completion_tokens" in err_low and "max_completion_tokens" in retry_body:
            retry_body["max_tokens"] = retry_body.pop("max_completion_tokens")
            changed = True
        if changed:
            resp = await client.post(url, headers=headers, json=retry_body, timeout=25.0)
    if resp.status_code >= 400 and not use_sarvam and sarvam_key:
        # Graceful provider fallback to sarvam-105b if Groq errors out
        fb_body: dict[str, Any] = {
            "model": os.getenv("SARVAM_LLM_MODEL", "sarvam-105b"),
            "messages": messages,
            "temperature": 0.3,
            "max_tokens": max_tok,
        }
        if tools:
            fb_body["tools"] = tools
            fb_body["tool_choice"] = "auto"
        fb_resp = await client.post(
            SARVAM_CHAT_URL,
            headers={"api-subscription-key": sarvam_key, "Content-Type": "application/json"},
            json=fb_body,
            timeout=25.0,
        )
        if fb_resp.status_code < 400:
            msg = fb_resp.json()["choices"][0]["message"]
            return {k: v for k, v in msg.items() if k != "reasoning"}
    if resp.status_code >= 400:
        raise RuntimeError(f"LLM error ({resp.status_code}): {resp.text[:260]}")
    msg = resp.json()["choices"][0]["message"]
    return {k: v for k, v in msg.items() if k != "reasoning"}


def _log_llm_error(provider: str, status: int | str, body_text: str) -> None:
    """Log LLM error status, code, and message only (never keys or personal data)."""
    code = None
    msg = (body_text or "")[:240]
    try:
        parsed = json.loads(body_text or "{}")
        err = parsed.get("error") if isinstance(parsed, dict) else None
        if isinstance(err, dict):
            code = err.get("code") or err.get("type")
            msg = str(err.get("message") or msg)[:240]
    except Exception:
        pass
    logger.error("LLM error provider=%s status=%s code=%s message=%s", provider, status, code, msg)


async def _iter_sse_tool_and_text(resp):
    tc_acc: dict[int, dict[str, Any]] = {}
    async for line in resp.aiter_lines():
        if not line.startswith("data:"):
            continue
        raw = line[5:].strip()
        if raw == "[DONE]":
            break
        if not raw:
            continue
        try:
            chunk = json.loads(raw)
        except Exception:
            continue
        delta = ((chunk.get("choices") or [{}])[0].get("delta")) or {}
        txt = delta.get("content")
        if txt:
            yield {"type": "text", "delta": txt}
        for tcd in (delta.get("tool_calls") or []):
            idx = int(tcd.get("index", 0))
            ent = tc_acc.setdefault(idx, {"id": "", "type": "function", "function": {"name": "", "arguments": ""}})
            if tcd.get("id"):
                ent["id"] = str(tcd["id"])
            fn = tcd.get("function") or {}
            if fn.get("name"):
                ent["function"]["name"] += str(fn["name"])
            if fn.get("arguments"):
                ent["function"]["arguments"] += str(fn["arguments"])
    if tc_acc:
        final_tcs = []
        for k in sorted(tc_acc):
            ent = tc_acc[k]
            if not ent["id"]:
                ent["id"] = f"call_{k}"
            ent["function"]["arguments"] = (ent["function"]["arguments"] or "").strip() or "{}"
            final_tcs.append(ent)
        yield {"type": "tool_calls", "tool_calls": final_tcs}


async def stream_llm_events(
    messages: list[dict[str, Any]],
    tools: list[dict[str, Any]] | None = None,
    reply_length: str = "Short",
):
    """Yield {'type':'text','delta':str} as tokens arrive, or {'type':'tool_calls','tool_calls':list}."""
    import asyncio

    provider = os.getenv("LLM_PROVIDER", "groq").strip().lower()
    groq_key = os.getenv("GROQ_API_KEY", "").strip()
    sarvam_key = os.getenv("SARVAM_API_KEY", "").strip()
    rl = (reply_length or "").strip().lower()
    max_tok = 500 if rl == "detailed" else 320 if rl == "balanced" else 220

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
            "max_tokens": max_tok,
            "stream": True,
        }
    else:
        url = GROQ_CHAT_URL
        model = os.getenv("GROQ_MODEL", "openai/gpt-oss-120b")
        headers = {"Authorization": f"Bearer {groq_key}", "Content-Type": "application/json"}
        body = {
            "model": model,
            "messages": messages,
            "temperature": 0.3,
            "max_completion_tokens": max_tok,
            "stream": True,
        }
        if "gpt-oss" in model.lower():
            body["reasoning_effort"] = "low"
            body["reasoning_format"] = "hidden"
    if tools:
        body["tools"] = tools
        body["tool_choice"] = "auto"

    client = get_http_client()
    attempts = [("sarvam" if use_sarvam else "groq", url, headers, body, use_sarvam)]
    if not use_sarvam and sarvam_key:
        fb_body: dict[str, Any] = {
            "model": os.getenv("SARVAM_LLM_MODEL", "sarvam-105b"),
            "messages": messages,
            "temperature": 0.3,
            "max_tokens": max_tok,
            "stream": True,
        }
        if tools:
            fb_body["tools"] = tools
            fb_body["tool_choice"] = "auto"
        attempts.append(("sarvam", SARVAM_CHAT_URL, {"api-subscription-key": sarvam_key, "Content-Type": "application/json"}, fb_body, True))

    last_err: Exception | None = None
    for p_name, a_url, a_headers, a_body, is_sarvam in attempts:
        # Retry once on 429 or timeout before falling back to next provider
        for retry_idx in range(2):
            emitted_any = False
            try:
                async with client.stream("POST", a_url, headers=a_headers, json=a_body, timeout=18.0) as resp:
                    if resp.status_code == 429 and retry_idx == 0:
                        err_txt = (await resp.aread()).decode("utf-8", errors="ignore")
                        _log_llm_error(p_name, 429, err_txt)
                        await asyncio.sleep(0.5)
                        continue
                    if resp.status_code == 400 and not is_sarvam:
                        err_txt = (await resp.aread()).decode("utf-8", errors="ignore")
                        _log_llm_error(p_name, 400, err_txt)
                        low = err_txt.lower()
                        retry_body = dict(a_body)
                        changed = False
                        if "reasoning_format" in low and "reasoning_format" in retry_body:
                            retry_body.pop("reasoning_format", None); changed = True
                        if "reasoning_effort" in low and "reasoning_effort" in retry_body:
                            retry_body.pop("reasoning_effort", None); changed = True
                        if "max_completion_tokens" in low and "max_completion_tokens" in retry_body:
                            retry_body["max_tokens"] = retry_body.pop("max_completion_tokens"); changed = True
                        if changed:
                            async with client.stream("POST", a_url, headers=a_headers, json=retry_body, timeout=18.0) as resp2:
                                if resp2.status_code >= 400:
                                    err2 = (await resp2.aread()).decode("utf-8", errors="ignore")
                                    _log_llm_error(p_name, resp2.status_code, err2)
                                    raise RuntimeError(f"LLM stream error ({resp2.status_code})")
                                async for ev in _iter_sse_tool_and_text(resp2):
                                    emitted_any = True
                                    yield ev
                                return
                        raise RuntimeError("LLM stream error (400)")
                    if resp.status_code >= 400:
                        err_txt = (await resp.aread()).decode("utf-8", errors="ignore")
                        _log_llm_error(p_name, resp.status_code, err_txt)
                        raise RuntimeError(f"LLM stream error ({resp.status_code})")
                    async for ev in _iter_sse_tool_and_text(resp):
                        emitted_any = True
                        yield ev
                    return
            except httpx.TimeoutException as exc:
                _log_llm_error(p_name, "timeout", type(exc).__name__)
                last_err = exc
                if retry_idx == 0 and not emitted_any:
                    await asyncio.sleep(0.3)
                    continue
                if emitted_any:
                    raise
                break
            except Exception as exc:
                last_err = exc
                if emitted_any:
                    raise
                break
    if last_err:
        raise last_err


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

    client = get_http_client()
    resp = await client.post(SARVAM_TTS_URL, headers=headers, json=payload, timeout=20.0)
    if resp.status_code >= 400:
        raise RuntimeError(f"Sarvam TTS error ({resp.status_code}): {resp.text[:240]}")
    audios = resp.json().get("audios") or []
    return str(audios[0]) if audios else ""
