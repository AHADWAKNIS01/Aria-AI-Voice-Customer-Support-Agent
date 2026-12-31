# Decisions

This file explains the main choices I made while building Aria for Aura Skincare.

## Who uses this

There are two users:

- **Customers:** They open the site, click into `/user/voice`, and talk to Aria with no login. They usually want quick order tracking, cancellation help, or policy answers in English, Hindi, or Hinglish.
- **Aura's support manager:** They sign into `/admin/dashboard` to watch follow-ups, read call logs and recordings, check orders, and tweak Aria's voice, tone, language, speed, and custom instructions.

## 3 decisions I made (and what I rejected)

1. **FastAPI + Sarvam AI + Groq pipeline instead of Gemini Live or browser `speechSynthesis`**
   I split each turn into Sarvam `saaras:v4` (STT with `codemix` mode and product keyterms), Groq `openai/gpt-oss-120b` with a `sarvam-105b` fallback (LLM + tool calling), and Sarvam `bulbul:v4-flash` (TTS). I rejected browser `speechSynthesis` because Hindi and Hinglish voices sounded robotic and varied by device. I also skipped a single end-to-end realtime model like Gemini Live so I could swap LLM providers, keep API keys in Python, and log per-step latency (`stt_ms`, `llm_ms`, `tts_ms`).

2. **Zero-login customer calls instead of login-gated calls**
   `/user/dashboard`, `/user/voice`, and `/user/history` open right away without an account, while `/admin/*` requires Supabase Auth plus an admin check (`app_metadata.role === 'admin'` or `VITE_ADMIN_EMAILS`). I rejected gating customer calls behind signup because a real buyer checking a delayed order will drop off if forced to register. For order privacy, callers verify with `order_id` plus the last 4 phone digits.

3. **Backend code checks for tools + Supabase with JSON fallback**
   `cancel_order` and `get_order_details` in `backend/tools.py` enforce verification, explicit confirmation (`confirmed=True`), and `status == "Processing"` in Python, returning `403`, `409`, or `422` instead of trusting prompt text alone. I also kept a `backend/data/store.json` fallback behind Supabase in `backend/store.py` so the demo still runs if someone clones the repo without setting up Supabase tables.

## 1 thing AI got wrong and how I caught it

In `frontend/src/components/AuthPages.jsx`, the generated `LoginPage` did not pass `app_metadata` onto the `user` object after `signInWithPassword`. Since `isAdminUser()` in `App.jsx` checks `u.app_metadata?.role === 'admin'`, a real admin account failed the role check right after login and saw "Admin access required" until a full reload re-fetched session data. The same file also used a weak `email.includes('@')` check and showed a raw Supabase free-tier note ("2/hr") in the user-facing error banner. I caught it while testing admin auth, then fixed it in commit `e9501f1` by passing `app_metadata`, adding an email regex check, and keeping the free-tier note inside a dev-only console warning.

## What breaks first at 50 calls at once

- **STT/LLM/TTS rate limits:** Every voice turn makes three external HTTP calls (Sarvam STT, Groq or Sarvam LLM, Sarvam TTS). Free-tier quotas will hit HTTP 429 fast.
- **No timeouts or retries on queues, and one blocking layer:** `httpx` calls run asynchronously, but `store.py` reads and writes `backend/data/store.json` synchronously under a single-process `threading.Lock()`. Multiple workers or concurrent writes can cause race conditions and lost updates.
- **Audio uploads and local disk fallback:** Recordings up to 10 MB upload to `POST /api/calls/{call_id}/audio`. If Supabase Storage fails or isn't set, files pile up in `backend/recordings/*.webm`, which won't work well across restarts or multiple instances.
- **Extra DB reads:** `get_order()` calls `list_orders()` and scans every row in Python instead of filtering by `order_id` in Supabase.
