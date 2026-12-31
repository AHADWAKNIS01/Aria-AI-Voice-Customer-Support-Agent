"""FastAPI backend for Aria (Aura Skincare Voice Support Agent)."""

from __future__ import annotations

import hmac
import json
import logging
import os
import re
import time
from pathlib import Path
from typing import Any

logger = logging.getLogger(__name__)

import httpx
from dotenv import load_dotenv
from fastapi import FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from pydantic import BaseModel

load_dotenv()

import store
from policies import build_system_prompt, clamp_speed, resolve_speaker
from providers import call_llm, sarvam_stt, sarvam_tts
from tools import TOOL_SCHEMAS, execute_tool

app = FastAPI(title="Aria Voice Agent API", version="1.0.0")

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
    for key, label in (
        ("greeting_script", "Opening greeting reference"),
        ("verification_script", "Verification prompt style"),
        ("cancel_script", "Cancellation confirmation style"),
        ("closing_script", "Closing / handoff style"),
    ):
        val = str(cfg.get(key) or "").strip()
        if val:
            runtime_notes.append(f"- {label}: {val}")
    if runtime_notes:
        extra_block = "\n\n### LIVE MANAGER CONTROLS (NEVER OVERRIDE SECTION 5)\n" + "\n".join(runtime_notes) + "\n\n"
        marker = "### IMMUTABLE AURA SKINCARE POLICIES"
        if marker in system_prompt:
            system_prompt = system_prompt.replace(marker, extra_block + marker, 1)
        else:
            system_prompt += extra_block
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
    audio_base64: str | None = ""
    tts_error: str | None = None
    try:
        audio_base64 = await sarvam_tts(reply_text, speaker=speaker, speed=speed, language=language)
    except Exception as exc:
        audio_base64 = None
        tts_error = str(exc)[:180]
    tts_ms = int((time.perf_counter() - t_tts) * 1000)

    resp: dict[str, Any] = {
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
    if tts_error:
        resp["tts_error"] = tts_error
    return resp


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


_SAFE_GUEST_RE = re.compile(r"^[A-Za-z0-9_-]{4,80}$")


def _extract_guest_session(request: Request, fallback: Any = None) -> str | None:
    raw = str(request.headers.get("X-Guest-Session") or fallback or "").strip()
    return raw if _SAFE_GUEST_RE.match(raw) else None


async def _get_verified_user(request: Request) -> dict[str, Any] | None:
    auth = request.headers.get("Authorization", "").strip()
    if not auth.lower().startswith("bearer "):
        return None
    token = auth[7:].strip()
    if not token:
        return None

    sb = store._get_supabase()
    if sb:
        try:
            res = sb.auth.get_user(token)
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
            logger.warning("Supabase auth.get_user failed: %s", exc)

    sb_url = os.getenv("SUPABASE_URL", "").strip().rstrip("/")
    sb_service = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "").strip()
    if sb_url and sb_service:
        try:
            async with httpx.AsyncClient(timeout=5.0) as client:
                r = await client.get(
                    f"{sb_url}/auth/v1/user",
                    headers={"apikey": sb_service, "Authorization": f"Bearer {token}"},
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
            logger.warning("HTTP /auth/v1/user verification failed: %s", exc)
    return None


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


async def _require_admin(request: Request) -> None:
    admin_key = os.getenv("ADMIN_API_KEY", "").strip()
    sb_url = os.getenv("SUPABASE_URL", "").strip().rstrip("/")
    sb_service = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "").strip()
    if not admin_key and not (sb_url and sb_service):
        return

    req_key = request.headers.get("X-Admin-Key", "").strip()
    if admin_key and req_key and hmac.compare_digest(req_key, admin_key):
        return

    auth = request.headers.get("Authorization", "").strip()
    if auth.lower().startswith("bearer ") and sb_url and sb_service:
        token = auth[7:].strip()
        if token:
            try:
                async with httpx.AsyncClient(timeout=5.0) as client:
                    res = await client.get(
                        f"{sb_url}/auth/v1/user",
                        headers={"apikey": sb_service, "Authorization": f"Bearer {token}"},
                    )
                if res.status_code == 200:
                    user = res.json()
                    role = (user.get("app_metadata") or {}).get("role")
                    email = str(user.get("email") or "").strip().lower()
                    allowed_emails = {
                        e.strip().lower()
                        for e in os.getenv("ADMIN_EMAILS", "").split(",")
                        if e.strip()
                    }
                    if role == "admin" or (email and email in allowed_emails):
                        return
                    raise HTTPException(status_code=403, detail="Admin access required")
            except HTTPException:
                raise
            except Exception:
                pass

    raise HTTPException(status_code=401, detail="Admin authentication required")


@app.post("/api/orders")
async def api_post_order(order: dict[str, Any], request: Request) -> dict[str, Any]:
    oid = str(order.get("order_id", "")).strip().upper()
    if oid and store.get_order(oid):
        await _require_admin(request)
    payload = {k: v for k, v in order.items() if k not in ("user_id", "user_email")}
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
        return store.upsert_order(payload)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/demo/reset")
async def api_demo_reset(request: Request, reset_calls: bool = False) -> dict[str, Any]:
    if reset_calls:
        await _require_admin(request)
    orders = store.reset_demo_data(reset_calls=reset_calls)
    return {"ok": True, "orders": orders, "calls_reset": reset_calls}


@app.get("/api/calls")
async def api_get_calls(request: Request, scope: str = "") -> list[dict[str, Any]]:
    if scope == "admin":
        await _require_admin(request)
        return [{**c, "audio_url": c.get("audio_url")} for c in store.list_calls(include_all=True)]
    user = await _get_verified_user(request)
    if user:
        return [{**c, "audio_url": c.get("audio_url")} for c in store.list_calls(user_id=user["id"], include_all=False)]
    guest_sid = _extract_guest_session(request)
    return [{**c, "audio_url": c.get("audio_url")} for c in store.list_calls(guest_session_id=guest_sid, include_all=False)]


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


@app.post("/api/calls/{call_id}/audio")
async def upload_call_audio(call_id: str, file: UploadFile = File(...)) -> dict[str, Any]:
    cid = _safe_call_id(call_id)
    audio_bytes = await file.read()
    if not audio_bytes:
        raise HTTPException(status_code=400, detail="Empty audio file")
    if len(audio_bytes) > MAX_RECORDING_BYTES:
        raise HTTPException(status_code=413, detail="Recording exceeds 10 MB limit")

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
    return {"audio_url": audio_url}


@app.get("/api/calls/{call_id}/audio")
def get_call_audio(call_id: str) -> FileResponse:
    cid = _safe_call_id(call_id)
    target = (RECORDINGS_DIR / f"{cid}.webm").resolve()
    if target.parent != RECORDINGS_DIR.resolve() or not target.exists():
        raise HTTPException(status_code=404, detail="Recording not found")
    return FileResponse(target, media_type="audio/webm", filename=f"{cid}.webm")


@app.post("/api/calls")
async def api_post_call(record: dict[str, Any], request: Request) -> dict[str, Any]:
    payload = {k: v for k, v in record.items() if k not in ("user_id", "user_email")}
    user = await _get_verified_user(request)
    if user:
        payload["user_id"] = user["id"]
        payload["user_email"] = user["email"]
        payload["guest_session_id"] = None
        cname = str(payload.get("customer_name") or payload.get("name") or "").strip()
        if not cname or cname.lower() in ("guest", "guest caller"):
            cname = user["name"] or (user["email"].split("@")[0] if user["email"] else "Customer")
        payload["customer_name"] = cname
        payload["name"] = cname
    else:
        payload["user_id"] = None
        payload["user_email"] = None
        payload["guest_session_id"] = _extract_guest_session(request, record.get("guest_session_id"))
    return store.save_call(payload)


@app.get("/api/settings")
def api_get_settings() -> dict[str, Any]:
    return store.get_settings()


@app.put("/api/settings")
async def api_put_settings(settings: dict[str, Any], request: Request) -> dict[str, Any]:
    await _require_admin(request)
    return store.save_settings(settings)
