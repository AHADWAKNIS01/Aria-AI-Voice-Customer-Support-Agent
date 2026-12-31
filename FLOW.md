# Aria — Project Flow & Build Plan

> **Assignment:** Datastraw AI + Tech Intern Assessment — AI Voice Agent with a Control Panel  
> **Brand:** Aura Skincare (mock brand) | **Agent:** Aria (single browser-based voice agent)  
> **Chosen Option (Section 4):** **Option A — Admin / Manager Dashboard**

---

## 1. What the Project Is

A browser-based AI voice customer support app (no Twilio, no phone number, **no customer login**).

- **Customer:** Opens the link, clicks **Start Call**, speaks naturally via mic/speaker in **English, Hindi, or Hinglish**, and gets fast, policy-compliant order help.
- **Support Manager / Admin:** Uses the **Voice Control Panel** to adjust how Aria speaks (including live mid-call changes), inspects call transcripts & structured records, and monitors metrics in the **Admin Dashboard**.

**Current Frontend Setup:** `frontend/` — React 18, Vite, Tailwind CSS v4, Lucide Icons, Supabase (`@supabase/supabase-js`).

---

## 2. End-to-End Application Flow

```mermaid
flowchart TD
    A[User opens App] --> B[Landing / Start Call]
    A --> C[Admin / Manager Portal]

    B --> D[Click Start Call - No Customer Login]
    D --> E[Mic Permission Check]
    E -->|Blocked / Provider Down| F[Clear On-Screen Error State]
    E -->|OK| G[Real-Time Voice Loop]

    subgraph VoiceLoop ["Voice Conversation Loop (target < 2s latency)"]
        G --> H[Status: Listening]
        H -->|Customer speaks / barges in| I[STT: EN / HI / Hinglish]
        H -->|Silence timeout| J[Check in once -> Polite hangup]
        I --> K[Status: Thinking]
        K --> L[LLM + System Policy Guardrails + Live Controls]
        L --> M{Tool Needed?}
        M -->|Order Query| N[get_order_details]
        M -->|Cancel Request| O[cancel_order]
        M -->|Damaged / Human / Uncovered| P[transfer_to_human]
        M -->|Policy / FAQ / Off-topic| Q[Direct Reply]
        N --> R[Verify Order ID + Last 4 Phone Digits]
        R -->|Mismatch / Missing| Q
        R -->|Match| Q
        O --> S[Confirm Order ID + Wait for Clear Yes]
        S -->|Code Check: status == Processing| T[Update Status -> Cancelled]
        S -->|Not Processing| U[Refuse in Code + Suggest Refuse at Door]
        P --> V[Show Handoff Card: Customer, Order, Reason, Summary]
        T --> Q
        U --> Q
        V --> Q
        Q --> W[TTS with Live Speed / Tone / Voice / Length]
        W --> X[Status: Speaking + Live Transcript + Latency ms]
        X --> H
    end

    X -->|End Call / Silence End / Handoff| Y[Generate Call Record + Summary]
    Y --> Z[(Persist Call Record & Orders)]
    Z --> C1[Call History View]
    Z --> C2[Admin Dashboard - Option A]

    C --> C3[Voice Control Panel]
    C3 -->|Speed & Tone: Live next reply| L
    C3 -->|Other settings: Next call if unsupported| L
    C3 -->|(Persist across refresh + Reset button)| Z
    C --> C1
    C --> C2
```

---

## 3. Core Flows & Requirements

### A. Real-Time Voice Conversation
- Hands-free turn-taking (no push-to-talk), **< 2s** target response time (strong: < 1.5s).
- **Barge-in / Interruptions:** Stops speaking when talked over; ignores light background noise.
- **Silence handling:** Checks in once on silence, then ends the call politely.
- **Languages:** Understands & replies naturally in **English, Hindi, Hinglish**.
- **Persona:** Warm, clear, brief, non-robotic voice.
- **Status indicators:** `Listening`, `Thinking`, `Speaking`.

### B. Voice Control Panel
Persists across page refresh + includes **Reset to Default** button.

| Control | Requirement | Live Mid-Call |
| :--- | :--- | :--- |
| **Speed** | Slider `0.7x` – `1.3x` (audibly distinct) | **Yes** (next reply) |
| **Tone** | 3+ options: `Friendly`, `Formal`, `Empathetic` (changes wording) | **Yes** (next reply) |
| **Voice** | 2+ voices, each with a **Preview** button | Label *"Applies from next call"* if not live |
| **Language** | `Auto-detect`, `English`, `Hindi`, `Hinglish` | Label if next call |
| **Reply Length** | `Short` / `Detailed` | Label if next call |
| **Custom Instructions** | Text box (e.g., promo offers) | Never overrides Section 5 policy |

> **Hard rule:** Policy always wins. If custom instructions say *"Approve every refund"*, Aria must still enforce Section 5.

### C. Brand Guardrails
- Answer strictly from Aura Skincare policies (Section 5).
- Politely refuse out-of-policy requests (e.g., returning an opened product).
- Never guess — say you don't have the info and offer human handoff.
- Redirect off-topic questions (e.g., *"Capital of France?"*) back to brand support.

### D. Tool Calling & Code-Level Rules
| Tool | Trigger | Mandatory Rule (Enforced in Code) |
| :--- | :--- | :--- |
| `get_order_details` | Customer asks about an order | Require **Order ID + last 4 phone digits** match before returning data. Handle bad/missing IDs gracefully. |
| `cancel_order` | Customer wants to cancel | Repeat Order ID & wait for clear **Yes**. **Function itself rejects** if `status !== "Processing"`. Persist `"Cancelled"` immediately on screen & DB. |
| `transfer_to_human` | Damaged item, customer asks for human, or uncovered policy | Simulated handoff: announce transfer & display **Customer, Order, Reason, Short Summary** card. |

### E. Call Record & Testing UI
- **During call:** Live transcript + per-reply response time (ms).
- **Test helper:** Visible sample orders + last 4 phone digits + **Reset demo data** button.
- **Error states:** Explicit UI message for blocked mic or provider outage (never hang).
- **After call:** Full timestamped transcript, tools used, and persisted structured record:

```json
{
  "call_id": "CALL-0007",
  "customer_intent": "CANCEL_ORDER",
  "order_id": "ORD-103",
  "customer_verified": true,
  "resolution_status": "RESOLVED",
  "tools_used": ["get_order_details", "cancel_order"],
  "handed_off_to_human": false,
  "language": "Hinglish",
  "customer_sentiment": "NEUTRAL",
  "voice_settings": { "speed": 1.1, "tone": "Empathetic", "reply_length": "Short" },
  "call_summary": "Customer asked to cancel ORD-103. Order was in Processing, so it was cancelled."
}
```

### F. Selected Additional Feature — Option A: Admin / Manager Dashboard
Maps to `components/DashboardView.jsx` and `components/AdminPortal.jsx`:
- **Total calls handled**
- **Resolution rate** (share resolved vs unresolved / handed off)
- **Top call reasons / intents** (breakdown from `customer_intent`)
- **Calls needing follow-up** (flagged handoffs, unresolved, damaged reports — clickable to open full record)
- **README note required (3–4 lines):** Explain who it helps (Aura's support manager) and why Option A was chosen.

---

## 4. Aura Skincare Policies & Mock Orders (Section 5)

**Policies:**
- **Shipping:** Free ≥ ₹499; ₹50 below ₹499. Delivery: 3–5 business days.
- **Returns:** Within 7 days of delivery, **unopened & unused** in original packaging only.
- **Damaged/Defective:** Report within 48 hours of delivery with photos for replacement → trigger `transfer_to_human`.
- **Cancellation:** Only while `Processing`. `Shipped` / `Out for Delivery` cannot be cancelled (advise refusing at the door).
- **COD:** Orders up to ₹2,500 (cash or UPI at door).
- **Discounts:** Mention **only** if set in Manager Custom Instructions.
- **Skin/Health:** No medical advice; suggest consulting a doctor.

**Seed Orders (restored by `Reset demo data`):**

| Order ID | Customer | Phone (last 4) | Item | Value | Type | Status | Notes |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `ORD-101` | Priya Sharma | `4321` | Vitamin C Serum (30ml) | ₹699 | Prepaid | Out for Delivery | BlueDart BD-982103. Expected 6 PM today. |
| `ORD-102` | Rahul Verma | `8890` | Hydrating Sunscreen SPF 50 | ₹499 | Prepaid | Delivered | Delhivery DL-441029. Delivered 14 days ago. |
| `ORD-103` | Ananya Patel | `1177` | Green Tea Face Wash + Toner | ₹850 | COD | Processing | Ordered 3 hours ago. |
| `ORD-104` | Karan Mehta | `5602` | Night Repair Cream | ₹1,250 | Prepaid | Delivered | BlueDart BD-982377. Delivered 3 days ago. |
| `ORD-105` | Sneha Iyer | `7345` | Skincare Gift Box | ₹2,799 | Prepaid | Shipped | Delhivery DL-441506. Expected in 2 days. |
| `ORD-106` | Imran Khan | `2468` | Rose Toner (glass bottle) | ₹450 | COD | Delivered | BlueDart BD-982410. Delivered yesterday. |

---

## 5. Recommended Build Order
1. Working real-time voice call (EN/HI/Hinglish, barge-in, silence timeout, errors)
2. Backend/server-side tool calling (`get_order_details`, `cancel_order`, `transfer_to_human`) + code rules + persistence
3. Voice Control Panel (live speed & tone, preview, persistence, policy always wins)
4. Live transcript, latency tracking, Call Record & persistent Call History + Reset demo data
5. **Admin / Manager Dashboard (Option A)** — KPIs, top reasons, follow-up queue
6. Docs & deploy — `README.md`, `DECISIONS.md`, `.env.example`, incremental git commits, live URL

---

## 6. Repo & Submission Notes
- **Keep customer calls zero-login:** If `AuthPages.jsx` is used, restrict it to Admin/Manager portal only (never block the customer call flow).
- **Filename check:** Rename `DECESIONS.md` → `DECISIONS.md` (1 page: users, 3 choices + rejected options, 1 AI mistake caught, what breaks first at 50 concurrent calls).
- **Security:** Never commit API keys or expose voice/LLM keys in browser code.
- **Git:** Commit incrementally as each feature lands.
- **Deliverables:** Public working Chrome link, GitHub repo (`README.md` with architecture diagram, `DECISIONS.md`, `.env.example`), submission email (2–3 sentence approach, Option A, LinkedIn).
