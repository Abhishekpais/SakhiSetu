# SakhiSetu

Four-portal SHG operations platform (Member, Leader, Buyer, Ops) backed by **Supabase PostgreSQL** (`?schema=sakhisetu`), **Sarvam**, **Android SMSGate**, and **FreJun Teler IVR**.

## Recent Fixes

1. **Voice-to-SMS (`QuickOutreachPanel`, `/api/leader/draft-message`, `/api/send-sms`)**
   - Added browser speech-to-text (`en-IN`, `hi-IN`, `kn-IN`) with mic-permission/unsupported-browser/empty-speech fallbacks and typing fallback.
   - AI drafts a polite SMS in the spoken language and displays live character count + GSM-7 vs UCS-2 Unicode SMS segment counts + DLT template notice.
   - Requires recipient selection and explicit confirmation (`"This will send to N recipients"`) before sending, with per-recipient delivery status.
2. **Sakhi AI Multilingual Navigation (`src/lib/agent/intent.ts`, `src/app/actions/sakhi.ts`, `src/app/layout.tsx`)**
   - Added language-independent action IDs with Hindi, Kannada, English, Hinglish, and Kanglish phrases for Dashboard, Orders, Members, Payouts, Handoffs, Disputes, eSaras, and Messages.
   - Replies in the detected input language, enforces portal roles, asks a clarifying question when intent is unclear, and loads `Noto Sans Devanagari` + `Noto Sans Kannada`.
3. **Shared Sign Out & Route Cache Protection (`src/components/SignOutButton.tsx`, `src/middleware.ts`)**
   - Shared `SignOutButton` across Member, Leader, Buyer, and Ops portals with localized confirmation (`en`, `hi`, `kn`), client cache clearing, server session invalidation, and `Cache-Control: no-store` on protected routes.
4. **IVR Message Reading & DTMF (`src/lib/ivr/xml.ts`, `/api/ivr/flow`, `/api/ivr/vote`, `/api/ivr/simulate`, `/api/ivr/status`)**
   - Enforces Greeting → Message → Options (`Press 1 for Yes, press 2 for No`) in `en`, `hi`, `kn`.
   - Adds valid TwiML/ExoML `<Response><Gather input="dtmf" numDigits="1" timeout="10">` XML output (`?format=xml`), XML escaping, max 2 retries, and per-recipient live status tracking.

## Testing IVR Locally

1. Ensure `PUBLIC_BASE_URL` in `.env` points to your active `cloudflared` / `ngrok` HTTPS tunnel to `http://localhost:3000`.
2. Start the server: `node --env-file=.env node_modules/tsx/dist/cli.mjs server.ts`.
3. **Simulate without a real call**: Open **Leader → Messages** and click **Simulate XML**, or `POST /api/ivr/simulate` with `{ "message": "Confirm ORD-1002", "locale": "hi", "digit": "1" }` to inspect generated XML for each step.
4. **Live test**: Enter a phone number in **Leader → Messages → Voice + DTMF IVR Call**, click **Start IVR Call**, and monitor **Call Status per Recipient**.
