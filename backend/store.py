"""Persistence layer: Supabase (service role key) with local JSON fallback for zero-login evaluators."""

from __future__ import annotations

import json
import logging
import os
import threading
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from policies import DEFAULT_SETTINGS, get_seed_orders, normalize_tone, normalize_voice_id

logger = logging.getLogger(__name__)

_ORDER_COLUMNS = (
    "order_id", "customer_name", "phone_last4", "items", "total",
    "payment_type", "status", "est_delivery", "tracking", "notes", "cancel_eligible",
    "user_id", "user_email", "guest_session_id",
)
_CALL_COLUMNS = (
    "id", "call_id", "call_code", "name", "customer_name", "status", "customer_intent", "order_id",
    "customer_verified", "resolution_status", "tools_used", "handed_off_to_human", "language",
    "customer_sentiment", "voice_settings", "call_summary", "audio_url",
    "duration_sec", "transcript", "action_items", "created_at",
    "user_id", "user_email", "guest_session_id",
)
SEED_ORDER_IDS = {"ORD-101", "ORD-102", "ORD-103", "ORD-104", "ORD-105", "ORD-106"}


VALID_CALL_STATUSES = {"RESOLVED", "UNRESOLVED", "UNVERIFIED", "INCOMPLETE"}


def normalize_call_status(raw: Any) -> str:
    s = str(raw or "").strip().lower()
    if s in ("solved", "resolved", "completed"):
        return "RESOLVED"
    if s in ("unresolved", "handed_off", "handed off", "escalated", "transferred", "transfer"):
        return "UNRESOLVED"
    if s == "unverified":
        return "UNVERIFIED"
    if s in ("incomplete", "ended by user", "silence timeout", "abandoned", "dropped"):
        return "INCOMPLETE"
    return "INCOMPLETE"


def _to_order_row(order: dict[str, Any]) -> dict[str, Any]:
    return {k: order[k] for k in _ORDER_COLUMNS if k in order}


def _normalize_call_order_id(raw: Any, verified: Any = True) -> str | None:
    if verified is not True:
        return None
    oid = str(raw or "").strip().upper()
    if not oid or oid in ("N/A", "NA", "NONE", "NULL", "-"):
        return None
    return oid


def _to_call_row(record: dict[str, Any]) -> dict[str, Any]:
    cid = str(record.get("call_id") or record.get("id") or f"CALL-{datetime.now(timezone.utc).strftime('%H%M%S')}").strip()
    call_code = str(record.get("call_code") or record.get("callCode") or cid).strip() or cid
    status_norm = normalize_call_status(record.get("resolution_status") or record.get("status"))
    cname = str(record.get("customer_name") or record.get("name") or "Customer").strip() or "Customer"
    sent = str(record.get("customer_sentiment") or record.get("sentiment") or "NEUTRAL").strip().upper()
    if sent not in ("POSITIVE", "NEUTRAL", "NEGATIVE"):
        sent = "NEGATIVE" if sent in ("REVIEW", "NEEDS REVIEW") else "NEUTRAL"
    is_verified = bool(record.get("customer_verified"))
    normalized = {
        **record,
        "id": str(record.get("id") or cid.lower()),
        "call_id": cid,
        "call_code": call_code,
        "name": cname,
        "customer_name": cname,
        "order_id": _normalize_call_order_id(record.get("order_id"), is_verified),
        "customer_verified": is_verified,
        "status": status_norm,
        "resolution_status": status_norm,
        "customer_sentiment": sent,
        "duration_sec": max(0, int(record.get("duration_sec", record.get("durationSec", 0)) or 0)),
        "action_items": record.get("action_items", record.get("actionItems")) or [],
        "tools_used": record.get("tools_used", record.get("toolsUsed")) or [],
        "transcript": record.get("transcript") or [],
        "call_summary": str(record.get("call_summary") or record.get("summary") or ""),
        "audio_url": record.get("audio_url"),
    }
    return {k: normalized[k] for k in _CALL_COLUMNS if k in normalized}


_CORE_SETTINGS_KEYS = {
    "id", "speed", "tone", "voice", "voice_id", "voiceId", "language",
    "reply_length", "replyLength", "custom_instructions", "customInstructions",
    "storage_warning", "extra_settings",
}


def _to_settings_row(merged: dict[str, Any], include_extra: bool = True) -> dict[str, Any]:
    row: dict[str, Any] = {
        "id": 1,
        "speed": merged["speed"],
        "tone": merged["tone"],
        "voice_id": merged.get("voice", merged.get("voiceId", DEFAULT_SETTINGS["voice"])),
        "language": merged["language"],
        "reply_length": merged.get("reply_length", merged.get("replyLength", DEFAULT_SETTINGS["reply_length"])),
        "custom_instructions": merged.get("custom_instructions", merged.get("customInstructions", "")),
    }
    if include_extra:
        row["extra_settings"] = {k: v for k, v in merged.items() if k not in _CORE_SETTINGS_KEYS}
    return row


def _parse_extra_settings(raw: Any) -> dict[str, Any]:
    if isinstance(raw, dict):
        return raw
    if isinstance(raw, str) and raw.strip():
        try:
            parsed = json.loads(raw)
            return parsed if isinstance(parsed, dict) else {}
        except Exception as exc:
            logger.warning("Failed to parse ai_config.extra_settings JSON: %s", exc)
    return {}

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

def _merge_with_seeds(rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    by_id: dict[str, dict[str, Any]] = {}
    for seed in get_seed_orders():
        by_id[str(seed["order_id"]).strip().upper()] = seed
    for row in rows:
        oid = str(row.get("order_id") or "").strip().upper()
        if not oid:
            continue
        if oid in by_id:
            seed = by_id[oid]
            merged = {**seed, **row, "order_id": oid}
            if not any(merged.get(k) not in (None, "") for k in ("phone_last4", "phone_last_4", "phone")):
                merged["phone_last4"] = seed["phone_last4"]
            by_id[oid] = merged
        else:
            by_id[oid] = {**row, "order_id": oid}
    return list(by_id.values())


def _filter_orders(rows: list[dict[str, Any]], user_id: str | None, guest_session_id: str | None, include_all: bool, merge_seeds: bool = True) -> list[dict[str, Any]]:
    def _is_shared_seed(o: dict[str, Any]) -> bool:
        return str(o.get("order_id") or "").strip().upper() in SEED_ORDER_IDS

    merged_rows = _merge_with_seeds(rows) if merge_seeds else [
        {**r, "order_id": str(r.get("order_id") or "").strip().upper()}
        for r in rows if str(r.get("order_id") or "").strip()
    ]
    if include_all:
        selected = merged_rows
    elif user_id:
        selected = [o for o in merged_rows if str(o.get("user_id") or "") == user_id or _is_shared_seed(o)]
    else:
        selected = [
            o for o in merged_rows
            if (guest_session_id and str(o.get("guest_session_id") or "") == guest_session_id)
            or _is_shared_seed(o)
        ]

    # Dedupe by order_id (sorted by order_id)
    deduped: dict[str, dict[str, Any]] = {}
    for o in selected:
        oid = str(o.get("order_id") or "").strip().upper()
        if not oid:
            continue
        prev = deduped.get(oid)
        if prev is None or (user_id and str(o.get("user_id") or "") == user_id):
            deduped[oid] = o
    return sorted(deduped.values(), key=lambda x: str(x.get("order_id") or ""))


def _orders_db_configured() -> bool:
    return bool(os.getenv("SUPABASE_URL", "").strip() and os.getenv("SUPABASE_SERVICE_ROLE_KEY", "").strip())


def list_orders(
    user_id: str | None = None,
    guest_session_id: str | None = None,
    include_all: bool = True,
) -> list[dict[str, Any]]:
    sb = _get_supabase()
    if sb:
        try:
            res = sb.table("orders").select("*").order("order_id").execute()
            return _filter_orders(res.data or [], user_id, guest_session_id, include_all, merge_seeds=False)
        except Exception as exc:
            logger.error("Supabase list_orders failed: %s", exc)
            return []
    if _orders_db_configured():
        logger.error("Supabase client unavailable for list_orders; refusing demo/JSON fallback")
        return []
    return []


def get_order(order_id: str) -> dict[str, Any] | None:
    oid = (order_id or "").strip().upper()
    if not oid:
        return None
    sb = _get_supabase()
    if sb:
        try:
            res = sb.table("orders").select("*").eq("order_id", oid).limit(1).execute()
            if res.data:
                return {**res.data[0], "order_id": oid}
            return None
        except Exception as exc:
            logger.error("Supabase get_order(%s) failed: %s", oid, exc)
            return None
    if _orders_db_configured():
        logger.error("Supabase client unavailable for get_order(%s); refusing demo/JSON fallback", oid)
    return None


def upsert_order(order: dict[str, Any]) -> dict[str, Any]:
    oid = str(order.get("order_id", "")).strip().upper()
    if not oid:
        raise ValueError("order_id is required")
    record = {**order, "order_id": oid}
    record["cancel_eligible"] = record.get("status") == "Processing"

    sb = _get_supabase()
    if sb:
        try:
            res = sb.table("orders").upsert(_to_order_row(record), on_conflict="order_id").execute()
            return {**res.data[0], "order_id": oid} if res.data else record
        except Exception as exc:
            logger.error("Supabase upsert_order(%s) failed: %s", oid, exc)
            raise RuntimeError(f"Couldn't save order to database: {exc}") from exc
    raise RuntimeError("Supabase is not configured; cannot save order.")


def update_order_status(order_id: str, status: str, notes: str | None = None) -> dict[str, Any] | None:
    oid = (order_id or "").strip().upper()
    patch: dict[str, Any] = {"status": status}
    st_low = str(status or "").strip().lower()
    if notes is not None:
        patch["notes"] = str(notes).strip()
    elif st_low == "delivered":
        patch["notes"] = "Order has been delivered."
    elif st_low == "cancelled":
        patch["notes"] = "Order has been cancelled."

    sb = _get_supabase()
    if sb:
        try:
            res = (
                sb.table("orders")
                .update(patch)
                .eq("order_id", oid)
                .execute()
            )
            if not res.data:
                logger.error("Supabase update_order_status failed order_id=%s status=%s updated_rows=0", oid, status)
                return None
            # Reload fresh row from Supabase
            fresh = sb.table("orders").select("*").eq("order_id", oid).limit(1).execute()
            return {**fresh.data[0], "order_id": oid} if fresh.data else {**res.data[0], "order_id": oid}
        except Exception as exc:
            err_code = getattr(exc, "code", None)
            err_msg = getattr(exc, "message", None) or str(exc)
            logger.error("Supabase update_order_status failed order_id=%s code=%s message=%s", oid, err_code, err_msg)
            return None
    if _orders_db_configured():
        logger.error("Supabase client unavailable for update_order_status(%s); refusing demo/JSON fallback", oid)
    return None


def reset_demo_data() -> list[dict[str, Any]]:
    """Upsert ONLY ORD-101..ORD-106 back to assignment defaults. Never delete calls or other orders."""
    seed = get_seed_orders()
    sb = _get_supabase()
    if sb:
        try:
            sb.table("orders").upsert([_to_order_row(o) for o in seed], on_conflict="order_id").execute()
            res = sb.table("orders").select("*").order("order_id").execute()
            return _filter_orders(res.data or [], None, None, include_all=True, merge_seeds=False)
        except Exception as exc:
            err_code = getattr(exc, "code", None)
            err_msg = getattr(exc, "message", None) or str(exc)
            logger.error("Supabase reset_demo_data failed code=%s message=%s", err_code, err_msg)
            raise RuntimeError("Couldn't reset demo orders") from exc

    if _orders_db_configured():
        raise RuntimeError("Supabase is unavailable; couldn't reset demo orders")

    with _LOCK:
        data = _read_local()
        by_id = {str(o.get("order_id", "")).upper(): o for o in data.get("orders", [])}
        for s in seed:
            by_id[s["order_id"].upper()] = s
        data["orders"] = sorted(by_id.values(), key=lambda x: str(x.get("order_id", "")))
        _write_local(data)
    return data["orders"]


# ---------------- Calls ----------------

_PUBLIC_BUCKET_MARKER = "/storage/v1/object/public/call-recordings/"
_SIGNED_URL_TTL_SEC = 3600


def resolve_recording_url(raw_audio_url: Any) -> str | None:
    """Return a 1-hour signed URL for private storage paths and legacy public bucket URLs."""
    raw = str(raw_audio_url or "").strip()
    if not raw:
        return None
    if raw.startswith("/api/"):
        return raw
    storage_path: str | None = None
    if raw.startswith("storage:"):
        storage_path = raw[len("storage:"):].lstrip("/")
    elif _PUBLIC_BUCKET_MARKER in raw:
        storage_path = raw.split(_PUBLIC_BUCKET_MARKER, 1)[1].split("?", 1)[0].lstrip("/")
    elif not raw.startswith(("http://", "https://", "blob:", "data:")):
        storage_path = raw.lstrip("/")
    if not storage_path:
        return raw
    sb = _get_supabase()
    if not sb:
        return raw
    try:
        res = sb.storage.from_("call-recordings").create_signed_url(storage_path, _SIGNED_URL_TTL_SEC)
        if isinstance(res, dict):
            signed = res.get("signedURL") or res.get("signedUrl") or res.get("signed_url")
            if signed:
                return str(signed)
        elif isinstance(res, str) and res:
            return res
    except Exception as exc:
        logger.warning("Failed to sign recording URL path=%s error=%s", storage_path, type(exc).__name__)
    return raw


def _filter_calls(rows: list[dict[str, Any]], user_id: str | None, guest_session_id: str | None, include_all: bool) -> list[dict[str, Any]]:
    def _norm(r: dict[str, Any]) -> dict[str, Any]:
        st = normalize_call_status(r.get("resolution_status") or r.get("status"))
        return {**r, "resolution_status": st, "status": st, "audio_url": resolve_recording_url(r.get("audio_url"))}

    if include_all:
        return [_norm(r) for r in rows]
    if user_id:
        return [_norm(r) for r in rows if str(r.get("user_id") or "") == user_id]
    return []


def list_calls(
    user_id: str | None = None,
    guest_session_id: str | None = None,
    include_all: bool = True,
) -> list[dict[str, Any]]:
    sb = _get_supabase()
    if sb:
        try:
            q = sb.table("calls").select("*").order("created_at", desc=True)
            if not include_all:
                if user_id:
                    q = q.eq("user_id", user_id)
                elif guest_session_id:
                    q = q.eq("guest_session_id", guest_session_id)
                else:
                    return []
            res = q.execute()
            if res.data is not None:
                return _filter_calls(res.data, user_id, guest_session_id, include_all)
        except Exception as exc:
            logger.warning("Supabase list_calls failed; falling back to local JSON: %s", exc)
    with _LOCK:
        return _filter_calls(list(_read_local()["calls"]), user_id, guest_session_id, include_all)


def save_call(record: dict[str, Any]) -> dict[str, Any]:
    call_id = str(record.get("call_id") or record.get("id") or f"CALL-{datetime.now(timezone.utc).strftime('%H%M%S')}").strip()
    call_code = str(record.get("call_code") or record.get("callCode") or call_id).strip() or call_id
    status_norm = normalize_call_status(record.get("resolution_status") or record.get("status"))
    is_verified = bool(record.get("customer_verified"))
    clean_order_id = _normalize_call_order_id(record.get("order_id"), is_verified)
    saved = {
        **record,
        "id": str(record.get("id") or call_id.lower()),
        "call_id": call_id,
        "call_code": call_code,
        "name": "Guest Caller",
        "customer_name": "Guest Caller",
        "order_id": clean_order_id,
        "customer_verified": is_verified,
        "resolution_status": status_norm,
        "status": status_norm,
        "audio_url": record.get("audio_url"),
        "duration_sec": max(0, int(record.get("duration_sec", record.get("durationSec", 0)) or 0)),
        "action_items": record.get("action_items", record.get("actionItems")) or [],
        "tools_used": record.get("tools_used", record.get("toolsUsed")) or [],
        "transcript": record.get("transcript") or [],
        "call_summary": str(record.get("call_summary") or record.get("summary") or ""),
        "user_id": None,
        "user_email": None,
        "guest_session_id": None,
        "created_at": record.get("created_at") or datetime.now(timezone.utc).isoformat(),
    }

    sb = _get_supabase()
    if sb:
        if saved["order_id"]:
            try:
                chk = sb.table("orders").select("order_id").eq("order_id", saved["order_id"]).limit(1).execute()
                if not chk.data:
                    logger.warning("save_call clearing unknown order_id=%s for call_id=%s", saved["order_id"], call_id)
                    saved["order_id"] = None
            except Exception as exc:
                logger.warning("save_call order check failed; clearing order_id call_id=%s error=%s", call_id, exc)
                saved["order_id"] = None
        try:
            row = _to_call_row(saved)
            try:
                sb.table("calls").upsert(row, on_conflict="call_code").execute()
            except Exception as oc_exc:
                oc_s = str(oc_exc).lower()
                if "42p10" in oc_s or "no unique" in oc_s or "on conflict" in oc_s:
                    logger.warning("calls.call_code unique constraint missing; falling back to on_conflict=call_id")
                    sb.table("calls").upsert(row, on_conflict="call_id").execute()
                else:
                    raise
            logger.info("Supabase save_call OK: call_id=%s status=%s order_id=%s", call_id, status_norm, saved["order_id"])
        except Exception as exc:
            err_s = str(exc)
            if saved.get("order_id") and ("23503" in err_s or "foreign key" in err_s.lower()):
                logger.warning("save_call FK violation on order_id; retrying with null call_id=%s", call_id)
                saved["order_id"] = None
                try:
                    sb.table("calls").upsert(_to_call_row(saved), on_conflict="call_id").execute()
                    logger.info("Supabase save_call OK (order_id=null retry): call_id=%s status=%s", call_id, status_norm)
                except Exception as exc2:
                    logger.error("Supabase save_call FAILED: call_id=%s error=%s", call_id, exc2)
                    raise RuntimeError("Couldn't save call") from exc2
            else:
                logger.error("Supabase save_call FAILED: call_id=%s error=%s", call_id, exc)
                raise RuntimeError("Couldn't save call") from exc

    with _LOCK:
        data = _read_local()
        data["calls"] = [c for c in data["calls"] if c.get("call_id") != call_id]
        data["calls"].insert(0, saved)
        _write_local(data)
    return saved


# ---------------- Settings ----------------

def get_settings() -> dict[str, Any]:
    with _LOCK:
        local_cfg = {**DEFAULT_SETTINGS, **_read_local().get("settings", {})}
    sb = _get_supabase()
    if sb:
        try:
            res = sb.table("ai_config").select("*").eq("id", 1).execute()
            if res.data:
                row = res.data[0]
                extra = _parse_extra_settings(row.get("extra_settings"))
                return {
                    **DEFAULT_SETTINGS,
                    **local_cfg,
                    **extra,
                    "speed": float(row.get("speed", local_cfg["speed"])),
                    "tone": normalize_tone(row.get("tone", local_cfg["tone"])),
                    "voice": normalize_voice_id(row.get("voice_id", row.get("voice", local_cfg["voice"]))),
                    "language": row.get("language", local_cfg["language"]),
                    "reply_length": row.get("reply_length", local_cfg["reply_length"]),
                    "custom_instructions": row.get("custom_instructions", local_cfg.get("custom_instructions", "")),
                }
        except Exception as exc:
            logger.warning("Supabase get_settings failed; falling back to local JSON: %s", exc)
    return {
        **local_cfg,
        "voice": normalize_voice_id(local_cfg.get("voice")),
        "tone": normalize_tone(local_cfg.get("tone")),
    }


def save_settings(settings: dict[str, Any]) -> dict[str, Any]:
    merged = {**DEFAULT_SETTINGS, **(settings or {})}
    merged["voice"] = normalize_voice_id(merged.get("voice") or merged.get("voiceId"))
    merged["voice_id"] = merged["voice"]
    merged["tone"] = normalize_tone(merged.get("tone"))
    try:
        merged["speed"] = round(max(0.7, min(1.3, float(merged["speed"]))), 2)
    except (TypeError, ValueError):
        merged["speed"] = 1.0

    sb = _get_supabase()
    if sb:
        try:
            sb.table("ai_config").upsert(_to_settings_row(merged, include_extra=True), on_conflict="id").execute()
        except Exception as exc:
            err_code = getattr(exc, "code", None)
            err_msg = getattr(exc, "message", None) or str(exc)
            logger.error("Supabase save_settings failed code=%s message=%s", err_code, err_msg)
            raise RuntimeError("Couldn't save settings") from exc

    with _LOCK:
        data = _read_local()
        data["settings"] = merged
        _write_local(data)
    return merged


def storage_mode() -> str:
    return "supabase+json" if _get_supabase() else "json"


# ---------------- Audit Logs (admin-only) ----------------

def list_audit_logs(limit: int = 30) -> list[dict[str, Any]]:
    sb = _get_supabase()
    if sb:
        try:
            res = sb.table("audit_logs").select("*").order("created_at", desc=True).limit(limit).execute()
            if res.data is not None:
                return list(res.data)
        except Exception as exc:
            logger.warning("Supabase list_audit_logs failed; falling back to local JSON: %s", exc)
    with _LOCK:
        logs = _read_local().get("audit_logs", [])
        return logs[:limit] if isinstance(logs, list) else []


def add_audit_log(entry: dict[str, Any]) -> dict[str, Any]:
    saved = {
        "id": str(entry.get("id") or f"aud-{int(datetime.now(timezone.utc).timestamp() * 1000)}"),
        "version": str(entry.get("version") or "v1.0"),
        "author_id": entry.get("author_id") or None,
        "author": str(entry.get("author") or "Admin"),
        "summary": str(entry.get("summary") or "").strip(),
        "created_at": entry.get("created_at") or datetime.now(timezone.utc).isoformat(),
    }
    sb = _get_supabase()
    if sb:
        try:
            sb.table("audit_logs").insert(saved).execute()
        except Exception as exc:
            logger.warning("Supabase add_audit_log failed; saved to local JSON: %s", exc)
    with _LOCK:
        data = _read_local()
        logs = data.get("audit_logs")
        if not isinstance(logs, list):
            logs = []
        logs.insert(0, saved)
        data["audit_logs"] = logs[:50]
        _write_local(data)
    return saved
