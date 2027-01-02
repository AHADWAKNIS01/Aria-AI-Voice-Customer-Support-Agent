"""FastAPI backend for Aria (Aura Skincare Voice Support Agent)."""

from __future__ import annotations

import hmac
import json
import logging
import os
import re
import shutil
import subprocess
import tempfile
import time
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any, AsyncIterator

logger = logging.getLogger(__name__)

import httpx
from dotenv import load_dotenv
from fastapi import FastAPI, File, Form, HTTPException, Request, UploadFile, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, StreamingResponse
from pydantic import BaseModel, Field

load_dotenv(Path(__file__).resolve().parent / ".env")

import store
from policies import VOICE_DISPLAY_NAMES, build_system_prompt, clamp_speed, resolve_speaker, resolve_tts_lang, resolve_voice_name
from providers import call_llm, close_http_client, sarvam_stt, sarvam_tts, stream_llm_events
from tools import TOOL_SCHEMAS, clear_call_state, execute_tool


@asynccontextmanager
async def _lifespan(_: FastAPI) -> AsyncIterator[None]:
    yield
    await close_http_client()


app = FastAPI(title="Aria Voice Agent API", version="1.0.0", lifespan=_lifespan)

DEFAULT_CORS_ORIGINS = ["http://localhost:5173", "http://127.0.0.1:5173"]
raw_origins = os.getenv("CORS_ORIGINS", ",".join(DEFAULT_CORS_ORIGINS))
origins = [o.strip() for o in raw_origins.split(",") if o.strip()] or DEFAULT_CORS_ORIGINS
allow_wildcard = "*" in origins

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"] if allow_wildcard else origins,
    allow_credentials=not allow_wildcard,
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["Accept-Ranges", "Content-Range", "Content-Length"],
)


class TTSPreviewRequest(BaseModel):
    text: str = "Hello! Welcome to Aura Skincare. मैं आपकी क्या मदद कर सकती हूँ?"
    speaker: str = "simran_en_customer"
    speed: float = 1.0
    language: str = "hi-IN"


_ACTIVE_CALLS: dict[str, dict[str, Any]] = {}
_FINALIZED_CALLS: set[str] = set()


class _LiveHub:
    def __init__(self) -> None:
        self._clients: set[WebSocket] = set()

    async def connect(self, ws: WebSocket) -> None:
        await ws.accept()
        self._clients.add(ws)

    def disconnect(self, ws: WebSocket) -> None:
        self._clients.discard(ws)

    async def broadcast(self, topic: str) -> None:
        if not self._clients:
            return
        payload = json.dumps({"type": topic, "ts": int(time.time() * 1000)})
        dead: list[WebSocket] = []
        for ws in list(self._clients):
            try:
                await ws.send_text(payload)
            except Exception:
                dead.append(ws)
        for ws in dead:
            self._clients.discard(ws)


_hub = _LiveHub()


@app.websocket("/ws/updates")
async def ws_updates(ws: WebSocket) -> None:
    await _hub.connect(ws)
    owned_call_ids: set[str] = set()
    try:
        while True:
            raw = await ws.receive_text()
            if not raw or raw == "ping":
                continue
            try:
                msg = json.loads(raw)
            except Exception:
                continue
            if not isinstance(msg, dict):
                continue
            mtype = msg.get("type")
            cid = str(msg.get("call_id") or "").strip()
            if mtype == "call_start" and cid and _SAFE_CALL_ID_RE.match(cid):
                raw_token = str(msg.get("access_token") or "").strip()
                verified = await _verify_token(raw_token) if raw_token else None
                if not verified:
                    logger.warning("WS call_start rejected: invalid or missing token for call_id=%s", cid)
                    try:
                        await ws.send_text(json.dumps({"type": "error", "detail": "Invalid or missing token"}))
                    except Exception:
                        pass
                    continue
                owned_call_ids.add(cid)
                _FINALIZED_CALLS.discard(cid)
                _ACTIVE_CALLS[cid] = {
                    "call_id": cid,
                    "user_id": verified["id"],
                    "user_email": verified["email"],
                    "customer_name": verified["name"] or verified["email"] or "Customer",
                    "order_id": None,
                    "customer_verified": False,
                    "started_at": time.time(),
                    "transcript": [],
                    "tools_used": [],
                    "language": msg.get("language") or "Auto-detect",
                    "voice_settings": msg.get("voice_settings") or {},
                }
            elif mtype == "call_end" and cid:
                owned_call_ids.discard(cid)
    except (WebSocketDisconnect, Exception):
        pass
    finally:
        _hub.disconnect(ws)
        for cid in list(owned_call_ids):
            if cid in _FINALIZED_CALLS:
                _ACTIVE_CALLS.pop(cid, None)
                continue
            sess = _ACTIVE_CALLS.pop(cid, None)
            clear_call_state(cid)
            if sess and sess.get("user_id"):
                _FINALIZED_CALLS.add(cid)
                dur = max(1, int(time.time() - sess.get("started_at", time.time())))
                try:
                    store.save_call({
                        "call_id": cid,
                        "call_code": cid,
                        "user_id": sess.get("user_id"),
                        "user_email": sess.get("user_email"),
                        "customer_name": sess.get("customer_name") or "Customer",
                        "order_id": sess.get("order_id") if sess.get("customer_verified") else None,
                        "customer_verified": bool(sess.get("customer_verified")),
                        "resolution_status": "incomplete",
                        "status": "incomplete",
                        "customer_sentiment": "NEUTRAL",
                        "handed_off_to_human": False,
                        "language": sess.get("language") or "Auto-detect",
                        "voice_settings": sess.get("voice_settings") or {},
                        "duration_sec": dur,
                        "transcript": sess.get("transcript") or [],
                        "tools_used": sess.get("tools_used") or [],
                        "call_summary": "Call disconnected before completion.",
                    })
                    await _hub.broadcast("calls")
                except Exception as exc:
                    logger.error("WS incomplete save failed call_id=%s error=%s", cid, exc)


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


_AGENT_SPEAKER_NAMES: set[str] = {
    "aria",
    "ai",
    "assistant",
    *{name.lower() for name in VOICE_DISPLAY_NAMES.values()},
}


def _rewrite_agent_name(text: str, persona_name: str) -> str:
    if not text or persona_name.lower() == "aria":
        return text
    out = re.sub(r"\b(I'm|I am|this is|my name is)\s+Aria\b", rf"\1 {persona_name}", text, flags=re.IGNORECASE)
    out = re.sub(r"\bAria\s+here\b", f"{persona_name} here", out, flags=re.IGNORECASE)
    out = re.sub(r"मैं\s+(?:Aria|आरिया)(?=\s|$|[.,!?।])", f"मैं {persona_name}", out, flags=re.IGNORECASE)
    return out


def _build_llm_messages(system_prompt: str, history: list[dict[str, Any]], user_text: str) -> list[dict[str, Any]]:
    messages: list[dict[str, Any]] = [{"role": "system", "content": system_prompt}]
    for item in history[-14:]:
        role = item.get("role")
        if role not in ("user", "assistant"):
            speaker = str(item.get("speaker", "")).strip().lower()
            role = "assistant" if speaker in _AGENT_SPEAKER_NAMES else "user" if speaker in ("customer", "user") else None
        content = str(item.get("content") or item.get("text") or "").strip()
        if role and content:
            messages.append({"role": role, "content": content})
    if user_text:
        messages.append({"role": "user", "content": user_text})
    return messages


def _clean_reply_text(text: str) -> str:
    s = re.sub(r"\s+", " ", (text or "")).strip()
    if not s:
        return ""
    # Fix missing spaces where sentences/questions get joined (e.g. "order?Please")
    s = re.sub(r"([?!])(?=[A-Za-z\u0900-\u097F])", r"\1 ", s)
    s = re.sub(r"([a-z\u0900-\u097F]\.)(?=[A-Z\u0900-\u097F])", r"\1 ", s)
    # Deduplicate repeated identical sentences in a single turn
    parts = [p.strip() for p in re.split(r"(?<=[.?!।])\s+", s) if p.strip()]
    seen: set[str] = set()
    unique: list[str] = []
    for p in parts:
        key = re.sub(r"\s+", " ", p).lower()
        if key not in seen:
            seen.add(key)
            unique.append(p)
    return " ".join(unique).strip()


_CALL_STATES: dict[str, str] = {}
_YES_RE = re.compile(r"\b(?:yes|yeah|yep|yup|sure|ok|okay|haan|han|ha|resolved|solved|done|end it|please end)\b|जी|हाँ|हां|हो गया", re.IGNORECASE)
_NO_RE = re.compile(r"\b(?:no|nope|nah|nahi|nahin|not yet|wait|another|more|still|unsolved|not resolved)\b|नहीं|नही|रुको", re.IGNORECASE)


def _get_call_state(call_id: str) -> str:
    return _CALL_STATES.get(str(call_id or "").strip(), "greet")


def _set_call_state(call_id: str, state: str) -> str:
    cid = str(call_id or "").strip()
    if cid:
        if state == "end":
            _CALL_STATES.pop(cid, None)
        else:
            _CALL_STATES[cid] = state
    return state


def _advance_call_state_on_user(call_id: str, user_text: str, verified: bool = False) -> str:
    cur = _get_call_state(call_id)
    txt = (user_text or "").strip()
    if cur == "greet":
        return _set_call_state(call_id, "help" if verified else "verify")
    if cur == "confirm_resolved":
        if _NO_RE.search(txt):
            return _set_call_state(call_id, "help")
        if _YES_RE.search(txt):
            return _set_call_state(call_id, "confirm_exit")
    if cur == "confirm_exit":
        if _NO_RE.search(txt):
            return _set_call_state(call_id, "help")
        if _YES_RE.search(txt):
            return _set_call_state(call_id, "end")
    return cur


def _advance_call_state_on_reply(call_id: str, reply_text: str, end_call: bool = False) -> str:
    if end_call:
        return _set_call_state(call_id, "end")
    cur = _get_call_state(call_id)
    low = (reply_text or "").lower()
    if cur in ("help", "verify") and ("is your query resolved" in low or "query resolved" in low or "सवाल हल" in low):
        return _set_call_state(call_id, "confirm_resolved")
    if cur == "confirm_resolved" and ("should we end" in low or "end the session" in low or "end this call" in low):
        return _set_call_state(call_id, "confirm_exit")
    return cur


_STATE_HINTS: dict[str, str] = {
    "greet": "Welcome already spoken; move directly to understanding the caller's request.",
    "verify": "Ask for Order ID and last 4 phone digits to verify before sharing order details.",
    "help": "Help answer the caller's question concisely; when answered, ask 'Is your query resolved?'.",
    "confirm_resolved": "Wait for Yes/No on 'Is your query resolved?'. If Yes, ask 'Should we end the session?'. If No, keep helping.",
    "confirm_exit": "Wait for Yes/No on 'Should we end the session?'. If Yes, thank them and call end_call(status='solved'). If No, keep helping.",
    "end": "Call is ending; give one brief closing sentence.",
}


def _build_runtime_system_prompt(cfg: dict[str, Any], call_state: str | None = None) -> str:
    system_prompt = build_system_prompt(cfg)
    runtime_notes: list[str] = []
    if cfg.get("max_words"):
        try:
            mw = max(15, min(200, int(cfg["max_words"])))
            runtime_notes.append(f"- Keep replies within approximately {mw} words.")
        except (TypeError, ValueError):
            pass
    if cfg.get("read_order_ids_slowly"):
        runtime_notes.append("- When reading Order IDs aloud, pause slightly between characters (e.g., O-R-D 1-0-3).")
    if cfg.get("auto_escalate_frustrated"):
        runtime_notes.append(
            f"- Escalate to human (`transfer_to_human`) promptly if the caller sounds frustrated (threshold ~{cfg.get('escalation_threshold', 72)}%)."
        )
    persona_name = resolve_voice_name(cfg.get("voice") or cfg.get("voiceId"))
    for key, label in (
        ("greeting_script", "Opening greeting reference"),
        ("verification_script", "Verification prompt style"),
        ("cancel_script", "Cancellation confirmation style"),
        ("closing_script", "Closing / handoff style"),
    ):
        val = str(cfg.get(key) or "").strip()
        if val:
            if key == "greeting_script":
                val = _rewrite_agent_name(val, persona_name)
            runtime_notes.append(f"- {label}: {val}")
    if call_state and call_state in _STATE_HINTS:
        runtime_notes.append(f"- Server call state: {call_state} — {_STATE_HINTS[call_state]}")
    if runtime_notes:
        extra_block = "\n\n### LIVE MANAGER CONTROLS (NEVER OVERRIDE SECTION 5)\n" + "\n".join(runtime_notes) + "\n\n"
        marker = "### IMMUTABLE AURA SKINCARE POLICIES"
        if marker in system_prompt:
            system_prompt = system_prompt.replace(marker, extra_block + marker, 1)
        else:
            system_prompt += extra_block
    return system_prompt


def _summarize_tool_result(fn_name: str, result: dict[str, Any]) -> str:
    if fn_name == "get_order_details":
        if result.get("verified") and result.get("order"):
            o = result["order"]
            return f"Verified {o.get('order_id')} ({o.get('status')})"
        return str(result.get("message") or result.get("error") or "Verification failed")
    if fn_name == "cancel_order":
        if result.get("cancelled"):
            return f"Cancelled {result.get('order_id')}"
        return str(result.get("message") or result.get("error") or "Cancellation refused")
    if fn_name == "transfer_to_human":
        oid = (result.get("handoff_card") or {}).get("order_id", "N/A")
        return f"Escalated to human ({oid})"
    return str(result.get("message") or result.get("status_code") or "done")


def _sse_event(event: str, data: dict[str, Any]) -> str:
    return f"event: {event}\ndata: {json.dumps(data, ensure_ascii=False)}\n\n"


_ABBREV_END_RE = re.compile(r"\b(?:mr|mrs|ms|dr|vs|eg|ie|rs|ord)\.$", re.IGNORECASE)


def _pop_complete_sentence(buf: str, min_chars: int = 12) -> tuple[str | None, str]:
    """Extract the first finished sentence from streaming LLM text buffer."""
    for m in re.finditer(r"([.?!।\n]+)(?:\s+|$)", buf):
        end = m.end()
        candidate = buf[: m.end(1)].strip()
        if len(candidate) < min_chars:
            continue
        if _ABBREV_END_RE.search(candidate):
            continue
        # Only split on trailing terminator when followed by whitespace (avoid splitting "499.00")
        if m.group(1) == "." and end == len(buf) and not buf.endswith((" ", "\n", "\t")):
            continue
        return candidate, buf[end:].lstrip()
    return None, buf


@app.post("/api/voice/turn")
async def voice_turn(
    request: Request,
    audio: UploadFile | None = File(default=None),
    text_override: str | None = Form(default=None),
    call_id: str = Form(default="CALL-LIVE"),
    history: str = Form(default="[]"),
    voice_settings: str = Form(default="{}"),
) -> dict[str, Any]:
    auth_user = await _get_verified_user(request)
    if not auth_user:
        raise HTTPException(status_code=401, detail="Login required to start a voice call")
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
    language = "Auto-detect" if cfg.get("auto_detect_lang") else str(cfg.get("language") or "Auto-detect")
    reply_length = str(cfg.get("reply_length") or "Short")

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

    system_prompt = _build_runtime_system_prompt(cfg)
    messages = _build_llm_messages(system_prompt, hist_list, user_text)

    tools_used: list[dict[str, Any]] = []
    handoff_card: dict[str, Any] | None = None
    order_updates: list[dict[str, Any]] = []
    end_call = False
    final_status: str | None = None
    reply_text = ""

    t_llm = time.perf_counter()
    try:
        for _ in range(3):
            msg = await call_llm(messages, tools=TOOL_SCHEMAS, reply_length=reply_length)
            tool_calls = msg.get("tool_calls") or []
            if not tool_calls:
                reply_text = _clean_reply_text(str(msg.get("content") or ""))
                break

            messages.append(msg)
            for tc in tool_calls:
                fn = tc.get("function") or {}
                fn_name = str(fn.get("name") or "")
                raw_args = fn.get("arguments")
                args = raw_args if isinstance(raw_args, dict) else _safe_json(raw_args, {})
                result = execute_tool(fn_name, args if isinstance(args, dict) else {}, call_id=call_id)

                tools_used.append({
                    "name": fn_name,
                    "input": args,
                    "output": result,
                    "status": result.get("status_code", 200),
                })

                if fn_name == "cancel_order" and result.get("cancelled") and result.get("order"):
                    await _hub.broadcast("orders")
                    order_updates.append(result["order"])
                if result.get("end_call") and result.get("final_status"):
                    end_call = True
                    final_status = str(result["final_status"])
                if fn_name == "transfer_to_human" and result.get("handoff_card"):
                    handoff_card = result["handoff_card"]
                    end_call = True
                    final_status = final_status or "unresolved"

                messages.append({
                    "role": "tool",
                    "tool_call_id": tc.get("id", fn_name),
                    "content": json.dumps(result, ensure_ascii=False),
                })
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"LLM failed: {exc}") from exc
    llm_ms = int((time.perf_counter() - t_llm) * 1000)

    if call_id in _ACTIVE_CALLS:
        sess = _ACTIVE_CALLS[call_id]
        sess["user_id"] = sess.get("user_id") or auth_user["id"]
        sess["user_email"] = sess.get("user_email") or auth_user["email"]
        sess["transcript"].append({"speaker": "Customer", "text": user_text})
        if reply_text:
            sess["transcript"].append({"speaker": "AI", "text": reply_text})
        sess["tools_used"] = list({*sess.get("tools_used", []), *[t["name"] for t in tools_used]})
        for tu in tools_used:
            out_obj = tu.get("output") if isinstance(tu.get("output"), dict) else {}
            if tu.get("name") == "get_order_details" and out_obj.get("verified") is True:
                ord_id = (out_obj.get("order") or {}).get("order_id")
                if ord_id:
                    sess["order_id"] = str(ord_id).strip().upper()
                    sess["customer_verified"] = True

    if not reply_text:
        reply_text = (
            "We could not verify your order after 3 attempts. Ending this call now."
            if final_status == "unverified"
            else "I'm connecting you to a human specialist now with your details."
            if handoff_card
            else "Sorry, I couldn't process that right now. Could you please repeat?"
        )

    # 3. TTS (Bulbul v4-flash with live pace & speaker)
    t_tts = time.perf_counter()
    audio_base64: str | None = ""
    tts_error: str | None = None
    try:
        audio_base64 = await sarvam_tts(reply_text, speaker=speaker, speed=speed, language=resolve_tts_lang(language, reply_text))
    except Exception as exc:
        audio_base64 = None
        tts_error = str(exc)[:180]
    tts_ms = int((time.perf_counter() - t_tts) * 1000)

    total_ms = int((time.perf_counter() - t0) * 1000)
    logger.info(
        "voice_turn timing call_id=%s stt_ms=%d llm_ms=%d tts_ms=%d total_ms=%d tools=%d",
        call_id, stt_ms, llm_ms, tts_ms, total_ms, len(tools_used),
    )
    resp: dict[str, Any] = {
        "call_id": call_id,
        "user_text": user_text,
        "reply_text": reply_text,
        "audio_base64": audio_base64,
        "tools_used": tools_used,
        "handoff_card": handoff_card,
        "order_updates": order_updates,
        "end_call": end_call,
        "final_status": final_status,
        "latency": {
            "stt_ms": stt_ms,
            "llm_ms": llm_ms,
            "tts_ms": tts_ms,
            "total_ms": total_ms,
        },
    }
    if tts_error:
        resp["tts_error"] = tts_error
    return resp


@app.post("/api/voice/turn/stream")
async def voice_turn_stream(
    request: Request,
    audio: UploadFile | None = File(default=None),
    text_override: str | None = Form(default=None),
    call_id: str = Form(default="CALL-LIVE"),
    history: str = Form(default="[]"),
    voice_settings: str = Form(default="{}"),
) -> StreamingResponse:
    auth_user = await _get_verified_user(request)
    if not auth_user:
        raise HTTPException(status_code=401, detail="Login required to start a voice call")
    audio_bytes = await audio.read() if audio is not None else b""
    audio_filename = (audio.filename if audio is not None else None) or "audio.webm"
    audio_content_type = (audio.content_type if audio is not None else None) or "audio/webm"

    async def event_gen() -> AsyncIterator[str]:
        t0 = time.perf_counter()
        stt_ms = 0
        llm_ms = 0
        tts_ms = 0

        saved_cfg = store.get_settings()
        incoming_cfg = _safe_json(voice_settings, {})
        cfg = {**saved_cfg, **(incoming_cfg if isinstance(incoming_cfg, dict) else {})}
        speaker = resolve_speaker(cfg.get("voice") or cfg.get("voiceId"))
        speed = clamp_speed(cfg.get("speed", 1.0))
        language = "Auto-detect" if cfg.get("auto_detect_lang") else str(cfg.get("language") or "Auto-detect")
        reply_length = str(cfg.get("reply_length") or "Short")

        # 1. STT
        t_stt = time.perf_counter()
        user_text = (text_override or "").strip()
        if not user_text and audio_bytes:
            try:
                user_text = await sarvam_stt(
                    audio_bytes,
                    filename=audio_filename,
                    content_type=audio_content_type,
                    language=language,
                )
            except Exception as exc:
                yield _sse_event("error", {"stage": "stt", "detail": str(exc)})
                return
        stt_ms = int((time.perf_counter() - t_stt) * 1000)

        yield _sse_event("user", {"user_text": user_text, "stt_ms": stt_ms})

        if not user_text:
            yield _sse_event(
                "reply",
                {
                    "reply_text": "",
                    "audio_base64": "",
                    "latency": {
                        "stt_ms": stt_ms,
                        "llm_ms": 0,
                        "tts_ms": 0,
                        "total_ms": int((time.perf_counter() - t0) * 1000),
                    },
                    "end_call": False,
                    "tts_error": None,
                },
            )
            return

    # 2. Stream LLM + tool loop, sending each finished sentence straight to Sarvam TTS
        hist_list = _safe_json(history, [])
        if not isinstance(hist_list, list):
            hist_list = []

        is_verified_now = bool(_ACTIVE_CALLS.get(call_id, {}).get("customer_verified"))
        cur_state = _advance_call_state_on_user(call_id, user_text, verified=is_verified_now)
        system_prompt = _build_runtime_system_prompt(cfg, call_state=cur_state)
        messages = _build_llm_messages(system_prompt, hist_list, user_text)

        handoff_card: dict[str, Any] | None = None
        end_call = False
        final_status: str | None = None
        reply_text = ""
        sent_buf = ""
        chunk_idx = 0
        tts_ms_total = 0
        first_audio_ms: int | None = None
        tts_error: str | None = None
        tools_used_names: list[str] = []

        async def _emit_tts_sentence(sentence: str) -> AsyncIterator[str]:
            nonlocal chunk_idx, tts_ms_total, first_audio_ms, tts_error
            clean_s = _clean_reply_text(sentence)
            if not clean_s or await request.is_disconnected():
                return
            t_c = time.perf_counter()
            audio_b64: str | None = ""
            try:
                audio_b64 = await sarvam_tts(
                    clean_s,
                    speaker=speaker,
                    speed=speed,
                    language=resolve_tts_lang(language, clean_s),
                )
            except Exception as exc:
                audio_b64 = None
                tts_error = str(exc)[:180]
            c_ms = int((time.perf_counter() - t_c) * 1000)
            tts_ms_total += c_ms
            if audio_b64 and first_audio_ms is None:
                first_audio_ms = int((time.perf_counter() - t0) * 1000)
            idx_now = chunk_idx
            chunk_idx += 1
            yield _sse_event(
                "audio_chunk",
                {
                    "index": idx_now,
                    "text": clean_s,
                    "audio_base64": audio_b64,
                    "tts_ms": c_ms,
                    "first_audio_ms": first_audio_ms,
                },
            )

        t_llm = time.perf_counter()
        try:
            for _ in range(3):
                if await request.is_disconnected():
                    logger.info("voice_turn_stream aborted by client disconnect call_id=%s", call_id)
                    return
                tool_calls_out: list[dict[str, Any]] = []
                text_parts: list[str] = []
                async for ev in stream_llm_events(messages, tools=TOOL_SCHEMAS, reply_length=reply_length):
                    if await request.is_disconnected():
                        logger.info("voice_turn_stream cancelled mid-stream call_id=%s", call_id)
                        return
                    if ev["type"] == "text":
                        delta = str(ev["delta"])
                        text_parts.append(delta)
                        sent_buf += delta
                        yield _sse_event("text_delta", {"delta": delta})
                        while True:
                            sent, sent_buf = _pop_complete_sentence(sent_buf)
                            if not sent:
                                break
                            async for sse in _emit_tts_sentence(sent):
                                yield sse
                    elif ev["type"] == "tool_calls":
                        tool_calls_out = ev["tool_calls"]

                if not tool_calls_out:
                    reply_text = _clean_reply_text("".join(text_parts))
                    break

                messages.append({"role": "assistant", "content": "".join(text_parts) or None, "tool_calls": tool_calls_out})
                for tc in tool_calls_out:
                    fn = tc.get("function") or {}
                    fn_name = str(fn.get("name") or "")
                    tools_used_names.append(fn_name)
                    raw_args = fn.get("arguments")
                    args = raw_args if isinstance(raw_args, dict) else _safe_json(raw_args, {})
                    result = execute_tool(fn_name, args if isinstance(args, dict) else {}, call_id=call_id)

                    step_updates: list[dict[str, Any]] = []
                    step_handoff: dict[str, Any] | None = None
                    if fn_name == "get_order_details" and result.get("verified") is True:
                        cur_state = _set_call_state(call_id, "help")
                        if call_id in _ACTIVE_CALLS:
                            ord_id = (result.get("order") or {}).get("order_id")
                            if ord_id:
                                _ACTIVE_CALLS[call_id]["order_id"] = str(ord_id).strip().upper()
                                _ACTIVE_CALLS[call_id]["customer_verified"] = True
                    if fn_name == "cancel_order" and result.get("cancelled") and result.get("order"):
                        step_updates.append(result["order"])
                        await _hub.broadcast("orders")
                    if result.get("end_call") and result.get("final_status"):
                        end_call = True
                        final_status = str(result["final_status"])
                        cur_state = _set_call_state(call_id, "end")
                    if fn_name == "transfer_to_human" and result.get("handoff_card"):
                        step_handoff = result["handoff_card"]
                        handoff_card = step_handoff
                        end_call = True
                        final_status = final_status or "unresolved"
                        cur_state = _set_call_state(call_id, "end")

                    yield _sse_event(
                        "tool",
                        {
                            "tool": fn_name,
                            "input": args if isinstance(args, dict) else {},
                            "output": result,
                            "result_summary": _summarize_tool_result(fn_name, result),
                            "order_updates": step_updates,
                            "handoff_card": step_handoff,
                            "final_status": result.get("final_status"),
                        },
                    )

                    messages.append({
                        "role": "tool",
                        "tool_call_id": tc.get("id", fn_name),
                        "content": json.dumps(result, ensure_ascii=False),
                    })
        except Exception as exc:
            yield _sse_event("error", {"stage": "llm", "detail": str(exc)})
            return
        llm_ms = int((time.perf_counter() - t_llm) * 1000)

        if not reply_text and not sent_buf.strip():
            reply_text = (
                "We could not verify your order after 3 attempts. Ending this call now."
                if final_status == "unverified"
                else "I'm connecting you to a human specialist now with your details."
                if handoff_card
                else "Sorry, I couldn't process that right now. Could you please repeat?"
            )
            sent_buf = reply_text

        # Flush remaining sentence fragment through TTS
        if sent_buf.strip() and not await request.is_disconnected():
            async for sse in _emit_tts_sentence(sent_buf):
                yield sse
            sent_buf = ""

        if call_id in _ACTIVE_CALLS:
            sess = _ACTIVE_CALLS[call_id]
            sess["user_id"] = sess.get("user_id") or auth_user["id"]
            sess["user_email"] = sess.get("user_email") or auth_user["email"]
            sess["transcript"].append({"speaker": "Customer", "text": user_text})
            if reply_text:
                sess["transcript"].append({"speaker": "AI", "text": reply_text})
            sess["tools_used"] = list({*sess.get("tools_used", []), *tools_used_names})

        total_ms = int((time.perf_counter() - t0) * 1000)
        logger.info(
            "voice_turn_stream timing call_id=%s stt_ms=%d llm_ms=%d ttfa_ms=%s tts_ms=%d chunks=%d total_ms=%d",
            call_id, stt_ms, llm_ms, first_audio_ms, tts_ms_total, chunk_idx, total_ms,
        )

        cur_state = _advance_call_state_on_reply(call_id, reply_text, end_call=end_call)
        yield _sse_event(
            "reply",
            {
                "reply_text": reply_text,
                "audio_base64": "",
                "streamed_chunks": chunk_idx,
                "call_state": cur_state,
                "handoff_card": handoff_card,
                "latency": {
                    "stt_ms": stt_ms,
                    "llm_ms": llm_ms,
                    "tts_ms": tts_ms_total,
                    "first_audio_ms": first_audio_ms,
                    "total_ms": total_ms,
                },
                "end_call": end_call,
                "final_status": final_status,
                "tts_error": tts_error,
            },
        )

    return StreamingResponse(
        event_gen(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@app.post("/api/tts/preview")
async def tts_preview(req: TTSPreviewRequest) -> dict[str, Any]:
    t0 = time.perf_counter()
    try:
        audio_base64 = await sarvam_tts(
            req.text,
            speaker=resolve_speaker(req.speaker),
            speed=clamp_speed(req.speed),
            language=resolve_tts_lang(req.language, req.text),
        )
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"TTS preview failed: {exc}") from exc
    return {
        "audio_base64": audio_base64,
        "speaker": resolve_speaker(req.speaker),
        "speed": clamp_speed(req.speed),
        "tts_ms": int((time.perf_counter() - t0) * 1000),
    }


_SAFE_GUEST_RE = re.compile(r"^[A-Za-z0-9_-]{4,80}$")


def _extract_guest_session(request: Request, fallback: Any = None) -> str | None:
    raw = str(request.headers.get("X-Guest-Session") or fallback or "").strip()
    return raw if _SAFE_GUEST_RE.match(raw) else None


async def _verify_token(token: str) -> dict[str, Any] | None:
    tok = (token or "").strip()
    if not tok:
        return None

    sb = store._get_supabase()
    if sb:
        try:
            res = sb.auth.get_user(tok)
            u = getattr(res, "user", None)
            if u and getattr(u, "id", None):
                meta = getattr(u, "user_metadata", None) or {}
                email = str(getattr(u, "email", "") or "").strip()
                name = str(meta.get("full_name") or meta.get("name") or (email.split("@")[0] if email else "")).strip()
                return {
                    "id": str(u.id),
                    "email": email or None,
                    "name": name or None,
                    "app_metadata": getattr(u, "app_metadata", None) or {},
                }
        except Exception as exc:
            logger.warning("Supabase auth.get_user failed: %s", type(exc).__name__)

    sb_url = os.getenv("SUPABASE_URL", "").strip().rstrip("/")
    sb_service = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "").strip()
    if sb_url and sb_service:
        try:
            async with httpx.AsyncClient(timeout=5.0) as client:
                r = await client.get(
                    f"{sb_url}/auth/v1/user",
                    headers={"apikey": sb_service, "Authorization": f"Bearer {tok}"},
                )
            if r.status_code == 200:
                u = r.json()
                meta = u.get("user_metadata") or {}
                email = str(u.get("email") or "").strip()
                name = str(meta.get("full_name") or meta.get("name") or (email.split("@")[0] if email else "")).strip()
                return {
                    "id": str(u.get("id")),
                    "email": email or None,
                    "name": name or None,
                    "app_metadata": u.get("app_metadata") or {},
                }
        except Exception as exc:
            logger.warning("HTTP /auth/v1/user verification failed: %s", type(exc).__name__)
    return None


async def _get_verified_user(request: Request) -> dict[str, Any] | None:
    auth = request.headers.get("Authorization", "").strip()
    if not auth.lower().startswith("bearer "):
        return None
    return await _verify_token(auth[7:].strip())


@app.get("/api/orders")
async def api_get_orders(request: Request, scope: str = "") -> list[dict[str, Any]]:
    if scope == "admin":
        await _require_admin(request)
        return store.list_orders(include_all=True)
    user = await _get_verified_user(request)
    if user:
        return store.list_orders(user_id=user["id"], include_all=False)
    guest_sid = _extract_guest_session(request)
    return store.list_orders(guest_session_id=guest_sid, include_all=False)


def _allowed_admin_emails() -> set[str]:
    e1 = os.getenv("ADMIN_EMAIL_1", "").strip().lower()
    e2 = os.getenv("ADMIN_EMAIL_2", "").strip().lower()
    return {e for e in (e1, e2) if e}


async def _require_admin(request: Request) -> None:
    admin_key = os.getenv("ADMIN_API_KEY", "").strip()
    sb_url = os.getenv("SUPABASE_URL", "").strip().rstrip("/")
    sb_service = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "").strip()
    if not admin_key and not (sb_url and sb_service):
        raise HTTPException(status_code=503, detail="Admin auth is not configured")

    req_key = request.headers.get("X-Admin-Key", "").strip()
    if admin_key and req_key and hmac.compare_digest(req_key, admin_key):
        return

    user = await _get_verified_user(request)
    if user:
        email = str(user.get("email") or "").strip().lower()
        if email and email in _allowed_admin_emails():
            return
        raise HTTPException(status_code=403, detail="Admin access required")

    raise HTTPException(status_code=401, detail="Admin authentication required")


@app.post("/api/orders")
async def api_post_order(order: dict[str, Any], request: Request) -> dict[str, Any]:
    oid = str(order.get("order_id", "")).strip().upper()
    existing = store.get_order(oid) if oid else None
    incoming = {k: v for k, v in order.items() if k not in ("user_id", "user_email", "guest_session_id")}
    if existing:
        await _require_admin(request)
        if order.get("create_only") is True:
            raise HTTPException(status_code=409, detail=f"Order {oid} already exists")
        payload = {**existing, **{k: v for k, v in incoming.items() if k not in ("create_only",) and v is not None}}
        payload["order_id"] = oid
        payload["user_id"] = existing.get("user_id")
        payload["user_email"] = existing.get("user_email")
        payload["guest_session_id"] = existing.get("guest_session_id")
        payload["cancel_eligible"] = payload.get("status") == "Processing"
        st_low = str(payload.get("status") or "").strip().lower()
        if st_low == "delivered":
            payload["est_delivery"] = "Delivered"
            payload["notes"] = "Order has been delivered."
        elif st_low == "cancelled":
            payload["est_delivery"] = "Cancelled"
            payload["notes"] = "Order has been cancelled."
    else:
        payload = incoming
        if oid:
            payload["order_id"] = oid
        user = await _get_verified_user(request)
        if user:
            payload["user_id"] = user["id"]
            payload["user_email"] = user["email"]
            payload["guest_session_id"] = None
            if not payload.get("customer_name") or payload.get("customer_name") == "Guest Customer":
                payload["customer_name"] = user["name"] or (user["email"].split("@")[0] if user["email"] else "Customer")
        else:
            payload["user_id"] = None
            payload["user_email"] = None
            payload["guest_session_id"] = _extract_guest_session(request, order.get("guest_session_id"))
    try:
        saved_order = store.upsert_order(payload)
        await _hub.broadcast("orders")
        return saved_order
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except RuntimeError as exc:
        logger.error("POST /api/orders failed order_id=%s error=%s", oid, exc)
        raise HTTPException(status_code=502, detail="Couldn't save order") from exc


@app.patch("/api/orders/{order_id}")
async def api_patch_order(order_id: str, patch: dict[str, Any], request: Request) -> dict[str, Any]:
    await _require_admin(request)
    oid = str(order_id or "").strip().upper()
    new_status = str(patch.get("status") or "").strip()
    if not oid or new_status not in ("Processing", "Shipped", "Out for Delivery", "Delivered", "Cancelled"):
        raise HTTPException(status_code=400, detail="Valid order_id and status are required")
    existing = store.get_order(oid)
    if not existing:
        raise HTTPException(status_code=404, detail="Order not found")
    notes_val = patch.get("notes") if "notes" in patch and patch.get("notes") is not None else None
    updated = store.update_order_status(oid, new_status, notes=notes_val)
    if not updated:
        logger.error("PATCH /api/orders/%s failed to update status=%s", oid, new_status)
        raise HTTPException(status_code=502, detail="Couldn't save order")
    await _hub.broadcast("orders")
    return updated


@app.post("/api/demo/reset")
async def api_demo_reset() -> dict[str, Any]:
    raise HTTPException(status_code=410, detail="Demo reset endpoint is disabled; orders are managed in Supabase.")


@app.get("/api/calls")
async def api_get_calls(request: Request, scope: str = "") -> list[dict[str, Any]]:
    if scope == "admin":
        await _require_admin(request)
        return [{**c, "audio_url": c.get("audio_url")} for c in store.list_calls(include_all=True)]
    user = await _get_verified_user(request)
    if not user:
        return []
    return [{**c, "audio_url": c.get("audio_url")} for c in store.list_calls(user_id=user["id"], include_all=False)]


RECORDINGS_DIR = Path(__file__).resolve().parent / "recordings"
MAX_RECORDING_BYTES = 10 * 1024 * 1024
_SAFE_CALL_ID_RE = re.compile(r"^[A-Za-z0-9_-]{1,64}$")


def _safe_call_id(call_id: str) -> str:
    cid = (call_id or "").strip()
    if not _SAFE_CALL_ID_RE.match(cid):
        raise HTTPException(status_code=400, detail="Invalid call_id")
    return cid


def _set_audio_url(call_id: str, audio_url: str) -> None:
    sb = store._get_supabase()
    if sb:
        try:
            res = sb.table("calls").update({"audio_url": audio_url}).eq("call_id", call_id).execute()
            if not res.data:
                sb.table("calls").update({"audio_url": audio_url}).eq("id", call_id.lower()).execute()
        except Exception as exc:
            logger.warning("Supabase update audio_url failed for %s: %s", call_id, exc)
    try:
        with store._LOCK:
            data = store._read_local()
            for c in data.get("calls", []):
                if str(c.get("call_id") or c.get("id") or "") == call_id:
                    c["audio_url"] = audio_url
            store._write_local(data)
    except Exception as exc:
        logger.warning("Local store update audio_url failed for %s: %s", call_id, exc)


ALLOWED_AUDIO_TYPES = {"audio/webm", "video/webm", "audio/ogg", "audio/wav", "audio/x-wav", "audio/mp4", "audio/mpeg"}


def _remux_webm_with_ffmpeg(audio_bytes: bytes) -> bytes:
    """Remux WebM with FFmpeg (-c copy) to embed duration metadata when FFmpeg is installed."""
    ffmpeg_bin = shutil.which("ffmpeg")
    if not ffmpeg_bin:
        logger.warning("ffmpeg not installed on host; storing raw WebM bytes without remux")
        return audio_bytes
    with tempfile.TemporaryDirectory() as tmpdir:
        src = Path(tmpdir) / "in.webm"
        dst = Path(tmpdir) / "out.webm"
        src.write_bytes(audio_bytes)
        try:
            proc = subprocess.run(
                [ffmpeg_bin, "-y", "-i", str(src), "-c", "copy", "-fflags", "+genpts", str(dst)],
                capture_output=True,
                timeout=15,
                check=False,
            )
            if proc.returncode == 0 and dst.exists() and dst.stat().st_size > 0:
                return dst.read_bytes()
            logger.warning("ffmpeg remux exited %s; using raw WebM bytes", proc.returncode)
        except Exception as exc:
            logger.warning("ffmpeg remux failed (%s); using raw WebM bytes", type(exc).__name__)
    return audio_bytes


@app.post("/api/calls/{call_id}/audio")
async def upload_call_audio(call_id: str, request: Request, file: UploadFile = File(...)) -> dict[str, Any]:
    auth_user = await _get_verified_user(request)
    if not auth_user:
        raise HTTPException(status_code=401, detail="Login required to upload recording")
    cid = _safe_call_id(call_id)
    def _matches_cid(c: dict[str, Any]) -> bool:
        return str(c.get("call_id") or "") == cid or str(c.get("id") or "") == cid.lower()

    matching = next((c for c in store.list_calls(include_all=True) if _matches_cid(c)), None)
    if not matching:
        with store._LOCK:
            matching = next((c for c in store._read_local().get("calls", []) if _matches_cid(c)), None)
    if not matching:
        matching = _ACTIVE_CALLS.get(cid)
    if not matching:
        raise HTTPException(status_code=404, detail="Call not found")
    if str(matching.get("user_id") or "") != auth_user["id"]:
        raise HTTPException(status_code=403, detail="Not authorized to upload recording for this call")

    ctype = str(file.content_type or "").split(";", 1)[0].strip().lower()
    if ctype not in ALLOWED_AUDIO_TYPES:
        raise HTTPException(status_code=415, detail="Unsupported audio format")

    audio_bytes = await file.read()
    if not audio_bytes:
        raise HTTPException(status_code=400, detail="Empty audio file")
    if len(audio_bytes) > MAX_RECORDING_BYTES:
        raise HTTPException(status_code=413, detail="Recording exceeds 10 MB limit")

    audio_bytes = _remux_webm_with_ffmpeg(audio_bytes)

    sb = store._get_supabase()
    if sb:
        try:
            path_key = f"{cid}.webm"
            sb.storage.from_("call-recordings").upload(
                path_key,
                audio_bytes,
                {"content-type": "audio/webm", "upsert": "true"},
            )
            pub = sb.storage.from_("call-recordings").get_public_url(path_key)
            audio_url = pub if isinstance(pub, str) else (pub.get("publicUrl") or pub.get("public_url") or "")
            if audio_url:
                _set_audio_url(cid, audio_url)
                await _hub.broadcast("calls")
                return {"audio_url": audio_url}
            logger.warning("Supabase get_public_url returned empty for %s; falling back to local disk", cid)
        except Exception as exc:
            logger.warning("Supabase storage upload failed for %s; falling back to local disk: %s", cid, exc)

    RECORDINGS_DIR.mkdir(parents=True, exist_ok=True)
    target = (RECORDINGS_DIR / f"{cid}.webm").resolve()
    if target.parent != RECORDINGS_DIR.resolve():
        raise HTTPException(status_code=400, detail="Invalid recording path")
    target.write_bytes(audio_bytes)
    audio_url = f"/api/calls/{cid}/audio"
    _set_audio_url(cid, audio_url)
    await _hub.broadcast("calls")
    return {"audio_url": audio_url}


@app.get("/api/calls/{call_id}/audio")
async def get_call_audio(call_id: str, request: Request):
    user = await _get_verified_user(request)
    if not user:
        raise HTTPException(status_code=401, detail="Login required to access recording")
    cid = _safe_call_id(call_id)

    def _matches_cid(c: dict[str, Any]) -> bool:
        return str(c.get("call_id") or "") == cid or str(c.get("id") or "") == cid.lower()

    matching = next((c for c in store.list_calls(include_all=True) if _matches_cid(c)), None)
    if not matching:
        with store._LOCK:
            matching = next((c for c in store._read_local().get("calls", []) if _matches_cid(c)), None)
    if not matching:
        matching = _ACTIVE_CALLS.get(cid)
    email = str(user.get("email") or "").strip().lower()
    is_admin = bool(email and email in _allowed_admin_emails())
    if matching and not is_admin and str(matching.get("user_id") or "") != user["id"]:
        raise HTTPException(status_code=403, detail="Not authorized to access this recording")
    if not matching and not is_admin:
        raise HTTPException(status_code=404, detail="Recording not found")

    target = (RECORDINGS_DIR / f"{cid}.webm").resolve()
    if target.parent != RECORDINGS_DIR.resolve() or not target.exists():
        raise HTTPException(status_code=404, detail="Recording not found")

    file_size = target.stat().st_size
    range_header = request.headers.get("range")
    if range_header and range_header.strip().lower().startswith("bytes="):
        spec = range_header.strip()[6:].split(",", 1)[0].strip()
        start_s, _, end_s = spec.partition("-")
        try:
            start = int(start_s) if start_s else 0
            end = int(end_s) if end_s else file_size - 1
        except ValueError:
            raise HTTPException(status_code=416, detail="Invalid Range header")
        if start < 0 or start >= file_size:
            raise HTTPException(status_code=416, detail="Requested range not satisfiable")
        end = min(end, file_size - 1)
        length = end - start + 1

        def _iter_range():
            with target.open("rb") as fh:
                fh.seek(start)
                remaining = length
                while remaining > 0:
                    chunk = fh.read(min(65536, remaining))
                    if not chunk:
                        break
                    remaining -= len(chunk)
                    yield chunk

        return StreamingResponse(
            _iter_range(),
            status_code=206,
            media_type="audio/webm",
            headers={
                "Content-Range": f"bytes {start}-{end}/{file_size}",
                "Accept-Ranges": "bytes",
                "Content-Length": str(length),
            },
        )

    return FileResponse(
        target,
        media_type="audio/webm",
        filename=f"{cid}.webm",
        headers={"Accept-Ranges": "bytes"},
    )


class CallSavePayload(BaseModel):
    call_id: str | None = None
    call_code: str | None = None
    id: str | None = None
    customer_name: str | None = None
    name: str | None = None
    customer_intent: str | None = "General"
    order_id: str | None = None
    customer_verified: bool = False
    resolution_status: str | None = "incomplete"
    status: str | None = None
    tools_used: list[Any] = Field(default_factory=list)
    handed_off_to_human: bool = False
    language: str | None = "Auto-detect"
    customer_sentiment: str | None = "NEUTRAL"
    voice_settings: dict[str, Any] = Field(default_factory=dict)
    call_summary: str | None = ""
    summary: str | None = None
    audio_url: str | None = None
    duration_sec: int = Field(default=0, ge=0, le=86400)
    transcript: list[dict[str, Any]] = Field(default_factory=list)
    action_items: list[Any] = Field(default_factory=list)


@app.post("/api/calls")
async def api_post_call(record: CallSavePayload, request: Request) -> dict[str, Any]:
    user = await _get_verified_user(request)
    if not user:
        raise HTTPException(status_code=401, detail="Login required to save calls")
    payload = record.model_dump(exclude_none=False)
    cid = str(payload.get("call_id") or payload.get("call_code") or payload.get("id") or "").strip()
    if cid:
        _FINALIZED_CALLS.add(cid)
        _ACTIVE_CALLS.pop(cid, None)
        _CALL_STATES.pop(cid, None)
        clear_call_state(cid)
    payload["user_id"] = user["id"]
    payload["user_email"] = user["email"]
    payload["guest_session_id"] = None
    is_verified = bool(payload.get("customer_verified"))
    payload["customer_verified"] = is_verified
    payload["order_id"] = store._normalize_call_order_id(payload.get("order_id"), is_verified)
    if payload["order_id"] and not store.get_order(payload["order_id"]):
        logger.warning("POST /api/calls clearing unknown order_id call_id=%s", cid)
        payload["order_id"] = None
    norm_status = store.normalize_call_status(payload.get("resolution_status") or payload.get("status"))
    payload["resolution_status"] = norm_status
    payload["status"] = norm_status
    cname = str(payload.get("customer_name") or payload.get("name") or "").strip()
    if not cname or cname.lower() in ("guest", "guest caller"):
        cname = user["name"] or (user["email"].split("@")[0] if user["email"] else "Customer")
    payload["customer_name"] = cname
    payload["name"] = cname
    try:
        saved_call = store.save_call(payload)
    except RuntimeError as exc:
        logger.error("POST /api/calls failed call_id=%s status=502 error=%s", cid, exc)
        raise HTTPException(status_code=502, detail="Couldn't save call") from exc
    logger.info("POST /api/calls status=200 call_id=%s outcome=%s", cid, norm_status)
    await _hub.broadcast("calls")
    return saved_call


@app.get("/api/settings")
def api_get_settings() -> dict[str, Any]:
    return store.get_settings()


@app.put("/api/settings")
async def api_put_settings(settings: dict[str, Any], request: Request) -> dict[str, Any]:
    await _require_admin(request)
    saved_cfg = store.save_settings(settings)
    await _hub.broadcast("settings")
    return saved_cfg


@app.get("/api/audit-logs")
async def api_get_audit_logs(request: Request) -> list[dict[str, Any]]:
    await _require_admin(request)
    return store.list_audit_logs()


@app.post("/api/audit-logs")
async def api_post_audit_log(entry: dict[str, Any], request: Request) -> dict[str, Any]:
    await _require_admin(request)
    user = await _get_verified_user(request)
    payload = {
        **entry,
        "author_id": (user or {}).get("id"),
        "author": entry.get("author") or (user or {}).get("email") or "Admin",
    }
    return store.add_audit_log(payload)


@app.get("/api/admin/dashboard")
async def api_admin_dashboard(request: Request) -> dict[str, Any]:
    await _require_admin(request)
    all_calls = store.list_calls(include_all=True)
    all_orders = store.list_orders(include_all=True)

    profiles_by_key: dict[str, str] = {}
    sb = store._get_supabase()
    if sb:
        try:
            prof_res = sb.table("profiles").select("id,email,full_name").execute()
            for p in (prof_res.data or []):
                em = str(p.get("email") or "").strip().lower()
                if em:
                    profiles_by_key[em] = em
        except Exception as exc:
            logger.warning("Admin dashboard profiles query failed: %s", exc)

    user_agg: dict[str, dict[str, Any]] = {}
    for em in profiles_by_key:
        user_agg[em] = {
            "email": em,
            "total_calls": 0,
            "solved": 0,
            "unresolved": 0,
            "unverified": 0,
            "incomplete": 0,
            "total_sec": 0,
            "last_call_at": None,
        }

    solved = unresolved = unverified = incomplete = 0
    pos = neu = neg = total_sec = 0

    # Exclude calls without a valid user_email from dashboard stats & Users table
    valid_calls = [c for c in all_calls if str(c.get("user_email") or "").strip()]
    for c in valid_calls:
        st = store.normalize_call_status(c.get("resolution_status") or c.get("status"))
        if st == "solved":
            solved += 1
        elif st == "unresolved":
            unresolved += 1
        elif st == "unverified":
            unverified += 1
        else:
            incomplete += 1

        sent = str(c.get("customer_sentiment") or c.get("sentiment") or "NEUTRAL").strip().upper()
        if sent == "POSITIVE":
            pos += 1
        elif sent in ("NEGATIVE", "REVIEW", "NEEDS REVIEW"):
            neg += 1
        else:
            neu += 1

        dur = int(c.get("duration_sec") or c.get("durationSec") or 0)
        total_sec += dur

        em = str(c.get("user_email") or "").strip().lower()
        if em not in user_agg:
            user_agg[em] = {
                "email": em,
                "total_calls": 0,
                "solved": 0,
                "unresolved": 0,
                "unverified": 0,
                "incomplete": 0,
                "total_sec": 0,
                "last_call_at": None,
            }
        u = user_agg[em]
        u["total_calls"] += 1
        u[st] += 1
        u["total_sec"] += dur
        ts = c.get("created_at") or c.get("display_timestamp")
        if ts and (not u["last_call_at"] or str(ts) > str(u["last_call_at"])):
            u["last_call_at"] = str(ts)

    total_calls = len(valid_calls)
    users_list = []
    for u in user_agg.values():
        tc = u["total_calls"]
        users_list.append({
            "email": u["email"],
            "total_calls": tc,
            "solved": u["solved"],
            "unresolved": u["unresolved"],
            "unverified": u["unverified"],
            "incomplete": u["incomplete"],
            "avg_duration_sec": int(round(u["total_sec"] / tc)) if tc else 0,
            "last_call_at": u["last_call_at"],
        })
    users_list.sort(key=lambda x: (-x["total_calls"], x["email"]))

    total_users = len(users_list)
    return {
        "total_users": total_users,
        "stats": {
            "total_users": total_users,
            "total_calls": total_calls,
            "solved": solved,
            "unresolved": unresolved,
            "unverified": unverified,
            "incomplete": incomplete,
            "resolution_rate": int(round((solved / total_calls) * 100)) if total_calls else 0,
            "avg_duration_sec": int(round(total_sec / total_calls)) if total_calls else 0,
            "positive_count": pos,
            "neutral_count": neu,
            "negative_count": neg,
            "positive_pct": int(round((pos / total_calls) * 100)) if total_calls else 0,
            "neutral_pct": int(round((neu / total_calls) * 100)) if total_calls else 0,
            "negative_pct": int(round((neg / total_calls) * 100)) if total_calls else 0,
            "total_orders": len(all_orders),
        },
        "users": users_list,
        "calls": valid_calls,
        "orders": sorted(
            all_orders,
            key=lambda o: (
                str(o.get("created_at") or ""),
                int(re.search(r"(\d+)", str(o.get("order_id") or "")).group(1)) if re.search(r"(\d+)", str(o.get("order_id") or "")) else 0,
            ),
            reverse=True,
        ),
    }
