"""Tool schemas and strictly code-enforced tool handlers for Aria."""

from __future__ import annotations

import logging
import re
from typing import Any

import store

logger = logging.getLogger(__name__)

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


def get_order_details(order_id: str, phone_last4: str) -> dict[str, Any]:
    oid = _normalize_order_id(order_id)
    p4 = _normalize_phone4(phone_last4)
    if not oid or len(p4) != 4:
        logger.warning(
            "get_order_details 400: invalid input (oid_present=%s, phone_digits=%d)",
            bool(oid),
            len(p4),
        )
        return {
            "verified": False,
            "status_code": 400,
            "error": "MISSING_OR_INVALID_INPUT",
            "message": "Both order_id and exactly 4 phone digits are required.",
        }

    order = store.get_order(oid)
    if not order:
        logger.warning("get_order_details 403: order_not_found (normalized_id=%s)", oid)
        # Never leak whether the order exists or any details on mismatch
        return {
            "verified": False,
            "status_code": 403,
            "error": "VERIFICATION_FAILED",
            "message": "Order ID and last 4 digits of the phone number do not match our records.",
        }

    stored_p4 = _extract_order_phone4(order)
    if not stored_p4 or stored_p4 != p4:
        logger.warning(
            "get_order_details 403: %s (order_id=%s, keys_present=%s)",
            "phone_missing_on_order" if not stored_p4 else "phone_mismatch",
            oid,
            [k for k in ("phone_last4", "phone_last_4", "phone") if order.get(k) not in (None, "")],
        )
        return {
            "verified": False,
            "status_code": 403,
            "error": "VERIFICATION_FAILED",
            "message": "Order ID and last 4 digits of the phone number do not match our records.",
        }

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
            "est_delivery": order.get("est_delivery"),
            "tracking": order.get("tracking"),
            "notes": order.get("notes"),
            "cancel_eligible": order.get("status") == "Processing",
        },
    }


def cancel_order(order_id: str, phone_last4: str, confirmed: bool = False) -> dict[str, Any]:
    check = get_order_details(order_id, phone_last4)
    if not check.get("verified"):
        return {
            "cancelled": False,
            "status_code": check.get("status_code", 403),
            "error": check.get("error", "VERIFICATION_FAILED"),
            "message": "Verification failed. Cannot cancel order without matching Order ID and last 4 phone digits.",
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


def execute_tool(name: str, args: dict[str, Any]) -> dict[str, Any]:
    if name == "get_order_details":
        return get_order_details(str(args.get("order_id", "")), str(args.get("phone_last4", "")))
    if name == "cancel_order":
        raw_conf = args.get("confirmed", False)
        confirmed = raw_conf is True or str(raw_conf).lower() == "true"
        return cancel_order(
            str(args.get("order_id", "")),
            str(args.get("phone_last4", "")),
            confirmed=confirmed,
        )
    if name == "transfer_to_human":
        return transfer_to_human(
            str(args.get("order_id", "")),
            str(args.get("reason", "")),
            str(args.get("summary", "")),
        )
    return {"error": "UNKNOWN_TOOL", "status_code": 400, "message": f"Unknown tool: {name}"}
