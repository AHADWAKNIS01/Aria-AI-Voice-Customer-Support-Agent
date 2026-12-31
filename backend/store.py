"""Persistence layer: Supabase (service role key) with local JSON fallback for zero-login evaluators."""

from __future__ import annotations

import json
import logging
import os
import threading
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from policies import DEFAULT_SETTINGS, get_seed_orders

logger = logging.getLogger(__name__)

_ORDER_COLUMNS = (
    "order_id", "customer_name", "phone_last4", "items", "total",
    "payment_type", "status", "est_delivery", "tracking", "notes", "cancel_eligible",
)
_CALL_COLUMNS = (
    "call_id", "customer_intent", "order_id", "customer_verified",
    "resolution_status", "tools_used", "handed_off_to_human", "language",
    "customer_sentiment", "voice_settings", "call_summary", "audio_url",
    "duration_sec", "transcript", "action_items", "created_at",
)


def _to_order_row(order: dict[str, Any]) -> dict[str, Any]:
    return {k: order[k] for k in _ORDER_COLUMNS if k in order}


def _to_call_row(record: dict[str, Any]) -> dict[str, Any]:
    normalized = {
        **record,
        "duration_sec": record.get("duration_sec", record.get("durationSec", 0)),
        "action_items": record.get("action_items", record.get("actionItems", [])),
        "tools_used": record.get("tools_used", record.get("toolsUsed", [])),
        "call_summary": record.get("call_summary", record.get("summary", "")),
    }
    return {k: normalized[k] for k in _CALL_COLUMNS if k in normalized}


def _to_settings_row(merged: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": 1,
        "speed": merged["speed"],
        "tone": merged["tone"],
        "voice_id": merged.get("voice", merged.get("voiceId", DEFAULT_SETTINGS["voice"])),
        "language": merged["language"],
        "reply_length": merged.get("reply_length", merged.get("replyLength", DEFAULT_SETTINGS["reply_length"])),
        "custom_instructions": merged.get("custom_instructions", merged.get("customInstructions", "")),
    }

DATA_DIR = Path(__file__).resolve().parent / "data"
STORE_FILE = DATA_DIR / "store.json"
_LOCK = threading.Lock()
_SUPABASE_CLIENT = None
_SUPABASE_INIT_DONE = False


def _get_supabase():
    global _SUPABASE_CLIENT, _SUPABASE_INIT_DONE
    if _SUPABASE_INIT_DONE:
        return _SUPABASE_CLIENT
    _SUPABASE_INIT_DONE = True
    url = os.getenv("SUPABASE_URL", "").strip()
    key = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "").strip()
    if url and key:
        try:
            from supabase import create_client

            _SUPABASE_CLIENT = create_client(url, key)
        except Exception as exc:
            logger.warning("Supabase client init failed; falling back to local JSON store: %s", exc)
            _SUPABASE_CLIENT = None
    return _SUPABASE_CLIENT


def _default_store() -> dict[str, Any]:
    return {
        "orders": get_seed_orders(),
        "calls": [],
        "settings": dict(DEFAULT_SETTINGS),
    }


def _read_local() -> dict[str, Any]:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    if not STORE_FILE.exists():
        data = _default_store()
        STORE_FILE.write_text(json.dumps(data, indent=2, ensure_ascii=False), encoding="utf-8")
        return data
    try:
        raw = json.loads(STORE_FILE.read_text(encoding="utf-8"))
        if not isinstance(raw, dict):
            raise ValueError("invalid store")
        raw.setdefault("orders", get_seed_orders())
        raw.setdefault("calls", [])
        raw.setdefault("settings", dict(DEFAULT_SETTINGS))
        return raw
    except Exception:
        data = _default_store()
        STORE_FILE.write_text(json.dumps(data, indent=2, ensure_ascii=False), encoding="utf-8")
        return data


def _write_local(data: dict[str, Any]) -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    STORE_FILE.write_text(json.dumps(data, indent=2, ensure_ascii=False), encoding="utf-8")


# ---------------- Orders ----------------

def list_orders() -> list[dict[str, Any]]:
    sb = _get_supabase()
    if sb:
        try:
            res = sb.table("orders").select("*").order("order_id").execute()
            if res.data:
                return res.data
        except Exception as exc:
            logger.warning("Supabase list_orders failed; falling back to local JSON: %s", exc)
    with _LOCK:
        return list(_read_local()["orders"])


def get_order(order_id: str) -> dict[str, Any] | None:
    oid = (order_id or "").strip().upper()
    for o in list_orders():
        if str(o.get("order_id", "")).upper() == oid:
            return o
    return None


def upsert_order(order: dict[str, Any]) -> dict[str, Any]:
    oid = str(order.get("order_id", "")).strip().upper()
    if not oid:
        raise ValueError("order_id is required")
    record = {**order, "order_id": oid}
    record["cancel_eligible"] = record.get("status") == "Processing"

    sb_error: str | None = None
    sb = _get_supabase()
    if sb:
        try:
            sb.table("orders").upsert(_to_order_row(record), on_conflict="order_id").execute()
        except Exception as exc:
            sb_error = str(exc)
            logger.warning("Supabase upsert_order(%s) failed; saved to local JSON fallback: %s", oid, exc)

    with _LOCK:
        data = _read_local()
        idx = next((i for i, o in enumerate(data["orders"]) if o["order_id"].upper() == oid), None)
        if idx is None:
            data["orders"].append(record)
        else:
            data["orders"][idx] = {**data["orders"][idx], **record}
        _write_local(data)
    return {**record, "storage_warning": sb_error} if sb_error else record


def update_order_status(order_id: str, status: str) -> dict[str, Any] | None:
    oid = (order_id or "").strip().upper()
    cancel_eligible = status == "Processing"
    updated: dict[str, Any] | None = None

    sb = _get_supabase()
    if sb:
        try:
            res = (
                sb.table("orders")
                .update({"status": status, "cancel_eligible": cancel_eligible})
                .eq("order_id", oid)
                .execute()
            )
            if res.data:
                updated = res.data[0]
        except Exception as exc:
            logger.warning("Supabase update_order_status(%s) failed; falling back to local JSON: %s", oid, exc)

    with _LOCK:
        data = _read_local()
        for i, o in enumerate(data["orders"]):
            if o["order_id"].upper() == oid:
                data["orders"][i] = {**o, "status": status, "cancel_eligible": cancel_eligible}
                updated = data["orders"][i]
                break
        _write_local(data)
    return updated


def reset_demo_data(reset_calls: bool = False) -> list[dict[str, Any]]:
    seed = get_seed_orders()
    sb = _get_supabase()
    if sb:
        try:
            sb.table("orders").delete().neq("order_id", "").execute()
            sb.table("orders").insert(seed).execute()
            if reset_calls:
                sb.table("calls").delete().neq("call_id", "").execute()
        except Exception as exc:
            logger.warning("Supabase reset_demo_data failed; falling back to local JSON: %s", exc)

    with _LOCK:
        data = _read_local()
        data["orders"] = seed
        if reset_calls:
            data["calls"] = []
        _write_local(data)
    return seed


# ---------------- Calls ----------------

def list_calls() -> list[dict[str, Any]]:
    sb = _get_supabase()
    if sb:
        try:
            res = sb.table("calls").select("*").order("created_at", desc=True).execute()
            if res.data is not None:
                return [{**r, "audio_url": r.get("audio_url")} for r in res.data]
        except Exception as exc:
            logger.warning("Supabase list_calls failed; falling back to local JSON: %s", exc)
    with _LOCK:
        return [{**c, "audio_url": c.get("audio_url")} for c in _read_local()["calls"]]


def save_call(record: dict[str, Any]) -> dict[str, Any]:
    call_id = str(record.get("call_id") or record.get("id") or f"CALL-{datetime.now(timezone.utc).strftime('%H%M%S')}")
    saved = {
        **record,
        "call_id": call_id,
        "audio_url": record.get("audio_url"),
        "created_at": record.get("created_at") or datetime.now(timezone.utc).isoformat(),
    }

    sb_error: str | None = None
    sb = _get_supabase()
    if sb:
        try:
            sb.table("calls").upsert(_to_call_row(saved), on_conflict="call_id").execute()
        except Exception as exc:
            sb_error = str(exc)
            logger.warning("Supabase save_call(%s) failed; saved to local JSON fallback: %s", call_id, exc)

    with _LOCK:
        data = _read_local()
        data["calls"] = [c for c in data["calls"] if c.get("call_id") != call_id]
        data["calls"].insert(0, saved)
        _write_local(data)
    return {**saved, "storage_warning": sb_error} if sb_error else saved


# ---------------- Settings ----------------

def get_settings() -> dict[str, Any]:
    sb = _get_supabase()
    if sb:
        try:
            res = sb.table("ai_config").select("*").eq("id", 1).execute()
            if res.data:
                row = res.data[0]
                return {
                    **DEFAULT_SETTINGS,
                    "speed": float(row.get("speed", DEFAULT_SETTINGS["speed"])),
                    "tone": row.get("tone", DEFAULT_SETTINGS["tone"]),
                    "voice": row.get("voice_id", row.get("voice", DEFAULT_SETTINGS["voice"])),
                    "language": row.get("language", DEFAULT_SETTINGS["language"]),
                    "reply_length": row.get("reply_length", DEFAULT_SETTINGS["reply_length"]),
                    "custom_instructions": row.get("custom_instructions", ""),
                }
        except Exception as exc:
            logger.warning("Supabase get_settings failed; falling back to local JSON: %s", exc)
    with _LOCK:
        return {**DEFAULT_SETTINGS, **_read_local().get("settings", {})}


def save_settings(settings: dict[str, Any]) -> dict[str, Any]:
    merged = {**DEFAULT_SETTINGS, **(settings or {})}
    try:
        merged["speed"] = round(max(0.7, min(1.3, float(merged["speed"]))), 2)
    except (TypeError, ValueError):
        merged["speed"] = 1.0

    sb_error: str | None = None
    sb = _get_supabase()
    if sb:
        try:
            sb.table("ai_config").upsert(_to_settings_row(merged), on_conflict="id").execute()
        except Exception as exc:
            sb_error = str(exc)
            logger.warning("Supabase save_settings failed; saved to local JSON fallback: %s", exc)

    with _LOCK:
        data = _read_local()
        data["settings"] = merged
        _write_local(data)
    return {**merged, "storage_warning": sb_error} if sb_error else merged


def storage_mode() -> str:
    return "supabase+json" if _get_supabase() else "json"
