# Aria — Aura Skincare Voice Support Agent

Aria is a browser-based voice support agent for Aura Skincare. Customers can talk to Aria in English, Hindi or Hinglish with no login.

**Live app:** https://aria-ai-voice-customer-support-agen.vercel.app

**Design choices:** [DECISIONS.md](DECISIONS.md)

## Features

- Hands-free calls with voice activity detection, interruption and mic sensitivity control.
- Voice controls: speaker, speed (`0.7x`–`1.3x`), tone, language, reply length and custom instructions.
- Order verification and cancellation rules enforced in Python.
- Tools: `get_order_details`, `cancel_order`, `transfer_to_human`.
- Call recording, transcript and playback in Call History.
- Manager dashboard for calls, resolution rate, follow-ups, orders and voice settings.

## Architecture

```mermaid
flowchart LR
  U["Customer Browser (React + Vite)"] -->|"Audio / SSE + X-Call-Token"| API["FastAPI Backend"]
  M["Manager Panel (/admin/*)"] -->|"REST + WebSocket"| API
  API -->|"saaras:v4"| STT["Sarvam STT"]
  API -->|"Streaming"| LLM["Groq (fallback: sarvam-105b)"]
  LLM -->|"Tool calls"| POL["tools.py + policies.py"]
  API -->|"bulbul:v4-flash"| TTS["Sarvam TTS"]
  API --> DB["Supabase Postgres + Storage"]
```

## Extra Option: A, Manager Dashboard

It helps Aura's support manager see how Aria performs: total calls, resolution rate, top call reasons, follow-ups and recordings. I chose it because a support team needs visibility and control before trusting automation with real orders.

## Demo Orders

| Order ID | Customer | Last 4 | Item | Value | Status |
| :--- | :--- | :---: | :--- | :--- | :--- |
| `ORD-101` | Priya Sharma | `4321` | Vitamin C Serum (30ml) | ₹699 Prepaid | Out for Delivery |
| `ORD-102` | Rahul Verma | `8890` | Hydrating Sunscreen SPF 50 | ₹499 Prepaid | Delivered (14 days ago) |
| `ORD-103` | Ananya Patel | `1177` | Green Tea Face Wash + Toner | ₹850 COD | Processing |
| `ORD-104` | Karan Mehta | `5602` | Night Repair Cream | ₹1,250 Prepaid | Delivered (3 days ago) |
| `ORD-105` | Sneha Iyer | `7345` | Skincare Gift Box | ₹2,799 Prepaid | Shipped |
| `ORD-106` | Imran Khan | `2468` | Rose Toner (glass bottle) | ₹450 COD | Delivered (yesterday) |

**Reset demo data** restores these six orders without deleting calls or other orders.

## Policies

- Free shipping from ₹499 (₹50 below). Delivery takes 3–5 business days.
- Returns within 7 days of delivery, only unopened and unused in original packaging.
- Damaged or defective items: report within 48 hours with photos; Aria hands off to a human.
- Cancellation only while `Processing`, after verification and confirmation.
- COD up to ₹2,500. No medical advice.

## Local Setup

Keep private keys in `backend/.env` only, never in the frontend.

**1. Database**

Create a Supabase project and run `supabase/schema.sql` in the SQL Editor.

**2. Backend**

```bash
cd backend
python -m venv .venv
.venv\Scripts\activate          # macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
copy .env.example .env          # macOS/Linux: cp .env.example .env
uvicorn main:app --reload --port 8000
```

Fill in `SARVAM_API_KEY`, `GROQ_API_KEY`, `CORS_ORIGINS`, `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`. Check `http://localhost:8000/api/health`.

**3. Frontend**

```bash
cd frontend
npm install
copy .env.example .env          # macOS/Linux: cp .env.example .env
npm run dev
```

Set `VITE_API_URL=http://localhost:8000` and open `http://localhost:5173`.

## Known Limits

- Replies can exceed the 2-second target (about 4 s seen in local testing).
- The Manager panel and Call History are open without login. Use mock data only.
- Free-tier API limits can cause errors under heavy traffic.
- Render Free sleeps when idle; the first request can take 40–60 seconds.
- Audio uploads are capped at 10 MB. Persistent recordings use a private `call-recordings` bucket in Supabase Storage (served via 1-hour signed URLs).
- WebM duration remuxing needs `ffmpeg`; otherwise the player uses a fallback.
- No phone integration or payment gateway.
- Action-item checkboxes are stored in the browser.
- Noise or speaker echo can interrupt Aria; headphones help.