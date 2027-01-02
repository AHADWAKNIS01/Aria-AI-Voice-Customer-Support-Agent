# Decisions

## Who uses this
- **Aura customers:** call Aria without logging in, in English, Hindi or Hinglish, for order status, cancellations and policy questions.
- **Support manager:** opens the Manager panel to change how Aria speaks, manage orders and review calls.

## Three choices
1. **My own pipeline (Sarvam STT → Groq LLM → Sarvam TTS), not a realtime voice model or browser speech.** Browser voices sounded flat in Hindi and differed by device. Separate steps keep keys on the server and let me time each one. The trade-off is higher latency.
2. **No login.** The assignment needs one agent for any caller, so Aria verifies order ID + last 4 phone digits. The Manager panel is also open for evaluation. This is safe only with mock data; production needs manager authentication.
3. **Rules in Python, not only in the prompt.** The tools refuse unverified, unconfirmed or non-Processing cancellations, even if the model or custom instructions ask.

## What the AI got wrong
The generated code uploaded a recording before creating its call row, hid the error with `except: pass`, and dropped `audio_url`. Calls looked saved but had no audio. I found it while checking Call History, fixed the order, logged errors and kept `audio_url`.

## What breaks first at 50 calls
- **API rate limits (429):** every turn calls STT, LLM and TTS.
- **One Render worker:** slow cold starts and delayed replies.
- **Audio uploads:** up to 10 MB each; these need background processing.