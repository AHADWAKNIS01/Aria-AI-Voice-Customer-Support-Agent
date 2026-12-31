"""FastAPI backend for Aria (Aura Skincare Voice Support Agent)."""

from __future__ import annotations

import json
import os
import time
from typing import Any

from dotenv import load_dotenv
from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

load_dotenv()

import store
from policies import build_system_prompt, clamp_speed, resolve_speaker
from providers import call_llm, sarvam_stt, sarvam_tts
from tools import TOOL_SCHEMAS, execute_tool

app = FastAPI(title="Aria Voice Agent API", version="1.0.0")

raw_origins = os.getenv("CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173")
origins = [o.strip() for o in raw_origins.split(",") if o.strip()]

app.add_middleware(
    CORSMiddleware,
    allow_origins=origins if origins else ["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class TTSPreviewRequest(BaseModel):
    text: str = "Hello! Welcome to Aura Skincare. मैं आपकी क्या मदद कर सकती हूँ?"
    speaker: str = "simran_en_customer"
    speed: float = 1.0
    language: str = "hi-IN"


@app.get("/api/health")
def health() -> dict[str, Any]:
    return {
        "ok": True,
        "storage": store.storage_mode(),
        "llm_provider": os.getenv("LLM_PROVIDER", "groq"),
        "has_sarvam_key": bool(os.getenv("SARVAM_API_KEY", "").strip()),
        "has_groq_key": bool(os.getenv("GROQ_API_KEY", "").strip()),
    }


def _safe_json(raw: str | None, fallback: Any) -> Any:
    if not raw:
        return fallback
    try:
        return json.loads(raw)
    except Exception:
        return fallback


def _build_llm_messages(system_prompt: str, history: list[dict[str, Any]], user_text: str) -> list[dict[str, Any]]:
    messages: list[dict[str, Any]] = [{"role": "system", "content": system_prompt}]
    for item in history[-14:]:
        role = item.get("role")
        if role not in ("user", "assistant"):
            speaker = str(item.get("speaker", "")).lower()
            role = "assistant" if speaker in ("aria", "ai", "assistant") else "user" if speaker in ("customer", "user") else None
        content = str(item.get("content") or item.get("text") or "").strip()
        if role and content:
            messages.append({"role": role, "content": content})
    if user_text:
        messages.append({"role": "user", "content": user_text})
    return messages


@app.post("/api/voice/turn")
async def voice_turn(
    audio: UploadFile | None = File(default=None),
    text_override: str | None = Form(default=None),
    call_id: str = Form(default="CALL-LIVE"),
    history: str = Form(default="[]"),
    voice_settings: str = Form(default="{}"),
) -> dict[str, Any]:
    t0 = time.perf_counter()
    stt_ms = 0
    llm_ms = 0
    tts_ms = 0

    saved_cfg = store.get_settings()
    incoming_cfg = _safe_json(voice_settings, {})
    cfg = {**saved_cfg, **(incoming_cfg if isinstance(incoming_cfg, dict) else {})}
    # Support both `voice` and legacy `voiceId`
    speaker = resolve_speaker(cfg.get("voice") or cfg.get("voiceId"))
    speed = clamp_speed(cfg.get("speed", 1.0))
    language = str(cfg.get("language") or "Auto-detect")

    # 1. STT (or optional typed input / silence trigger)
    t_stt = time.perf_counter()
    user_text = (text_override or "").strip()
    if not user_text and audio is not None:
        audio_bytes = await audio.read()
        if audio_bytes:
            try:
                user_text = await sarvam_stt(
                    audio_bytes,
                    filename=audio.filename or "audio.webm",
                    content_type=audio.content_type or "audio/webm",
                    language=language,
                )
            except Exception as exc:
                raise HTTPException(status_code=502, detail=f"STT failed: {exc}") from exc
    stt_ms = int((time.perf_counter() - t_stt) * 1000)

    if not user_text:
        return {
            "call_id": call_id,
            "user_text": "",
            "reply_text": "",
            "audio_base64": "",
            "tools_used": [],
            "handoff_card": None,
            "order_updates": [],
            "end_call": False,
            "latency": {"stt_ms": stt_ms, "llm_ms": 0, "tts_ms": 0, "total_ms": int((time.perf_counter() - t0) * 1000)},
        }

    # 2. LLM + strictly enforced tool loop (max 3 tool rounds)
    hist_list = _safe_json(history, [])
    if not isinstance(hist_list, list):
        hist_list = []

    system_prompt = build_system_prompt(cfg)
    messages = _build_llm_messages(system_prompt, hist_list, user_text)

    tools_used: list[dict[str, Any]] = []
    handoff_card: dict[str, Any] | None = None
    order_updates: list[dict[str, Any]] = []
    end_call = False
    reply_text = ""

    t_llm = time.perf_counter()
    try:
        for _ in range(3):
            msg = await call_llm(messages, tools=TOOL_SCHEMAS)
            tool_calls = msg.get("tool_calls") or []
            if not tool_calls:
                reply_text = str(msg.get("content") or "").strip()
                break

            messages.append(msg)
            for tc in tool_calls:
                fn = tc.get("function") or {}
                fn_name = str(fn.get("name") or "")
                raw_args = fn.get("arguments")
                args = raw_args if isinstance(raw_args, dict) else _safe_json(raw_args, {})
                result = execute_tool(fn_name, args if isinstance(args, dict) else {})

                tools_used.append({
                    "name": fn_name,
                    "input": args,
                    "output": result,
                    "status": result.get("status_code", 200),
                })

                if fn_name == "cancel_order" and result.get("cancelled") and result.get("order"):
                    order_updates.append(result["order"])
                if fn_name == "transfer_to_human" and result.get("handoff_card"):
                    handoff_card = result["handoff_card"]
                    end_call = True

                messages.append({
                    "role": "tool",
                    "tool_call_id": tc.get("id", fn_name),
                    "content": json.dumps(result, ensure_ascii=False),
                })
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"LLM failed: {exc}") from exc
    llm_ms = int((time.perf_counter() - t_llm) * 1000)

    if not reply_text:
        reply_text = (
            "I'm connecting you to a human specialist now with your details."
            if handoff_card
            else "Sorry, I couldn't process that right now. Could you please repeat?"
        )

    # 3. TTS (Bulbul v4-flash with live pace & speaker)
    t_tts = time.perf_counter()
    audio_base64 = ""
    try:
        audio_base64 = await sarvam_tts(reply_text, speaker=speaker, speed=speed, language=language)
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"TTS failed: {exc}") from exc
    tts_ms = int((time.perf_counter() - t_tts) * 1000)

    return {
        "call_id": call_id,
        "user_text": user_text,
        "reply_text": reply_text,
        "audio_base64": audio_base64,
        "tools_used": tools_used,
        "handoff_card": handoff_card,
        "order_updates": order_updates,
        "end_call": end_call,
        "latency": {
            "stt_ms": stt_ms,
            "llm_ms": llm_ms,
            "tts_ms": tts_ms,
            "total_ms": int((time.perf_counter() - t0) * 1000),
        },
    }


@app.post("/api/tts/preview")
async def tts_preview(req: TTSPreviewRequest) -> dict[str, Any]:
    t0 = time.perf_counter()
    try:
        audio_base64 = await sarvam_tts(
            req.text,
            speaker=resolve_speaker(req.speaker),
            speed=clamp_speed(req.speed),
            language=req.language,
        )
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"TTS preview failed: {exc}") from exc
    return {
        "audio_base64": audio_base64,
        "speaker": resolve_speaker(req.speaker),
        "speed": clamp_speed(req.speed),
        "tts_ms": int((time.perf_counter() - t0) * 1000),
    }


@app.get("/api/orders")
def api_get_orders() -> list[dict[str, Any]]:
    return store.list_orders()


@app.post("/api/orders")
def api_post_order(order: dict[str, Any]) -> dict[str, Any]:
    try:
        return store.upsert_order(order)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/demo/reset")
def api_demo_reset() -> dict[str, Any]:
    orders = store.reset_demo_data()
    return {"ok": True, "orders": orders}


@app.get("/api/calls")
def api_get_calls() -> list[dict[str, Any]]:
    return store.list_calls()


@app.post("/api/calls")
def api_post_call(record: dict[str, Any]) -> dict[str, Any]:
    return store.save_call(record)


@app.get("/api/settings")
def api_get_settings() -> dict[str, Any]:
    return store.get_settings()


@app.put("/api/settings")
def api_put_settings(settings: dict[str, Any]) -> dict[str, Any]:
    return store.save_settings(settings)
