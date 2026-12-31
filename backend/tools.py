"""Tool schemas and strictly code-enforced tool handlers for Aria."""

from __future__ import annotations

from typing import Any

import store

TOOL_SCHEMAS: list[dict[str, Any]] = [
    {
        "type": "function",
        "function": {
            "name": "get_order_details",
            "description": "Look up an Aura Skincare order. Requires BOTH order_id and last 4 digits of phone number.",
            "parameters": {
                "type": "object",
                "properties": {
                    "order_id": {"type": "string", "description": "Order ID like ORD-101"},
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
                    "order_id": {"type": "string", "description": "Order ID like ORD-103"},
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


def _normalize_order_id(raw: str) -> str:
    s = (raw or "").strip().upper().replace(" ", "-")
    if s.isdigit():
        return f"ORD-{s}"
    return s


def _normalize_phone4(raw: str) -> str:
    digits = "".join(ch for ch in str(raw or "") if ch.isdigit())
    return digits[-4:] if len(digits) >= 4 else digits


def get_order_details(order_id: str, phone_last4: str) -> dict[str, Any]:
    oid = _normalize_order_id(order_id)
    p4 = _normalize_phone4(phone_last4)
    if not oid or len(p4) != 4:
        return {
            "verified": False,
            "status_code": 400,
            "error": "MISSING_OR_INVALID_INPUT",
            "message": "Both order_id and exactly 4 phone digits are required.",
        }

    order = store.get_order(oid)
    if not order or str(order.get("phone_last4", "")).strip() != p4:
        # Never leak whether the order exists or any details on mismatch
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
