"""Tool schemas and strictly code-enforced tool handlers for Aria."""

from __future__ import annotations

import logging
import re
from typing import Any

import store

logger = logging.getLogger(__name__)

_VERIFY_FAILS: dict[str, int] = {}
MAX_VERIFY_ATTEMPTS = 3


def clear_call_state(call_id: str) -> None:
    if call_id:
        _VERIFY_FAILS.pop(str(call_id).strip(), None)


TOOL_SCHEMAS: list[dict[str, Any]] = [
    {
        "type": "function",
        "function": {
            "name": "get_order_details",
            "description": "Look up an Aura Skincare order. Requires BOTH order_id and last 4 digits of phone number.",
            "parameters": {
                "type": "object",
                "properties": {
                    "order_id": {"type": "string", "description": "Order ID or bare number like 101 or ORD-101"},
                    "phone_last4": {"type": "string", "description": "Last 4 digits of customer phone number"},
                },
                "required": ["order_id", "phone_last4"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "cancel_order",
            "description": "Cancel an order ONLY after verifying order_id + phone_last4, getting explicit YES confirmation, and ONLY if status is Processing.",
            "parameters": {
                "type": "object",
                "properties": {
                    "order_id": {"type": "string", "description": "Order ID or bare number like 103 or ORD-103"},
                    "phone_last4": {"type": "string", "description": "Last 4 digits of customer phone number"},
                    "confirmed": {"type": "boolean", "description": "True ONLY if customer explicitly confirmed YES to cancel this order."},
                },
                "required": ["order_id", "phone_last4", "confirmed"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "transfer_to_human",
            "description": "Escalate call to a human agent for damaged items, explicit human request, or uncovered policies.",
            "parameters": {
                "type": "object",
                "properties": {
                    "order_id": {"type": "string", "description": "Order ID if known, else empty string"},
                    "reason": {"type": "string", "description": "Short reason for escalation"},
                    "summary": {"type": "string", "description": "1-2 sentence handoff summary so customer doesn't repeat themselves"},
                },
                "required": ["reason", "summary"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "end_call",
            "description": "End the support call when the caller says nothing else is needed after 'Anything else?' (RESOLVED), declines transfer after 3 failed verifications (UNVERIFIED), or ends unsolved (UNRESOLVED).",
            "parameters": {
                "type": "object",
                "properties": {
                    "status": {"type": "string", "enum": ["RESOLVED", "UNRESOLVED", "UNVERIFIED", "INCOMPLETE"], "description": "Use 'RESOLVED' when query resolved and caller says nothing else; 'UNVERIFIED' if verification failed 3 times and caller declined transfer; 'UNRESOLVED' if still unsolved."},
                    "summary": {"type": "string", "description": "Brief 1-sentence summary of the outcome."},
                },
                "required": ["status"],
            },
        },
    },
]


def _normalize_order_id(raw: Any) -> str:
    s = str(raw or "").strip().upper()
    if not s:
        return ""
    m = re.search(r"(\d+)", s)
    if m:
        return f"ORD-{m.group(1)}"
    return s.replace(" ", "-")


def _normalize_phone4(raw: Any) -> str:
    digits = re.sub(r"\D", "", str(raw or ""))
    return digits[-4:] if len(digits) >= 4 else digits


def _extract_order_phone4(order: dict[str, Any]) -> str:
    for key in ("phone_last4", "phone_last_4", "phone"):
        val = order.get(key)
        if val is not None and str(val).strip() != "":
            p4 = _normalize_phone4(val)
            if p4:
                return p4
    return ""


def _record_verify_fail(call_id: str, error_code: str, message: str) -> dict[str, Any]:
    cid = str(call_id or "").strip()
    fails = 1
    if cid:
        fails = _VERIFY_FAILS.get(cid, 0) + 1
        _VERIFY_FAILS[cid] = fails
    remaining = max(0, MAX_VERIFY_ATTEMPTS - fails)
    result: dict[str, Any] = {
        "verified": False,
        "status_code": 403 if error_code == "VERIFICATION_FAILED" else 400,
        "error": error_code,
        "attempts_used": fails,
        "attempts_remaining": remaining,
        "message": message,
    }
    if cid and fails >= MAX_VERIFY_ATTEMPTS:
        _VERIFY_FAILS.pop(cid, None)
        result["offer_transfer"] = True
        result["final_status"] = "UNVERIFIED"
        result["message"] = (
            "Verification failed 3 times. Do NOT share any order details. Politely tell the customer "
            "we could not verify their order after 3 attempts and offer to connect them to a human agent "
            "(call transfer_to_human if they agree, or end_call with status='UNVERIFIED' if they decline)."
        )
    return result


def _clean_order_delivery_fields(status: Any, est_delivery: Any = None, notes: Any = None) -> tuple[Any, Any]:
    st = str(status or "").strip().lower()
    if st == "delivered":
        return "Delivered", "Order has been delivered."
    if st == "cancelled":
        return "Cancelled", "Order has been cancelled."
    return est_delivery, notes


def get_order_details(order_id: str, phone_last4: str, call_id: str = "") -> dict[str, Any]:
    oid = _normalize_order_id(order_id)
    p4 = _normalize_phone4(phone_last4)
    if oid and len(p4) != 4:
        return {
            "verified": False,
            "status_code": 400,
            "error": "MISSING_PHONE_DIGITS",
            "order_id": oid,
            "message": f"Please share the last 4 digits of your registered phone number to check {oid}.",
        }
    if not oid:
        return _record_verify_fail(
            call_id,
            "MISSING_OR_INVALID_INPUT",
            "Please share your order ID and the last 4 digits of your phone number.",
        )

    order = store.get_order(oid)
    if not order:
        logger.warning("get_order_details 403: order_not_found (normalized_id=%s)", oid)
        return _record_verify_fail(
            call_id,
            "VERIFICATION_FAILED",
            "Order ID and last 4 digits of the phone number do not match our records.",
        )

    stored_p4 = _extract_order_phone4(order)
    if not stored_p4 or stored_p4 != p4:
        logger.warning(
            "get_order_details 403: %s (order_id=%s, keys_present=%s)",
            "phone_missing_on_order" if not stored_p4 else "phone_mismatch",
            oid,
            [k for k in ("phone_last4", "phone_last_4", "phone") if order.get(k) not in (None, "")],
        )
        return _record_verify_fail(
            call_id,
            "VERIFICATION_FAILED",
            "Order ID and last 4 digits of the phone number do not match our records.",
        )

    clear_call_state(call_id)
    est_del, notes_out = _clean_order_delivery_fields(order.get("status"), order.get("est_delivery"), order.get("notes"))
    return {
        "verified": True,
        "status_code": 200,
        "order": {
            "order_id": order["order_id"],
            "customer_name": order.get("customer_name"),
            "items": order.get("items"),
            "total": order.get("total"),
            "payment_type": order.get("payment_type"),
            "status": order.get("status"),
            "est_delivery": est_del,
            "tracking": order.get("tracking"),
            "notes": notes_out,
            "cancel_eligible": order.get("status") == "Processing",
        },
    }


def cancel_order(order_id: str, phone_last4: str, confirmed: bool = False, call_id: str = "") -> dict[str, Any]:
    check = get_order_details(order_id, phone_last4, call_id=call_id)
    if not check.get("verified"):
        return {
            "cancelled": False,
            "status_code": check.get("status_code", 403),
            "error": check.get("error", "VERIFICATION_FAILED"),
            "attempts_used": check.get("attempts_used"),
            "attempts_remaining": check.get("attempts_remaining"),
            "end_call": bool(check.get("end_call")),
            "final_status": check.get("final_status"),
            "message": check.get("message") or "Verification failed. Cannot cancel order without matching Order ID and last 4 phone digits.",
        }

    if confirmed is not True:
        return {
            "cancelled": False,
            "status_code": 409,
            "error": "CONFIRMATION_REQUIRED",
            "message": f"Please ask the customer to explicitly confirm YES before cancelling {check['order']['order_id']}.",
        }

    order = check["order"]
    if order["status"] != "Processing":
        return {
            "cancelled": False,
            "status_code": 422,
            "error": "NOT_CANCELLABLE",
            "order_id": order["order_id"],
            "current_status": order["status"],
            "message": (
                f"Refused: Order {order['order_id']} is '{order['status']}' and cannot be cancelled. "
                "Only orders in 'Processing' can be cancelled. Please advise the customer to refuse delivery at the door."
            ),
        }

    updated = store.update_order_status(order["order_id"], "Cancelled")
    return {
        "cancelled": True,
        "status_code": 200,
        "order_id": order["order_id"],
        "new_status": "Cancelled",
        "refund_note": "Instant cancellation completed. Prepaid refunds reflect in 3–5 business days; no charge for COD.",
        "order": updated,
    }


def transfer_to_human(order_id: str = "", reason: str = "", summary: str = "") -> dict[str, Any]:
    oid = _normalize_order_id(order_id) if order_id else ""
    order = store.get_order(oid) if oid else None
    customer = order.get("customer_name") if order else "Guest Caller"
    return {
        "transferred": True,
        "status_code": 200,
        "handoff_card": {
            "customer": customer,
            "order_id": oid or "N/A",
            "reason": (reason or "Requested human agent").strip(),
            "summary": (summary or "Customer requested escalation to a human support specialist.").strip(),
        },
    }


def end_call_tool(status: str = "RESOLVED", summary: str = "") -> dict[str, Any]:
    s = str(status or "").strip().lower()
    if s in ("solved", "resolved", "completed"):
        norm = "RESOLVED"
    elif s == "unverified":
        norm = "UNVERIFIED"
    elif s == "incomplete":
        norm = "INCOMPLETE"
    else:
        norm = "UNRESOLVED"
    return {
        "ended": True,
        "status_code": 200,
        "end_call": True,
        "final_status": norm,
        "summary": (summary or f"Call ended as {norm}.").strip(),
    }


def execute_tool(name: str, args: dict[str, Any], call_id: str = "") -> dict[str, Any]:
    if name == "get_order_details":
        return get_order_details(str(args.get("order_id", "")), str(args.get("phone_last4", "")), call_id=call_id)
    if name == "cancel_order":
        raw_conf = args.get("confirmed", False)
        confirmed = raw_conf is True or str(raw_conf).lower() == "true"
        return cancel_order(
            str(args.get("order_id", "")),
            str(args.get("phone_last4", "")),
            confirmed=confirmed,
            call_id=call_id,
        )
    if name == "transfer_to_human":
        return transfer_to_human(
            str(args.get("order_id", "")),
            str(args.get("reason", "")),
            str(args.get("summary", "")),
        )
    if name == "end_call":
        return end_call_tool(
            str(args.get("status", "solved")),
            str(args.get("summary", "")),
        )
    return {"error": "UNKNOWN_TOOL", "status_code": 400, "message": f"Unknown tool: {name}"}
