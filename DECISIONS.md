# Decisions

This note explains the main choices I made while building Aria for Aura Skincare.

## Who Uses This

- **Customers:** Open the site and call Aria at `/user/voice` with no login needed. They want fast order updates, cancellations, or policy answers in English, Hindi, or Hinglish.
- **Aura's support manager:** Signs into `/admin/dashboard` (restricted to `ADMIN_EMAILS` via Supabase Auth) to track calls, play back recordings, update orders, and change Aria's voice settings.

## 3 Key Choices & What I Rejected

1. **FastAPI + Sarvam AI + Groq instead of Gemini Live or browser `speechSynthesis`**
   I split each turn into Sarvam `saaras:v4` (STT), Groq `openai/gpt-oss-120b` with `sarvam-105b` fallback (LLM + tool calling), and Sarvam `bulbul:v4-flash` (TTS). I rejected browser `speechSynthesis` because Hindi and Hinglish voices sounded flat and changed across devices. Splitting the steps also lets me keep API keys on the backend, swap LLM providers, and measure `stt_ms`, `llm_ms`, and `tts_ms` separately.

2. **Zero-login customer calls instead of login-gated calls**
   `/user/dashboard`, `/user/voice`, and `/user/history` work immediately without an account, while `/admin/*` uses Supabase Auth and redirects unauthorized users out silently. I rejected forcing customers to sign up because a shopper checking a delayed order will leave if asked to register first. Order privacy is handled by checking `order_id` + last 4 phone digits.

3. **Python code checks for rules instead of prompt-only rules**
   `get_order_details` and `cancel_order` in `backend/tools.py` check verification, explicit confirmation, and `status == "Processing"` in Python and return `403`, `409`, or `422` when blocked. Prompt text alone can slip when a caller pushes back. I also kept a `backend/data/store.json` fallback so local demos still work without Supabase tables.

## 1 Bug AI Got Wrong & How I Caught It

When recording calls, the generated `finalizeCall()` uploaded the `.webm` file to `POST /api/calls/{call_id}/audio` **before** creating the call row with `POST /api/calls`. On top of that, `backend/main.py` hid upload/update errors behind `except: pass`, and `frontend/src/lib/supabase.js` dropped `audio_url` in both `callToRow` and `rowToCall`. So every call looked saved, but playback showed only the AI summary. I caught it while inspecting live calls in Call History and fixed the order (`POST /api/calls` first, then upload), called `recorder.requestData()` before stopping, replaced `except: pass` with `logger.warning`, and kept `audio_url` in both Supabase mappers.

## What Breaks First at 50 Concurrent Calls

- **API rate limits:** Each voice turn calls Sarvam STT, Groq/Sarvam LLM, and Sarvam TTS, so free-tier limits will return HTTP `429` quickly.
- **Render single-worker cold starts:** One free-tier worker sleeping after idle time causes slow first replies and stalls under parallel audio uploads.
- **Storage and upload load:** Up to 10 MB WebM uploads per call need Supabase Storage and background handling instead of local disk writes.
- **JSON fallback race conditions:** `backend/data/store.json` uses a single-process lock and is only safe for one worker, not multiple instances writing at once.
